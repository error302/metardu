import {
  normalizeSyncEntryId,
  runWithSyncReceipt,
  syncPayloadHash,
  type SyncReceiptExecutor,
} from './idempotency'

describe('normalizeSyncEntryId', () => {
  it.each([
    '44444444-4444-4444-8444-444444444444',
    'sync_observation_obs-1_1734500000000',
    'entry:2026-12-12.1',
  ])('accepts %s', (id) => {
    expect(normalizeSyncEntryId(id)).toBe(id)
  })

  it.each([null, undefined, '', 'short', 'has space', 'x'.repeat(201), 'bad/slash'])(
    'rejects %p',
    (id) => {
      expect(normalizeSyncEntryId(id)).toBeNull()
    },
  )

  it('trims surrounding whitespace', () => {
    expect(normalizeSyncEntryId('  entry-12345  ')).toBe('entry-12345')
  })
})

describe('syncPayloadHash', () => {
  it('is stable across object key order', () => {
    expect(syncPayloadHash({ b: 1, a: { d: 2, c: 3 } })).toBe(
      syncPayloadHash({ a: { c: 3, d: 2 }, b: 1 }),
    )
  })

  it('changes when any value changes', () => {
    expect(syncPayloadHash({ id: 'a' })).not.toBe(syncPayloadHash({ id: 'b' }))
  })
})

function fakeClient(options: {
  tableExists?: boolean
  receipt?: { payload_hash: string; response: unknown }
} = {}) {
  const queries: Array<{ sql: string; params?: unknown[] }> = []
  const query = jest.fn(async (sql: string, params?: unknown[]) => {
    queries.push({ sql, params })
    if (sql.includes('to_regclass')) {
      return { rows: [{ name: options.tableExists === false ? null : 'sync_receipts' }] }
    }
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
    if (sql.startsWith('SELECT payload_hash')) return { rows: options.receipt ? [options.receipt] : [] }
    if (sql.startsWith('INSERT INTO public.sync_receipts')) return { rows: [], rowCount: 1 }
    throw new Error(`unexpected query: ${sql}`)
  })
  return { client: { query } as unknown as SyncReceiptExecutor, query, queries }
}

const identity = { userId: 'user-1', entryId: 'entry-12345', payloadHash: 'a'.repeat(64) }
const committed = { data: { id: 'obs-1' }, error: null }

describe('runWithSyncReceipt', () => {
  it('executes once and records the exact committed result', async () => {
    const { client, queries } = fakeClient()
    const run = jest.fn(async () => committed)

    const outcome = await runWithSyncReceipt(client, identity, run)

    expect(outcome).toEqual({ kind: 'executed', result: committed })
    expect(run).toHaveBeenCalledTimes(1)
    const insert = queries.find((q) => q.sql.startsWith('INSERT INTO public.sync_receipts'))
    expect(insert?.params).toEqual([
      identity.userId,
      identity.entryId,
      identity.payloadHash,
      JSON.stringify(committed),
    ])
  })

  it('replays the stored result instead of writing again', async () => {
    const { client } = fakeClient({
      receipt: { payload_hash: identity.payloadHash, response: committed },
    })
    const run = jest.fn(async () => ({ data: null, error: null }))

    const outcome = await runWithSyncReceipt(client, identity, run)

    expect(outcome).toEqual({ kind: 'replay', result: committed })
    expect(run).not.toHaveBeenCalled()
  })

  it('refuses the same identity with different content', async () => {
    const { client } = fakeClient({
      receipt: { payload_hash: 'b'.repeat(64), response: committed },
    })
    const run = jest.fn(async () => committed)

    const outcome = await runWithSyncReceipt(client, identity, run)

    expect(outcome).toEqual({ kind: 'conflict' })
    expect(run).not.toHaveBeenCalled()
  })

  it('does not record a failed attempt, so it stays retryable', async () => {
    const { client, queries } = fakeClient()
    const failure = { data: null, error: { message: 'boom', code: 'QUERY_ERROR' } }

    const outcome = await runWithSyncReceipt(client, identity, async () => failure)

    expect(outcome).toEqual({ kind: 'executed', result: failure })
    expect(queries.some((q) => q.sql.startsWith('INSERT INTO public.sync_receipts'))).toBe(false)
  })

  it('still performs the write when a partial deployment lacks the receipt table', async () => {
    const { client, queries } = fakeClient({ tableExists: false })

    const outcome = await runWithSyncReceipt(client, identity, async () => committed)

    expect(outcome).toEqual({ kind: 'executed', result: committed })
    expect(queries).toHaveLength(1)
  })
})
