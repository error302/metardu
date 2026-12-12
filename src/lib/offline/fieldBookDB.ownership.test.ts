/**
 * Field-book durability and account isolation regressions.
 *
 * On a shared field device the same browser profile can hold several
 * surveyors' raw observations. Reads must never cross accounts, and an
 * acknowledged capture must have survived a strict IndexedDB transaction.
 */
import {
  deleteObservation,
  getObservations,
  getSyncStatus,
  legacyObservationSourceHash,
  listUnattributedObservations,
  markLegacyObservationReviewed,
  saveObservation,
  supersedeObservation,
  syncLegacyObservation,
  type OfflineObservation,
} from './fieldBookDB'
import { observationDeliveryHash } from '@/lib/field/observationReceipt'

const mockPutInTx = jest.fn<Promise<void>, [OfflineObservation]>()
const mockTxGet = jest.fn<Promise<unknown>, [string]>()
const mockTxDelete = jest.fn<Promise<void>, [string]>()
const mockAbort = jest.fn()
const mockDone = jest.fn<Promise<void>, []>()
const mockTransaction = jest.fn<unknown, unknown[]>()
const mockPut = jest.fn<Promise<void>, [string, OfflineObservation]>()
const mockGet = jest.fn<Promise<unknown>, [string, string]>()
const mockDelete = jest.fn<Promise<void>, [string, string]>()
const mockGetAllFromIndex = jest.fn<Promise<unknown[]>, [string, string, unknown]>()
const mockGetAll = jest.fn<Promise<unknown[]>, [string]>()

jest.mock('idb', () => ({
  openDB: jest.fn(async () => ({
    transaction: (...args: unknown[]) => mockTransaction(...args),
    put: (...args: [string, OfflineObservation]) => mockPut(...args),
    get: (...args: [string, string]) => mockGet(...args),
    delete: (...args: [string, string]) => mockDelete(...args),
    getAllFromIndex: (...args: [string, string, unknown]) => mockGetAllFromIndex(...args),
    getAll: (...args: [string]) => mockGetAll(...args),
  })),
}))

const OWNER_A = '11111111-1111-4111-8111-111111111111'
const OWNER_B = '22222222-2222-4222-8222-222222222222'

function observation(id: string, ownerId?: string): OfflineObservation {
  return {
    id,
    projectId: 'project-1',
    ...(ownerId ? { ownerId } : {}),
    surveyType: 'traverse',
    station: 'STN-01',
    createdAt: '2026-12-12T08:00:00.000Z',
    syncedAt: null,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockPutInTx.mockResolvedValue(undefined)
  mockTxGet.mockResolvedValue(undefined)
  mockTxDelete.mockResolvedValue(undefined)
  mockDone.mockResolvedValue(undefined)
  mockTransaction.mockImplementation(() => ({
    store: { put: mockPutInTx, get: mockTxGet, delete: mockTxDelete },
    abort: mockAbort,
    get done() { return mockDone() },
  }))
  mockPut.mockResolvedValue(undefined)
  mockGet.mockResolvedValue(undefined)
  mockDelete.mockResolvedValue(undefined)
  mockGetAllFromIndex.mockResolvedValue([])
  mockGetAll.mockResolvedValue([])
})

describe('account-scoped reads', () => {
  it('returns only the signed-in owner rows and excludes legacy unattributed rows', async () => {
    mockGetAllFromIndex.mockResolvedValueOnce([
      observation('a-1', OWNER_A),
      observation('b-1', OWNER_B),
      observation('legacy'),
      observation('a-2', OWNER_A),
    ])

    const rows = await getObservations('project-1', OWNER_A)

    expect(rows.map(row => row.id)).toEqual(['a-1', 'a-2'])
    expect(mockGetAllFromIndex).toHaveBeenCalledWith('observations', 'byProject', 'project-1')
  })

  it('fails closed when no owner is supplied', async () => {
    await expect(getObservations('project-1', '')).resolves.toEqual([])
    expect(mockGetAllFromIndex).not.toHaveBeenCalled()
  })

  it('scopes sync status counts to the owner as well', async () => {
    mockGetAll.mockResolvedValueOnce([observation('a-1', OWNER_A), observation('b-1', OWNER_B)])

    await expect(getSyncStatus('project-1', OWNER_A)).resolves.toEqual({ total: 1, unsynced: 1, synced: 0 })
  })
})

describe('strict durability', () => {
  it('asks for a strict transaction and does not resolve before it commits', async () => {
    let committed = false
    mockDone.mockImplementationOnce(async () => { committed = true })

    await saveObservation(observation('a-1', OWNER_A))

    expect(mockTransaction).toHaveBeenCalledWith('observations', 'readwrite', { durability: 'strict' })
    expect(mockPutInTx).toHaveBeenCalledTimes(1)
    expect(committed).toBe(true)
  })

  it('propagates a quota failure instead of claiming the observation was saved', async () => {
    mockDone.mockRejectedValueOnce(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))

    await expect(saveObservation(observation('a-1', OWNER_A))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(mockPut).not.toHaveBeenCalled()
  })

  it('falls back to default durability only when the engine rejects the options bag', async () => {
    mockTransaction.mockImplementationOnce(() => { throw new TypeError('third argument is not supported') })

    await expect(saveObservation(observation('a-1', OWNER_A))).resolves.toBeUndefined()

    expect(mockPut).toHaveBeenCalledWith('observations', expect.objectContaining({ id: 'a-1' }))
  })

  it('supersedes through a strict transaction without erasing the raw row', async () => {
    mockTxGet.mockResolvedValueOnce(observation('a-1', OWNER_A))

    await supersedeObservation('a-1', { by: 'surveyor-1', reason: 'Repeat reading accepted', at: '2026-12-12T10:00:00.000Z' })

    expect(mockTransaction).toHaveBeenCalledWith('observations', 'readwrite', { durability: 'strict' })
    expect(mockPutInTx).toHaveBeenCalledWith(expect.objectContaining({
      id: 'a-1', ownerId: OWNER_A, supersededBy: 'surveyor-1', supersessionReason: 'Repeat reading accepted',
    }))
  })
})

describe('owner-checked deletion', () => {
  it('refuses without an owner and deletes nothing', async () => {
    await expect(deleteObservation('a-1')).rejects.toThrow(/Sign in/)

    expect(mockTransaction).not.toHaveBeenCalled()
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it('refuses another account’s observation', async () => {
    mockGet.mockResolvedValueOnce(observation('a-1', OWNER_B))

    await expect(deleteObservation('a-1', OWNER_A)).rejects.toThrow(/another account/)

    expect(mockTxDelete).not.toHaveBeenCalled()
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it('refuses delivered evidence in favour of supersession', async () => {
    const row = observation('a-1', OWNER_A)
    const inputHash = await observationDeliveryHash(row as unknown as Record<string, unknown>)
    mockGet.mockResolvedValueOnce({
      ...row,
      syncedAt: '2026-12-12T09:00:00.000Z',
      deliveryReceipt: { ok: true, id: row.id, observationId: OWNER_A, batchId: OWNER_B, inputHash, fieldVerified: false, replayed: false },
    })

    await expect(deleteObservation('a-1', OWNER_A)).rejects.toThrow(/superseded, not deleted/)

    expect(mockTxDelete).not.toHaveBeenCalled()
  })

  it('deletes an unsent own observation inside a strict transaction', async () => {
    mockGet.mockResolvedValueOnce(observation('a-1', OWNER_A))
    mockTxGet.mockResolvedValueOnce(observation('a-1', OWNER_A))

    await deleteObservation('a-1', OWNER_A)

    expect(mockTransaction).toHaveBeenCalledWith('observations', 'readwrite', { durability: 'strict' })
    expect(mockTxDelete).toHaveBeenCalledWith('a-1')
  })
})

describe('legacy ownerless observation review', () => {
  const originalFetch = global.fetch
  afterAll(() => { global.fetch = originalFetch })

  it('lists ownerless rows instead of hiding them from every account', async () => {
    mockGetAll.mockResolvedValueOnce([observation('a-1', OWNER_A), observation('legacy')])

    expect((await listUnattributedObservations()).map(row => row.id)).toEqual(['legacy'])
  })

  it('records a review of the exact source without inventing an owner', async () => {
    const legacy = observation('legacy')
    mockGet.mockResolvedValueOnce(legacy)
    const sourceHash = await legacyObservationSourceHash(legacy)

    const reviewed = await markLegacyObservationReviewed('legacy', {
      reviewedBy: OWNER_A, expectedSourceHash: sourceHash, at: '2026-12-12T10:00:00.000Z',
    })

    expect(reviewed.ownerId).toBeUndefined()
    expect(reviewed.legacyReview).toEqual({
      version: 'unknown-author-v1', reviewedBy: OWNER_A, reviewedAt: '2026-12-12T10:00:00.000Z', sourceHash,
    })
    const saved = mockPutInTx.mock.calls[0][0]
    expect(saved.id).toBe('legacy')
    expect(saved.legacyReview).toMatchObject({ version: 'unknown-author-v1', sourceHash })
  })

  it('refuses a review whose retained source changed', async () => {
    mockGet.mockResolvedValueOnce(observation('legacy'))

    await expect(markLegacyObservationReviewed('legacy', {
      reviewedBy: OWNER_A, expectedSourceHash: 'f'.repeat(64),
    })).rejects.toThrow(/changed since review/)

    expect(mockPutInTx).not.toHaveBeenCalled()
  })

  it('delivers a reviewed legacy row through recovery and keeps the source', async () => {
    const legacy = observation('legacy', undefined)
    const sourceHash = await legacyObservationSourceHash(legacy)
    mockGet.mockResolvedValueOnce({
      ...legacy,
      legacyReview: { version: 'unknown-author-v1', reviewedBy: OWNER_A, reviewedAt: '2026-12-12T10:00:00.000Z', sourceHash },
    })
    global.fetch = jest.fn(async () => new Response(JSON.stringify({
      ok: true, id: 'legacy', observationId: OWNER_A, batchId: OWNER_B, inputHash: sourceHash, fieldVerified: false, replayed: false,
    }), { status: 201 }))

    await expect(syncLegacyObservation('legacy', { reviewedBy: OWNER_A, expectedSourceHash: sourceHash }))
      .resolves.toMatchObject({ synced: 1, acknowledgedIds: ['legacy'] })

    const [url, init] = jest.mocked(global.fetch).mock.calls[0]
    expect(url).toBe('/api/fieldbook/recovery')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>)['X-Metardu-Expected-User']).toBe(OWNER_A)
    const saved = mockPutInTx.mock.calls[0][0]
    expect(saved.id).toBe('legacy')
    expect(saved.syncedAt).toEqual(expect.any(String))
    expect(saved.ownerId).toBeUndefined()
  })
})
