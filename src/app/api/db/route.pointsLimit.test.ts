/** @jest-environment node */
import { NextRequest } from 'next/server'

// ─── Query builder double ────────────────────────────────────────────────────
const mockExecuteResult: { data: unknown; error: unknown } = { data: [{ id: 'point-1' }], error: null }
const mockExecute = jest.fn(() => Promise.resolve(mockExecuteResult))
class MockQueryBuilder {
  constructor(public executor: unknown, public table: string) {}
  select() { return this }
  insert() { return this }
  update() { return this }
  upsert() { return this }
  delete() { return this }
  eq() { return this }
  withConflictGuard() { return this }
  withExecutor(executor: unknown) { this.executor = executor; return this }
  then(resolve?: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
    return mockExecute().then(resolve, reject)
  }
}
jest.mock('@/lib/db/queryBuilder', () => ({ QueryBuilder: MockQueryBuilder }))

// ─── Route dependencies ─────────────────────────────────────────────────────
const mockSession = { user: { id: 'user-1', email: 'crew@example.com' } }
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/apiHandler', () => ({
  apiHandler: (_options: unknown, handler: (request: unknown, ctx: { body: unknown }) => Promise<unknown>) =>
    async (request: NextRequest) => handler(request, { body: await request.json() }),
}))
jest.mock('@/lib/auth/requestContext', () => ({
  setAuthenticatedDatabaseContext: jest.fn(),
  resolveAuthenticatedOrganization: jest.fn(async () => null),
}))
jest.mock('@/lib/security/projectAccess', () => ({
  checkProjectAccess: jest.fn(async () => ({ allowed: true, isOwner: true })),
}))
jest.mock('@/lib/env', () => ({ env: { ADMIN_EMAILS: '' } }))

// State the subscription engine reads through the mocked db.
const mockDbState: { subscriptionRow: Record<string, unknown> | null; pointsCount: string; existingPointIds: string[] } = {
  subscriptionRow: null,
  pointsCount: '0',
  existingPointIds: [],
}
jest.mock('@/lib/db', () => {
  // The subscription engine reads ADMIN_EMAILS at module load.
  process.env.ADMIN_EMAILS = 'boss@example.com'
  return {
    db: {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM user_subscriptions')) return { rows: mockDbState.subscriptionRow ? [mockDbState.subscriptionRow] : [] }
        if (sql.includes('SELECT id FROM survey_points')) return { rows: mockDbState.existingPointIds.map(id => ({ id })) }
        if (sql.includes('FROM survey_points WHERE project_id = $1')) return { rows: [{ count: mockDbState.pointsCount }] }
        return { rows: [] }
      }),
      transaction: jest.fn(),
    },
    setCurrentRlsServiceRole: jest.fn(),
    setCurrentTillClaimCode: jest.fn(),
  }
})

import { POST } from '@/app/api/db/route'

const projectId = '10000000-0000-4000-8000-000000000001'
const subFor = (planId: string) => ({
  plan_id: planId,
  status: 'active',
  trial_ends_at: null,
  current_period_start: '2026-12-01T00:00:00.000Z',
  current_period_end: '2099-01-01T00:00:00.000Z',
  payment_method: null,
  currency: 'KES',
  seat_count: 0,
})

function pointsRequest(rows = 1, operation = 'insert') {
  return new NextRequest('http://localhost/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      table: 'survey_points',
      operation,
      payload: Array.from({ length: rows }, (_, i) => ({ project_id: projectId, point_name: `P${i + 1}` })),
    }),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockSession.user.email = 'crew@example.com'
  mockDbState.subscriptionRow = subFor('free')
  mockDbState.pointsCount = '0'
  mockDbState.existingPointIds = []
})

function upsertRequest(ids: Array<string | undefined>) {
  return new NextRequest('http://localhost/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      table: 'survey_points',
      operation: 'upsert',
      onConflict: 'id',
      payload: ids.map((id, i) => ({ ...(id ? { id } : {}), project_id: projectId, point_name: `U${i + 1}` })),
    }),
  })
}

it('refuses a Free account at the project limit with an upgrade path', async () => {
  mockDbState.pointsCount = '50'

  const response = await POST(pointsRequest())

  expect(response.status).toBe(403)
  const body = await response.json() as { error: { code: string; message: string; upgradeTo: string } }
  expect(body.error.code).toBe('PLAN_POINTS_LIMIT')
  expect(body.error.upgradeTo).toBe('pro')
  expect(body.error.message).toContain('Upgrade')
  expect(mockExecute).not.toHaveBeenCalled()
})

it('allows a Free account below the project limit', async () => {
  mockDbState.pointsCount = '49'

  const response = await POST(pointsRequest())

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
})

it('charges the whole incoming batch against the limit', async () => {
  mockDbState.pointsCount = '48'

  const response = await POST(pointsRequest(3))

  expect(response.status).toBe(403)
  expect(mockExecute).not.toHaveBeenCalled()
})

it('allows a paid account regardless of the project count', async () => {
  mockDbState.subscriptionRow = subFor('pro')
  mockDbState.pointsCount = '9999'

  const response = await POST(pointsRequest())

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
})

it('allows an admin account regardless of the project count', async () => {
  mockSession.user.email = 'boss@example.com'
  mockDbState.pointsCount = '50'

  const response = await POST(pointsRequest())

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
})

it('does not charge updates or deletes of existing points', async () => {
  mockDbState.pointsCount = '50'
  const update = new NextRequest('http://localhost/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      table: 'survey_points',
      operation: 'update',
      payload: { point_name: 'renamed' },
      filters: [{ op: 'eq', column: 'project_id', value: projectId }],
    }),
  })

  const response = await POST(update)

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
})

it('does not charge a pure upsert of an existing point at the limit', async () => {
  mockDbState.pointsCount = '50'
  mockDbState.existingPointIds = ['point-1']

  const response = await POST(upsertRequest(['point-1']))

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
})

it('charges an upsert that creates a genuinely new point', async () => {
  mockDbState.pointsCount = '50'
  mockDbState.existingPointIds = ['point-1']

  const response = await POST(upsertRequest(['point-1', 'point-2']))

  expect(response.status).toBe(403)
  expect(mockExecute).not.toHaveBeenCalled()
})

it('treats an upsert row without an id as new', async () => {
  mockDbState.pointsCount = '50'
  mockDbState.existingPointIds = ['point-1']

  const response = await POST(upsertRequest([undefined]))

  expect(response.status).toBe(403)
  expect(mockExecute).not.toHaveBeenCalled()
})
