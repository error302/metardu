/**
 * queueOperation idempotency stamping (SW-008).
 *
 * Every queued operation carries a stable requestId so a replay after power
 * loss reuses the same identity instead of minting a second edit, and an
 * explicit baseRevision of null when the caller knows no server revision.
 */
import { queueOperation, type SyncOperation } from './syncQueue'

const mockAdd = jest.fn<Promise<void>, [string, SyncOperation]>(async () => {})
jest.mock('idb', () => ({ openDB: jest.fn(async () => ({
  add: (table: string, op: SyncOperation) => mockAdd(table, op),
})) }))

const baseOp: Omit<SyncOperation, 'id' | 'retries'> = {
  type: 'UPDATE',
  table: 'observations',
  data: { id: 'obs-1' },
  timestamp: '2026-11-17T06:00:00Z',
  projectId: 'parcel-1',
  priority: 'normal',
}

beforeEach(() => {
  jest.clearAllMocks()
})

it('stamps a requestId and an explicit null baseRevision when the caller supplies neither', async () => {
  await queueOperation({ ...baseOp })

  expect(mockAdd).toHaveBeenCalledTimes(1)
  const stored = mockAdd.mock.calls[0][1]
  expect(typeof stored.requestId).toBe('string')
  expect(stored.requestId?.length).toBeGreaterThan(0)
  expect(stored.baseRevision).toBeNull()
  expect(stored.retries).toBe(0)
})

it('preserves a caller-supplied requestId and baseRevision', async () => {
  await queueOperation({
    ...baseOp,
    requestId: 'edit-request-42',
    baseRevision: '2026-11-17T05:00:00Z',
  })

  const stored = mockAdd.mock.calls[0][1]
  expect(stored.requestId).toBe('edit-request-42')
  expect(stored.baseRevision).toBe('2026-11-17T05:00:00Z')
})

it('mints requestIds from the CSPRNG rather than Math.random when crypto exists', async () => {
  const randomSpy = jest.spyOn(Math, 'random')
  try {
    await queueOperation({ ...baseOp })

    expect(mockAdd.mock.calls[0][1].requestId).toBeTruthy()
    expect(randomSpy).not.toHaveBeenCalled()
  } finally {
    randomSpy.mockRestore()
  }
})

it('mints distinct requestIds for distinct operations', async () => {
  await queueOperation({ ...baseOp })
  await queueOperation({ ...baseOp })

  const first = mockAdd.mock.calls[0][1].requestId
  const second = mockAdd.mock.calls[1][1].requestId
  expect(first).toBeTruthy()
  expect(second).toBeTruthy()
  expect(first).not.toBe(second)
})
