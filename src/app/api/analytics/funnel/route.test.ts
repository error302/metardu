/** @jest-environment node */
import { NextRequest } from 'next/server'
import type { WorkflowFunnelResponse } from '@/lib/analytics/workflowFunnel'
const mockQuery = jest.fn<Promise<{ rows: Array<{ action: string; count: number }> }>, [sql: string, args: unknown[]]>()
jest.mock('@/lib/db', () => ({ db: { query: (...args: Parameters<typeof mockQuery>) => mockQuery(...args) } }))
const mockApiHandler = jest.fn((_options: unknown, handler: (req: NextRequest, ctx: { userId: string }) => Promise<Response>) => async (req: NextRequest) => handler(req, { userId: 'current-user' }))
jest.mock('@/lib/apiHandler', () => ({ apiHandler: mockApiHandler }))
import { GET } from './route'

// The invalid-period cases assert raw call counts, so per-test state must be
// cleared; the apiHandler call record survives because it happens once at
// module import time and is never cleared.
beforeEach(() => mockQuery.mockClear())

const request = (days = '30') => new NextRequest(`http://localhost/api/analytics/funnel?days=${days}`)

test('returns ordered zero-filled counts for the current user and period', async () => {
  mockQuery.mockResolvedValue({ rows: [{ action: 'project_created', count: 3 }] })
  const response = await GET(request('7'))
  expect(response.status).toBe(200)
  const body = (await response.json()) as WorkflowFunnelResponse
  expect(body.days).toBe(7)
  expect(body.steps).toHaveLength(6)
  expect(body.steps[0]).toEqual({ event: 'project_created', label: 'Projects created', count: 3 })
  expect(body.steps[1].count).toBe(0)
  expect(mockQuery.mock.calls[0][1]).toEqual(['current-user', [
    'project_created', 'point_import_completed', 'computation_completed',
    'export_succeeded', 'client_package_prepared', 'client_package_email_sent',
  ], 7])
  expect(mockQuery.mock.calls[0][0]).toContain('user_id = $1')
  expect(mockApiHandler).toHaveBeenCalledWith(expect.objectContaining({ auth: true }), expect.any(Function))
})

test.each(['0', 'NaN', '31', '-7'])('rejects invalid days=%s without querying', async days => {
  expect((await GET(request(days))).status).toBe(400)
  expect(mockQuery).not.toHaveBeenCalled()
})
