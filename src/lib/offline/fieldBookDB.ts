/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * METARDU Offline Field Book — IndexedDB-backed field data collection
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * Works offline in rural Kenya (no 4G). Observations are stored in IndexedDB
 * and synced to PostgreSQL when connectivity returns.
 *
 * The surveyor's workflow becomes:
 *   1. Open field book on phone/tablet in the field (offline)
 *   2. Record observations (traverse stations, levels, topo points)
 *   3. Return to office → data auto-syncs to METARDU server
 *   4. Compute → Review → Submit
 *
 * No instrument software needed. No pen-and-paper. No Excel.
 */

import { logger } from '@/lib/logger'
import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb'
import type { RoadFieldPlan } from '@/types/engineering'
import { acknowledgeFieldObservation,observationDeliveryHash,hasAcknowledgedFieldObservation,offlineObservationSource,type FieldObservationDeliveryReceipt } from '@/lib/field/observationReceipt'
import { fieldDeliveryFailure, mayRetryFieldDelivery, type FieldDeliveryRetry } from '@/lib/field/deliveryRetry'

const DB_NAME = 'metardu-fieldbook'
const DB_VERSION = 2

// ─── Types ─────────────────────────────────────────────────────────────────

export type ObservationType = 'traverse' | 'leveling' | 'topo' | 'gnss' | 'hydro' | 'mining'

export interface OfflineObservation {
  id: string                  // UUID generated client-side
  projectId: string
  /** Recorded account when known. Legacy captures remain unattributed. */
  ownerId?: string
  surveyType: ObservationType
  station: string             // Station name/number
  backsight?: string          // BS station
  foresight?: string          // FS station
  // Traverse fields
  bearingDeg?: number
  bearingMin?: number
  bearingSec?: number
  slopeDistance?: number
  horizontalDistance?: number
  verticalAngle?: number
  // Leveling fields
  backsightReading?: number   // BS staff reading
  foresightReading?: number   // FS staff reading
  // Topo fields
  easting?: number
  northing?: number
  elevation?: number
  // GNSS fields
  latitude?: number
  longitude?: number
  pointId?: string
  horizontalCrs?: string
  geographicCrs?: string
  verticalDatum?: string
  /** Set when a field note is superseded; the original record is never erased. */
  supersededAt?: string
  supersededBy?: string
  supersessionReason?: string
  instrumentType?: 'total_station' | 'gnss_rover' | 'gnss_static' | 'level'
  instrumentName?: string
  observationSource?: 'gnss_receiver' | 'total_station' | 'manual'
  instrumentHeight?: number
  targetHeight?: number
  fixQuality?: number
  satellites?: number
  hdop?: number
  // Metadata
  notes?: string
  photoUrl?: string           // local blob URL (stored separately in IndexedDB)
  createdAt: string           // ISO timestamp
  syncedAt: string | null     // null = not yet synced
  deliveryReceipt?:FieldObservationDeliveryReceipt
  syncError?: string          // last sync error message
  deliveryRetry?: FieldDeliveryRetry
  /**
   * Explicit review marker for an ownerless capture retained from an earlier
   * build. It records who reviewed the exact raw source; it never invents an
   * owner. Delivery of such a row goes through the reviewed recovery endpoint.
   */
  legacyReview?: {
    version: 'unknown-author-v1'
    reviewedBy: string
    reviewedAt: string
    sourceHash: string
  }
}

export interface OfflineProject {
  id: string
  name: string
  surveyType: ObservationType
  createdAt: string
  lastModifiedAt: string
}

export interface OfflineRoadFieldPlan {
  projectId: string
  projectName?: string
  plan: RoadFieldPlan
  /** Project CRS confirmed against the server reference record when this copy was cached. */
  projectCrsCode?: string
  cachedAt: string
}

// ─── Database Schema ───────────────────────────────────────────────────────

interface FieldBookDB {
  observations: OfflineObservation[]
  projects: OfflineProject[]
  photos: { id: string; blob: Blob }
  roadFieldPlans: OfflineRoadFieldPlan[]
}

let dbPromise: Promise<IDBPDatabase<FieldBookDB>> | null = null

function getDB(): Promise<IDBPDatabase<FieldBookDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FieldBookDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        upgradeFieldBookStores(db)
      },
    })
  }
  return dbPromise
}

/** Add missing stores only, so upgrading a version 1 field book preserves its records. */
export function upgradeFieldBookStores(db: IDBPDatabase<FieldBookDB>): void {
  if (!db.objectStoreNames.contains('observations')) {
    const obsStore = db.createObjectStore('observations', { keyPath: 'id' })
    obsStore.createIndex('byProject', 'projectId')
    obsStore.createIndex('bySync', 'syncedAt')
    obsStore.createIndex('byProjectType', ['projectId', 'surveyType'])
  }

  if (!db.objectStoreNames.contains('projects')) {
    const projStore = db.createObjectStore('projects', { keyPath: 'id' })
    projStore.createIndex('byModified', 'lastModifiedAt')
  }

  if (!db.objectStoreNames.contains('photos')) {
    db.createObjectStore('photos', { keyPath: 'id' })
  }

  if (!db.objectStoreNames.contains('roadFieldPlans')) {
    db.createObjectStore('roadFieldPlans', { keyPath: 'projectId' })
  }
}

// ─── Observation CRUD ──────────────────────────────────────────────────────

type DurableStore = 'observations' | 'photos'

/**
 * Run one write inside an IndexedDB transaction that asks for `strict`
 * durability where the platform supports it.
 *
 * IndexedDB normally acknowledges a write before it is flushed to disk, so a
 * power loss can lose an acknowledged capture. Engines that do not understand
 * the options bag either ignore it or reject the third argument with a
 * TypeError; only that documented rejection falls back to default durability.
 * A genuine quota/abort failure is never swallowed: it propagates so the
 * caller cannot report the record as saved.
 */
async function writeStrict<K extends DurableStore>(
  storeName: K,
  work: (tx: IDBPTransaction<FieldBookDB, [K], 'readwrite'>) => Promise<void>,
  fallback: (db: IDBPDatabase<FieldBookDB>) => Promise<void>,
): Promise<void> {
  const db = await getDB()
  let tx: IDBPTransaction<FieldBookDB, [K], 'readwrite'>
  try {
    tx = db.transaction(storeName, 'readwrite', { durability: 'strict' })
  } catch (error) {
    // Documented fallback: older engines reject the third argument rather than
    // ignoring it. Anything else (e.g. a closed database) still propagates.
    if (!(error instanceof TypeError)) throw error
    await fallback(db)
    return
  }
  try {
    await work(tx)
    await tx.done
  } catch (error) {
    try { tx.abort() } catch { /* The transaction may already be closed. */ }
    await tx.done.catch(() => {})
    throw error
  }
}

/** Persist one raw field observation with strict durability where available. */
export async function saveObservation(obs: OfflineObservation): Promise<void> {
  await writeStrict('observations',
    async tx => { await tx.store.put(obs) },
    async db => { await db.put('observations', obs) })
}

/**
 * Read observations for one account and project.
 *
 * `ownerId` is required by design: on a shared field device a project-only read
 * used to return every account's rows. Legacy rows with no recorded owner are
 * excluded from an owned read because they cannot be attributed safely.
 */
export async function getObservations(projectId: string, ownerId: string, surveyType?: ObservationType): Promise<OfflineObservation[]> {
  const owner = ownerId?.trim()
  if (!owner) return []
  const db = await getDB()
  const rows = surveyType
    ? (await db.getAllFromIndex('observations', 'byProjectType', [projectId, surveyType])) as OfflineObservation[]
    : (await db.getAllFromIndex('observations', 'byProject', projectId)) as OfflineObservation[]
  return rows.filter(row => row.ownerId === owner)
}

/**
 * Delete one unsent observation belonging to the signed-in owner.
 *
 * This is owner-checked and refuses delivered evidence: an acknowledged
 * observation must be superseded so its raw record and receipt stay intact.
 * Without an owner nothing is deleted, because a shared device cannot prove
 * whose row it is.
 */
export async function deleteObservation(id: string, ownerId?: string): Promise<void> {
  const owner = ownerId?.trim()
  if (!owner) throw new Error('Sign in before deleting a device observation.')
  const db = await getDB()
  const existing = (await db.get('observations', id)) as OfflineObservation | undefined
  if (!existing) return
  if (existing.ownerId !== owner) throw new Error('This observation belongs to another account.')
  if (await hasAcknowledgedFieldObservation(existing)) {
    throw new Error('Delivered observations are superseded, not deleted. Original evidence was retained.')
  }
  await writeStrict('observations',
    async tx => {
      const current = (await tx.store.get(id)) as OfflineObservation | undefined
      if (!current) return
      if (current.ownerId !== owner) throw new Error('This observation belongs to another account.')
      await tx.store.delete(id)
    },
    async database => {
      const current = (await database.get('observations', id)) as OfflineObservation | undefined
      if (!current) return
      if (current.ownerId !== owner) throw new Error('This observation belongs to another account.')
      await database.delete('observations', id)
    })
}

export interface ObservationSupersession {
  by: string
  reason: string
  at?: string
}

/** Preserve the original observation with an attributed supersession record. */
export function markObservationSuperseded(
  observation: OfflineObservation,
  change: ObservationSupersession,
): OfflineObservation {
  if (observation.supersededAt) throw new Error('Observation is already superseded.')
  const by = change.by.trim()
  const reason = change.reason.trim()
  if (!by || !reason) throw new Error('Supersession requires an operator and a reason.')
  const at = change.at ?? new Date().toISOString()
  if (!Number.isFinite(Date.parse(at))) throw new Error('Supersession requires a valid timestamp.')
  return {
    ...observation,
    supersededAt: at,
    supersededBy: by,
    supersessionReason: reason,
  }
}

/**
 * Supersede a field observation instead of deleting it. The original record
 * remains in IndexedDB for audit and sync receipts, but is excluded from the
 * active session by loadExistingMeasurements.
 */
export async function supersedeObservation(
  id: string,
  change: ObservationSupersession,
): Promise<OfflineObservation> {
  let updated: OfflineObservation | undefined
  await writeStrict('observations',
    async tx => {
      const existing = (await tx.store.get(id)) as OfflineObservation | undefined
      if (!existing) throw new Error('Observation not found.')
      updated = markObservationSuperseded(existing, change)
      await tx.store.put(updated)
    },
    async db => {
      const existing = (await db.get('observations', id)) as OfflineObservation | undefined
      if (!existing) throw new Error('Observation not found.')
      updated = markObservationSuperseded(existing, change)
      await db.put('observations', updated)
    })
  return updated as OfflineObservation
}

export async function cacheRoadFieldPlan(projectId: string, plan: RoadFieldPlan, projectCrsCode: string, projectName?: string): Promise<OfflineRoadFieldPlan> {
  const db = await getDB()
  const safeProjectName = typeof projectName === 'string' ? projectName.trim().slice(0, 120) : ''
  const cached: OfflineRoadFieldPlan = {
    projectId,
    ...(safeProjectName ? { projectName: safeProjectName } : {}),
    plan,
    projectCrsCode,
    cachedAt: new Date().toISOString(),
  }
  await db.put('roadFieldPlans', cached)
  return cached
}

export async function getCachedRoadFieldPlan(projectId: string): Promise<OfflineRoadFieldPlan | null> {
  const db = await getDB()
  const cached = (await db.get('roadFieldPlans', projectId)) as OfflineRoadFieldPlan | undefined
  return cached ?? null
}

/** List device-cached road plans so a crew can reopen a prepared project offline. */
export async function listCachedRoadFieldPlans(): Promise<OfflineRoadFieldPlan[]> {
  const db = await getDB()
  const entries = (await db.getAll('roadFieldPlans')) as unknown[]
  return entries.filter((entry): entry is OfflineRoadFieldPlan => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return false
    const cached = entry as Partial<OfflineRoadFieldPlan>
    return typeof cached.projectId === 'string'
      && typeof cached.cachedAt === 'string'
      && Number.isFinite(Date.parse(cached.cachedAt))
  }).sort((left, right) => Date.parse(right.cachedAt) - Date.parse(left.cachedAt))
}

export async function deleteCachedRoadFieldPlan(projectId: string): Promise<void> {
  const db = await getDB()
  await db.delete('roadFieldPlans', projectId)
}

/**
 * Pending observations for one signed-in owner.
 *
 * Without an owner this returns nothing: on a shared field device an
 * unattributed queue could otherwise deliver another surveyor's readings
 * under the current session. Legacy ownerless rows are excluded here; they
 * are handled explicitly by listUnattributedObservations.
 */
export async function getUnsyncedObservations(ownerId?: string): Promise<OfflineObservation[]> {
  const owner = ownerId?.trim()
  if (!owner) return []
  const db = await getDB()
  // ponytail: getAllFromIndex with null — IndexedDB doesn't support querying
  // for null values directly. Get all and filter. For a few hundred observations
  // this is fine; for thousands, add a separate 'unsynced' store.
  const all = ((await db.getAll('observations')) as OfflineObservation[]).filter(row => row.ownerId === owner)
  const acknowledged=await Promise.all(all.map(hasAcknowledgedFieldObservation))
  return all.filter((_,index)=>!acknowledged[index])
}

// ─── Photo Storage ─────────────────────────────────────────────────────────

export async function savePhoto(id: string, blob: Blob): Promise<void> {
  await writeStrict('photos',
    async tx => { await tx.store.put({ id, blob }) },
    async db => { await db.put('photos', { id, blob }) })
}

export async function getPhoto(id: string): Promise<Blob | null> {
  const db = await getDB()
  const result = (await db.get('photos', id)) as { id: string; blob: Blob } | undefined
  return result?.blob ?? null
}

// ─── Sync ──────────────────────────────────────────────────────────────────

export interface FieldObservationSyncResult {synced:number;failed:number;errors:string[];acknowledgedIds:string[];deferred?:number}
let syncTail:Promise<unknown>=Promise.resolve()
/**
 * Deliver pending observations for one signed-in owner.
 *
 * The owner is mandatory in practice: a call without one delivers nothing, so
 * a timer, hook or manual trigger can never send another account's readings.
 */
export function syncObservations(projectId?:string, options:{retryBlocked?:boolean;ownerId?:string}={}):Promise<FieldObservationSyncResult>{
  // Read a fresh queue after the preceding run. Timer, hook and manual sync
  // cannot race and restore an older pending copy over an acknowledged record.
  const work=syncTail.catch(()=>undefined).then(()=>syncPendingObservations(projectId,options.retryBlocked===true,options.ownerId))
  syncTail=work
  return work
}
async function syncPendingObservations(projectId:string|undefined,explicitRetry:boolean,ownerId?:string):Promise<FieldObservationSyncResult>{
  const owner = ownerId?.trim()
  if (!owner) return { synced: 0, failed: 0, errors: ['Sign in to deliver device readings. The originals remain on this device.'], acknowledgedIds: [], deferred: 0 }
  const pending=await getUnsyncedObservations(owner)
  const unsynced = pending.filter(obs=>!projectId||obs.projectId===projectId)
  if (unsynced.length === 0) return { synced: 0, failed: 0, errors: [],acknowledgedIds:[],deferred:0 }
  // Throttling applies to the account, not just one project or one reading.
  if(pending.some(obs=>obs.deliveryRetry?.httpStatus===429&&obs.deliveryRetry.nextAttemptAt>Date.now()))return{synced:0,failed:0,errors:['The server requested a retry delay. Your device readings are retained.'],acknowledgedIds:[],deferred:unsynced.length}

  let synced = 0
  let failed = 0
  const errors: string[] = []
  const acknowledgedIds:string[]=[]
  let attempted=0

  for (const obs of unsynced) {
    if(attempted>=20)break
    if(!mayRetryFieldDelivery(obs.deliveryRetry,explicitRetry))continue
    attempted++
    let status:number|undefined
    let retryAfter:string|null=null
    let halt=false
    try {
      const inputHash=await observationDeliveryHash(obs as unknown as Record<string,unknown>)
      const res = await fetch('/api/fieldbook/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(obs),
        signal:AbortSignal.timeout(15000),
      })
      status=res.status
      retryAfter=res.headers.get('Retry-After')

      if (res.ok) {
        let receipt:FieldObservationDeliveryReceipt
        try{receipt=acknowledgeFieldObservation(await res.json(),obs.id,inputHash)}
        catch(error){status=409;throw error}
        obs.syncedAt = new Date().toISOString()
        obs.deliveryReceipt=receipt
        obs.syncError = undefined
        obs.deliveryRetry=undefined
        await saveObservation(obs)
        synced++
        acknowledgedIds.push(receipt.id)
      } else {
        const err = (await res.json().catch(() => ({ error: 'Unknown error' }))) as { error?: string }
        obs.syncError = err.error || `HTTP ${res.status}`
        obs.deliveryRetry=fieldDeliveryFailure(obs.deliveryRetry,status,retryAfter)
        await saveObservation(obs)
        failed++
        errors.push(`${obs.station}: ${obs.syncError}`)
        halt=res.status===401||res.status===429||res.status>=500
      }
    } catch (err) {
      // Network error — will retry on next sync cycle
      obs.syncError = err instanceof Error ? err.message : 'Network error'
      obs.deliveryRetry=fieldDeliveryFailure(obs.deliveryRetry,status,retryAfter)
      await saveObservation(obs)
      failed++
      errors.push(`${obs.station}: ${obs.syncError}`)
      halt=status===undefined||status===429||status>=500
    }
    if(halt)break
  }

  return { synced, failed, errors,acknowledgedIds,deferred:unsynced.length-synced-failed }
}

// ─── Connectivity ──────────────────────────────────────────────────────────

export function isOnline(): boolean {
  return navigator.onLine
}

export function onConnectivityChange(callback: (online: boolean) => void): () => void {
  const handleOnline = () => callback(true)
  const handleOffline = () => callback(false)
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  return () => {
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
  }
}

// ─── Auto-sync ─────────────────────────────────────────────────────────────

let syncInterval: ReturnType<typeof setInterval> | null = null

export function startAutoSync(intervalMs = 30000, ownerId?: string): void {
  if (syncInterval) return
  const owner = ownerId?.trim()
  if (!owner) {
    // No owner means no delivery target. Do not install a listener that could
    // later flush an unattributed queue under whoever happens to be signed in.
    logger.warn('[fieldBookDB] Auto-sync was not started because no owning account is known.')
    return
  }

  // Sync immediately on start
  syncObservations(undefined, { ownerId: owner }).catch((err) => logger.error('[fieldBookDB] Auto-sync failed:', { error: err }))

  // Sync on connectivity restore
  const unsubscribe = onConnectivityChange((online) => {
    if (online) syncObservations(undefined, { ownerId: owner }).catch((err) => logger.error('[fieldBookDB] Online sync failed:', { error: err }))
  })

  // Sync periodically
  syncInterval = setInterval(() => {
    if (isOnline()) {
      syncObservations(undefined, { ownerId: owner }).catch((err) => logger.error('[fieldBookDB] Periodic sync failed:', { error: err }))
    }
  }, intervalMs)

  // Store unsubscribe for cleanup
  ;(startAutoSync as unknown as { _unsubscribe?: () => void })._unsubscribe = unsubscribe
}

export function stopAutoSync(): void {
  if (syncInterval) {
    clearInterval(syncInterval)
    syncInterval = null
  }
  const unsub = (startAutoSync as unknown as { _unsubscribe?: () => void })._unsubscribe
  if (unsub) {
    unsub()
    ;(startAutoSync as unknown as { _unsubscribe?: () => void })._unsubscribe = undefined
  }
}

// ─── Utility ───────────────────────────────────────────────────────────────

/** A random suffix that prefers a CSPRNG and keeps a legacy fallback. */
function randomIdSuffix(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined
  if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
    const bytes = cryptoObject.getRandomValues(new Uint8Array(4))
    return Array.from(bytes, byte => byte.toString(36).padStart(2, '0')).join('').slice(0, 7)
  }
  // Legacy engine without Web Crypto: keep the old, non-cryptographic shape.
  return Math.random().toString(36).slice(2, 9)
}

export function generateId(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID()
  }
  return `obs-${Date.now()}-${randomIdSuffix()}`
}

export async function getSyncStatus(projectId?:string, ownerId?:string): Promise<{ total: number; unsynced: number; synced: number }> {
  const owner = ownerId?.trim()
  if (ownerId !== undefined && !owner) return { total: 0, unsynced: 0, synced: 0 }
  const db = await getDB()
  const all = ((await db.getAll('observations')) as OfflineObservation[]).filter(obs=>!projectId||obs.projectId===projectId).filter(obs=>!owner||obs.ownerId===owner)
  const acknowledged=await Promise.all(all.map(hasAcknowledgedFieldObservation))
  const unsynced = all.filter((_,index)=>!acknowledged[index])
  return {
    total: all.length,
    unsynced: unsynced.length,
    synced: all.length - unsynced.length,
  }
}

// ─── Legacy ownerless observation review ───────────────────────────────────

/**
 * Ownerless captures from earlier builds are never silently attributed: an
 * explicit reviewer inspects the exact raw source and delivers it through the
 * recovery endpoint, which records an unknown-author acknowledgement.
 */
export interface LegacyObservationReview {
  /** Signed-in reviewer; the recovery route requires this exact account. */
  reviewedBy: string
  /** Hash of the exact source the reviewer inspected. */
  expectedSourceHash: string
  at?: string
}

const SOURCE_HASH = /^[a-f0-9]{64}$/

/** List ownerless rows still on this device so an operator can review them. */
export async function listUnattributedObservations(): Promise<OfflineObservation[]> {
  const db = await getDB()
  return ((await db.getAll('observations')) as OfflineObservation[]).filter(row => !row.ownerId?.trim())
}

export function legacyObservationSourceHash(observation: OfflineObservation): Promise<string> {
  return observationDeliveryHash(observation as unknown as Record<string, unknown>)
}

function assertLegacyReview(review: LegacyObservationReview): { reviewedBy: string; expectedSourceHash: string } {
  const reviewedBy = review.reviewedBy?.trim()
  if (!reviewedBy) throw new Error('A legacy review requires the signed-in reviewer.')
  if (!SOURCE_HASH.test(review.expectedSourceHash)) throw new Error('A legacy review requires the exact source hash that was inspected.')
  return { reviewedBy, expectedSourceHash: review.expectedSourceHash }
}

/** Record that a reviewer inspected the exact retained source. No owner is invented. */
export async function markLegacyObservationReviewed(id: string, review: LegacyObservationReview): Promise<OfflineObservation> {
  const { reviewedBy, expectedSourceHash } = assertLegacyReview(review)
  const db = await getDB()
  const existing = (await db.get('observations', id)) as OfflineObservation | undefined
  if (!existing) throw new Error('The retained observation was not found.')
  if (existing.ownerId?.trim()) throw new Error('This observation already has an owner; it is not a legacy row.')
  const sourceHash = await legacyObservationSourceHash(existing)
  if (sourceHash !== expectedSourceHash) throw new Error('The retained observation changed since review. Inspect the source again.')
  const reviewedAt = review.at ?? new Date().toISOString()
  if (!Number.isFinite(Date.parse(reviewedAt))) throw new Error('A legacy review requires a valid timestamp.')
  const updated: OfflineObservation = {
    ...existing,
    legacyReview: { version: 'unknown-author-v1', reviewedBy, reviewedAt, sourceHash },
  }
  await saveObservation(updated)
  return updated
}

/**
 * Deliver an exactly reviewed ownerless capture through the recovery route.
 * The local source is retained and only annotated with the server receipt.
 */
export async function syncLegacyObservation(id: string, review: LegacyObservationReview): Promise<FieldObservationSyncResult> {
  const { reviewedBy, expectedSourceHash } = assertLegacyReview(review)
  const db = await getDB()
  const stored = (await db.get('observations', id)) as OfflineObservation | undefined
  if (!stored) return { synced: 0, failed: 0, errors: ['The retained observation was not found.'], acknowledgedIds: [] }
  if (stored.ownerId?.trim()) return { synced: 0, failed: 0, errors: ['This observation has an owner; use the owner-scoped sync.'], acknowledgedIds: [] }
  const sourceHash = await legacyObservationSourceHash(stored)
  if (sourceHash !== expectedSourceHash || stored.legacyReview?.sourceHash !== sourceHash || stored.legacyReview.reviewedBy !== reviewedBy) {
    return { synced: 0, failed: 0, errors: ['Review the exact retained source before delivering it.'], acknowledgedIds: [] }
  }
  if (await hasAcknowledgedFieldObservation(stored)) return { synced: 0, failed: 0, errors: [], acknowledgedIds: [id] }

  const observation = { ...stored }
  let status: number | undefined
  let retryAfter: string | null = null
  try {
    const response = await fetch('/api/fieldbook/recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Metardu-Expected-User': reviewedBy },
      body: JSON.stringify({
        capture: offlineObservationSource(observation as unknown as Record<string, unknown>),
        acknowledgement: 'unknown-author-v1',
        sourceHash,
      }),
      signal: AbortSignal.timeout(15000),
    })
    status = response.status
    retryAfter = response.headers.get('Retry-After')
    if (response.ok) {
      const receipt = acknowledgeFieldObservation(await response.json(), id, sourceHash)
      observation.syncedAt = new Date().toISOString()
      observation.deliveryReceipt = receipt
      observation.syncError = undefined
      observation.deliveryRetry = undefined
      await saveObservation(observation)
      return { synced: 1, failed: 0, errors: [], acknowledgedIds: [id] }
    }
    const error = (await response.json().catch(() => ({ error: 'Unknown error' }))) as { error?: string }
    observation.syncError = error.error || `HTTP ${response.status}`
  } catch (error) {
    observation.syncError = error instanceof Error ? error.message : 'Network error'
  }
  observation.deliveryRetry = fieldDeliveryFailure(observation.deliveryRetry, status, retryAfter)
  await saveObservation(observation)
  return { synced: 0, failed: 1, errors: [`${observation.station}: ${observation.syncError}`], acknowledgedIds: [] }
}
