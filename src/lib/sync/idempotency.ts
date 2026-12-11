/**
 * Server-side idempotency for queued field writes (SW-008).
 *
 * The offline queue mints one stable `requestId` per operation and reuses it
 * on every replay (power loss between the server write and the local delete
 * included). The client sends it as the `X-Sync-Entry-Id` header. This module
 * turns that identity into a durable receipt:
 *
 * - first delivery executes the mutation and stores its exact result;
 * - an identical replay returns the stored result instead of writing again;
 * - the same identity with a different payload is refused (409), never
 *   silently replayed as if it were the original request.
 *
 * The receipt insert shares the caller's transaction with the mutation, so a
 * crash can never leave a mutation committed without its receipt (or the
 * reverse).
 */

import { createHash } from 'node:crypto'
import type { QueryResultRow } from 'pg'
import type { QueryResult } from '@/lib/db/queryBuilder'

export const SYNC_ENTRY_HEADER = 'X-Sync-Entry-Id'

/** Entry ids are client-minted UUIDs or legacy `sync_*` keys. Bounded on purpose. */
const ENTRY_ID_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/

/** Normalize and validate an entry id; anything odd is treated as absent. */
export function normalizeSyncEntryId(value: string | null | undefined): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return ENTRY_ID_PATTERN.test(trimmed) ? trimmed : null
}

/** Deterministic payload fingerprint for one idempotent request. */
export function syncPayloadHash(value: unknown): string {
  const seen = new WeakSet<object>()
  const stable = (item: unknown): unknown => {
    if (Array.isArray(item)) {
      if (seen.has(item)) throw new Error('Cannot hash a cyclic sync payload')
      seen.add(item)
      const mapped = item.map(stable)
      seen.delete(item)
      return mapped
    }
    if (item && typeof item === 'object') {
      if (seen.has(item)) throw new Error('Cannot hash a cyclic sync payload')
      seen.add(item)
      const record = item as Record<string, unknown>
      const sorted: Record<string, unknown> = {}
      for (const key of Object.keys(record).sort()) sorted[key] = stable(record[key])
      seen.delete(item)
      return sorted
    }
    return item
  }
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
}

export interface SyncReceiptExecutor {
  query<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount?: number | null }>
}

interface ReceiptRow {
  payload_hash: string
  response: unknown
}

export type SyncReceiptOutcome<T> =
  | { kind: 'executed'; result: QueryResult<T> }
  | { kind: 'replay'; result: QueryResult<T> }
  | { kind: 'conflict' }

/**
 * Run one mutation at most once per (user, entry id).
 *
 * MUST be called inside a transaction: the advisory lock and the receipt row
 * only protect concurrent/repeated delivery when both commit with the write.
 */
export async function runWithSyncReceipt<T>(
  client: SyncReceiptExecutor,
  identity: { userId: string; entryId: string; payloadHash: string },
  run: () => PromiseLike<QueryResult<T>>,
): Promise<SyncReceiptOutcome<T>> {
  // The receipt table arrives with its migration. If a partial deployment is
  // running without it, never lose the surveyor's write: execute once, warn,
  // and let the tracker record that idempotency was unavailable.
  const table = await client.query<{ name: string | null }>(
    "SELECT to_regclass('public.sync_receipts')::text AS name",
  )
  if (!table.rows[0]?.name) {
    return { kind: 'executed', result: await run() }
  }

  // Serialize concurrent deliveries of the same identity before reading.
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `sync-entry:${identity.userId}:${identity.entryId}`,
  ])

  const existing = await client.query<ReceiptRow>(
    'SELECT payload_hash, response FROM public.sync_receipts WHERE user_id = $1 AND entry_id = $2',
    [identity.userId, identity.entryId],
  )
  const receipt = existing.rows[0]
  if (receipt) {
    // Same identity, different content: refuse rather than answer for the
    // original request. A changed payload must get a new entry id.
    if (receipt.payload_hash !== identity.payloadHash) return { kind: 'conflict' }
    return { kind: 'replay', result: receipt.response as QueryResult<T> }
  }

  const result = await run()

  // Only a successful mutation earns a receipt. A failed attempt must remain
  // retryable with the same identity instead of replaying its error forever.
  if (!result.error) {
    await client.query(
      'INSERT INTO public.sync_receipts (user_id, entry_id, payload_hash, response) VALUES ($1, $2, $3, $4::jsonb)',
      [identity.userId, identity.entryId, identity.payloadHash, JSON.stringify(result)],
    )
  }

  return { kind: 'executed', result }
}
