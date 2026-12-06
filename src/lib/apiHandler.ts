/**
 * apiHandler — Standardized API route wrapper for METARDU.
 *
 * Solves G1 (auth enforcement), G2 (Zod validation), G7 (error handling)
 * in a single composable function that every API route uses.
 *
 * When auth:true, automatically sets RLS context via setCurrentUserId()
 * so that PostgreSQL row-level security policies work correctly.
 *
 * Usage:
 * export const GET = apiHandler({ auth: true }, async (req, ctx) => { ... })
 * export const POST = apiHandler({ auth: true, schema: CreateProjectSchema }, async (req, ctx) => { ... })
 * export const POST = apiHandler({ auth: false, rateLimit: { max: 3, windowMs: 60000 } }, async (req, ctx) => { ... })
 * export const POST = apiHandler({ auth: true, rawBody: true }, async (req, ctx) => { ... })  // no JSON parse
 *
 * Method-level overrides (different auth/validation per HTTP method):
 * export const GET = apiHandler({ auth: false }, async (req, ctx) => { ... })
 * export const POST = apiHandler({ auth: true, schema }, async (req, ctx) => { ... })
 * export const PATCH = apiHandler({ auth: true, schema, optimisticLock: true }, async (req, ctx) => { ... })
 */

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { rateLimit, getOperationRateLimitIdentifier } from '@/lib/security/rateLimit'
import { logger, auditLog } from '@/lib/logger'
import { setAuthenticatedDatabaseContext, resolveAuthenticatedOrganization } from '@/lib/auth/requestContext'
import { db } from '@/lib/db'
import { captureError } from '@/lib/monitoring/sentry'
import { routeHitsTotal } from '@/lib/monitoring/metrics'
import { normalizePath } from '@/lib/monitoring/middleware-tracker'
import { appendAuditEntry } from '@/lib/audit/auditLog'
import type { AuditEntityType, AuditAction } from '@/lib/audit/auditHash'
import { AppError } from '@/lib/api/errors'
import type { ZodSchema } from 'zod'
import type { Session } from 'next-auth'

export interface ApiHandlerContext {
  session: Session | null
  userId: string
  body: unknown
  params: Record<string, string>
}

// ── SECURITY (audit H-07, 2026-08-30): fresh role & suspension state ──
//
// The JWT session strategy caches `role` for up to 7 days — a demoted or
// suspended admin kept full API access until token expiry, and nothing
// propagated the change. Privileged (role-gated) routes now re-validate the
// caller's role and suspension from the database through a 60-second cache,
// replicating exactly the role computation used at sign-in (DB role, then
// verified email-match grants, then surveyor_profiles fallback).
const ROLE_CACHE_TTL_MS = 60_000
interface FreshRoleEntry {
  role: string
  suspended: boolean
  expires: number
}
const freshRoleCache = new Map<string, FreshRoleEntry>()

// MEMORY: entries carry an expiry but were never deleted, so the map grew
// with every distinct account that ever touched a role-gated route. Prune
// expired entries once the map gets large; the natural bound is the number
// of distinct accounts, but a hostile log-load should not pin old entries.
const FRESH_ROLE_CACHE_PRUNE_THRESHOLD = 5_000

function pruneFreshRoleCache(): void {
  if (freshRoleCache.size < FRESH_ROLE_CACHE_PRUNE_THRESHOLD) return
  const now = Date.now()
  for (const [key, entry] of freshRoleCache) {
    if (entry.expires <= now) freshRoleCache.delete(key)
  }
}

async function getFreshRoleAndSuspension(
  userId: string
): Promise<{ role: string; suspended: boolean } | null> {
  const cached = freshRoleCache.get(userId)
  if (cached && cached.expires > Date.now()) {
    return { role: cached.role, suspended: cached.suspended }
  }
  pruneFreshRoleCache()

  try {
    const { rows } = await db.query<{
      role: string | null
      profile_role: string | null
      email: string
      email_verified: boolean | null
      is_suspended: boolean | null
    }>(
      `SELECT u.role, sp.role AS profile_role, u.email, u.email_verified,
              COALESCE(sp.is_suspended, FALSE) AS is_suspended
         FROM users u
         LEFT JOIN surveyor_profiles sp ON sp.user_id = u.id
        WHERE u.id = $1
        LIMIT 1`,
      [userId]
    )
    if (rows.length === 0) return null

    const row = rows[0]
    let role = row.role || 'surveyor'

    // Mirror the sign-in role computation (src/lib/auth.ts) — verified
    // email-matched grants only (audit C-06).
    const accountEmailVerified = row.email_verified === true
    const platformOwnerEmail = process.env.PLATFORM_OWNER_EMAIL?.toLowerCase()
    if (platformOwnerEmail && row.email.toLowerCase() === platformOwnerEmail && accountEmailVerified) {
      role = 'super_admin'
    }
    const adminEmails = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e: string) => e.trim().toLowerCase())
      .filter(Boolean)
    if (adminEmails.includes(row.email.toLowerCase()) && accountEmailVerified) {
      role = 'super_admin'
    } else if ((!row.role || row.role === 'user') && row.profile_role) {
      role = row.profile_role
    }

    const entry: FreshRoleEntry = {
      role,
      suspended: row.is_suspended === true,
      expires: Date.now() + ROLE_CACHE_TTL_MS,
    }
    freshRoleCache.set(userId, entry)
    return { role: entry.role, suspended: entry.suspended }
  } catch {
    // Fail closed for privileged routes — a broken DB lookup must not
    // silently fall back to trusting a possibly-stale token claim.
    return null
  }
}

/**
 * Tamper-evident audit chain configuration for a route.
 *
 * AUDIT FIX (C3, 2026-07-02): The audit_chain table and appendAuditEntry()
 * function existed but were only called in 4 files. This option lets any
 * route opt into the tamper-evident log with one line:
 *
 *   export const POST = apiHandler({
 *     auth: true,
 *     auditChain: {
 *       entityType: 'parcel',
 *       action: 'update',
 *       entityIdParam: 'id',         // URL param name
 *       projectIdFromBody: 'projectId', // optional: body field name
 *     },
 *     schema: UpdateParcelSchema,
 *   }, async (req, ctx) => { ... })
 *
 * The entry is appended AFTER the handler returns a 2xx response, so
 * failed mutations are not recorded. Audit chain failures are logged
 * but do NOT block the response — the mutation has already happened.
 */
export interface AuditChainConfig {
  /** Entity type for the audit entry (e.g., 'parcel', 'traverse', 'document'). */
  entityType: AuditEntityType
  /** Action for the audit entry (e.g., 'create', 'update', 'delete', 'generate'). */
  action: AuditAction
  /**
   * Name of the URL parameter containing the entity ID.
   * For /api/parcels/[id], this is 'id'.
   * If not found in params, falls back to body.id.
   */
  entityIdParam?: string
  /**
   * Name of the body field containing the project ID (optional).
   * If not found, projectId is omitted from the audit entry.
   */
  projectIdFromBody?: string
  /**
   * Name of the URL parameter containing the project ID (optional).
   * Takes precedence over projectIdFromBody.
   */
  projectIdFromParam?: string
  /**
   * Optional reason text for the audit entry (e.g., "boundary adjustment").
   * Defaults to `${method} ${pathname}`.
   */
  reason?: string
}

export interface ApiHandlerOptions {
  auth?: boolean
  schema?: ZodSchema
  rateLimit?: { max: number; windowMs: number }
  audit?: string
  roles?: string[]
  rawBody?: boolean
  /**
   * Enable optimistic locking for PATCH/PUT requests.
   * Requires the request body to include an `updated_at` field.
   * The handler should check that the DB's updated_at matches the submitted value.
   * If there's a mismatch, returns 409 Conflict.
   */
  optimisticLock?: boolean
  /**
   * Tamper-evident audit chain configuration. When set, the handler
   * appends an entry to the audit_chain table after a successful (2xx)
   * response. See AuditChainConfig for details.
   */
  auditChain?: AuditChainConfig
  /**
   * Attach an X-Request-Id header to the response for distributed tracing.
   * Defaults to true (audit H3 fix, 2026-07-02). Set to false to opt out.
   */
  requestId?: boolean
  /**
   * Emit structured JSON log lines for errors (level, message, timestamp,
   * requestId, userId, path, method). Defaults to true. Set to false to
   * keep the legacy `console.error('[apiHandler] ...')` format.
   */
  structuredLogs?: boolean
}

type HandlerFn = (
  req: NextRequest,
  ctx: ApiHandlerContext
) => Promise<NextResponse>

type RouteParams = Record<string, string | string[]>
interface ApiRouteHandler {
  (req: NextRequest, context?: { params?: RouteParams }): Promise<NextResponse>
  // Next's generated route validator inspects the last call signature.
  (req: NextRequest, context: { params: Promise<RouteParams> }): Promise<NextResponse>
}

export function apiHandler(
  options: ApiHandlerOptions,
  handler: HandlerFn
): ApiRouteHandler {
  const {
    auth = true,
    schema,
    rateLimit: rlConfig,
    audit: auditAction,
    roles,
    rawBody,
    auditChain,
    requestId: enableRequestId = true,
    structuredLogs = true,
  } = options

  // AUDIT FIX (H3, 2026-07-02): Generate a per-request ID for distributed
  // tracing. Added to the response as X-Request-Id header and to error logs.
  const generateRequestId = (): string => {
    return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  }

  return async (req: NextRequest, context?: { params?: RouteParams | Promise<RouteParams> }) => {
    const reqId = enableRequestId ? generateRequestId() : undefined
    let userId = 'anonymous'
    try {
      // Route-hit metric (2026-08-08): record every apiHandler-wrapped
      // request by normalized path (dynamic segments → [id]) so
      // api-row-sweep --traffic can weight batch plans by real route
      // usage (high-traffic routes typed first). Best-effort — a metrics
      // registry failure must never break the route.
      try {
        routeHitsTotal.inc({ method: req.method, path: normalizePath(req.nextUrl.pathname) })
      } catch {
        // metrics registry unavailable — ignore
      }
      if (rlConfig) {
        const identifier = getOperationRateLimitIdentifier(req, await context?.params)
        const { allowed, remaining } = await rateLimit(identifier, rlConfig.max, rlConfig.windowMs)
        if (!allowed) {
          return NextResponse.json(
            { error: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
            { status: 429, headers: { 'X-RateLimit-Remaining': String(remaining) } }
          )
        }
      }

      let session: Session | null = null
      if (auth) {
        const s = await getServerSession(authOptions)
        if (!s?.user) {
          return NextResponse.json(
            { error: 'Authentication required', code: 'UNAUTHORIZED' },
            { status: 401 }
          )
        }
        session = s

        // Set RLS context so PostgreSQL current_user_id() works
        const uid = (s.user as { id?: string }).id
        if (uid) {
          setAuthenticatedDatabaseContext(String(uid))
          const organizationId = await resolveAuthenticatedOrganization(String(uid))
          setAuthenticatedDatabaseContext(String(uid), organizationId)
        }

        if (roles && roles.length > 0) {
          // SECURITY (audit H-07, 2026-08-30): privileged routes re-validate
          // role + suspension from the database (60s cache). A demoted or
          // suspended admin loses access within a minute instead of keeping
          // it until their JWT expires (up to 7 days).
          const gateUid = (session.user as { id?: string }).id
          if (!gateUid) {
            return NextResponse.json(
              { error: 'Insufficient permissions', code: 'FORBIDDEN' },
              { status: 403 }
            )
          }
          const fresh = await getFreshRoleAndSuspension(String(gateUid))
          if (!fresh) {
            logger.warn('[apiHandler] Role gate could not verify account state — failing closed', {
              userId: gateUid,
              path: normalizePath(req.nextUrl.pathname),
            })
            return NextResponse.json(
              { error: 'Unable to verify account permissions. Please try again.', code: 'FORBIDDEN' },
              { status: 403 }
            )
          }
          if (fresh.suspended) {
            return NextResponse.json(
              { error: 'This account is suspended', code: 'ACCOUNT_SUSPENDED' },
              { status: 403 }
            )
          }
          if (!roles.includes(fresh.role)) {
            return NextResponse.json(
              { error: 'Insufficient permissions', code: 'FORBIDDEN' },
              { status: 403 }
            )
          }
          // Propagate the fresh role so handlers see current state
          ;(session.user as { role?: string }).role = fresh.role
        }
      }

      userId = (session?.user as { id?: string })?.id ?? 'anonymous'

      let body: unknown = undefined
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE' && !rawBody) {
        try {
          body = await req.json()
        } catch {
          return NextResponse.json(
            { error: 'Invalid JSON body', code: 'INVALID_BODY' },
            { status: 400 }
          )
        }

        if (schema) {
          const parsed = schema.safeParse(body)
          if (!parsed.success) {
            return NextResponse.json(
              { error: 'Validation failed', code: 'VALIDATION_ERROR', issues: parsed.error.issues },
              { status: 400 }
            )
          }
          body = parsed.data
        }

        // Optimistic locking check for PATCH/PUT
        if (options.optimisticLock && (req.method === 'PATCH' || req.method === 'PUT')) {
          const bodyObj = body as Record<string, unknown>
          if (!bodyObj.updated_at) {
            return NextResponse.json(
              { error: 'Optimistic locking requires updated_at field', code: 'CONFLICT_CHECK_REQUIRED' },
              { status: 400 }
            )
          }
        }
      }

      const rawParams = await context?.params || {}
      const params: Record<string, string> = {}
      for (const [key, val] of Object.entries(rawParams)) {
        params[key] = Array.isArray(val) ? val[0] : val
      }

      const ctx: ApiHandlerContext = {
        // When auth: false, session is null — callers must handle this
        session: session as Session,
        userId,
        body,
        params,
      }

      const result = await handler(req, ctx)

      if (auditAction && auth) {
        auditLog(userId, auditAction, `${req.method} ${req.nextUrl.pathname}`)
      }

      // Tamper-evident audit chain (audit C3 fix, 2026-07-02).
      // Only append for 2xx responses — failed mutations are not audited
      // in the chain (they're still in the audit_logs table via DB triggers).
      if (auditChain && auth && result.status >= 200 && result.status < 300) {
        try {
          const entityId =
            (auditChain.entityIdParam && params[auditChain.entityIdParam]) ||
            (body as Record<string, unknown> | undefined)?.id as string | undefined ||
            'unknown'

          let projectId: string | undefined
          if (auditChain.projectIdFromParam && params[auditChain.projectIdFromParam]) {
            projectId = params[auditChain.projectIdFromParam]
          } else if (auditChain.projectIdFromBody) {
            const bodyObj = body as Record<string, unknown> | undefined
            const pid = bodyObj?.[auditChain.projectIdFromBody]
            if (typeof pid === 'string') projectId = pid
          }

          await appendAuditEntry({
            projectId,
            userId,
            entityType: auditChain.entityType,
            entityId: String(entityId),
            action: auditChain.action,
            payload: {
              metadata: {
                method: req.method,
                path: req.nextUrl.pathname,
                reason: auditChain.reason,
                status: result.status,
                timestamp: new Date().toISOString(),
              },
            },
          })
        } catch (auditErr) {
          // Audit chain failure should NOT block the response — the
          // mutation has already happened. Log and continue.
          logger.warn(
            `[apiHandler] appendAuditEntry failed for ${req.method} ${req.nextUrl.pathname}:`,
            { error: auditErr instanceof Error ? auditErr.message : String(auditErr) }
          )
        }
      }

      // AUDIT FIX (H3, 2026-07-02): Attach X-Request-Id to successful
      // responses too (not just errors) for end-to-end tracing.
      if (reqId && result.headers) {
        result.headers.set('X-Request-Id', reqId)
      }

      return result
    } catch (err: unknown) {
      // AUDIT FIX (H3, 2026-07-02): Structured JSON logging (opt-in by default).
      // Includes requestId, userId, path, method for distributed tracing.
      if (structuredLogs) {
        logger.error(err instanceof Error ? err.message : String(err), {
          requestId: reqId,
          userId,
          path: req.nextUrl.pathname,
          method: req.method,
          stack: err instanceof Error ? err.stack : undefined,
        })
      } else {
        logger.error('[apiHandler] Unhandled error:', { error: err })
      }

      // Send to Sentry (only in production, key scrubbed by beforeSend)
      captureError(err instanceof Error ? err : new Error(String(err)), {
        path: req.nextUrl.pathname,
        method: req.method,
        userId,
        requestId: reqId,
      })

      if (err instanceof AppError) {
        const headers: Record<string, string> = {}
        if (reqId) headers['X-Request-Id'] = reqId
        return NextResponse.json(
          {
            error: err.message,
            code: err.code,
            ...(err.details ? { details: err.details } : {}),
            ...(reqId ? { requestId: reqId } : {}),
          },
          { status: err.statusCode, headers }
        )
      }

      const pgCode = (err as { code?: string })?.code
      const errorResponse = (status: number, error: string, code: string) => {
        const headers: Record<string, string> = {}
        if (reqId) headers['X-Request-Id'] = reqId
        return NextResponse.json({ error, code, ...(reqId ? { requestId: reqId } : {}) }, { status, headers })
      }

      if (pgCode === '23505') {
        return errorResponse(409, 'This record already exists', 'DUPLICATE')
      }
      if (pgCode === '23503') {
        return errorResponse(400, 'Referenced record not found', 'FOREIGN_KEY_VIOLATION')
      }
      if (pgCode === '42501') {
        return errorResponse(403, 'Permission denied', 'PERMISSION_DENIED')
      }

      return errorResponse(500, 'Internal server error', 'INTERNAL_ERROR')
    }
  }
}

/**
 * Check optimistic locking conflict inside a handler.
 * Call this after fetching the current DB row but before applying updates.
 *
 * @returns NextResponse (409) if conflict detected, null if no conflict
 *
 * @example
 * const conflict = checkOptimisticLock(ctx.body, dbRow)
 * if (conflict) return conflict
 */
export function checkOptimisticLock(
  requestBody: Record<string, unknown>,
  dbRow: { updated_at: string | Date | null }
): NextResponse | null {
  const clientUpdatedAt = requestBody.updated_at as string | undefined
  if (!clientUpdatedAt || !dbRow.updated_at) return null

  const clientTime = new Date(clientUpdatedAt).getTime()
  const dbTime = new Date(dbRow.updated_at).getTime()

  // Allow 1-second tolerance for clock drift / rounding
  if (Math.abs(clientTime - dbTime) > 1000) {
    return NextResponse.json(
      {
        error: 'This record was modified by another user. Please refresh and try again.',
        code: 'CONFLICT',
        db_updated_at: dbRow.updated_at,
      },
      { status: 409 }
    )
  }
  return null
}

/**
 * Standardized success response helpers
 */
export function apiSuccess(data: unknown, status = 200) {
  return NextResponse.json(data, { status })
}

export function apiCreated(data: unknown) {
  return NextResponse.json(data, { status: 201 })
}

export function apiNoContent() {
  return new NextResponse(null, { status: 204 })
}
