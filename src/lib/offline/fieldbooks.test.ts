/**
 * getOfflineFieldbooks account scoping (SW-008).
 *
 * Offline books are device-local records written by whichever account used
 * the device; the read must be scoped to the confirmed owner so a shared
 * device never hands one surveyor's books to the next account.
 */
import { getOfflineFieldbooks } from './fieldbooks'

const mockGetAll = jest.fn<Promise<Record<string, unknown>[]>, [string]>()
jest.mock('idb', () => ({ openDB: jest.fn(async () => ({
  getAll: (table: string) => mockGetAll(table),
})) }))

beforeEach(() => {
  jest.clearAllMocks()
  mockGetAll.mockResolvedValue([
    { id: 'mine', user_id: 'owner-a', project_id: 'road', type: 'traverse', updated_at: '2026-11-17T06:00:00Z' },
    { id: 'theirs', user_id: 'owner-b', project_id: 'road', type: 'traverse', updated_at: '2026-11-17T07:00:00Z' },
    { id: 'other-project', user_id: 'owner-a', project_id: 'canal', type: 'traverse', updated_at: '2026-11-17T08:00:00Z' },
    { id: 'other-type', user_id: 'owner-a', project_id: 'road', type: 'leveling', updated_at: '2026-11-17T09:00:00Z' },
    { id: 'ownerless', project_id: 'road', type: 'traverse', updated_at: '2026-11-17T10:00:00Z' },
  ])
})

it('returns only the confirmed owner\'s books for the project', async () => {
  const books = await getOfflineFieldbooks('road', undefined, 'owner-a')
  expect(books.map(b => b.id)).toEqual(['other-type', 'mine'])
})

it('filters by type within the owner\'s books', async () => {
  const books = await getOfflineFieldbooks('road', 'traverse', 'owner-a')
  expect(books.map(b => b.id)).toEqual(['mine'])
})

it('returns nothing when no account is confirmed', async () => {
  await expect(getOfflineFieldbooks('road', undefined, '')).resolves.toEqual([])
})

it('never returns ownerless or another account\'s books', async () => {
  const books = await getOfflineFieldbooks('road', undefined, 'owner-b')
  expect(books.map(b => b.id)).toEqual(['theirs'])
})
