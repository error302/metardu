/**
 * Retry-exhaustion retention for the offline sync manager.
 *
 * A queued operation must never be deleted while unsent: exhausting the retry
 * budget blocks it (kept as evidence, skipped automatically) until the
 * surveyor explicitly retries.
 */
import { getOfflineDB } from '@/lib/offline/db'
import { getSyncManager } from './sync-manager'

jest.mock('@/lib/offline/db', () => ({ getOfflineDB: jest.fn() }))

type Store = Record<string, Map<string, Record<string, unknown>>>

function createFakeDb() {
  const stores: Store = {
    syncQueue: new Map(),
    observations: new Map(),
    stations: new Map(),
    media: new Map(),
  }
  return {
    stores,
    async getAllFromIndex(store: string) { return [...stores[store].values()] },
    async getAll(store: string) { return [...stores[store].values()] },
    async get(store: string, key: string) { return stores[store].get(key) },
    async put(store: string, value: Record<string, unknown>) { stores[store].set(String(value.id), value) },
    async delete(store: string, key: string) { stores[store].delete(key) },
  }
}

const manager = getSyncManager()
const fetchMock = jest.fn()
let fakeDb: ReturnType<typeof createFakeDb>

function seedQueue(attempts: number) {
  fakeDb.stores.observations.set('obs1', { id: 'obs1', synced: false, lastSyncError: null })
  fakeDb.stores.syncQueue.set('q1', {
    id: 'q1', operation: 'create', entity: 'observation', entityId: 'obs1',
    payload: { id: 'obs1' }, createdAt: 1, attempts, lastError: 'previous failure', priority: 0,
  })
}

beforeEach(() => {
  fakeDb = createFakeDb()
  jest.mocked(getOfflineDB).mockResolvedValue(fakeDb as never)
  fetchMock.mockReset()
  global.fetch = fetchMock as never
})

it('retains an exhausted operation as blocked instead of deleting it', async () => {
  fetchMock.mockRejectedValue(new Error('network down'))
  seedQueue(4)

  const result = await manager.forceSyncNow()

  expect(result.failed).toBe(1)
  expect(fakeDb.stores.syncQueue.get('q1')).toMatchObject({ blocked: true, attempts: 5, lastError: 'network down' })
  expect(fakeDb.stores.observations.get('obs1')).toMatchObject({ synced: false, lastSyncError: 'network down' })
})

it('skips blocked operations automatically, then syncs them after an explicit retry', async () => {
  fetchMock.mockRejectedValue(new Error('network down'))
  seedQueue(4)
  await manager.forceSyncNow()

  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, status: 200 })
  const automatic = await manager.forceSyncNow()
  expect(fetchMock).not.toHaveBeenCalled()
  expect(automatic.synced).toBe(0)
  expect(fakeDb.stores.syncQueue.has('q1')).toBe(true)

  expect(await manager.retryBlockedEntries()).toBe(1)
  expect(fakeDb.stores.syncQueue.get('q1')).toMatchObject({ blocked: false, attempts: 0, lastError: null })

  const manual = await manager.forceSyncNow()
  expect(manual.synced).toBe(1)
  expect(fakeDb.stores.syncQueue.size).toBe(0)
  expect(fakeDb.stores.observations.get('obs1')).toMatchObject({ synced: true, lastSyncError: null })
})
