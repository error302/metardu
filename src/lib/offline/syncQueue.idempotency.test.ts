import { createClient } from '@/lib/api-client/client'
import { syncPendingOperations, type SyncOperation } from './syncQueue'

const mockGetAll = jest.fn<Promise<SyncOperation[]>, [string]>()
const mockDelete = jest.fn<Promise<void>, [string, number]>(async () => {})
const mockPut = jest.fn<Promise<void>, [string, SyncOperation]>(async () => {})
jest.mock('idb', () => ({ openDB: jest.fn(async () => ({
  getAll: (table: string) => mockGetAll(table),
  delete: (table: string, id: number) => mockDelete(table, id),
  put: (table: string, op: SyncOperation) => mockPut(table, op),
})) }))

const originalFetch = global.fetch
const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const op: SyncOperation = {
  id: 4, type: 'UPSERT', table: 'observations', projectId: 'parcel-1', retries: 0,
  priority: 'normal', requestId: 'entry-stable-1',
  timestamp: '2026-11-17T06:00:00Z',
  data: { id: 'obs-1', project_id: 'parcel-1', updated_at: '2026-11-17T06:00:00Z', residual_m: 0.011 },
}

beforeEach(() => {
  jest.clearAllMocks()
  mockGetAll.mockResolvedValue([{ ...op, data: { ...op.data } }])
  global.fetch = fetchMock
  fetchMock.mockImplementation(async (_url, init) => {
    const request = JSON.parse(String(init?.body)) as { operation: string }
    return {
      ok: true,
      json: async () => request.operation === 'select'
        ? { data: { id: 'obs-1', updated_at: '2026-11-17T06:00:00Z' }, error: null }
        : { data: { id: 'obs-1' }, error: null },
    } as Response
  })
})
afterAll(() => { global.fetch = originalFetch })

it('sends the queue operation identity on the write so a replay is deduplicated', async () => {
  await syncPendingOperations(createClient())

  const writes = fetchMock.mock.calls
    .filter(([url]) => url === '/api/db')
    .map(([, init]) => init)
    .filter((init) => (JSON.parse(String(init?.body)) as { operation: string }).operation !== 'select')

  expect(writes).toHaveLength(1)
  expect((writes[0]?.headers as Record<string, string>)['X-Sync-Entry-Id']).toBe('entry-stable-1')
})
