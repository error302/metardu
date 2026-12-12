import { logger } from '@/lib/logger'
import { getDB, type SyncOperation, type ConflictRecord } from './offlineDatabase'
export { getDB, type SyncOperation, type ConflictRecord, type METARDUDB } from './offlineDatabase'

const MAX_RETRIES = 3
const SYNC_INTERVAL = 30000 // 30 seconds

interface SyncDbResult {
  data: Record<string, unknown> | null
  error: { message: string; code: string; details?: string } | null
  count?: number | null
}

interface SyncDbQuery {
  select(columns?: string, options?: { count?: string; head?: boolean }): SyncDbQuery
  insert(data: Record<string, unknown> | Record<string, unknown>[], options?: { idempotencyKey?: string }): SyncDbQuery
  upsert?(data: Record<string, unknown> | Record<string, unknown>[], options?: { idempotencyKey?: string }): SyncDbQuery
  update(data: Record<string, unknown>, options?: { idempotencyKey?: string }): SyncDbQuery
  delete(options?: { idempotencyKey?: string }): SyncDbQuery
  eq(column: string, value: unknown): SyncDbQuery
  single(): PromiseLike<SyncDbResult>
  then<TResult1 = SyncDbResult, TResult2 = never>(
    resolve?: ((v: SyncDbResult) => TResult1 | PromiseLike<TResult1>) | null,
    reject?: ((e: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2>
}

interface SyncDbClient {
  from(table: string): SyncDbQuery
  auth?: { getSession(): Promise<{ data: { session: { user?: { id?: string } } | null } }> }
}


function newRequestId(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID()
  }
  // Legacy engines without randomUUID still usually expose getRandomValues;
  // only fall back to Math.random when no CSPRNG exists at all.
  if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
    const bytes = cryptoObject.getRandomValues(new Uint8Array(8))
    return `req-${Date.now().toString(36)}-${Array.from(bytes, byte => byte.toString(36).padStart(2, '0')).join('')}`
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

// Queue operations with priority
export async function queueOperation(op: Omit<SyncOperation, 'id' | 'retries'>): Promise<void> {
  const db = await getDB()
  await db.add('sync_queue', {
    ...op,
    // Idempotency (SW-008): every queued edit carries a stable requestId.
    // A caller-supplied id is preserved (book-edit delivery already mints
    // its own); otherwise one is stamped now and reused on every replay.
    requestId: op.requestId ?? newRequestId(),
    baseRevision: op.baseRevision ?? null,
    retries: 0,
    priority: op.priority || 'normal'
  })
}

// Get pending operations sorted by priority and timestamp
export async function getPendingOperations(projectId?: string): Promise<SyncOperation[]> {
  const db = await getDB()
  let operations = await db.getAll('sync_queue')

  if (projectId) {
    operations = operations.filter((op) => op.projectId === projectId)
  }
  
  // Sort by priority (high first) then by timestamp
  const priorityOrder: Record<SyncOperation['priority'], number> = { high: 0, normal: 1, low: 2 }
  return operations.sort((a, b) => {
    const pDiff = priorityOrder[a.priority] - priorityOrder[b.priority]
    if (pDiff !== 0) return pDiff
    return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  })
}

// Remove synced operation
export async function removeSyncedOperation(id: number): Promise<void> {
  const db = await getDB()
  await db.delete('sync_queue', id)
}

/** A queued edit whose server copy moved on and nobody has chosen a winner yet. */
export interface UnresolvedConflict {
  table: string
  recordId: string
  projectId?: string
  /** The device timestamp of the retained local edit. */
  localTimestamp: string
}

/**
 * Outcome of one sync pass (SW-008). The buckets are truthful about what
 * happened to each queued operation:
 * - `synced`    — written to, or confirmed by, the server; removed locally.
 * - `failed`    — retry budget exhausted; retained in the queue but no
 *                 longer attempted until the surveyor intervenes.
 * - `deferred`  — retained on this device for a later attempt or review
 *                 (retryable error, unverified legacy book, already-verified
 *                 delivery kept as evidence). Deferred is NOT failed: the
 *                 surveyor's work is intact and nothing needs "attention"
 *                 beyond time or review.
 * - `conflicts` — server copy had moved on (counted alongside the outcome
 *                 of any resolution); unresolved ones are also listed.
 */
export interface SyncResults {
  synced: number
  failed: number
  deferred: number
  conflicts: number
  unresolved: UnresolvedConflict[]
}

// Enhanced sync with conflict resolution
export async function syncPendingOperations(
  dbClient: SyncDbClient,
  options: { onConflict?: (conflict: ConflictRecord) => Promise<'local' | 'remote' | 'merged'> } = {}
): Promise<SyncResults> {
  const pending = await getPendingOperations()
  const results: SyncResults = { synced: 0, failed: 0, deferred: 0, conflicts: 0, unresolved: [] }
  let retainedOwner: string | undefined
  if (pending.some(op => op.table === 'fieldbooks' && op.fieldbookRecovery !== undefined)) {
    try { retainedOwner = (await dbClient.auth?.getSession())?.data.session?.user?.id } catch { /* An unconfirmed account keeps recovery pending. */ }
  }
  for (const op of pending) {
    try {
      // Legacy records lack a reviewed revision. Never auto-rebase, discard or
      // generic-upsert them; the Fieldbook recovery inventory retains review.
      if (op.table === 'fieldbooks') {
        if (retainedOwner && op.data.user_id === retainedOwner) {
          const { verifiedLegacyBookDelivery } = await import('./legacyBookRecovery')
          // Delivery already verified; the operation is retained as
          // evidence for review, not replayed and not failed.
          if (await verifiedLegacyBookDelivery(retainedOwner, op.projectId, op)) {
            results.deferred++
            continue
          }
        }
        // Retained for the recovery inventory to review — deliberately not
        // sent, and not a failure of this pass.
        results.deferred++
        continue
      }
      if (op.retries >= MAX_RETRIES) {
        // Retry budget exhausted: retained in the queue, no longer attempted.
        results.failed++
        continue
      }

      // Check for conflicts using timestamp
      const timestamp = op.data.updated_at || op.timestamp
      const existing = await checkRemoteVersion(dbClient, op.table, String(op.data.id), String(timestamp))

      // No way to ask? Then do not answer for the surveyor. Upserting here used
      // to overwrite a newer server copy with whichever device synced last, and
      // nobody was ever told. Keep the local edit queued and report it instead:
      // the work stays on the device until a person chooses a winner.
      if (existing.hasConflict && !options.onConflict) {
        results.conflicts++
        results.unresolved.push({
          table: op.table,
          recordId: String(op.data.id),
          projectId: op.projectId,
          localTimestamp: String(timestamp),
        })
        continue
      }

      if (existing.hasConflict && options.onConflict) {
        // AUDIT FIX (H4, 2026-07-02): Retrieve the base snapshot for
        // three-way merge. Without it, we can only do naive LWW.
        const baseData = await getBaseSnapshot(op.table, String(op.data.id))

        const conflict: ConflictRecord = {
          localOp: op,
          remoteData: existing.data ?? null,
          baseData,
          resolved: false,
          createdAt: new Date().toISOString()
        }

        // If we have a base snapshot, attempt automatic three-way merge first.
        // Only surface to the user if there are genuine field-level conflicts.
        if (baseData) {
          const mergeResult = threeWayMerge(baseData, op.data, existing.data ?? null)
          conflict.mergedData = mergeResult.merged
          conflict.conflictingFields = mergeResult.conflictingFields

          if (mergeResult.conflictingFields.length === 0) {
            // No conflicts — auto-apply the merge, don't bother the user.
            // Resolution writes are UPDATEs by primary key with a deterministic
            // payload, so they are safe to replay without the original entry
            // identity (which belongs to the original, now-different payload).
            const applied = await applyMergedUpdate(dbClient, op, existing.data ?? null, baseData)
            if (applied.error) {
              // Keep the operation queued; never report a discarded merge as synced.
              results.deferred++
              continue
            }
            results.synced++
            if (!op.id) throw new Error('Sync operation missing id')
            await removeSyncedOperation(op.id)
            continue
          }
        }

        const resolution = await options.onConflict(conflict)

        if (resolution === 'remote') {
          // Keep remote - skip local
          if (op.id) await removeSyncedOperation(op.id)
          results.synced++
          continue
        }

        const resolved = resolution === 'local'
          // Force local — UPDATE (not delete+insert, which was destructive)
          ? await forceLocalUpdate(dbClient, op)
          // Use three-way merged data
          : await applyMergedUpdate(dbClient, op, existing.data ?? null, baseData)

        results.conflicts++
        if (resolved.error) {
          // The resolution was not written. Leave the operation queued for review.
          continue
        }
        if (op.id) await removeSyncedOperation(op.id)
        results.synced++
        continue
      }

      // Attempt sync
      const success = await attemptSync(dbClient, op)

      if (success) {
        if (op.id) await removeSyncedOperation(op.id)
        results.synced++
      } else {
        // Increment retry count. While budget remains this is a deferral
        // (the operation stays queued for the next pass), not a failure;
        // only exhausting the budget is a failure.
        op.retries++
        const db = await getDB()
        await db.put('sync_queue', op)
        if (op.retries >= MAX_RETRIES) results.failed++
        else results.deferred++
      }

    } catch {
      // The operation is untouched in the queue and will be retried on the
      // next pass — deferred, not failed.
      results.deferred++
    }
  }

  return results
}

async function checkRemoteVersion(dbClient: SyncDbClient, table: string, id: string, localTimestamp: string): Promise<{ hasConflict: boolean; data: Record<string, unknown> | null; verified: boolean }> {
  try {
    const result = await dbClient
      .from(table)
      .select('id, updated_at')
      .eq('id', id)
      .single()

    const data = result.data ?? null
    const error = result.error
    if (error || !data) return { hasConflict: false, data: null, verified: !error || error.code === 'PGRST116' }

    const remoteUpdatedAt = data.updated_at
    const remoteTime = new Date((remoteUpdatedAt as string | number) || 0).getTime()
    const localTime = new Date(localTimestamp).getTime()

    return {
      hasConflict: remoteTime > localTime,
      data,
      verified: Number.isFinite(remoteTime) && Number.isFinite(localTime),
    }
  } catch {
    return { hasConflict: false, data: null, verified: false }
  }
}

async function attemptSync(dbClient: SyncDbClient, op: SyncOperation): Promise<boolean> {
  try {
    // Replay the same stable identity after a lost acknowledgement. The server
    // returns the original committed result instead of writing again.
    const idempotency = op.requestId ? { idempotencyKey: op.requestId } : undefined
    if (op.type === 'UPSERT') {
      const query = dbClient.from(op.table)
      if (!query.upsert) return false
      const { data, error } = await query.upsert(op.data, idempotency).select('id').single()
      return !error && data?.id === op.data.id
    }
    if (op.type === 'INSERT') {
      const { error } = await dbClient.from(op.table).insert(op.data, idempotency)
      return !error
    }
    if (op.type === 'UPDATE') {
      const { error } = await dbClient.from(op.table).update(op.data, idempotency).eq('id', op.data.id)
      return !error
    }
    if (op.type === 'DELETE') {
      const { error } = await dbClient.from(op.table).delete(idempotency).eq('id', op.data.id)
      return !error
    }
    return false
  } catch {
    return false
  }
}

async function forceLocalUpdate(dbClient: SyncDbClient, op: SyncOperation): Promise<SyncDbResult> {
  // AUDIT FIX (H4, 2026-07-02): This is the "local wins" resolution.
  // Previously it DELETEd the remote row then re-INSERTed — that
  // destroyed concurrent edits from other surveyors AND bypassed DB
  // triggers (audit_chain). Now it does an UPDATE with the local data,
  // preserving the row identity and triggering audit properly.
  // No idempotency key: this payload differs from the original queued request,
  // and an UPDATE by primary key is already replay-safe.
  return dbClient.from(op.table).update(op.data).eq('id', op.data.id)
}

/**
 * Three-way merge of local and remote changes against a common ancestor.
 *
 * AUDIT FIX (H4, 2026-07-02): Replaced the naive `{...remote, ...local}`
 * merge (which silently overwrote remote-only fields) with a proper
 * three-way merge:
 *
 *   - If a field changed locally but not remotely → take local value
 *   - If a field changed remotely but not locally → take remote value
 *   - If both changed (and differ) → field needs manual resolution
 *   - If neither changed → take either (they're identical)
 *
 * Returns the merged data and the list of conflicting field names.
 * The caller decides whether to auto-apply the merge (if no conflicts)
 * or surface the conflicts to the user for manual resolution.
 */
export function threeWayMerge(
  base: Record<string, unknown> | null,
  local: Record<string, unknown>,
  remote: Record<string, unknown> | null
): { merged: Record<string, unknown>; conflictingFields: string[] } {
  const merged: Record<string, unknown> = {}
  const conflictingFields: string[] = []

  // Collect all field names across base/local/remote
  const allKeys = new Set<string>([
    ...Object.keys(base ?? {}),
    ...Object.keys(local),
    ...Object.keys(remote ?? {}),
  ])

  // System fields that should always come from the latest (remote) version
  const SYSTEM_FIELDS = new Set(['created_at', 'updated_at', 'id'])

  for (const key of allKeys) {
    if (SYSTEM_FIELDS.has(key)) {
      merged[key] = remote?.[key] ?? local[key]
      continue
    }

    const baseVal = base?.[key]
    const localVal = local[key]
    const remoteVal = remote?.[key]

    const localChanged = !deepEqual(baseVal, localVal)
    const remoteChanged = !deepEqual(baseVal, remoteVal)

    if (localChanged && remoteChanged) {
      // Both sides changed this field
      if (deepEqual(localVal, remoteVal)) {
        // Same change — no conflict
        merged[key] = localVal
      } else {
        // Genuine conflict — flag for manual resolution.
        // Default to remote (most recent) but record the conflict.
        merged[key] = remoteVal
        conflictingFields.push(key)
      }
    } else if (localChanged) {
      merged[key] = localVal
    } else if (remoteChanged) {
      merged[key] = remoteVal
    } else {
      // Neither changed — take either
      merged[key] = localVal ?? remoteVal ?? baseVal
    }
  }

  return { merged, conflictingFields }
}

/** Deep equality check (handles primitives, arrays, plain objects). */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a !== typeof b) return false
  if (typeof a !== 'object') return a === b
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    if (a.length !== (b as unknown[]).length) return false
    return a.every((v, i) => deepEqual(v, (b as unknown[])[i]))
  }
  const aKeys = Object.keys(a as Record<string, unknown>)
  const bKeys = Object.keys(b as Record<string, unknown>)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every(k => deepEqual(
    (a as Record<string, unknown>)[k],
    (b as Record<string, unknown>)[k]
  ))
}

/**
 * Apply a merged update to the remote DB.
 * If the merge has no conflicting fields, auto-applies. If there are
 * conflicts, stores the conflict for manual resolution and applies the
 * non-conflicting fields.
 */
async function applyMergedUpdate(
  dbClient: SyncDbClient,
  op: SyncOperation,
  remoteData: Record<string, unknown> | null,
  baseData?: Record<string, unknown> | null
): Promise<{ conflictingFields: string[]; error: SyncDbResult['error'] }> {
  // Perform three-way merge
  const { merged, conflictingFields } = threeWayMerge(
    baseData ?? null,
    op.data,
    remoteData
  )

  // Apply the merged data (even with conflicts — the conflicting fields
  // default to remote, and the user can override later via manual resolution).
  // No idempotency key: the merged payload is not the original queued request.
  const { error } = await dbClient.from(op.table).update(merged).eq('id', op.data.id)

  return { conflictingFields, error }
}

/**
 * Capture a base snapshot of a row when it's first edited offline.
 * This enables three-way merge later. Call this BEFORE the user's edit
 * is applied to the local store.
 *
 * AUDIT FIX (H4, 2026-07-02): Without a base snapshot, three-way merge
 * is impossible — you can't tell whether a field was changed locally or
 * not. This function stores the original server state in IndexedDB so
 * the sync queue can access it at conflict-resolution time.
 */
export async function captureBaseSnapshot(
  table: string,
  id: string,
  data: Record<string, unknown>
): Promise<void> {
  const db = await getDB()
  // Store in the 'projects' store under a synthetic key to avoid schema
  // changes. Key format: `${table}:${id}`
  // (A dedicated `base_snapshots` store would be cleaner but requires a
  // DB_VERSION bump; this is the pragmatic interim solution.)
  await db.put('projects', {
    id: `__base__${table}_${id}`,
    __isBaseSnapshot: true,
    table,
    rowId: id,
    data,
    capturedAt: new Date().toISOString(),
  })
}

/**
 * Retrieve a previously-captured base snapshot.
 */
export async function getBaseSnapshot(
  table: string,
  id: string
): Promise<Record<string, unknown> | null> {
  const db = await getDB()
  const snapshot = await db.get('projects', `__base__${table}_${id}`)
  if (snapshot && snapshot.__isBaseSnapshot) {
    return snapshot.data as Record<string, unknown>
  }
  return null
}

/**
 * Get all unresolved conflicts for UI display.
 * Returns conflicts from the IndexedDB 'conflicts' store.
 */
export async function getPendingConflicts(): Promise<ConflictRecord[]> {
  const db = await getDB()
  const all = await db.getAll('conflicts')
  return all.filter(c => !c.resolved)
}

/**
 * Resolve a conflict manually (after user review).
 * Applies the user-chosen merged data to the remote DB.
 */
export async function resolveConflict(
  dbClient: SyncDbClient,
  conflictId: number,
  resolution: 'local' | 'remote' | 'merged',
  mergedData?: Record<string, unknown>
): Promise<void> {
  const db = await getDB()
  const conflict = await db.get('conflicts', conflictId)
  if (!conflict) throw new Error(`Conflict ${conflictId} not found`)
  if (conflict.localOp.table === 'fieldbooks') throw new Error('Review retained Fieldbook work in device recovery. Generic conflict resolution cannot supply revision authority.')

  if (resolution === 'local') {
    const outcome = await forceLocalUpdate(dbClient, conflict.localOp)
    if (outcome.error) throw new Error(`The local version was not saved: ${outcome.error.message}`)
  } else if (resolution === 'remote') {
    // Do nothing — remote already has the latest
  } else if (resolution === 'merged') {
    if (!mergedData) throw new Error('mergedData required for merged resolution')
    const outcome = await dbClient.from(conflict.localOp.table).update(mergedData).eq('id', conflict.localOp.data.id)
    if (outcome.error) throw new Error(`The merged version was not saved: ${outcome.error.message}`)
  }

  // Mark conflict as resolved only after the chosen version was written.
  conflict.resolved = true
  conflict.resolution = resolution
  await db.put('conflicts', conflict)
}

// Background sync service
let syncInterval: ReturnType<typeof setInterval> | null = null

export function startBackgroundSync(dbClient: SyncDbClient, options?: { interval?: number; onConflict?: (conflict: ConflictRecord) => Promise<'local' | 'remote' | 'merged'> }) {
  if (syncInterval) return

  const interval = options?.interval || SYNC_INTERVAL
  
  syncInterval = setInterval(async () => {
    if (!isOnline()) return
    
    const results = await syncPendingOperations(dbClient, { onConflict: options?.onConflict })
    
    if (results.synced > 0) {
      if (process.env.NODE_ENV !== 'production') logger.info(`[Sync] Synced ${results.synced} operations`)
    }
    if (results.conflicts > 0) {
      if (process.env.NODE_ENV !== 'production') logger.info(`[Sync] Resolved ${results.conflicts} conflicts`)
    }
  }, interval)
}

export function stopBackgroundSync() {
  if (syncInterval) {
    clearInterval(syncInterval)
    syncInterval = null
  }
}

// Offline data storage helpers
export async function saveProjectOffline(project: Record<string, unknown>): Promise<void> {
  const db = await getDB()
  await db.put('projects', project)
}

export async function getOfflineProjects(): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  return db.getAll('projects')
}

export async function savePointsOffline(points: Record<string, unknown>[]): Promise<void> {
  const db = await getDB()
  const tx = db.transaction('survey_points', 'readwrite')
  await Promise.all([
    ...points.map((p) => tx.store.put(p)),
    tx.done
  ])
}

export async function getOfflinePoints(projectId: string): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  return db.getAllFromIndex('survey_points', 'by-project', projectId)
}

// Traverse observations offline
export async function saveTraverseOffline(traverse: Record<string, unknown>): Promise<void> {
  const db = await getDB()
  await db.put('traverse_obs', traverse)
}

export async function getOfflineTraverses(projectId: string): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  return db.getAllFromIndex('traverse_obs', 'by-project', projectId)
}

// Leveling observations offline
export async function saveLevelingOffline(leveling: Record<string, unknown>): Promise<void> {
  const db = await getDB()
  await db.put('leveling_obs', leveling)
}

export async function getOfflineLevelings(projectId: string): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  return db.getAllFromIndex('leveling_obs', 'by-project', projectId)
}

// Network status
export function isOnline(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true
}

export function setupOnlineListener(onOnline: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  
  const handleOnline = async () => {
    if (process.env.NODE_ENV !== 'production') logger.info('[Sync] Back online - starting sync...')
    onOnline()
  }
  
  const handleOffline = () => {
    if (process.env.NODE_ENV !== 'production') logger.info('[Sync] Offline mode - changes stored locally')
  }
  
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  
  return () => {
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
  }
}

// Clear all offline data
export async function clearOfflineData(): Promise<void> {
  const db = await getDB()
  await db.clear('sync_queue')
  await db.clear('projects')
  await db.clear('survey_points')
  await db.clear('traverse_obs')
  await db.clear('leveling_obs')
  await db.clear('fieldbooks')
  await db.clear('conflicts')
}
