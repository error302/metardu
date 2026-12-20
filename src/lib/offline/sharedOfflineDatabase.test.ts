/** @jest-environment node */
import 'fake-indexeddb/auto'
import { deleteDB, openDB } from 'idb'
import { getOfflineDB } from './db'
import { getDB } from './offlineDatabase'
import { openOfflineDatabase } from './sharedOfflineDatabase'

const databaseName = 'metardu-offline'

const originalFlag = process.env.NEXT_PUBLIC_METARDU_OFFLINE_V4
beforeAll(() => { process.env.NEXT_PUBLIC_METARDU_OFFLINE_V4 = '1' })
afterAll(() => {
  if (originalFlag === undefined) delete process.env.NEXT_PUBLIC_METARDU_OFFLINE_V4
  else process.env.NEXT_PUBLIC_METARDU_OFFLINE_V4 = originalFlag
})

beforeEach(async () => { await deleteDB(databaseName) })
afterAll(async () => { await deleteDB(databaseName) })

test.each([
  { version: 1, store: 'mutations' },
  { version: 2, store: 'observations' },
  { version: 3, store: 'sync_queue' },
])('upgrades a version $version installation without replacing its $store records', async ({ version, store }) => {
  const legacy = await openDB(databaseName, version, {
    upgrade(db) {
      db.createObjectStore(store, { keyPath: 'id', autoIncrement: store === 'sync_queue' })
    },
  })
  const original = {
    id: store === 'sync_queue' ? 42 : 'original',
    projectId: 'field-project',
    ownerId: 'original-surveyor',
    raw: '001.5000',
    height: null,
  }
  await legacy.put(store, original)
  legacy.close()

  const [field, sync, upgraded] = await Promise.all([getOfflineDB(), getDB(), openOfflineDatabase()])
  expect(field).toBe(upgraded)
  expect(sync).toBe(upgraded)
  expect(upgraded.version).toBe(4)
  expect(Array.from(upgraded.objectStoreNames)).toEqual([
    'cache', 'conflicts', 'fieldbooks', 'leveling_obs', 'media', 'meta', 'mutations',
    'observations', 'projects', 'stations', 'survey_points', 'syncQueue', 'sync_queue', 'traverse_obs',
  ])
  expect(await upgraded.getAll(store as 'mutations' | 'observations' | 'sync_queue')).toEqual([original])
  expect(Array.from(upgraded.transaction('observations').store.indexNames)).toContain('by-project')
})
