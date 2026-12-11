import { createClient } from './client'

const originalFetch = global.fetch
const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()

beforeEach(() => {
  jest.clearAllMocks()
  global.fetch = fetchMock
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ data: [{ id: '1' }], error: null }),
  } as Response)
})
afterAll(() => { global.fetch = originalFetch })

it('forwards a queued write identity as X-Sync-Entry-Id', async () => {
  await createClient().from('observations').upsert({ id: '1' }, { idempotencyKey: 'entry-12345' })

  const init = fetchMock.mock.calls[0][1]
  expect((init?.headers as Record<string, string>)['X-Sync-Entry-Id']).toBe('entry-12345')
})

it('omits the header when there is no stable identity', async () => {
  await createClient().from('observations').update({ id: '1' }).eq('id', '1')

  const init = fetchMock.mock.calls[0][1]
  expect((init?.headers as Record<string, string>)['X-Sync-Entry-Id']).toBeUndefined()
})
