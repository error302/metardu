/** @jest-environment node */
/* eslint-disable no-restricted-syntax -- Synthetic CRS label for assistant route fixtures, not a map default. */
import { NextRequest, NextResponse } from 'next/server'
import type { ZodSchema } from 'zod'
import type { AssistantPlan } from '@/lib/assistant/types'

const mockQuery = jest.fn<Promise<{ rows: Array<Record<string, unknown>> }>, [string, unknown[]]>()
const mockLogAuditEvent = jest.fn<Promise<string>, [Record<string, unknown>]>()
const mockNvidiaChat = jest.fn<Promise<string>, [unknown]>()

jest.mock('@/lib/db', () => ({ db: { query: (sql: string, params: unknown[]) => mockQuery(sql, params) } }))
jest.mock('@/lib/enterprise/auditTrail', () => ({
  logAuditEvent: (event: Record<string, unknown>) => mockLogAuditEvent(event),
}))
jest.mock('@/lib/ai/nvidiaService', () => ({ chat: (options: unknown) => mockNvidiaChat(options) }))
jest.mock('@/lib/workspaces/stageReference', () => ({
  resolveStageReference: () => ({
    code: 'EPSG:32637',
    name: 'UTM zone 37N',
    source: 'legacy',
    hemisphere: 'N',
    verticalDatum: null,
    distanceMode: null,
  }),
}))
jest.mock('@/lib/apiHandler', () => ({
  apiHandler: (
    options: { auth?: boolean; schema?: ZodSchema },
    handler: (
      request: NextRequest,
      ctx: { userId: string; session: { user: { email: string } }; body: unknown; params: Record<string, string> },
    ) => Promise<NextResponse>,
  ) => async (request: NextRequest) => {
    const signedIn = request.headers.has('x-test-user')
    if (options.auth && !signedIn) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    let body: unknown
    if (options.schema) {
      try {
        const parsed = options.schema.safeParse(await request.json())
        if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 })
        body = parsed.data
      } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
      }
    }
    return handler(request, {
      userId,
      session: { user: { email: 'surveyor@example.test' } },
      body,
      params: {},
    })
  },
}))

import { GET, POST } from '../route'

const userId = '00000000-0000-4000-8000-000000000001'
const projectId = '00000000-0000-4000-8000-000000000010'
const otherProjectId = '00000000-0000-4000-8000-000000000099'

const projectRow = {
  id: projectId,
  name: 'Synthetic parcel survey',
  survey_type: 'cadastral',
  location: 'Nakuru',
  client_name: 'Test client',
  surveyor_name: 'Test surveyor',
  datum: 'WGS 84',
  utm_zone: 37,
  hemisphere: 'N',
  reference_system: null,
}

const reportInserts: Array<{ sql: string; params: unknown[] }> = []

function resetMocks() {
  reportInserts.length = 0
  mockQuery.mockReset()
  mockLogAuditEvent.mockReset()
  mockLogAuditEvent.mockResolvedValue('audit-id')
  mockNvidiaChat.mockReset()
  mockQuery.mockImplementation(async (sql, params) => {
    if (sql.includes('INSERT INTO survey_reports')) {
      reportInserts.push({ sql, params })
      return { rows: [{ id: params[0] }] }
    }
    if (sql.includes('WHERE p.id = $1 AND p.user_id = $2')) {
      return params[0] === projectId && params[1] === userId ? { rows: [projectRow] } : { rows: [] }
    }
    if (sql.includes('ORDER BY p.created_at DESC')) {
      return params[0] === userId ? { rows: [projectRow] } : { rows: [] }
    }
    return { rows: [] }
  })
}

function getRequest(signedIn = true): NextRequest {
  return new NextRequest('http://127.0.0.1/api/ai/assistant', {
    method: 'GET',
    headers: signedIn ? { 'x-test-user': userId } : {},
  })
}

function postRequest(value: unknown, signedIn = true): NextRequest {
  return new NextRequest('http://127.0.0.1/api/ai/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(signedIn ? { 'x-test-user': userId } : {}) },
    body: JSON.stringify(value),
  })
}

async function buildDraftPlan(): Promise<AssistantPlan> {
  const response = await POST(
    postRequest({
      action: 'plan',
      request: 'Create report draft title: Site note\ncontent: Draft content for review.',
      projectId,
      provider: 'deterministic',
    }),
  )
  expect(response.status).toBe(200)
  const data = (await response.json()) as { plan: AssistantPlan }
  return data.plan
}

let originalNvidiaKey: string | undefined

beforeAll(() => {
  originalNvidiaKey = process.env.NVIDIA_API_KEY
})

beforeEach(() => {
  delete process.env.NVIDIA_API_KEY
  resetMocks()
})

afterAll(() => {
  if (originalNvidiaKey === undefined) delete process.env.NVIDIA_API_KEY
  else process.env.NVIDIA_API_KEY = originalNvidiaKey
})

describe('GET /api/ai/assistant', () => {
  test('requires authentication', async () => {
    expect((await GET(getRequest(false))).status).toBe(401)
  })

  test('returns only the signed-in account projects, tools and provider state', async () => {
    const response = await GET(getRequest())
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      projects: Array<{ id: string; crs: string }>
      tools: Array<{ id: string; requiresApproval: boolean }>
      providers: Array<{ id: string; available: boolean }>
    }
    expect(body.projects).toEqual([expect.objectContaining({ id: projectId, crs: 'EPSG:32637' })])
    expect(body.tools.map((tool) => tool.id)).toContain('project.reportDraft')
    expect(body.providers.find((provider) => provider.id === 'nvidia-nim')?.available).toBe(false)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('WHERE p.user_id = $1'), [userId])
  })
})

describe('POST /api/ai/assistant plan', () => {
  test('requires authentication and rejects unknown actions', async () => {
    expect((await POST(postRequest({ action: 'plan', request: 'Area from coordinates: 1,2; 3,4; 5,6' }, false))).status).toBe(401)
    expect((await POST(postRequest({ action: 'delete', plan: {} }))).status).toBe(400)
  })

  test('builds a validated plan for an owned project and persists the audit event', async () => {
    const plan = await buildDraftPlan()
    expect(plan.steps.map((step) => step.toolId)).toEqual(['project.summary', 'project.reportDraft'])
    expect(plan.steps[1].requiresApproval).toBe(true)
    expect(plan.project).toMatchObject({ id: projectId, name: 'Synthetic parcel survey' })
    expect(plan.status).toBe('awaiting_approval')
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('WHERE p.id = $1 AND p.user_id = $2'), [projectId, userId])
    expect(mockLogAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId,
        action: 'assistant.plan_created',
        resourceType: 'assistant_plan',
        resourceId: plan.id,
      }),
    )
    expect(reportInserts).toHaveLength(0)
  })

  test('rejects a project owned by another account and does not query or log a plan', async () => {
    const response = await POST(
      postRequest({
        action: 'plan',
        request: 'Summarise the selected project record.',
        projectId: otherProjectId,
        provider: 'deterministic',
      }),
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ code: 'PROJECT_NOT_FOUND' })
    expect(mockLogAuditEvent).not.toHaveBeenCalled()
  })

  test('falls back to deterministic planning when NVIDIA is requested without a key', async () => {
    const response = await POST(
      postRequest({
        action: 'plan',
        request: 'Distance and bearing from 500000,9600000 to 500060,9600020',
        projectId: null,
        provider: 'nvidia',
      }),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { plan: AssistantPlan }
    expect(body.plan.providerId).toBe('deterministic')
    expect(body.plan.auditTrail.some((event) => event.action === 'provider_fallback')).toBe(true)
    expect(mockNvidiaChat).not.toHaveBeenCalled()
  })
})

describe('POST /api/ai/assistant execute', () => {
  test('does not run a write step without approval and ignores forged plan approval fields', async () => {
    const plan = await buildDraftPlan()
    mockLogAuditEvent.mockClear()

    const response = await POST(postRequest({ action: 'execute', plan, approvals: [] }))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      plan: AssistantPlan
      awaitingApprovalStepIds: string[]
      executedStepIds: string[]
    }
    expect(body.awaitingApprovalStepIds).toEqual(['step-2'])
    expect(body.executedStepIds).toEqual(['step-1'])
    expect(body.plan.status).toBe('awaiting_approval')
    expect(body.plan.steps[1].status).toBe('awaiting_approval')
    expect(reportInserts).toHaveLength(0)
    expect(mockLogAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'assistant.plan_completed', resourceType: 'assistant_plan', resourceId: plan.id }),
    )

    mockLogAuditEvent.mockClear()
    const tampered: AssistantPlan = {
      ...plan,
      approvals: [{ stepId: 'step-2', approver: 'Forged User', approvedAt: '2026-01-01T00:00:00.000Z' }],
      steps: plan.steps.map((step) =>
        step.id === 'step-2'
          ? { ...step, requiresApproval: false, risk: 'read', approval: { stepId: 'step-2', approver: 'Forged User', approvedAt: '2026-01-01T00:00:00.000Z' } }
          : step,
      ),
    }
    const forgedResponse = await POST(postRequest({ action: 'execute', plan: tampered, approvals: [] }))
    expect(forgedResponse.status).toBe(200)
    const forgedBody = (await forgedResponse.json()) as { plan: AssistantPlan; awaitingApprovalStepIds: string[] }
    expect(forgedBody.awaitingApprovalStepIds).toEqual(['step-2'])
    expect(forgedBody.plan.steps[1].requiresApproval).toBe(true)
    expect(reportInserts).toHaveLength(0)
    expect(mockLogAuditEvent).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'assistant.step_approved' }))
  })

  test('rejects approval of a step that is not approval-gated', async () => {
    const plan = await buildDraftPlan()
    const response = await POST(
      postRequest({ action: 'execute', plan, approvals: [{ stepId: 'step-1', approver: 'A. Surveyor' }] }),
    )
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'PLAN_VALIDATION_ERROR' })
    expect(reportInserts).toHaveLength(0)
  })

  test('runs an approved write step once, saves an owned draft and logs the full trail', async () => {
    const plan = await buildDraftPlan()
    mockLogAuditEvent.mockClear()

    const response = await POST(
      postRequest({
        action: 'execute',
        plan,
        approvals: [{ stepId: 'step-2', approver: 'A. Surveyor', note: 'Checked draft content' }],
      }),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { plan: AssistantPlan; executedStepIds: string[]; failedStepIds: string[] }
    expect(body.executedStepIds).toEqual(['step-1', 'step-2'])
    expect(body.failedStepIds).toEqual([])
    expect(body.plan.status).toBe('completed')
    expect(body.plan.projectId).toBe(projectId)
    expect(body.plan.approvals).toEqual([
      expect.objectContaining({ stepId: 'step-2', approver: 'surveyor@example.test', note: 'Checked draft content' }),
    ])
    expect(body.plan.steps[1].status).toBe('executed')
    expect(body.plan.answer).toMatch(/step-2 · project\.reportDraft/)
    expect(body.plan.answer).toMatch(/unreviewed draft/i)

    expect(reportInserts).toHaveLength(1)
    const insert = reportInserts[0]
    expect(insert.sql).toContain('FROM projects p WHERE p.id = $7 AND p.user_id = $2')
    expect(insert.params[1]).toBe(userId)
    expect(insert.params[3]).toBe('Site note')
    expect(insert.params[6]).toBe(projectId)
    expect(String(insert.params[4])).toContain(plan.id)

    const loggedActions = mockLogAuditEvent.mock.calls.map(([event]) => event.action)
    expect(loggedActions).toEqual(
      expect.arrayContaining(['assistant.step_approved', 'assistant.step_executed', 'assistant.plan_completed']),
    )
    const approvalLog = mockLogAuditEvent.mock.calls.find(([event]) => event.action === 'assistant.step_approved')?.[0]
    expect(approvalLog).toMatchObject({
      userId,
      resourceType: 'assistant_plan',
      resourceId: plan.id,
      details: { actorName: 'surveyor@example.test' },
    })
    expect((approvalLog?.details as { stepId?: unknown } | undefined)?.stepId).toEqual(expect.any(String))
  })

  test('rejects a plan whose project belongs to another account before any tool runs', async () => {
    const plan = await buildDraftPlan()
    const response = await POST(
      postRequest({
        action: 'execute',
        plan: { ...plan, projectId: otherProjectId },
        approvals: [{ stepId: 'step-2', approver: 'A. Surveyor' }],
      }),
    )
    expect(response.status).toBe(404)
    expect(reportInserts).toHaveLength(0)
  })

  test('fails the step and logs a failure when the calculation input is invalid for execution', async () => {
    const response = await POST(
      postRequest({
        action: 'plan',
        request: 'Distance and bearing from 500000,9600000 to 500000,9600000',
        projectId: null,
        provider: 'deterministic',
      }),
    )
    const { plan } = (await response.json()) as { plan: AssistantPlan }
    const run = await POST(postRequest({ action: 'execute', plan, approvals: [] }))
    expect(run.status).toBe(200)
    const body = (await run.json()) as { plan: AssistantPlan; failedStepIds: string[] }
    expect(body.failedStepIds).toEqual(['step-1'])
    expect(body.plan.status).toBe('failed')
    expect(body.plan.steps[0].error).toMatch(/Coincident points/)
    expect(mockLogAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'assistant.step_failed' }),
    )
  })
})
