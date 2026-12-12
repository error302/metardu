/**
 * The legacy offline sync manager must not delete another account's retained
 * device observation, and must delete nothing without a signed-in owner.
 */
import { getOfflineDB } from '@/lib/offline/db'
import { getSyncManager } from './sync-manager'

jest.mock('@/lib/offline/db', () => ({ getOfflineDB: jest.fn() }))

type Store = Record<string, Map<string, Record<string, unknown>>>

function createFakeDb() {
  const stores: Store = { syncQueue: new Map(), observations: new Map(), stations: new Map(), media: new Map() }
  return {
    stores,
    async getAllFromIndex(store: string) { return [...stores[store].values()] },
    async getAll(store: string) { return [...stores[store].values()] },
    async get(store: string, key: string) { return stores[store].get(key) },
    async put(store: string, value: Record<string, unknown>) { stores[store].set(String(value.id), value) },
    async delete(store: string, key: string) { stores[store].delete(key) },
  }
}

const OWNER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const manager = getSyncManager()
let fakeDb: ReturnType<typeof createFakeDb>

beforeEach(() => {
  jest.useFakeTimers()
  fakeDb = createFakeDb()
  jest.mocked(getOfflineDB).mockResolvedValue(fakeDb as never)
  fakeDb.stores.observations.set('obs1', { id: 'obs1', surveyId: 's1', projectId: 'p1', synced: false })
})

afterEach(() => {
  jest.clearAllTimers()
  jest.useRealTimers()
})

it('refuses to delete without a signed-in owner', async () => {
  await expect(manager.deleteObservation('obs1')).rejects.toThrow(/Sign in/)

  expect(fakeDb.stores.observations.has('obs1')).toBe(true)
  expect(fakeDb.stores.syncQueue.size).toBe(0)
})

it('refuses another account’s observation', async () => {
  fakeDb.stores.observations.set('obs1', { id: 'obs1', surveyId: 's1', projectId: 'p1', ownerId: OTHER, synced: false })

  await expect(manager.deleteObservation('obs1', OWNER)).rejects.toThrow(/another account/)

  expect(fakeDb.stores.observations.has('obs1')).toBe(true)
})

it('deletes the owner’s row and queues the deletion', async () => {
  fakeDb.stores.observations.set('obs1', { id: 'obs1', surveyId: 's1', projectId: 'p1', ownerId: OWNER, synced: false })

  await manager.deleteObservation('obs1', OWNER)

  expect(fakeDb.stores.observations.has('obs1')).toBe(false)
  expect([...fakeDb.stores.syncQueue.values()]).toEqual([
    expect.objectContaining({ operation: 'delete', entity: 'observation', entityId: 'obs1' }),
  ])
})
