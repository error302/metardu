/** @jest-environment node */
import 'fake-indexeddb/auto'
import { randomUUID } from 'node:crypto'
import { observationDeliveryHash } from '@/lib/field/observationReceipt'
import { mobileObservationCapture } from '../observationCapture'
import type { FieldObservation, SyncQueueItem } from '../offlineStorage'

const owner = '11111111-1111-4111-8111-111111111111'
const project = '22222222-2222-4222-8222-222222222222'
const fixtureCrs = 'EPSG:21037'
jest.mock('@/lib/api-client/client', () => ({ createClient: () => ({
  auth: { getSession: async () => ({ data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } }, error: null }) },
}) }))

test('1,000 offline observations survive reopening and a replayed interrupted delivery', async () => {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const originalFetch = global.fetch
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } })
  try {
    const { offlineStorage, SYNC_RECOVERY_LEASE_MS } = await import('../offlineStorage')
    const { syncService } = await import('../syncService')
    const originals = Array.from({ length: 1000 }, (_, i): FieldObservation & { id: string; timestamp: number } => ({
      id: `survey-${i}`, ownerId: owner, projectId: project, pointName: `P${i}`,
      observationType: 'gps', surveyType: 'gnss', easting: 250000 + i / 1000, northing: 9800000 + i,
      elevation: i / 10, accuracy: 0.025, accuracySource: 'receiver', solutionType: 'fixed', satellites: 16,
      horizontalCrs: fixtureCrs, instrumentHeight: 1.8, timestamp: 1790000000000 + i,
      rawForm: { rawEasting: String(250000 + i / 1000), code: 'CP' },
    }))
    for (const original of originals) await offlineStorage.saveFieldObservation(original)
    expect(await syncService.syncPending()).toEqual({ synced: 0, failed: 0 })
    const queue = await offlineStorage.getAll<SyncQueueItem>('sync_queue')
    expect(queue).toHaveLength(1000)

    // Simulate a tab dying after the backend committed the first observation,
    // but before the response was committed to the local device queue.
    const first = queue[0]
    if (!first.id) throw new Error('Missing durable queue identity')
    const oldClock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - SYNC_RECOVERY_LEASE_MS - 1000)
    try { expect(await offlineStorage.claimSyncItem(first.id, owner)).toBe(true) }
    finally { oldClock.mockRestore() }
    const firstCapture = mobileObservationCapture(first.data as FieldObservation & { id: string; timestamp: number })
    const remote = new Map<string, { inputHash: string; observationId: string; batchId: string }>()
    remote.set(firstCapture.id, { inputHash: await observationDeliveryHash(firstCapture), observationId: randomUUID(), batchId: randomUUID() })

    // A new set of modules opens the same simulated IndexedDB storage.
    jest.resetModules()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
    const reopened = (await import('../offlineStorage')).offlineStorage
    const resumed = (await import('../syncService')).syncService
    expect(await reopened.getFieldObservations(project, owner)).toHaveLength(1000)
    let replayed = 0
    global.fetch = jest.fn(async (_url, options) => {
      const capture = JSON.parse(String(options?.body)) as Record<string, unknown> & { id: string }
      const inputHash = await observationDeliveryHash(capture)
      const prior = remote.get(capture.id)
      if (prior) {
        expect(prior.inputHash).toBe(inputHash)
        replayed++
      } else remote.set(capture.id, { inputHash, observationId: randomUUID(), batchId: randomUUID() })
      return new Response(JSON.stringify({ ok: true, id: capture.id, ...remote.get(capture.id), fieldVerified: false, replayed: Boolean(prior) }))
    })
    let delivered = 0
    for (let i = 0; i < 55 && delivered < originals.length; i++) {
      const pass = await resumed.syncPending()
      expect(pass.failed).toBe(0)
      delivered += pass.synced
    }
    expect(delivered).toBe(1000)
    expect(replayed).toBe(1)
    expect(remote.size).toBe(1000)
    expect(await resumed.forceSync()).toEqual({ synced: 0, failed: 0 })
    expect(await reopened.getAll('sync_queue')).toEqual([])
    const saved = await reopened.getFieldObservations(project, owner)
    const byId = new Map(saved.map(row => [row.id, row]))
    for (const original of originals) {
      expect(byId.get(original.id)).toMatchObject({ ...original, synced: true })
    }
  } finally {
    global.fetch = originalFetch
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
    else Reflect.deleteProperty(globalThis, 'navigator')
  }
}, 30000)
