'use client';

/**
 * MobileObservationEntry — leveling, traverse and control reading entry with
 * photo capture, folded into the standard field collector.
 *
 * This is the capture session that used to live on /mobile/field, extracted
 * unchanged in behavior: offline-first IndexedDB queue (MetarduFieldDB),
 * auto-sync with retry/backoff to POST /api/fieldbook/sync, GNSS panel pull,
 * beacon photo capture, and legacy-device recovery for unknown-author records.
 * It is mounted by /field/collect for the leveling and traverse workflows so
 * surveyors have one collector surface instead of two pages.
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Bluetooth, MapPin, RefreshCw, Wifi, WifiOff, Plus, Satellite } from 'lucide-react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import type { CapturedBeaconPhoto } from '@/components/fieldbook/BeaconPhotoCapture'
import { offlineStorage, type FieldObservation } from '@/lib/mobile/offlineStorage'
import { syncService } from '@/lib/mobile/syncService'
import { prepareCapturedPhotoData } from '@/lib/mobile/capturedPhotoData'
import {
  UniversalMobileObservationForm,
} from '@/components/fieldbook/UniversalMobileObservationForm'
import { GNSSConnectionPanel } from '@/components/gnss/GNSSConnectionPanel'
import { useInstrumentStore } from '@/stores/instrumentStore'
import type { NMEAPosition } from '@/lib/gnss/nmea-parser'
import { logger } from '@/lib/logger'
import { LegacyDeviceRecovery } from '@/components/fieldbook/LegacyDeviceRecovery'
import type { FieldbookMethodId } from '@/lib/fieldbook/bookMethods'

// ─── Survey type metadata ───────────────────────────────────────

/** Display labels preserve the existing collector wording for the three book methods. */
const METHOD_LABELS: Record<FieldbookMethodId, string> = {
  leveling: 'Leveling',
  traverse: 'Traverse',
  control: 'Control',
  detail: 'Detail',
  gnss: 'GNSS',
  radiation: 'Radiation',
  stakeout: 'Stakeout',
}

/** Honest mapping into the offline record's narrower schema. */
function surveyTypeForMethod(method: FieldbookMethodId): FieldObservation['surveyType'] {
  if (method === 'leveling' || method === 'traverse' || method === 'gnss') return method
  return 'unspecified'
}

function surveyModeForMethod(method: FieldbookMethodId): FieldObservation['surveyMode'] {
  if (method === 'leveling' || method === 'traverse' || method === 'control') return method
  return undefined
}

function observationTypeForMethod(method: FieldbookMethodId): FieldObservation['observationType'] {
  if (method === 'leveling') return 'level'
  if (method === 'gnss') return 'gps'
  if (method === 'traverse' || method === 'radiation' || method === 'detail') return 'total_station'
  return 'manual'
}

export function MobileObservationSignedOut({ next }: { next: string }) {
  return (
    <p className="p-4 text-sm text-[var(--text-secondary)]">
      Sign in to access this account&rsquo;s device readings.{' '}
      <Link className="text-[var(--accent)] underline" href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link>
    </p>
  )
}

// ─── Main Component ─────────────────────────────────────────────

function MobileObservationContent({ projectId, ownerId }: { projectId: string; ownerId: string }) {
  // ─── State ────────────────────────────────────────────
  const [projectName, setProjectName] = useState('Unknown Project')
  const [isOnline, setIsOnline] = useState(true)
  const [isSyncing, setIsSyncing] = useState(false)
  const [pendingCount, setPendingCount] = useState<number | null>(null)
  const [failedCount, setFailedCount] = useState<number | null>(null)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  // Survey mode
  const [activeMethod, setActiveMethod] = useState<FieldbookMethodId>('traverse')
  const [showForm, setShowForm] = useState(false)
  const [showGNSS, setShowGNSS] = useState(false)

  // Observations
  const [recentObservations, setRecentObservations] = useState<FieldObservation[]>([])
  const [observationStatus, setObservationStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [statsError, setStatsError] = useState(false)
  const [reloadingDevice, setReloadingDevice] = useState(false)
  const deviceReads = useRef({ observations: 0, stats: 0 })

  // Instrument store
  const isConnected = useInstrumentStore((s) => s.status === 'connected' || s.status === 'streaming')

  // ─── Data loading ─────────────────────────────────────
  const loadProject = useCallback(async () => {
    try {
      const response = await fetch(`/api/project/${encodeURIComponent(projectId)}`, { cache: 'no-store' })
      if (!response.ok) return
      const body = (await response.json()) as { data?: { name?: unknown } }
      if (typeof body.data?.name === 'string' && body.data.name.trim()) setProjectName(body.data.name)
    } catch {
      // Project name stays descriptive; capture never depends on it.
    }
  }, [projectId])

  const loadObservations = useCallback(async () => {
    const ticket = ++deviceReads.current.observations
    setObservationStatus('loading')
    try {
      const observations = await offlineStorage.getFieldObservations(projectId, ownerId, 10)
      if (ticket === deviceReads.current.observations) { setRecentObservations(observations); setObservationStatus('ready') }
    } catch (error) {
      if (ticket === deviceReads.current.observations) { setRecentObservations([]); setObservationStatus('failed') }
      throw error
    }
  }, [projectId, ownerId])

  const loadStats = useCallback(async () => {
    const ticket = ++deviceReads.current.stats
    setPendingCount(null); setFailedCount(null); setStatsError(false)
    try {
      const stats = await offlineStorage.getStorageStats(ownerId)
      if (ticket === deviceReads.current.stats) { setPendingCount(stats.pendingSync); setFailedCount(stats.failedSync) }
    } catch (error) {
      if (ticket === deviceReads.current.stats) { setPendingCount(null); setFailedCount(null); setStatsError(true) }
      throw error
    }
  }, [ownerId])

  const reloadDevice = async () => {
    if (reloadingDevice) return
    setReloadingDevice(true)
    try { await Promise.allSettled([loadObservations(), loadStats()]) }
    finally { setReloadingDevice(false) }
  }

  // ─── Initialize ───────────────────────────────────────
  useEffect(() => {
    const reads = deviceReads.current
    loadProject()
    void loadObservations().catch(() => undefined)
    void loadStats().catch(() => undefined)

    setIsOnline(navigator.onLine)

    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    syncService.startAutoSync()

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      syncService.stopAutoSync()
      reads.observations++; reads.stats++
    }
  }, [loadProject, loadObservations, loadStats])

  // ─── Sync ─────────────────────────────────────────────
  const handleSync = async () => {
    if (!isOnline) return
    setIsSyncing(true)
    try {
      const { synced, failed } = await syncService.forceSync()
      if (synced > 0) setLastSync(new Date().toLocaleTimeString())
      const status = syncService.getSyncStatus()
      const delay = status.retryAt ? ` Retry after ${new Date(status.retryAt).toLocaleTimeString()}.` : ''
      setSyncMessage(status.message ? `${status.message}${delay}` : `${synced} records delivered.${failed > 0 ? ` ${failed} records need attention; device copies retained.` : ' Remaining queued records are retained on this device.'}`)
      await loadStats()
      await loadObservations()
    } catch {
      setSyncMessage('Could not complete delivery. Saved device records were retained; retry when the connection and device storage are available.')
    } finally {
      setIsSyncing(false)
    }
  }

  // ─── Observation handling ─────────────────────────────
  const handleAddObservation = useCallback(async (row: Record<string, string>, photos: CapturedBeaconPhoto[]) => {
    try {
      const optionalNumber = (value: string | undefined): number | undefined => {
        if (!value?.trim()) return undefined
        const parsed = Number(value)
        if (!Number.isFinite(parsed)) throw new Error('Entered measurements must be finite numbers; leave unknown readings blank.')
        return parsed
      }
      const pointName = row.station?.trim() || row.pointId?.trim() || row.shotPoint?.trim() || row.targetId?.trim() || row.soundingId?.trim()
      if (!pointName) throw new Error('Enter a station or point identifier before saving this observation.')

      const observationId = crypto.randomUUID()
      const observation: FieldObservation = {
        id: observationId,
        projectId,
        ownerId,
        pointName,
        pointId: row.pointId?.trim() || row.shotPoint?.trim() || row.targetId?.trim() || undefined,
        surveyType: surveyTypeForMethod(activeMethod),
        surveyMode: surveyModeForMethod(activeMethod),
        captureFormVersion: 1,
        rawForm: { ...row },
        observationSource: 'manual',
        observationType: observationTypeForMethod(activeMethod),
        northing: optionalNumber(row.northing || row.measuredNorthing),
        easting: optionalNumber(row.easting || row.measuredEasting),
        elevation: optionalNumber(row.elevation || row.height || row.measuredElevation),
        latitude: optionalNumber(row.latitude),
        longitude: optionalNumber(row.longitude),
        accuracy: undefined,
        instrumentHeight: optionalNumber(row.ih || row.instrumentHeight),
        rodHeight: optionalNumber(row.th || row.targetHeight),
        slopeDistance: optionalNumber(row.slopeDist || row.slopeDistance),
        verticalAngle: optionalNumber(row.vaDeg || row.verticalAngle),
        horizontalAngle: optionalNumber(row.horizontalAngle),
        backsightReading: optionalNumber(row.bs),
        intermediateReading: optionalNumber(row.is),
        foresightReading: optionalNumber(row.fs),
        // Retain bearing text in rawForm: this form has no declared DMS/decimal
        // encoding, so it cannot safely populate numeric horizontalAngle.
        notes: row.remarks || undefined,
      }

      const photoData = await prepareCapturedPhotoData(photos, projectId, {
        pointId: row.pointId?.trim() || row.shotPoint?.trim() || row.targetId?.trim() || pointName,
        pointName,
        observationClientId: observationId,
      })
      await offlineStorage.saveFieldObservationWithPhotos(observation, photoData)
    } catch (error) {
      logger.error('Save error:', { error: error })
      window.alert(error instanceof Error ? `Could not save the observation and its photos: ${error.message}` : 'Could not save the observation and its photos.')
      throw error
    }
    // A later delivery/read failure must not turn a committed capture into a
    // reported save failure and encourage the operator to record it twice.
    setSyncMessage('Saved on this device. Server delivery is pending.')
    try {
      if (isOnline) {
        const { synced } = await syncService.syncPending()
        if (synced > 0) setLastSync(new Date().toLocaleTimeString())
        const status = syncService.getSyncStatus()
        setSyncMessage(status.message ?? (synced > 0 ? `${synced} queued records delivered. Check the pending count for remaining work.` : 'Saved on this device. Server delivery is pending.'))
      }
      await loadObservations()
      await loadStats()
    } catch {
      setSyncMessage('Saved on this device. Delivery or queue refresh could not complete; your saved record was retained.')
    }
  }, [projectId, ownerId, activeMethod, isOnline, loadObservations, loadStats])

  // ─── Pull from instrument ─────────────────────────────
  const handlePullFromInstrument = useCallback(async (): Promise<Partial<Record<string, string>>> => {
    const latest = useInstrumentStore.getState().latestPoint
    if (!latest) return {}

    const reading: Partial<Record<string, string>> = {}
    if (typeof latest.northing === 'number' && Number.isFinite(latest.northing)) reading.northing = String(latest.northing)
    if (typeof latest.easting === 'number' && Number.isFinite(latest.easting)) reading.easting = String(latest.easting)
    if (typeof latest.elevation === 'number' && Number.isFinite(latest.elevation)) reading.elevation = String(latest.elevation)
    if (typeof latest.latitude === 'number' && Number.isFinite(latest.latitude)) reading.latitude = String(latest.latitude)
    if (typeof latest.longitude === 'number' && Number.isFinite(latest.longitude)) reading.longitude = String(latest.longitude)
    return reading
  }, [])

  // ─── GNSS position callback ───────────────────────────
  const handleGNSSPosition = useCallback((_pos: NMEAPosition) => {
    // The panel updates the instrument store; this hook remains for side effects.
  }, [])

  // ─── Render ───────────────────────────────────────────
  return (
    <div className="space-y-3">
      {/* Session controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
          <span className="truncate max-w-[220px] font-semibold text-[var(--text-primary)]">{projectName}</span>
          <span>
            Pending: <span className="font-mono text-amber-400">{pendingCount ?? 'Unknown'}</span>
          </span>
          {isConnected && (
            <span className="flex items-center gap-1 text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Instrument connected
            </span>
          )}
          {lastSync && <span>Last delivery: {lastSync}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowGNSS(!showGNSS)}
            className={`rounded-lg p-2 transition-colors ${
              isConnected
                ? 'bg-emerald-900/40 text-emerald-300 ring-1 ring-emerald-500/30'
                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]'
            }`}
            title="GNSS connection"
          >
            <Satellite className="h-4 w-4" />
          </button>
          <button
            onClick={handleSync}
            disabled={isSyncing || !isOnline}
            className={`rounded-lg p-2 transition-colors ${
              isSyncing ? 'bg-sky-900/40 text-sky-300' : isOnline ? 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]' : 'bg-rose-900/40 text-rose-300'
            }`}
            title="Deliver saved readings"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
          {isOnline ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-rose-400" />}
        </div>
      </div>

      {/* GNSS Panel */}
      {showGNSS && (
        <GNSSConnectionPanel
          onPosition={handleGNSSPosition}
          showProjectCrsNote={true}
          autoReconnect={true}
        />
      )}

      {failedCount !== null && failedCount > 0 && (
        <p className="text-xs text-amber-300">Needs review: {failedCount}. Device records retained. Review their sources before manual delivery; it retries up to 20 held records and respects the retry delay.</p>
      )}
      {(statsError || observationStatus === 'failed') && (
        <div className="space-y-2 rounded-xl border border-amber-800/50 p-3">
          <div role="alert" className="space-y-1 text-sm text-amber-300">
            {statsError && <p>Device queue status is unavailable. Counts remain unknown until a successful read.</p>}
            {observationStatus === 'failed' && <p>Device readings could not be loaded. No stored source was changed.</p>}
          </div>
          <button type="button" className="min-h-11 rounded border border-[var(--border-color)] px-3 text-sm" disabled={reloadingDevice || isSyncing} onClick={() => void reloadDevice()}>Reload device readings</button>
        </div>
      )}
      {syncMessage && <p role="status" className="text-xs text-[var(--text-secondary)]">{syncMessage}</p>}

      <Link
        href={`/fieldbook?project=${encodeURIComponent(projectId)}`}
        className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-color)] px-3 text-sm text-[var(--text-secondary)]"
      >
        Review delivered readings in Fieldbook →
      </Link>
      <p className="text-xs text-[var(--text-muted)]">Deliver readings first, then inspect and select their original sources to create a new draft book.</p>
      <LegacyDeviceRecovery actorId={ownerId} projectId={projectId} onRefresh={async () => { await loadObservations(); await loadStats() }} />

      {/* Survey Type Selector */}
      <div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">Reading type</div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(Object.entries(METHOD_LABELS) as [FieldbookMethodId, string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveMethod(key)}
              className={[
                'whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-medium transition-all',
                activeMethod === key
                  ? 'bg-[var(--accent)] text-black shadow-lg'
                  : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* New reading */}
      <button
        onClick={() => setShowForm(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-4 text-base font-semibold text-black shadow-lg transition-transform active:scale-[0.98]"
      >
        <Plus className="h-5 w-5" />
        New {METHOD_LABELS[activeMethod]} Reading
      </button>

      {/* Quick instrument read */}
      {isConnected && (
        <button
          onClick={() => setShowForm(true)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-900/10 py-3 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-900/20"
        >
          <Bluetooth className="h-4 w-4" />
          Pull from instrument →
        </button>
      )}

      {/* Recent Observations */}
      {recentObservations.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">Recent readings on this device</div>
          <div className="space-y-1.5">
            {recentObservations.map((obs) => (
              <div
                key={obs.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    obs.observationType === 'gps'
                      ? 'bg-sky-900/40 text-sky-300'
                      : obs.observationType === 'level'
                        ? 'bg-sky-900/40 text-sky-300'
                        : 'bg-purple-900/40 text-purple-300'
                  }`}>
                    {obs.observationType === 'gps' ? 'GPS' : obs.observationType === 'level' ? 'LV' : 'TS'}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">{obs.pointName}</p>
                    {!obs.ownerId && obs.deliveryReceipt?.legacyRecoveryReview && <p className="text-xs text-amber-300">Capture author unknown — recovery reviewed</p>}
                    <p className="text-xs text-[var(--text-muted)]">
                      {typeof obs.timestamp === 'number' && Number.isFinite(new Date(obs.timestamp).getTime()) ? new Date(obs.timestamp).toLocaleTimeString() : 'Capture time unknown'}
                    </p>
                  </div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                  obs.synced
                    ? 'bg-emerald-900/30 text-emerald-300'
                    : 'bg-amber-900/30 text-amber-300'
                }`}>
                  {obs.synced ? 'Delivered' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {observationStatus === 'ready' && recentObservations.length === 0 && (
        <div className="py-8 text-center">
          <MapPin className="mx-auto mb-3 h-10 w-10 text-[var(--text-muted)] opacity-40" />
          <p className="text-sm text-[var(--text-muted)]">No readings on this device yet</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Tap &ldquo;New Reading&rdquo; to start collecting data
          </p>
        </div>
      )}

      {/* Universal Mobile Observation Form (bottom sheet) */}
      {showForm && (
        <UniversalMobileObservationForm
          surveyType={activeMethod}
          stationName={recentObservations[0]?.pointName}
          onAdd={handleAddObservation}
          onClose={() => setShowForm(false)}
          lastStation={recentObservations[0]?.pointName}
          onPullInstrumentReading={isConnected ? handlePullFromInstrument : undefined}
        />
      )}
    </div>
  )
}

export default function MobileObservationEntry({ projectId }: { projectId: string }) {
  const session = useSession()
  const ownerId = session.data?.user.id
  if (session.status === 'loading') return <p role="status" className="p-4 text-sm text-[var(--text-muted)]">Checking your account…</p>
  if (session.status !== 'authenticated' || !ownerId) return <MobileObservationSignedOut next={`/field/collect?projectId=${encodeURIComponent(projectId)}`} />
  return (
    <Suspense fallback={<p role="status" className="p-4 text-sm text-[var(--text-muted)]">Preparing reading entry…</p>}>
      <MobileObservationContent key={`${ownerId}:${projectId}`} projectId={projectId} ownerId={ownerId} />
    </Suspense>
  )
}
