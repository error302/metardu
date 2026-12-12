/**
 * Owner-scoped persistence for the field station setup.
 *
 * The setup (station, instrument/target heights, backsight, environment) must
 * survive a reload or device restart, but it must never leak to another
 * account on a shared field device. It is keyed by project and carries the
 * recorded owner; a read for a different owner clears the stale record rather
 * than returning it. Without an owner nothing is read or written.
 *
 * localStorage is used deliberately: it is synchronous (the field collector's
 * setup action is synchronous), survives reload/restart, and is available in
 * every supported browser and in the native Capacitor WebView.
 */
import type { StationSetup } from './fieldSession'

const KEY_PREFIX = 'metardu.field.stationSetup.v1'
const STORE_VERSION = 1

interface StoredStationSetup {
  version: typeof STORE_VERSION
  ownerId: string
  projectId: string
  setup: StationSetup
  savedAt: string
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    // Storage can be disabled by policy; the session still works in memory.
    return null
  }
}

function storageKey(projectId: string): string {
  return `${KEY_PREFIX}:${projectId}`
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || isFiniteNumber(value)
}

function isStationSetup(value: unknown): value is StationSetup {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const setup = value as Partial<StationSetup>
  if (typeof setup.stationName !== 'string' || !setup.stationName.trim()) return false
  if (!isFiniteNumber(setup.instrumentHeight) || !isFiniteNumber(setup.targetHeight)) return false
  if (typeof setup.isControlPoint !== 'boolean') return false
  if (setup.backsightStation !== undefined && typeof setup.backsightStation !== 'string') return false
  if (setup.backsightBearing !== undefined) {
    const bearing = setup.backsightBearing as { deg?: unknown; min?: unknown; sec?: unknown }
    if (!isFiniteNumber(bearing.deg) || !isFiniteNumber(bearing.min) || !isFiniteNumber(bearing.sec)) return false
  }
  return isOptionalNumber(setup.temperature)
    && isOptionalNumber(setup.pressure)
    && isOptionalNumber(setup.easting)
    && isOptionalNumber(setup.northing)
    && isOptionalNumber(setup.elevation)
}

/**
 * Persist the setup for one owner and project. A different owner overwrites
 * the previous record, so the previous account's setup does not survive a
 * change of account on the same device.
 */
export function saveStationSetup(ownerId: string | undefined, projectId: string, setup: StationSetup): void {
  const owner = ownerId?.trim()
  const store = storage()
  if (!owner || !projectId || !store) return
  const record: StoredStationSetup = {
    version: STORE_VERSION,
    ownerId: owner,
    projectId,
    setup,
    savedAt: new Date().toISOString(),
  }
  try {
    store.setItem(storageKey(projectId), JSON.stringify(record))
  } catch {
    // A full or blocked store must not fabricate durability; the in-memory
    // session still holds the setup and capture continues.
  }
}

/** Read the setup for this owner, clearing a record left by another account. */
export function loadStationSetup(ownerId: string | undefined, projectId: string): StationSetup | null {
  const owner = ownerId?.trim()
  const store = storage()
  if (!owner || !projectId || !store) return null
  let raw: string | null
  try {
    raw = store.getItem(storageKey(projectId))
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredStationSetup>
    if (parsed.version !== STORE_VERSION || parsed.projectId !== projectId || typeof parsed.ownerId !== 'string' || !isStationSetup(parsed.setup)) {
      store.removeItem(storageKey(projectId))
      return null
    }
    if (parsed.ownerId !== owner) {
      // Another account used this device; do not hand its setup to this one.
      store.removeItem(storageKey(projectId))
      return null
    }
    return parsed.setup
  } catch {
    store.removeItem(storageKey(projectId))
    return null
  }
}

/** Remove the persisted setup, but only for the owner that recorded it. */
export function clearStationSetup(ownerId: string | undefined, projectId: string): void {
  const owner = ownerId?.trim()
  const store = storage()
  if (!owner || !projectId || !store) return
  try {
    const raw = store.getItem(storageKey(projectId))
    if (!raw) return
    const parsed = JSON.parse(raw) as Partial<StoredStationSetup>
    if (parsed.ownerId === owner) store.removeItem(storageKey(projectId))
  } catch {
    store.removeItem(storageKey(projectId))
  }
}
