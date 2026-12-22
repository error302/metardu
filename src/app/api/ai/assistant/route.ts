export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { logAuditEvent } from '@/lib/enterprise/auditTrail'
import { chat as nvidiaChat } from '@/lib/ai/nvidiaService'
import { resolveStageReference } from '@/lib/workspaces/stageReference'
import { listToolDescriptors } from '@/lib/assistant/toolRegistry'
import {
  appendAssistantAudit,
  approvePlanStep,
  createAssistantPlan,
  executeAssistantPlan,
  PlanValidationError,
  revalidateSubmittedPlan,
} from '@/lib/assistant/planner'
import {
  deterministicProvider,
  createNvidiaProvider,
  proposePlanWithProvider,
  type ProviderChatFn,
} from '@/lib/assistant/providers'
import type {
  AssistantAuditEvent,
  AssistantPlan,
  AssistantProvider,
  ProjectContext,
  ProviderDescriptor,
} from '@/lib/assistant/types'
import type { ReportDraftSaveInput } from '@/lib/assistant/toolRegistry'

interface ProjectRow {
  id: string
  name: string
  survey_type: string | null
  location: string | null
  client_name: string | null
  surveyor_name: string | null
  datum: string | null
  utm_zone: number | null
  hemisphere: string | null
  reference_system: Record<string, unknown> | null
}

const PROJECT_SELECT = `SELECT p.id, p.name, p.survey_type, LEFT(p.location, 500) AS location,
  p.client_name, p.surveyor_name, p.datum, p.utm_zone, p.hemisphere,
  CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object(
    'horizontal_crs',r.horizontal_crs,'horizontal_name',r.horizontal_name,'datum_name',r.datum_name,
    'units',r.units,'zone',r.zone,'hemisphere',r.hemisphere,'vertical_datum',r.vertical_datum,
    'vertical_reference',r.vertical_reference,'distance_mode',r.distance_mode,
    'coordinate_precision',r.coordinate_precision,'combined_scale_factor',r.combined_scale_factor
  ) END AS reference_system
  FROM projects p LEFT JOIN project_reference_systems r ON r.project_id = p.id`

function toProjectContext(row: ProjectRow): ProjectContext {
  const reference = resolveStageReference(row.reference_system, {
    datum: row.datum,
    utm_zone: row.utm_zone,
    hemisphere: row.hemisphere,
  })
  return {
    id: row.id,
    name: row.name,
    surveyType: row.survey_type,
    location: row.location,
    crs: reference.code,
    clientName: row.client_name,
    surveyorName: row.surveyor_name,
  }
}

async function loadOwnedProject(userId: string, projectId: string): Promise<ProjectContext | null> {
  const result = await db.query<ProjectRow>(`${PROJECT_SELECT} WHERE p.id = $1 AND p.user_id = $2`, [
    projectId,
    userId,
  ])
  const row = result.rows[0]
  return row ? toProjectContext(row) : null
}

function getNvidiaProvider(): AssistantProvider | null {
  if (!process.env.NVIDIA_API_KEY) return null
  const chatFn: ProviderChatFn = async ({ system, user, maxTokens }) =>
    nvidiaChat({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.1,
      maxTokens: maxTokens ?? 600,
    })
  return createNvidiaProvider({ chat: chatFn, available: true })
}

function providerDescriptors(): ProviderDescriptor[] {
  const nvidiaAvailable = Boolean(process.env.NVIDIA_API_KEY)
  return [
    {
      id: deterministicProvider.id,
      label: deterministicProvider.label,
      kind: deterministicProvider.kind,
      available: true,
      note: 'Builds plans and answers on the server from explicit wording and supplied values. No external model call.',
    },
    {
      id: 'nvidia-nim',
      label: 'NVIDIA NIM (cloud)',
      kind: 'cloud',
      available: nvidiaAvailable,
      note: nvidiaAvailable
        ? 'Proposes structured plans when explicitly selected. Invalid proposals fall back to the deterministic planner; answers use executed results.'
        : 'Set NVIDIA_API_KEY on the server to enable this provider. Deterministic planning remains available.',
    },
    {
      id: 'webllm-local',
      label: 'Offline WebGPU model',
      kind: 'local',
      available: false,
      note: 'Available in the Assistant chat tab on supported browsers. Server plan execution uses the providers above.',
    },
  ]
}

function actorFromSession(session: { user?: { email?: string | null; name?: string | null } } | null, userId: string): string {
  return session?.user?.email || session?.user?.name || `account:${userId.slice(0, 8)}`
}

async function persistAuditEvents(userId: string, plan: AssistantPlan, events: AssistantAuditEvent[]): Promise<void> {
  for (const event of events) {
    await logAuditEvent({
      userId,
      action: `assistant.${event.action}`,
      resourceType: 'assistant_plan',
      resourceId: plan.id,
      details: {
        planId: plan.id,
        projectId: plan.projectId ?? null,
        stepId: event.id,
        toolId: event.toolId ?? null,
        actorName: event.actor,
        sequence: event.sequence,
        detail: event.detail,
        providerId: plan.providerId,
      },
      timestamp: new Date(event.timestamp),
    })
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function saveReportDraft(input: ReportDraftSaveInput): Promise<{ id: string; reportNumber: string }> {
  // Bind retries of the same authorized plan and draft content to one record.
  const hash = createHash('sha256').update(JSON.stringify([input.userId, input.projectId, input.planId, input.title, input.content])).digest('hex')
  const reportId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
  const reportNumber = `MD-ASSIST-${reportId.slice(0, 8).toUpperCase()}`
  const inputData = {
    projectId: input.projectId,
    reportTitle: input.title,
    reportNumber,
    revisionNumber: 'Draft 0',
    reportDate: new Date().toISOString().slice(0, 10),
    draftSource: 'Assistant plan; unreviewed',
    assistantPlanId: input.planId,
  }
  const sections = [
    {
      section: 'ASSISTANT_DRAFT',
      title: 'Draft content from assistant plan',
      content: `<p>${escapeHtml(input.content).replace(/\n/g, '<br />')}</p>`,
      autoGenerated: false,
      completeness: 0,
    },
  ]
  const saved = await db.query<{ id: string }>(
    `INSERT INTO survey_reports
       (id, project_id, user_id, report_type, status, generated_at, report_number, report_title, revision, input_data, sections, completeness)
     SELECT $1, p.id, $2, 'assistant_draft', 'draft', NOW(), $3, $4, 'Draft 0', $5::jsonb, $6::jsonb, 0
     FROM projects p WHERE p.id = $7 AND p.user_id = $2
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [
      reportId,
      input.userId,
      reportNumber,
      input.title,
      JSON.stringify(inputData),
      JSON.stringify(sections),
      input.projectId,
    ],
  )
  const row = saved.rows[0] ?? (await db.query<{ id: string }>(
    `SELECT r.id FROM survey_reports r JOIN projects p ON p.id = r.project_id
     WHERE r.id = $1 AND r.user_id = $2 AND p.user_id = $2 AND p.id = $3`,
    [reportId, input.userId, input.projectId],
  )).rows[0]
  if (!row) throw new Error('Project not found or not accessible. No report draft was saved.')
  return { id: row.id, reportNumber }
}

const submittedPlanSchema = z
  .object({
    id: z.string().min(1).max(100),
    request: z.string().max(8000),
    projectId: z.string().uuid().optional().nullable(),
    project: z.unknown().optional().nullable(),
    providerId: z.string().max(80),
    providerLabel: z.string().max(120),
    steps: z
      .array(
        z
          .object({
            toolId: z.string().max(80),
            arguments: z.record(z.string(), z.unknown()),
          })
          .passthrough(),
      )
      .max(12),
    approvals: z.array(z.unknown()).max(12).optional(),
    auditTrail: z.array(z.unknown()).max(500).optional(),
    notes: z.array(z.string().max(500)).max(20).optional(),
    createdAt: z.string().max(60).optional(),
    updatedAt: z.string().max(60).optional(),
  })
  .passthrough()

const approvalInputSchema = z
  .object({
    stepId: z.string().trim().min(1).max(40),
    approver: z.string().trim().min(2).max(120),
    note: z.string().trim().max(300).optional(),
  })
  .strict()

const bodySchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('plan'),
      request: z.string().trim().min(1).max(8000),
      projectId: z.string().uuid().nullable().optional(),
      provider: z.enum(['auto', 'deterministic', 'nvidia']).optional().default('deterministic'),
    })
    .strict(),
  z
    .object({
      action: z.literal('execute'),
      plan: submittedPlanSchema,
      approvals: z.array(approvalInputSchema).max(12).optional().default([]),
    })
    .strict(),
])

export const GET = apiHandler({ auth: true, rateLimit: { max: 60, windowMs: 60_000 } }, async (_req, ctx) => {
  const rows = await db.query<ProjectRow>(
    `${PROJECT_SELECT} WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT 50`,
    [ctx.userId],
  )
  return NextResponse.json({
    projects: rows.rows.map(toProjectContext),
    tools: listToolDescriptors(),
    providers: providerDescriptors(),
  })
})

export const POST = apiHandler(
  { auth: true, schema: bodySchema, rateLimit: { max: 30, windowMs: 60_000 } },
  async (_req, ctx) => {
    const body = ctx.body as z.infer<typeof bodySchema>
    const actor = actorFromSession(ctx.session, ctx.userId)

    try {
      if (body.action === 'plan') {
        const project = body.projectId ? await loadOwnedProject(ctx.userId, body.projectId) : null
        if (body.projectId && !project) {
          return NextResponse.json(
            { error: 'Project not found or not accessible to this account.', code: 'PROJECT_NOT_FOUND' },
            { status: 404 },
          )
        }

        const nvidia = getNvidiaProvider()
        let preferred: AssistantProvider | null = deterministicProvider
        if (body.provider === 'nvidia') preferred = nvidia
        const nvidiaRequestedButMissing = body.provider === 'nvidia' && !nvidia

        const proposed = await proposePlanWithProvider({
          preferred,
          request: body.request,
          project,
        })

        const fallbackReason = nvidiaRequestedButMissing
          ? 'NVIDIA NIM was requested, but NVIDIA_API_KEY is not configured on this server.'
          : proposed.fallbackReason
        const plan = createAssistantPlan({
          request: body.request,
          project,
          proposal: proposed.proposal,
          providerId: proposed.providerId,
          providerLabel: proposed.providerLabel,
          actor,
          notes: fallbackReason ? [`Provider fallback: ${fallbackReason}`] : [],
        })
        if (nvidiaRequestedButMissing) {
          appendAssistantAudit(
            plan,
            'provider_fallback',
            actor,
            `${fallbackReason} The deterministic planner was used instead.`,
          )
        } else if (proposed.fallbackFrom) {
          appendAssistantAudit(
            plan,
            'provider_fallback',
            actor,
            `${proposed.fallbackFrom} was not used: ${proposed.fallbackReason ?? 'unavailable'}. Deterministic planner was used instead.`,
          )
        }
        await persistAuditEvents(ctx.userId, plan, plan.auditTrail)
        return NextResponse.json({
          plan,
          provider: {
            id: proposed.providerId,
            label: proposed.providerLabel,
            fallbackFrom: proposed.fallbackFrom ?? null,
            fallbackReason: proposed.fallbackReason ?? null,
          },
        })
      }

      const submitted = body.plan as unknown as AssistantPlan
      const projectId = typeof submitted.projectId === 'string' ? submitted.projectId : undefined
      const project = projectId ? await loadOwnedProject(ctx.userId, projectId) : null
      if (projectId && !project) {
        return NextResponse.json(
          { error: 'Project not found or not accessible to this account. The plan did not run.', code: 'PROJECT_NOT_FOUND' },
          { status: 404 },
        )
      }

      let plan = revalidateSubmittedPlan(submitted, project)
      const trailBeforeApprovals = plan.auditTrail.length

      for (const approval of body.approvals) {
        plan = approvePlanStep({
          plan,
          stepId: approval.stepId,
          approver: actor,
          note: approval.note,
          actor,
        })
      }
      const approvalEvents = plan.auditTrail.slice(trailBeforeApprovals)
      if (approvalEvents.length > 0) {
        await persistAuditEvents(ctx.userId, plan, approvalEvents)
      }

      const executed = await executeAssistantPlan(plan, {
        actor,
        userId: ctx.userId,
        project,
        saveReportDraft,
      })
      plan = executed.plan

      const answerProvider: AssistantProvider = deterministicProvider
      try {
        plan.answer = await answerProvider.composeAnswer({ request: plan.request, project, plan })
      } catch (error) {
        plan.answer = await deterministicProvider.composeAnswer({ request: plan.request, project, plan })
        const reason = error instanceof Error ? error.message : 'The provider answer failed.'
        appendAssistantAudit(
          plan,
          'provider_fallback',
          actor,
          `${answerProvider.label} answer failed and the deterministic summary was used: ${reason.slice(0, 300)}`,
        )
      }

      const newEvents = plan.auditTrail.slice(trailBeforeApprovals + approvalEvents.length)
      if (newEvents.length > 0) {
        await persistAuditEvents(ctx.userId, plan, newEvents)
      }

      return NextResponse.json({
        plan,
        executedStepIds: executed.executedStepIds,
        awaitingApprovalStepIds: executed.awaitingApprovalStepIds,
        failedStepIds: executed.failedStepIds,
      })
    } catch (error) {
      if (error instanceof PlanValidationError) {
        return NextResponse.json({ error: error.message, code: 'PLAN_VALIDATION_ERROR' }, { status: 400 })
      }
      throw error
    }
  },
)
