/** @jest-environment node */
import { NextRequest } from 'next/server'
import { syncPayloadHash } from '@/lib/sync/idempotency'

// ─── Query builder double ────────────────────────────────────────────────────
const mockExecuteResult: { data: unknown; error: unknown } = { data: [{ id: 'row-1' }], error: null }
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
// This suite exercises queued-write idempotency, not plan metering; the
// points allowance has its own focused route suite.
jest.mock('@/lib/subscription/subscriptionEngine', () => ({
  checkPointsLimit: jest.fn(async () => ({ allowed: true })),
}))

// ─── Route dependencies ─────────────────────────────────────────────────────
jest.mock('next-auth', () => ({
  getServerSession: jest.fn(async () => ({ user: { id: 'user-1', email: 'user@example.com' } })),
}))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/apiHandler', () => ({
  apiHandler: (_options: unknown, handler: (request: unknown, ctx: { body: unknown }) => Promise<unknown>) =>
    async (request: NextRequest) => handler(request, { body: await request.json() }),
}))
jest.mock('@/lib/auth/requestContext', () => ({
  setAuthenticatedDatabaseContext: jest.fn(),
  resolveAuthenticatedOrganization: jest.fn(async () => null),
}))
jest.mock('@/lib/env', () => ({ env: { ADMIN_EMAILS: '' } }))

const mockReceiptQuery = jest.fn<Promise<{ rows: unknown[] }>, [string, unknown[]?]>()
const mockTransactionClient = { query: mockReceiptQuery }
jest.mock('@/lib/db', () => ({
  db: {
    query: jest.fn(),
    transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(mockTransactionClient),
  },
  setCurrentRlsServiceRole: jest.fn(),
  setCurrentTillClaimCode: jest.fn(),
}))

import { POST } from '@/app/api/db/route'

const entryId = 'entry-12345'
const body = {
  table: 'traverse_observations',
  operation: 'upsert',
  payload: { id: 'row-1', project_id: '10000000-0000-4000-8000-000000000001' },
  onConflict: 'id',
}
const payloadHash = syncPayloadHash({
  table: body.table,
  operation: body.operation,
  payload: body.payload,
  filters: [],
  orFilters: [],
  order: [],
  limit: null,
  offset: null,
  single: false,
  maybeSingle: false,
  onConflict: body.onConflict,
})

function request() {
  return new NextRequest('http://localhost/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Entry-Id': entryId },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockReceiptQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('to_regclass')) return { rows: [{ name: 'sync_receipts' }] }
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
    if (sql.startsWith('SELECT payload_hash')) return { rows: [] }
    if (sql.startsWith('INSERT INTO public.sync_receipts')) return { rows: [] }
    throw new Error(`unexpected query: ${sql}`)
  })
})

it('executes the queued write once and records its receipt', async () => {
  const response = await POST(request())

  expect(response.status).toBe(200)
  expect(mockExecute).toHaveBeenCalledTimes(1)
  const insert = mockReceiptQuery.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO public.sync_receipts'))
  expect(insert?.[1]?.[2]).toBe(payloadHash)
})

it('replays the committed result without writing again', async () => {
  const committed = { data: [{ id: 'row-1', replay: true }], error: null }
  mockReceiptQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('to_regclass')) return { rows: [{ name: 'sync_receipts' }] }
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
    if (sql.startsWith('SELECT payload_hash')) return { rows: [{ payload_hash: payloadHash, response: committed }] }
    throw new Error(`unexpected query: ${sql}`)
  })

  const response = await POST(request())

  expect(response.status).toBe(200)
  expect(response.headers.get('X-Sync-Replay')).toBe('true')
  expect(await response.json()).toEqual(committed)
  expect(mockExecute).not.toHaveBeenCalled()
})

it('refuses a changed payload under the same entry identity', async () => {
  mockReceiptQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('to_regclass')) return { rows: [{ name: 'sync_receipts' }] }
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
    if (sql.startsWith('SELECT payload_hash')) return { rows: [{ payload_hash: 'b'.repeat(64), response: { data: [], error: null } }] }
    throw new Error(`unexpected query: ${sql}`)
  })

  const response = await POST(request())

  expect(response.status).toBe(409)
  expect((await response.json() as { error: { code: string } }).error.code).toBe('SYNC_ENTRY_CONFLICT')
  expect(mockExecute).not.toHaveBeenCalled()
})
