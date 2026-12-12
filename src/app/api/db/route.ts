export const dynamic = 'force-dynamic'

/**
 * /api/db — Database proxy for client-side queries
 *
 * Client components send query specs here, this route executes them
 * against the VM PostgreSQL. Auth is verified via NextAuth session.
 *
 * SECURITY:
 * - Table whitelist prevents arbitrary table access
 * - User-scoped tables automatically filter by session user_id
 * - Admin-only tables restricted to ADMIN_EMAILS
 * - Rate-limited to prevent abuse
 * - Parameterized queries prevent SQL injection
 */

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { apiHandler } from '@/lib/apiHandler'
import { db, setCurrentRlsServiceRole, setCurrentTillClaimCode } from '@/lib/db'
import { setAuthenticatedDatabaseContext, resolveAuthenticatedOrganization } from '@/lib/auth/requestContext'
import { QueryBuilder } from '@/lib/db/queryBuilder'
import { checkProjectAccess } from '@/lib/security/projectAccess'
import { isSafeSurveyorProfileWrite } from '@/lib/security/surveyorProfileWrite'
import { env } from '@/lib/env'
import { EngineeringPayloadSchema } from '@/lib/validation/engineeringPayload'
import {canonicalJson} from '@/lib/provenance/canonicalJson'
import { normalizeSyncEntryId, runWithSyncReceipt, syncPayloadHash, SYNC_ENTRY_HEADER } from '@/lib/sync/idempotency'
import { checkPointsLimit } from '@/lib/subscription/subscriptionEngine'
import { logger } from '@/lib/logger'

// Tables whose rows are survey points/readings and therefore consume the
// project's points allowance. Only new rows (insert/upsert) are charged.
const POINT_BEARING_TABLES = new Set([
  'survey_points', 'raw_observations', 'traverse_observations', 'levelling_observations',
])

function retainedRoadTerrain(value:unknown):unknown {
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined
  const road=(value as Record<string,unknown>).road
  return road&&typeof road==='object'&&!Array.isArray(road)?(road as Record<string,unknown>).retainedTerrain:undefined
}

// ponytail: Phase 6 Batch 7 — typed request body for /api/db proxy.
// Browser client posts this shape; server-side narrowing guards each field.
interface DbFilter {
  op: string
  column: string
  value: unknown
}

interface DbOrderClause {
  column: string
  ascending: boolean
}

interface DbRequestBody {
  table?: string
  operation?: string
  columns?: string
  filters?: DbFilter[]
  orFilters?: string[]
  order?: DbOrderClause[]
  limit?: number
  offset?: number
  single?: boolean
  maybeSingle?: boolean
  count?: string
  head?: boolean
  payload?: Record<string, unknown> | Record<string, unknown>[]
  onConflict?: string
}

// Tables that can be queried without authentication
const PUBLIC_TABLES = new Set([
  'benchmarks', 'survey_standards', 'countries', 'professional_bodies',
])

// Tables that are scoped to the authenticated user's ID
const USER_SCOPED_TABLES = new Set([
  'projects', 'profiles',
  'project_members', 'user_subscriptions',
  'collaboration_sessions', 'cpd_activities', 'peer_reviews',
  'peer_review_payments', 'digital_signatures', 'cleaned_datasets',
  'cadastra_validations', 'mine_twins', 'workflows', 'bathymetric_surveys',
  'usv_missions', 'safety_incidents', 'geofusion_projects', 'geofusion_layers',
  'deed_plans', 'survey_reports', 'parcel_metadata', 'gnss_sessions',
  'signatures', 'equipment', 'equipment_calibrations', 'job_applications',
  'job_reviews', 'payment_history', 'render_jobs', 'project_submissions',
  'submission_documents', 'import_sessions', 'online_service_logs',
  'surveyor_profiles', 'plan_usage', 'field_projects',
  'scheme_details', 'blocks', 'parcel_traverses',
  'traverse_observations', 'traverse_coordinates', 'block_assignments',
  'scheme_activity_log',
  'survey_firms', 'raw_observations', 'control_points', 'road_centrelines',
  'levelling_observations', 'monitoring_epochs', 'data_audit',
  'fieldbooks', 'cpd_records', 'cpd_certificates', 'notifications',
])

// Tables scoped to project_id (not user_id).
// SECURITY (audit C-02, 2026-08-30): every access to these tables through
// this proxy now REQUIRES a project_id scope (eq filter on read/update/delete,
// payload field on insert/upsert) that is verified against project
// ownership/membership before the query is built.
const PROJECT_SCOPED_TABLES = new Set([
  'survey_points', 'parcels', 'alignments', 'cross_sections',
  'project_fieldbook_entries', 'survey_epochs', 'leveling_runs',
  'parcel_traverses', 'network_adjustments',
  'mining_surveys', 'hydro_surveys', 'gnss_sessions',
  'peer_review_requests', 'supporting_documents',
  'project_sheets', 'survey_photos',
  'survey_observations', 'field_photos',
])

// Tables that are read-only for all authenticated users
const READ_ONLY_SHARED_TABLES = new Set([
  'benchmarks', 'survey_standards', 'countries', 'professional_bodies',
  'land_law_cases', 'land_law_regulations', 'nlims_cache',
  'public_beacons',
])

// Tables accessible only by admins
const ADMIN_ONLY_TABLES = new Set([
  'audit_logs', 'analytics_events', 'rate_limit_events',
  'enterprise_organizations', 'enterprise_members', 'enterprise_invitations',
  'enterprise_settings',
])

// Public browse tables
const PUBLIC_BROWSE_TABLES = new Set([
  'jobs', 'job_missions', 'newsletter_subscribers', 'feedback',
  'survey_type_expand', 'community',
])

// Build the full allowlist from all sets
const ALLOWED_TABLES = new Set([
  ...Array.from(USER_SCOPED_TABLES),
  ...Array.from(PROJECT_SCOPED_TABLES),
  ...Array.from(READ_ONLY_SHARED_TABLES),
  ...Array.from(ADMIN_ONLY_TABLES),
  ...Array.from(PUBLIC_BROWSE_TABLES),
])

// NEVER allow these tables through the proxy
const FORBIDDEN_TABLES = new Set([
  'password_reset_tokens', 'users',
])

function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false
  const adminEmails = (env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase())
  return adminEmails.includes(email.toLowerCase())
}

// Note: This route uses apiHandler({ auth: false }) because it has conditional auth
// (public tables don't need auth). We handle auth manually inside the handler
// and set RLS context ourselves when a session is found.
export const POST = apiHandler({ auth: false, rateLimit: { max: 120, windowMs: 60000 } }, async (request, ctx) => {
  const body = ctx.body as DbRequestBody
  const { table, operation, columns, filters, orFilters, order, limit, offset, single, maybeSingle, count, head, payload, onConflict } = body
  let conditionalEngineeringWrite = false

  // Fingerprint an idempotent request exactly as the client sent it, before
  // any server normalization or tenant injection mutates the payload. Every
  // field that can change which rows a mutation touches is included.
  const rawSyncEntryId = request.headers.get(SYNC_ENTRY_HEADER)
  const syncEntryId = normalizeSyncEntryId(rawSyncEntryId)
  if (rawSyncEntryId && !syncEntryId) {
    logger.warn('[db] Ignored a malformed X-Sync-Entry-Id; this write is not deduplicated')
  }
  const requestFingerprint = syncEntryId
    ? syncPayloadHash({
        table,
        operation,
        payload: payload ?? null,
        filters: filters ?? [],
        orFilters: orFilters ?? [],
        order: order ?? [],
        limit: limit ?? null,
        offset: offset ?? null,
        single: single ?? false,
        maybeSingle: maybeSingle ?? false,
        onConflict: onConflict ?? null,
      })
    : null

  // ─── Table validation ─────────────────────────────────────────
  if (!table || FORBIDDEN_TABLES.has(table as string)) {
    return NextResponse.json(
      { data: null, error: { message: 'Access denied', code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  if (!ALLOWED_TABLES.has(table as string)) {
    return NextResponse.json(
      { data: null, error: { message: `Table not allowed: ${table}`, code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  // ─── Auth check ───────────────────────────────────────────────
  let userId: string | null = null
  let userEmail: string | null = null
  setAuthenticatedDatabaseContext(null)
  setCurrentRlsServiceRole(null)
  setCurrentTillClaimCode(null)

  const expectedUserId = request.headers?.get('X-Metardu-Expected-User')
  if (!PUBLIC_TABLES.has(table as string) || expectedUserId) {
    // /api/db uses apiHandler({ auth: false }) for conditional auth, so
    // ctx.session is NOT populated by the wrapper. Fetch the session here
    // directly so authenticated (non-public) tables are properly gated.
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json(
        { data: null, error: { message: 'Not authenticated', code: 'AUTH_REQUIRED' } },
        { status: 401 }
      )
    }
    userId = (session.user as { id: string }).id
    userEmail = session.user.email ?? null
    // This precondition only refuses an account switch; it never supplies auth.
    if (expectedUserId && expectedUserId !== userId) {
      return NextResponse.json({ data: null, error: { message: 'Sign in as the account that captured this queued record.', code: 'CAPTURE_OWNER_CHANGED' } }, { status: 403 })
    }

    // Set RLS context
    if (userId) {
      setAuthenticatedDatabaseContext(userId)
      const organizationId = await resolveAuthenticatedOrganization(userId)
      setAuthenticatedDatabaseContext(userId, organizationId)
    }
  }

  // ─── Admin-only table check ───────────────────────────────────
  if (ADMIN_ONLY_TABLES.has(table as string) && !isAdmin(userEmail)) {
    return NextResponse.json(
      { data: null, error: { message: 'Admin access required', code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  // ─── Read-only shared table check ────────────────────────────
  if (table === 'projects' && (operation === 'insert' || operation === 'upsert')) {
    return NextResponse.json(
      { data: null, error: { message: 'Use the quota-checked project creation workflow; your map drawing is retained', code: 'PROJECT_CREATION_REQUIRED' } },
      { status: 403 },
    )
  }
  // Owning an account is not authority to grant, extend or erase its paid entitlement.
  if (table === 'user_subscriptions' && operation !== 'select') {
    return NextResponse.json(
      { data: null, error: { message: 'Use the authorized billing or administrator workflow for subscription changes', code: 'BILLING_WORKFLOW_REQUIRED' } },
      { status: 403 },
    )
  }
  if (table === 'projects' && (operation === 'update' || operation === 'upsert')) {
    const rows = Array.isArray(payload) ? payload : [payload]
    if (rows.some(row => row && Object.prototype.hasOwnProperty.call(row, 'engineering_data'))) {
      const original = Array.isArray(filters) ? filters.filter(f => f.column === 'engineering_data') : []
      const projects = Array.isArray(filters) ? filters.filter(f => f.column === 'id' && f.op === 'eq' && typeof f.value === 'string') : []
      const prior = original[0]
      const exactPrior = original.length === 1 && prior && (
        (prior.op === 'is' && prior.value === null) ||
        (prior.op === 'eq' && EngineeringPayloadSchema.safeParse(prior.value).success)
      )
      if (operation !== 'update' || !payload || Array.isArray(payload) || projects.length !== 1 ||
        !exactPrior || (Array.isArray(orFilters) && orFilters.length > 0) ||
        single || maybeSingle || !EngineeringPayloadSchema.safeParse(payload.engineering_data).success) {
        return NextResponse.json({ data: null, error: { message: 'Engineering changes require the exact project and its originally loaded snapshot. Keep the draft and reopen the saved project for review.', code: 'ENGINEERING_VERSION_REQUIRED' } }, { status: 409 })
      }
      conditionalEngineeringWrite = true
      if(canonicalJson({binding:retainedRoadTerrain(prior.value)})!==canonicalJson({binding:retainedRoadTerrain(payload.engineering_data)})) {
        return NextResponse.json({data:null,error:{message:'Use the recoverable road workspace to select or remove retained terrain. Its exact revision and reference evidence must be checked before saving.',code:'ROAD_TERRAIN_COMMAND_REQUIRED'}},{status:409})
      }
    }
    if (rows.some(row => row && Object.prototype.hasOwnProperty.call(row, 'boundary_data'))) {
      return NextResponse.json(
        { data: null, error: { message: 'Use the version-checked map drawing workflow; retain the local draft on conflict', code: 'MAP_DRAWING_VERSION_REQUIRED' } },
        { status: 403 },
      )
    }
    if (rows.some(row => row && ['datum', 'utm_zone', 'hemisphere'].some(column => Object.prototype.hasOwnProperty.call(row, column)))) {
      return NextResponse.json(
        { data: null, error: { message: 'Use the project reference declaration workflow to change the survey grid', code: 'REFERENCE_DECLARATION_REQUIRED' } },
        { status: 403 },
      )
    }
  }
  // Raw readings enter only through the content-bound capture transaction.
  // Generic writes could bypass its receipt/archive or delete the bound source.
  if (table === 'fieldbooks' && operation !== 'select') {
    return NextResponse.json({ data: null, error: { message: 'Use revision-bound Fieldbook delivery. Retain older device work for review in recovery.', code: 'FIELDBOOK_REVISION_REQUIRED' } }, { status: 403 })
  }
  if (table === 'survey_observations' && operation !== 'select') {
    return NextResponse.json(
      { data: null, error: { message: 'Use the field capture workflow to record a new reading. Raw observations are read-only here.', code: 'RAW_OBSERVATION_CAPTURE_REQUIRED' } },
      { status: 403 },
    )
  }

  if (READ_ONLY_SHARED_TABLES.has(table as string) && operation !== 'select') {
    return NextResponse.json(
      { data: null, error: { message: 'This table is read-only', code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  // ─── Public browse tables are read-only (audit C-02) ─────────
  // Previously any authenticated caller could insert/update/delete
  // newsletter_subscribers (email harvesting), feedback and community rows.
  if (PUBLIC_BROWSE_TABLES.has(table as string) && operation !== 'select') {
    return NextResponse.json(
      { data: null, error: { message: 'This table is read-only', code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  // Profile ownership does not confer permission to grant roles, verify a
  // licence, remove suspension, forge reviews or delete account restrictions.
  // Apply to every payload row before insert/upsert/update reach QueryBuilder.
  if (table === 'surveyor_profiles' && !isSafeSurveyorProfileWrite(operation, payload)) {
    return NextResponse.json(
      { data: null, error: { message: 'Use the authorized account workflow for protected profile changes', code: 'FORBIDDEN' } },
      { status: 403 }
    )
  }

  // ─── Update payload sanitization (audit C-02) ────────────────
  // Ownership/identity columns can never be rewritten through an UPDATE:
  // stripping them prevents transferring a row to another user or project.
  if (operation === 'update' && payload && !Array.isArray(payload)) {
    const sanitized = payload as Record<string, unknown>
    delete sanitized.id
    delete sanitized.user_id
    delete sanitized.project_id
  }

  // ─── Project-scoped tenancy check (audit C-02) ───────────────
  // Every read/write of a project-scoped table must name exactly one
  // project, and the caller must own or be a member of that project.
  let projectScopeId: string | null = null
  if (PROJECT_SCOPED_TABLES.has(table as string)) {
    const isWritePayloadOp = operation === 'insert' || operation === 'upsert'
    let targetProjectId: string | null = null

    if (isWritePayloadOp) {
      const rows = Array.isArray(payload) ? payload : (payload ? [payload] : [])
      const first = rows[0] as Record<string, unknown> | undefined
      const firstPid = first && typeof first.project_id === 'string' ? first.project_id : null
      // Every row must target the SAME project — mixed-project writes are
      // rejected outright so one verified project can't shield another.
      const allSame = rows.every(
        (r) => (r as Record<string, unknown>).project_id === firstPid,
      )
      targetProjectId = firstPid && allSame ? firstPid : null
    } else {
      const filterList = Array.isArray(filters) ? (filters as DbFilter[]) : []
      for (const f of filterList) {
        if (f.op === 'eq' && f.column === 'project_id' && typeof f.value === 'string') {
          targetProjectId = f.value
          break
        }
      }
    }

    if (!targetProjectId || !userId) {
      return NextResponse.json(
        {
          data: null,
          error: {
            message: 'A project_id filter (or payload field) naming a project you have access to is required for this table',
            code: 'PROJECT_SCOPE_REQUIRED',
          },
        },
        { status: 403 }
      )
    }

    const access = await checkProjectAccess(userId, targetProjectId)
    if (!access.allowed) {
      return NextResponse.json(
        { data: null, error: { message: 'You do not have access to this project', code: 'FORBIDDEN' } },
        { status: 403 }
      )
    }
    projectScopeId = targetProjectId
  }

  // ─── Plan points allowance (Free: 50/project; paid tiers unlimited) ──
  // This proxy is a write path for point-bearing tables, so it must charge
  // the same allowance as the dedicated capture routes. Count the project's
  // existing points plus this batch and refuse before anything is written.
  // Reads, updates and deletes are not charged.
  const pointsLimitCheck = async (reader?: Parameters<typeof checkPointsLimit>[4]) => {
    if (!userId || (operation !== 'insert' && operation !== 'upsert') || !POINT_BEARING_TABLES.has(table as string)) {
      return { allowed: true as const }
    }
    const rows = Array.isArray(payload) ? payload : (payload ? [payload] : [])
    let incoming = Math.max(1, rows.length)
    // An upsert of a row that already exists is an update, not a new point.
    // Only charge ids that are genuinely new; rows without an id are treated
    // as new because their identity cannot be proven. This mirrors the
    // project's actual point count, which checkPointsLimit reads.
    if (operation === 'upsert' && table === 'survey_points' && projectScopeId) {
      const ids = rows
        .map((row) => (row as Record<string, unknown> | null | undefined)?.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
      if (ids.length > 0) {
        const existingIds = await (reader ?? db).query<{ id: string }>(
          'SELECT id FROM survey_points WHERE project_id = $1 AND deleted_at IS NULL AND id::text = ANY($2::text[])',
          [projectScopeId, ids],
        )
        const existing = new Set(existingIds.rows.map((row) => row.id))
        incoming = rows.filter((row) => {
          const id = (row as Record<string, unknown> | null | undefined)?.id
          return typeof id !== 'string' || !existing.has(id)
        }).length
        if (incoming === 0) return { allowed: true as const }
      }
    }
    const rowProjectIds = rows.map((row) => {
      const value = (row as Record<string, unknown> | null | undefined)?.project_id
      return typeof value === 'string' ? value : null
    })
    const payloadProjectId = rowProjectIds.length > 0 && rowProjectIds.every((id) => id !== null && id === rowProjectIds[0])
      ? rowProjectIds[0]
      : null
    const filterProjectId = Array.isArray(filters)
      ? (filters as DbFilter[]).find((f) => f.op === 'eq' && f.column === 'project_id' && typeof f.value === 'string')?.value as string | undefined ?? null
      : null
    // survey_points is already pinned to the verified project scope above;
    // the other point-bearing tables are user-scoped, so attribute the write
    // from its payload/filter when the caller names a project.
    const pointProjectId = projectScopeId ?? payloadProjectId ?? filterProjectId
    if (!pointProjectId) return { allowed: true as const }
    return checkPointsLimit(userId, userEmail ?? undefined, pointProjectId, incoming, reader)
  }
  const pointsLimitResponse = (check: { reason?: string; upgradeTo?: string | null }) => NextResponse.json(
    {
      data: null,
      error: {
        message: `${check.reason ?? 'Point limit reached for this project'}. Upgrade your plan to add more survey points.`,
        code: 'PLAN_POINTS_LIMIT',
        upgradeTo: check.upgradeTo ?? null,
      },
    },
    { status: 403 },
  )

  let qb = new QueryBuilder(db, table as string)

  // Apply operation
  if (operation === 'select') {
    qb = qb.select((columns as string) || '*', { count: count ? 'exact' : undefined, head: head as boolean | undefined })
  } else if (operation === 'insert') {
    const insertPayload = payload as Record<string, unknown> | Record<string, unknown>[]
    // For user-scoped tables, inject user_id into the payload
    if (USER_SCOPED_TABLES.has(table as string) && userId) {
      if (Array.isArray(insertPayload)) {
        for (const row of insertPayload) { row.user_id = userId }
      } else if (insertPayload) {
        insertPayload.user_id = userId
      }
    }
    qb = qb.insert(insertPayload)
  } else if (operation === 'update') {
    qb = qb.update(payload as Record<string, unknown>)
  } else if (operation === 'delete') {
    qb = qb.delete()
  } else if (operation === 'upsert') {
    const upsertPayload = payload as Record<string, unknown> | Record<string, unknown>[]
    if (USER_SCOPED_TABLES.has(table as string) && userId) {
      if (Array.isArray(upsertPayload)) {
        for (const row of upsertPayload) { row.user_id = userId }
      } else if (upsertPayload) {
        upsertPayload.user_id = userId
      }
    }
    // onConflict (e.g. 'user_id,parcel_number') is validated synchronously
    // inside upsert() via validateIdentifier — each comma-separated column
    // must match the strict identifier allowlist, so it cannot inject SQL.
    qb = qb.upsert(upsertPayload, onConflict ? { onConflict } : undefined)
    // Tenant guards (audit C-02): a crafted ON CONFLICT (id) payload must not
    // be able to flip a victim row's user_id/project_id through the
    // DO UPDATE branch. The guard restricts updates to rows already inside
    // the caller's verified scope.
    if (USER_SCOPED_TABLES.has(table as string) && userId) {
      qb = qb.withConflictGuard('user_id', userId)
    }
    if (PROJECT_SCOPED_TABLES.has(table as string) && projectScopeId) {
      qb = qb.withConflictGuard('project_id', projectScopeId)
    }
  }

  // ─── User-scoped row-level security ──────────────────────────
  // A project row is owned by one user, so the blanket `user_id = me` filter
  // is what hides a shared project from the surveyor it was shared with.
  // Allow exactly one narrow exception: a SELECT pinned to a single project
  // id that the caller owns OR is an invited member of. Nobody gets a list
  // without the owner filter, and every write path below is untouched.
  const singleProjectReadId = (() => {
    if (table !== 'projects' || operation !== 'select' || !userId) return null
    const idFilters = (Array.isArray(filters) ? (filters as DbFilter[]) : [])
      .filter((f) => f.column === 'id')
    // Require exactly one `eq` on id: `in`, `neq` or repeated ids would not
    // pin the query to a single project and must keep the owner filter.
    if (idFilters.length !== 1) return null
    const [only] = idFilters
    if (only.op !== 'eq' || typeof only.value !== 'string' || !only.value) return null
    return only.value
  })()

  // Only an invited member bypasses the owner filter. Owners and callers with
  // no access keep the original query (`id = X AND user_id = me`), so a denied
  // read returns no rows exactly as before and reveals nothing about whether
  // the project exists.
  const access = userId && singleProjectReadId
    ? await checkProjectAccess(userId, singleProjectReadId)
    : null
  const sharedProjectRead = Boolean(access?.allowed && !access.isOwner)

  if (USER_SCOPED_TABLES.has(table as string) && userId && !sharedProjectRead) {
    qb = qb.eq('user_id', userId)
  }

  // ─── Project-scoped row-level security (audit C-02) ──────────
  // Hard-scope the query to the verified project, regardless of any
  // client-supplied filters (belt and braces with the access check above).
  if (PROJECT_SCOPED_TABLES.has(table as string) && projectScopeId) {
    qb = qb.eq('project_id', projectScopeId)
  }

  // Apply filters
  const filterArr = filters as DbFilter[] | undefined
  if (Array.isArray(filterArr)) {
    for (const f of filterArr) {
      const method = f.op
      // Prevent client from overriding user_id filter on scoped tables
      if (USER_SCOPED_TABLES.has(table as string) && f.column === 'user_id') continue
      // Prevent client from overriding the verified project scope
      if (PROJECT_SCOPED_TABLES.has(table as string) && f.column === 'project_id') continue

      if (method === 'eq') qb = qb.eq(f.column, f.value)
      else if (method === 'neq') qb = qb.neq(f.column, f.value)
      else if (method === 'gt') qb = qb.gt(f.column, f.value)
      else if (method === 'gte') qb = qb.gte(f.column, f.value)
      else if (method === 'lt') qb = qb.lt(f.column, f.value)
      else if (method === 'lte') qb = qb.lte(f.column, f.value)
      else if (method === 'like') qb = qb.like(f.column, f.value as string)
      else if (method === 'ilike') qb = qb.ilike(f.column, f.value as string)
      else if (method === 'in') qb = qb.in(f.column, f.value as unknown[])
      else if (method === 'is') qb = qb.is(f.column, f.value)
      else if (method === 'contains') qb = qb.contains(f.column, f.value)
    }
  }

  // Apply OR filters
  const orFilterArr = orFilters as string[] | undefined
  if (Array.isArray(orFilterArr)) {
    for (const of_ of orFilterArr) {
      qb = qb.or(of_)
    }
  }

  // Apply order
  const orderArr = order as DbOrderClause[] | undefined
  if (Array.isArray(orderArr)) {
    for (const o of orderArr) {
      qb = qb.order(o.column, { ascending: o.ascending })
    }
  }

  // Apply limit/offset
  if (limit != null) qb = qb.limit(limit as number)
  if (offset != null) {
    qb = qb.range(offset as number, (offset as number) + ((limit as number) ?? 50) - 1)
  }

  // Apply single/maybeSingle
  if (single) qb = qb.single()
  else if (maybeSingle) qb = qb.maybeSingle()

  // Execute
  const ENGINEERING_CONFLICT_MESSAGE = 'The saved engineering project changed or is no longer writable. Your inputs were not applied. Keep the draft and review the saved project before retrying.'
  const engineeringInvalid = (result: { data: unknown; error: unknown }): boolean =>
    conditionalEngineeringWrite && !result.error && (!Array.isArray(result.data) || result.data.length !== 1)
  const engineeringConflict = () => NextResponse.json(
    { data: null, error: { message: ENGINEERING_CONFLICT_MESSAGE, code: 'ENGINEERING_CONFLICT' } },
    { status: 409 },
  )

  // ─── Idempotent queued writes (SW-008) ───────────────────────
  // The offline queue replays an operation after a lost acknowledgement. Its
  // stable entry id identifies the request; the receipt commits in the same
  // transaction as the write, so an identical replay returns the original
  // result and a changed payload under the same identity is refused.
  const isMutation = operation === 'insert' || operation === 'update' || operation === 'upsert' || operation === 'delete'
  // A replay must keep returning its committed result even if the project has
  // since reached its plan allowance, so the allowance is checked inside the
  // receipt transaction: a refusal returns an error and is never pinned.
  let refusedPointsCheck: { reason?: string; upgradeTo?: string | null } | null = null
  if (syncEntryId && requestFingerprint && isMutation && userId) {
    const outcome = await db.transaction((client) =>
      runWithSyncReceipt(
        client,
        { userId, entryId: syncEntryId, payloadHash: requestFingerprint },
        async () => {
          const pointsCheck = await pointsLimitCheck(client)
          if (!pointsCheck.allowed) {
            refusedPointsCheck = pointsCheck
            return { data: null, error: { message: pointsCheck.reason ?? 'Point limit reached for this project', code: 'PLAN_POINTS_LIMIT' } }
          }
          const result = await qb.withExecutor(client)
          // A rejected engineering write must not be pinned as a receipt:
          // return it as an error so a retry can re-evaluate after review.
          return engineeringInvalid(result)
            ? { data: null, error: { message: ENGINEERING_CONFLICT_MESSAGE, code: 'ENGINEERING_CONFLICT' } }
            : result
        },
      ),
    )
    if (outcome.kind === 'conflict') {
      return NextResponse.json(
        { data: null, error: { message: 'This queued change was already delivered with different content. Keep the local copy and review it before retrying.', code: 'SYNC_ENTRY_CONFLICT' } },
        { status: 409 },
      )
    }
    if (outcome.result.error?.code === 'PLAN_POINTS_LIMIT') return pointsLimitResponse(refusedPointsCheck ?? {})
    if (outcome.result.error?.code === 'ENGINEERING_CONFLICT') return engineeringConflict()
    return NextResponse.json(
      outcome.result,
      outcome.kind === 'replay' ? { headers: { 'X-Sync-Replay': 'true' } } : undefined,
    )
  }

  const pointsCheck = await pointsLimitCheck()
  if (!pointsCheck.allowed) return pointsLimitResponse(pointsCheck)

  const result = await qb
  if (engineeringInvalid(result)) return engineeringConflict()
  return NextResponse.json(result)
})
