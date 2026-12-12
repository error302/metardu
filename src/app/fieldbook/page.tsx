'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { trackFieldbookSave } from '@/lib/analytics/events'

// AUDIT FIX (H-003, 2026-07-27): useMemo to prevent infinite loop.
// Previously `const dbClient = createClient()` ran on every render, creating
// a new client object each time. useEffects with `[dbClient]` deps (lines
// 374, 390, 420) then re-ran on every render, triggering API calls in an
// infinite loop. (Confirmed on /fieldbook causing 100s of /api/db and
// /api/auth/session requests.)
// papaparse loaded dynamically on CSV export
// jsPDF loaded dynamically on PDF generation

import { createClient } from '@/lib/api-client/client'
import ErrorBoundary from '@/components/ErrorBoundary'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { computeLevelBook } from '@/lib/fieldbook/computeLevelBook'
import { logger } from '@/lib/logger'
import { bowditchAdjustment, forwardTraverse } from '@/lib/engine/traverse'
import { bearingToString, normalizeBearing, parseFieldAngle } from '@/lib/engine/angles'
import { polar3DWithHeights } from '@/lib/engine/polar'
import { isOnline, getPendingOperations, setupOnlineListener, syncPendingOperations, type ConflictRecord } from '@/lib/offline/syncQueue'
import { SyncConflictDialog } from '@/components/field/SyncConflictDialog'
import { getOfflineFieldbooks, saveFieldbookOffline } from '@/lib/offline/fieldbooks'
import { persistWorkingBook } from '@/lib/offline/saveWorkingBook'
import { listBookEdits, sendBookEdits, type BookSaveOrigin } from '@/lib/offline/bookEdits'
import { prepareWorkingBook } from '@/lib/fieldbook/openWorkingBook'
import type { ControlRow, ControlSetup, FieldbookAttachment, FieldbookSession, LevelRow, SavedFieldbook, TravRow } from './types'
import { EMPTY_FIELDBOOK_SESSION } from './types'
import { FieldbookSessionHeader } from '@/components/fieldbook/FieldbookSessionHeader'
import { FieldbookAttachments } from '@/components/fieldbook/FieldbookAttachments'
import type { LevelAuditEntry } from '@/components/fieldbook/LevelingBook'
import { FieldbookRecovery, type RecoveryBook } from '@/components/fieldbook/FieldbookRecovery'
import { FieldbookProjectPanel } from '@/components/fieldbook/FieldbookProjectPanel'
import { FieldbookCaptureImport } from '@/components/fieldbook/FieldbookCaptureImport'
import { FieldbookSourceReferences } from '@/components/fieldbook/FieldbookSourceReferences'
import { readCaptureReferences, captureReferenceColumns } from '@/lib/fieldbook/captureReferences'
import type { SourceImport } from '@/lib/fieldbook/captureDraft'
import type { CapturedBook } from '@/lib/fieldbook/captureBookClient'
import type { FieldbookTransfer } from '@/lib/fieldbook/transfer'
import { LevelingBook } from '@/components/fieldbook/LevelingBook'
import { TraverseBook } from '@/components/fieldbook/TraverseBook'
import { ControlBook } from '@/components/fieldbook/ControlBook'
import { MobileFieldbookShell } from '@/components/fieldbook/MobileFieldbookShell'
import { FieldbookMethodPicker } from '@/components/fieldbook/FieldbookMethodPicker'
import { MethodCaptureRoute } from '@/components/fieldbook/MethodCaptureRoute'
import { getFieldbookMethod, type FieldbookMethodId } from '@/lib/fieldbook/bookMethods'
import { type CapturedMeasurement } from '@/components/fieldbook/MobileMeasurementCapture'
import { GNSSRoverConnection } from '@/components/survey/GNSSRoverConnection'
import { NTRIPClientPanel } from '@/components/survey/NTRIPClientPanel'
import { GNSSQualityReport } from '@/components/survey/GNSSQualityReport'
import { FieldbookAuditDrawer } from '@/components/fieldbook/FieldbookAuditDrawer'
import type { CapturedBeaconPhoto } from '@/components/fieldbook/BeaconPhotoCapture'
import { offlineStorage } from '@/lib/mobile/offlineStorage'
import type { FieldObservation } from '@/lib/mobile/offlineStorage'
import { syncService } from '@/lib/mobile/syncService'
import { prepareCapturedPhotoData } from '@/lib/mobile/capturedPhotoData'
import { RealTimeQCPanel } from '@/components/survey/RealTimeQCPanel'
import { summarizeBookQuality } from '@/lib/fieldbook/qualitySummary'
import { InstrumentStreamBar, type StreamedReading, type SurveyType as StreamSurveyType } from '@/components/fieldbook/InstrumentStreamBar'
import { useAutoSave } from '@/hooks/useAutoSave'
import { useNotifications } from '@/hooks/useNotifications'
import { crossCheckAdjustedTraverse } from '@/lib/engine/calculationCrossCheck'

/** useIsMobile â€” SSR-safe media-query hook (lg breakpoint = 1024px). */
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(max-width: 1023px)')
    const onChange = (e: MediaQueryListEvent | MediaQueryList) => setIsMobile(e.matches)
    onChange(mq)
    if (mq.addEventListener) mq.addEventListener('change', onChange as (e: MediaQueryListEvent) => void)
    else mq.addListener(onChange as (e: MediaQueryListEvent) => void)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange as (e: MediaQueryListEvent) => void)
      else mq.removeListener(onChange as (e: MediaQueryListEvent) => void)
    }
  }, [])
  return isMobile
}


type FieldbookType = 'leveling' | 'traverse' | 'control'

type SaveStatus = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; when: string; pending?: boolean; message?: string } | { kind: 'error'; message: string }

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function asNumber(value: string): number | null {
  if (!value.trim() || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asBearing(bearingText: string): number | null {
  const parsed = parseFieldAngle(bearingText)
  return parsed === null ? null : normalizeBearing(parsed)
}

function niceNow() {
  return new Date().toISOString()
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
        active ? 'bg-amber-500/10 border-amber-500/40 text-amber-300' : 'bg-[color-mix(in_srgb,var(--bg-secondary)_40%,transparent)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-amber-500/30'
      } whitespace-nowrap`}
    >
      {children}
    </button>
  )
}

export default function DigitalFieldBookPage() {
  const { t } = useLanguage()
  const dbClient = useMemo(() => createClient(), [])
  const isMobile = useIsMobile()

  // â”€â”€ AUDIT FIX (2026-07-05): Wire notifications â”€â”€
  const { notify } = useNotifications()

  const [online, setOnline] = useState(true)
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false)
  const [entryRequest, setEntryRequest] = useState(0)

  const [type, setType] = useState<FieldbookType>('leveling')
  // No method is assumed: until the surveyor chooses one, only the picker is
  // shown and levelling is never implied by opening the fieldbook.
  const [method, setMethod] = useState<FieldbookMethodId | null>(null)
  const [projectId, setProjectId] = useState('')
  const [ownerId, setOwnerId] = useState<string | null>(null)
  const [sourceImport, setSourceImport] = useState<SourceImport | undefined>()
  const activeScope = useRef({ ownerId, projectId })
  activeScope.current = { ownerId, projectId }
  const preparedCapture = useRef<{ ownerId: string | null; projectId: string; bookId: string | null; snapshot: string } | null>(null)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [projectLoadAttempt, setProjectLoadAttempt] = useState(0)
  const [pendingCount, setPendingCount] = useState(0)
  const saveInProgress = useRef(false)
  // A method change is async (save first). The shell can report the same
  // choice twice (method + legacy survey type); dedupe the second report.
  const methodChangePending = useRef<FieldbookMethodId | null>(null)
  const bookIdRef = useRef<string | null>(null)
  const bookOrigin = useRef<BookSaveOrigin>({ kind: 'new' })
  const lastRetained = useRef<{ fingerprint: string; requestId: string; origin: BookSaveOrigin } | null>(null)
  const [recoveryKey, setRecoveryKey] = useState(0)
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([])

  useEffect(() => {
    const pid = new URLSearchParams(window.location.search).get('project')
    if (pid) setProjectId(pid)
  }, [])

  useEffect(() => {
    setOnline(isOnline())
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    const cleanup = setupOnlineListener(handleOnline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      cleanup()
    }
  }, [])

  const [name, setName] = useState('')
  const [readSnapshotKey, setReadSnapshotKey] = useState(0)
  const [fieldbookId, setFieldbookId] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'idle' })
  const [syncStatus, setSyncStatus] = useState<{ synced: number; failed: number; deferred?: number; conflicts?: number; unresolved?: { table: string; recordId: string; projectId?: string; localTimestamp: string }[] } | null>(null)
  // A conflict is a decision, not an error: hold the sync until the surveyor
  // chooses a side, then hand the answer back to the queue.
  const [conflictPrompt, setConflictPrompt] = useState<ConflictRecord | null>(null)
  const conflictResolver = useRef<((resolution: 'local' | 'remote') => void) | null>(null)

  /** Show the conflict and resolve once the surveyor picks a version. */
  const askAboutConflict = useCallback((conflict: ConflictRecord) => new Promise<'local' | 'remote'>(resolve => {
    conflictResolver.current = resolve
    setConflictPrompt(conflict)
  }), [])

  const resolveConflict = useCallback((resolution: 'local' | 'remote') => {
    setConflictPrompt(null)
    const resolve = conflictResolver.current
    conflictResolver.current = null
    resolve?.(resolution)
  }, [])

  const [openingRL, setOpeningRL] = useState('')
  const [closingRL, setClosingRL] = useState('')
  const [distanceKm, setDistanceKm] = useState('')
  const [levelMethod, setLevelMethod] = useState<'rise_and_fall' | 'height_of_collimation'>('rise_and_fall')
  const [levelRows, setLevelRows] = useState<LevelRow[]>([
    { id: crypto.randomUUID(), station: '', bs: '', is: '', fs: '', remarks: '' },
  ])
  // Field-book audit trail: rows are never deleted, only rejected with a
  // reason. Every entry is timestamped and user-stamped.
  const [levelAudit, setLevelAudit] = useState<LevelAuditEntry[]>([])
  const [levelSignOff, setLevelSignOff] = useState<{ name: string; date: string; confirmed: boolean } | null>(null)
  const [closureCoefficient, setClosureCoefficient] = useState('10')
  // One session header is shared by all three observation pages; attachments
  // are tagged with the page they belong to.
  const [session, setSession] = useState<FieldbookSession>(() => ({
    ...EMPTY_FIELDBOOK_SESSION,
    date: new Date().toISOString().slice(0, 10),
  }))
  const [attachments, setAttachments] = useState<FieldbookAttachment[]>([])
  const updateSession = useCallback((patch: Partial<FieldbookSession>) => {
    setSession((previous) => ({ ...previous, ...patch }))
  }, [])

  const [travMode, setTravMode] = useState<'open' | 'closed' | 'link'>('closed')
  const [startStation, setStartStation] = useState('')
  const [startE, setStartE] = useState('')
  const [startN, setStartN] = useState('')
  const [closeE, setCloseE] = useState('')
  const [closeN, setCloseN] = useState('')
  const [travRows, setTravRows] = useState<TravRow[]>([
    { id: crypto.randomUUID(), station: '', bearing: '', hclDeg: '', hclMin: '', hclSec: '', hcrDeg: '', hcrMin: '', hcrSec: '', slopeDist: '', vaDeg: '', vaMin: '', vaSec: '', ih: '', th: '', remarks: '' },
  ])

  const initialControlSetupId = useRef<string>(crypto.randomUUID()).current
  const [controlSetups, setControlSetups] = useState<ControlSetup[]>([
    {
      id: initialControlSetupId,
      station: { name: '', e: '', n: '', z: '' },
      rows: [{ id: crypto.randomUUID(), pointId: '', instrumentHeight: '', targetHeight: '', bearing: '', verticalAngle: '', slopeDistance: '', remarks: '' }],
    },
  ])
  const [activeControlSetupId, setActiveControlSetupId] = useState<string>(initialControlSetupId)

  const [planGenerating, setPlanGenerating] = useState(false)
  const [planStep, setPlanStep] = useState('')
  const [planResult, setPlanResult] = useState<{ success: boolean; downloadUrl?: string; error?: string } | null>(null)

  const handleDevelopFullPlan = async () => {
    if (!projectId) {
      alert('Please select a project first')
      return
    }
    
    setPlanGenerating(true)
    setPlanStep('Initializing...')
    setPlanResult(null)
    
    try {
      setPlanStep('Loading project data...')
      const response = await fetch('/api/plan/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          options: {
            adjustmentMethod: 'bowditch',
            includeVolumes: true,
            includeSettingOut: true,
          }
        })
      })
      
      const data = (await response.json()) as { error?: string; downloadUrl?: string }
      
      if (!response.ok) {
        throw new Error(data.error || 'Generation failed')
      }
      
      setPlanStep('Packaging results...')
      setPlanResult({ success: true, downloadUrl: data.downloadUrl })
    } catch (err: unknown) {
      setPlanResult({ success: false, error: err instanceof Error ? (err as Error).message : String(err) })
    } finally {
      setPlanGenerating(false)
      setPlanStep('')
    }
  }

  const activeControlSetup = useMemo(() => {
    return controlSetups.find((s) => s.id === activeControlSetupId) ?? controlSetups[0]
  }, [controlSetups, activeControlSetupId])

  const controlStation = useMemo(() => 
    activeControlSetup?.station ?? { name: '', e: '', n: '', z: '' }
  , [activeControlSetup])

  const controlRows = useMemo(() => 
    activeControlSetup?.rows ?? []
  , [activeControlSetup])
  const setControlStation = (next: { name: string; e: string; n: string; z: string } | ((p: { name: string; e: string; n: string; z: string }) => { name: string; e: string; n: string; z: string })) => {
    setControlSetups((prev) =>
      prev.map((s) => {
        if (s.id !== activeControlSetupId) return s
        const station = typeof next === 'function' ? next(s.station) : next
        return { ...s, station }
      })
    )
  }
  const setControlRows = (next: ControlRow[] | ((p: ControlRow[]) => ControlRow[])) => {
    setControlSetups((prev) =>
      prev.map((s) => {
        if (s.id !== activeControlSetupId) return s
        const rows = typeof next === 'function' ? next(s.rows) : next
        return { ...s, rows }
      })
    )
  }

  const panelRef = useRef<HTMLElement>(null)
  const [savedFieldbooks, setSavedFieldbooks] = useState<SavedFieldbook[]>([])

  useEffect(() => {
    let isMounted = true
    ;(async () => {
      setProjectsError(null)
      try {
        const session = await dbClient.auth.getSession()
        if (session.error) throw new Error('Session check could not be confirmed.')
        const sessUser = (session.data.session as Record<string, unknown> | null)?.user
        if (!sessUser) { if (isMounted) setProjectsError('Sign in online to load your projects.'); return }
        const checkedOwner = typeof (sessUser as { id?: unknown }).id === 'string' ? (sessUser as { id: string }).id : null
        if (!checkedOwner) throw new Error('Session owner could not be confirmed.')
        if (isMounted) {
          if (activeScope.current.ownerId && activeScope.current.ownerId !== checkedOwner) {
            setProjectsError('Your account changed. Your open book remains with its original owner. Export JSON before reloading under another account.')
            return
          }
          setOwnerId(checkedOwner)
        }
        const { data, error } = (await createClient({ expectedUserId: checkedOwner }).from('projects').select('id, name').order('created_at', { ascending: false })) as { data: { id: string; name: string }[] | null; error: unknown }
        if (isMounted) {
          if (!error && data) setProjects(data)
          else setProjectsError('Projects could not be loaded. Reconnect and reload before starting a new book.')
        }
      } catch { if (isMounted) setProjectsError('Connection lost. Your open book stays saved on this device â€” reconnect and tap retry.') }
    })()
    return () => {
      isMounted = false
    }
  }, [dbClient, projectLoadAttempt])

  useEffect(() => {
    let isMounted = true
    ;(async () => {
      try {
        const offline = ownerId ? await getOfflineFieldbooks(projectId, type, ownerId) : []
        if (isMounted) setSavedFieldbooks(offline)
      } catch {}

      if (!projectId || !ownerId || !isOnline()) return
      try {
        const { data, error } = (await createClient({ expectedUserId: ownerId })
          .from('fieldbooks')
          .select('id, user_id, project_id, type, name, data, updated_at, created_at')
          .eq('project_id', projectId)
          .eq('type', type)
          .order('updated_at', { ascending: false })) as { data: SavedFieldbook[] | null; error: unknown }
        if (!error && data && isMounted) {
          const queued = await getPendingOperations(projectId)
          const pendingIds = new Set(queued.filter(op => op.table === 'fieldbooks' && op.data.user_id === ownerId).map(op => String(op.data.id)))
          if (!isMounted) return
          setSavedFieldbooks((prev) => {
            const byId = new Map(prev.map((x) => [x.id, x]))
            for (const row of data as unknown as SavedFieldbook[]) {
              if (byId.get(row.id)?.localEditId || byId.has(row.id) && pendingIds.has(row.id)) continue
              byId.set(row.id, { ...row, _origin: 'server' })
            }
            return Array.from(byId.values()).sort((a, b) => String(b.updated_at ?? b.created_at ?? '').localeCompare(String(a.updated_at ?? a.created_at ?? '')))
          })
        }
      } catch {}
    })()
    return () => {
      isMounted = false
    }
  }, [projectId, type, dbClient, ownerId])

  useEffect(() => {
    return setupOnlineListener(async () => {
      try {
        const r = await syncPendingOperations(dbClient, { onConflict: askAboutConflict })
        setSyncStatus(r)
      } catch {}
    })
  }, [dbClient, askAboutConflict])

  const levelingComputed = useMemo(() => computeLevelBook({
    openingRL, closingRL, distanceKm, method: levelMethod, closureCoefficient,
    // Rejected rows stay in the book but are excluded from computation.
    rows: levelRows.filter((r) => !r.rejected),
  }), [openingRL, closingRL, distanceKm, levelMethod, closureCoefficient, levelRows])

  const traverseComputed = useMemo(() => {
    const startEasting = asNumber(startE)
    const startNorthing = asNumber(startN)
    if (startEasting === null || startNorthing === null) return { ok: false as const, errors: ['Start coordinates are required.'] }
    if (!startStation.trim()) return { ok: false as const, errors: ['Start station name is required.'] }

    const errors: string[] = []
    // Rejected rows stay visible (struck through) but never enter the geometry.
    const activeRows = travRows.filter((r) => !r.rejected)
    const stations = activeRows.map((r) => r.station.trim())
    const distances: number[] = []
    const bearings: number[] = []

    for (const r of activeRows) {
      if (!r.station.trim()) errors.push('All traverse rows must have a station name.')
      const d = r.slopeDist.trim() ? asNumber(r.slopeDist) : null
      if (d === null || d <= 0) errors.push(`Invalid distance at ${r.station || '(blank)'}`)
      else distances.push(d)
      const b = r.bearing.trim() ? asBearing(r.bearing) : null
      if (b === null) errors.push(`Invalid bearing at ${r.station || '(blank)'}`)
      else bearings.push(b)
    }

    if (errors.length) return { ok: false as const, errors }

    if (travMode === 'open') {
      return {
        ok: true as const,
        mode: 'open' as const,
        raw: forwardTraverse({
          start: { name: startStation.trim(), easting: startEasting, northing: startNorthing },
          stations,
          distances,
          bearings,
        }),
      }
    }

    let closingPoint: { easting: number; northing: number } | undefined
    if (travMode === 'closed') closingPoint = { easting: startEasting, northing: startNorthing }
    else {
      const e = asNumber(closeE)
      const n = asNumber(closeN)
      if (e === null || n === null) return { ok: false as const, errors: ['Closing coordinates are required for Link Traverse.'] }
      closingPoint = { easting: e, northing: n }
    }

    const points = [{ name: startStation.trim(), easting: startEasting, northing: startNorthing }, ...stations.map((s) => ({ name: s, easting: 0, northing: 0 }))]
    const adjusted = bowditchAdjustment({ points, distances, bearings, closingPoint })
    return { ok: true as const, mode: travMode, adjusted }
  }, [travMode, startStation, startE, startN, closeE, closeN, travRows])

  const controlComputed = useMemo(() => {
    const e0 = asNumber(controlStation.e)
    const n0 = asNumber(controlStation.n)
    const z0 = asNumber(controlStation.z)
    if (e0 === null || n0 === null || z0 === null) return { ok: false as const, errors: ['Control station coordinates are required.'] }

    const errors: string[] = []
    const rows = controlRows.filter((r) => !r.rejected).map((r) => {
      const bearingStr = typeof r.bearing === 'string' ? r.bearing : ''
      const vaStr = typeof r.verticalAngle === 'string' ? r.verticalAngle : ''
      const sdStr = typeof r.slopeDistance === 'string' ? r.slopeDistance : ''
      const ihStr = typeof r.instrumentHeight === 'string' ? r.instrumentHeight : ''
      const thStr = typeof r.targetHeight === 'string' ? r.targetHeight : ''
      const pointIdStr = typeof r.pointId === 'string' ? r.pointId : ''
      const b = asBearing(bearingStr)
      const v = parseFieldAngle(vaStr)
      const s = asNumber(sdStr)
      const hi = asNumber(ihStr)
      const ht = asNumber(thStr)
      if (!pointIdStr.trim()) errors.push('Point ID is required.')
      if (b === null) errors.push(`Invalid bearing at ${pointIdStr || '(blank)'}`)
      if (v === null) errors.push(`Invalid vertical angle at ${pointIdStr || '(blank)'}`)
      if (s === null || s <= 0) errors.push(`Invalid slope distance at ${pointIdStr || '(blank)'}`)
      if (hi === null || hi < 0) errors.push(`Invalid instrument height at ${pointIdStr || '(blank)'}`)
      if (ht === null || ht < 0) errors.push(`Invalid target height at ${pointIdStr || '(blank)'}`)

      const computed =
        b !== null && v !== null && s !== null && hi !== null && ht !== null
          ? polar3DWithHeights({ station: { easting: e0, northing: n0, elevation: z0 }, bearing: b, verticalAngle: v, slopeDistance: s, instrumentHeight: hi, targetHeight: ht })
          : null
      return { ...r, computed, bearingNum: b }
    })
    if (errors.length) return { ok: false as const, errors }
    return { ok: true as const, rows }
  }, [controlRows, controlStation])

  const currentComputed = type === 'leveling' ? levelingComputed : type === 'traverse' ? traverseComputed : controlComputed
  const qualitySummary = summarizeBookQuality(type === 'leveling' ? { type, computed: levelingComputed }
    : type === 'traverse' ? { type, computed: traverseComputed } : { type, computed: controlComputed })

  /** Compact read-only values for the mobile cards; the desktop books show the same numbers. */
  const mobileSummary = (() => {
    if (type === 'leveling') {
      if (!levelingComputed.ok) return { items: [], errors: levelingComputed.errors }
      const calc = levelingComputed.calc
      const hasForwardSight = calc.readings.slice(1).some((row) => row.is !== undefined || row.fs !== undefined)
      return {
        errors: [],
        items: [
          { label: 'Arithmetic', value: hasForwardSight ? (calc.arithmeticCheck ? 'Pass' : 'Fail') : 'Needs FS' },
          { label: 'Misclosure', value: !calc.closingRLProvided || !hasForwardSight ? 'Closing RL required' : `${calc.misclosure.toFixed(4)} m` },
          { label: 'Allowable', value: calc.allowableMisclosure === undefined ? 'Run length required' : `±${calc.allowableMisclosure.toFixed(4)} m` },
          { label: 'Verdict', value: !calc.closingRLProvided || !hasForwardSight ? '—' : calc.isAcceptable ? 'Pass' : 'Fail' },
        ],
      }
    }
    if (type === 'traverse') {
      if (!traverseComputed.ok) return { items: [], errors: traverseComputed.errors }
      if (traverseComputed.mode === 'open') {
        const legs = traverseComputed.raw.legs
        const last = legs[legs.length - 1]
        return {
          errors: [],
          items: [
            { label: 'Mode', value: 'Open' },
            { label: 'Legs', value: String(legs.length) },
            { label: 'End E', value: last ? last.easting.toFixed(3) : '—' },
            { label: 'End N', value: last ? last.northing.toFixed(3) : '—' },
          ],
        }
      }
      const adjusted = traverseComputed.adjusted
      return {
        errors: [],
        items: [
          { label: 'Linear misclosure', value: `${adjusted.linearError.toFixed(3)} m` },
          { label: 'Precision', value: Number.isFinite(adjusted.precisionRatio) ? `1:${Math.round(adjusted.precisionRatio).toLocaleString()}` : '1:∞' },
          { label: 'Grade', value: adjusted.precisionGrade },
          { label: 'Perimeter', value: `${adjusted.totalDistance.toFixed(3)} m` },
        ],
      }
    }
    if (!controlComputed.ok) return { items: [], errors: controlComputed.errors }
    return {
      errors: [],
      items: [
        { label: 'Setup', value: controlStation.name || 'Unnamed' },
        { label: 'Computed points', value: String(controlComputed.rows.length) },
        { label: 'Rejected', value: String(controlRows.filter((row) => row.rejected).length) },
        { label: 'Station E/N', value: `${controlStation.e || '—'} / ${controlStation.n || '—'}` },
      ],
    }
  })()

  // â”€â”€ AUDIT FIX (2026-07-05): Auto-save + QC notifications (wired AFTER state) â”€â”€
  // Content-based snapshot: include the actual editable state (not just row
  // counts) so edits *inside* a row trigger auto-save, not only add/remove.
  const autoSaveData = useMemo(() => ({
    type, name, projectId, sourceImport,
    session, attachments, closureCoefficient,
    openingRL, closingRL, distanceKm, levelMethod, levelRows,
    travMode, startStation, startE, startN, closeE, closeN, travRows,
    controlSetups,
  }), [type, name, projectId, sourceImport, session, attachments, closureCoefficient, openingRL, closingRL, distanceKm, levelMethod, levelRows, travMode, startStation, startE, startN, closeE, closeN, travRows, controlSetups])

  const latestEditable = useRef(autoSaveData)
  latestEditable.current = autoSaveData

  const rowHasContent = (row: Record<string, unknown>) => Object.entries(row).some(([key, value]) => key !== 'id' && typeof value === 'string' && value.trim())
  const hasSessionContent = Object.entries(session).some(([key, value]) => key !== 'units' && key !== 'date' && typeof value === 'string' && value.trim())
  const hasBookContent = !!fieldbookId || !!name.trim() || !!sourceImport || attachments.length > 0 || hasSessionContent || (type === 'leveling'
    ? [openingRL, closingRL, distanceKm].some(value => value.trim()) || levelRows.some(rowHasContent)
    : type === 'traverse' ? [startStation, startE, startN, closeE, closeN].some(value => value.trim()) || travRows.some(rowHasContent)
      : controlSetups.some(setup => Object.values(setup.station).some(value => value.trim()) || setup.rows.some(rowHasContent)))

  const { resetFailureDelay } = useAutoSave({
    data: autoSaveData,
    readSnapshotKey,
    onSave: async () => {
      if (projectId) {
        const saved = await handleSave()
        if (!saved) throw new Error('Fieldbook could not be saved. Your current edits are still open.')
      }
    },
    interval: 30000,
    enabled: !!projectId && !!ownerId && hasBookContent,
  })

  function currentDataPayload() {
    const references = sourceImport ? { sourceImport } : {}
    const shared = { session, attachments, ...references }
    if (type === 'leveling') return { method: levelMethod, openingRL, closingRL, distanceKm, closureCoefficient, rows: levelRows, ...shared }
    if (type === 'traverse') return { mode: travMode, startStation, startE, startN, closeE, closeN, rows: travRows, ...shared }
    return { activeSetupId: activeControlSetupId, setups: controlSetups, ...shared }
  }

  /**
   * Choose the method this book records. Unsaved work is saved first, then the
   * open book identity is cleared. Only a book method maps onto the existing
   * observation `type`; a capture-only method is never treated as a book.
   */
  async function changeMethod(next: FieldbookMethodId) {
    if (next === method || next === methodChangePending.current || saveInProgress.current) return
    const descriptor = getFieldbookMethod(next)
    if (!descriptor) return
    methodChangePending.current = next
    try {
      if (projectId && !(await saveBeforeLeaving())) return
      clearBook({ keepSession: true })
      setMethod(next)
      if (descriptor.family === 'book' && descriptor.rows) {
        setType(descriptor.rows === 'level' ? 'leveling' : descriptor.rows === 'traverse' ? 'traverse' : 'control')
      }
      bookIdRef.current = null
      setFieldbookId(null)
      setName('')
      setSaveStatus({ kind: 'idle' })
      setSyncStatus(null)
    } finally {
      methodChangePending.current = null
    }
  }

  function loadFieldbook(entry: SavedFieldbook, origin: BookSaveOrigin = { kind: 'unknown' }, readingRetainedSnapshot = false) {
    const references = readCaptureReferences(entry.data || {}, projectId)
    setSourceImport(references)
    bookIdRef.current = entry.id
    bookOrigin.current = origin
    lastRetained.current = null
    setFieldbookId(entry.id)
    setType(entry.type)
    // A saved book always has a book type, so the picker reflects it.
    setMethod(entry.type)
    setSaveStatus({ kind: 'idle' })
    setName(entry.name || '')
    const data: Record<string, unknown> = entry.data || {}

    // Session header and attachments are shared by every observation page and
    // survive switching tabs within the same book.
    const savedSession = (data.session && typeof data.session === 'object' ? data.session : {}) as Partial<FieldbookSession>
    setSession({
      ...EMPTY_FIELDBOOK_SESSION,
      ...Object.fromEntries(
        Object.entries(savedSession).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      ),
      units: savedSession.units === 'feet' ? 'feet' : 'metres',
    })
    const savedAttachments = Array.isArray(data.attachments) ? (data.attachments as FieldbookAttachment[]) : []
    setAttachments(savedAttachments.filter((item) =>
      item && typeof item === 'object' && typeof item.dataUrl === 'string' && typeof item.id === 'string'))
    setClosureCoefficient(data.closureCoefficient !== undefined && data.closureCoefficient !== null
      ? String(data.closureCoefficient)
      : '10')

    // Hydrate a station object from unknown saved data, with per-field defaults.
    const controlStationFrom = (val: unknown) => {
      const s = (val ?? {}) as { name?: string; e?: string; n?: string; z?: string }
      return { name: String(s.name ?? 'STN'), e: String(s.e ?? ''), n: String(s.n ?? ''), z: String(s.z ?? '') }
    }

    if (entry.type === 'leveling') {
      setLevelMethod(data.method === 'height_of_collimation' ? 'height_of_collimation' : 'rise_and_fall')
      setOpeningRL(String(data.openingRL ?? ''))
      setClosingRL(data.closingRL !== undefined && data.closingRL !== null ? String(data.closingRL) : '')
      setDistanceKm(String(data.distanceKm ?? ''))
      const rowsSource = Array.isArray(data.rows) ? (data.rows as LevelRow[]) : []
      setLevelRows(rowsSource.map((r) => ({ ...r, id: r.id || crypto.randomUUID() })))
    } else if (entry.type === 'traverse') {
      const mode = data.mode === 'open' ? 'open' : data.mode === 'link' ? 'link' : 'closed'
      setTravMode(mode)
      setStartStation(String(data.startStation ?? ''))
      setStartE(String(data.startE ?? ''))
      setStartN(String(data.startN ?? ''))
      setCloseE(String(data.closeE ?? ''))
      setCloseN(String(data.closeN ?? ''))
      const rowsSource = Array.isArray(data.rows) ? (data.rows as TravRow[]) : []
      setTravRows(rowsSource.map((r) => ({ ...r, id: r.id || crypto.randomUUID() })))
    } else if (entry.type === 'control') {
      const setupsRaw = Array.isArray(data.setups) ? (data.setups as ControlSetup[]) : null
      if (setupsRaw && setupsRaw.length > 0) {
        const setups: ControlSetup[] = setupsRaw.map((s) => ({
          id: String(s.id || crypto.randomUUID()),
          station: controlStationFrom(s.station),
          rows: (s.rows ?? []).map((r) => ({ ...r, id: r.id || crypto.randomUUID() })),
        }))
        setControlSetups(setups)
        const preferred = String(data.activeSetupId ?? setups[0].id)
        setActiveControlSetupId(setups.some((x) => x.id === preferred) ? preferred : setups[0].id)
      } else {
        // Backward compatibility: older payloads stored a single station + rows.
        const id = crypto.randomUUID()
        const rowsSource = Array.isArray(data.rows) ? (data.rows as ControlRow[]) : []
        setControlSetups([
          {
            id,
            station: controlStationFrom(data.station),
            rows: rowsSource.map((r) => ({ ...r, id: r.id || crypto.randomUUID() })),
          },
        ])
        setActiveControlSetupId(id)
      }
    }

    if (readingRetainedSnapshot) setReadSnapshotKey(value => value + 1)
    panelRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function openSavedFieldbook(entry: SavedFieldbook) {
    if (!ownerId || entry.user_id && entry.user_id !== ownerId || entry.project_id && entry.project_id !== projectId) throw new Error('This retained book belongs to a different account or project.')
    const scope = { ...activeScope.current }, editable = JSON.stringify(latestEditable.current)
    const { book, origin, warning } = await prepareWorkingBook(ownerId, projectId, entry, isOnline())
    if (scope.ownerId !== activeScope.current.ownerId || scope.projectId !== activeScope.current.projectId || editable !== JSON.stringify(latestEditable.current)) throw new Error('The open book changed while loading. Save the latest edits before switching.')
    loadFieldbook(book, origin, true)
    if (warning) setSaveStatus({ kind: 'error', message: warning })
  }

  async function openRecoveryBook(book: RecoveryBook, revision?: string, asNew = false) {
    if (book.user_id !== ownerId || book.project_id !== projectId) throw new Error('This recovery snapshot belongs to another account or project.')
    if (!(await saveBeforeLeaving())) throw new Error('Save the current book before opening a recovery snapshot.')
    if (asNew) {
      loadFieldbook({ ...book, id: crypto.randomUUID(), localEditId: undefined }, { kind: 'new' })
      return
    }
    if (revision !== undefined) loadFieldbook(book, { kind: 'revision', revision })
    else await openSavedFieldbook(book)
  }

  async function handleSyncNow() {
    setSyncStatus(null)
    try {
      const r = await syncPendingOperations(dbClient, { onConflict: askAboutConflict })
      if (ownerId && projectId) {
        const edits = await listBookEdits(ownerId, projectId)
        const delivered = await sendBookEdits(ownerId, projectId, edits.filter(item => !item.result).map(item => item.edit.requestId))
        // Deferred edits are retained on this device for a later attempt;
        // they are not failures and must not raise the error banner (SW-008).
        r.synced += delivered.synced; r.failed += delivered.failed; r.deferred = (r.deferred ?? 0) + delivered.deferred
      }
      setSyncStatus(r)
      await refreshPendingCount()
    } catch {
      setSyncStatus({ synced: 0, failed: 1 })
    }
  }

  async function saveBeforeLeaving(): Promise<boolean> {
    if (!hasBookContent) return true
    const snapshot = JSON.stringify(autoSaveData)
    if (!(await handleSave())) return false
    if (JSON.stringify(latestEditable.current) !== snapshot) {
      setSaveStatus({ kind: 'error', message: 'The book changed while saving. Save the latest edits before switching.' })
      return false
    }
    return true
  }

  async function refreshPendingCount() {
    setRecoveryKey(value => value + 1)
  }

  async function handleSave(dataOverride?: Record<string, unknown>): Promise<boolean> {
    if (saveInProgress.current) return false
    if (!projectId) {
      setSaveStatus({ kind: 'error', message: 'Select a project to save.' })
      return false
    }

    setSaveStatus({ kind: 'saving' })
    const now = niceNow()

    // An internal coordinate identity is separate from field/project acceptance.
    // Raw work is retained even when that identity fails.
    if (!dataOverride && type === 'traverse' && traverseComputed.ok && traverseComputed.mode !== 'open') {
      const easting = asNumber(startE), northing = asNumber(startN)
      const check = easting === null || northing === null ? null
        : crossCheckAdjustedTraverse({ easting, northing }, traverseComputed.adjusted)
      if (check && !check.passed) notify({
        title: 'QC Warning: Coordinate Consistency Failed', body: check.message, type: 'qc_fail',
      })
    }

    // Retain the signed-in owner while temporarily offline; never invent an owner.
    const userId = ownerId
    if (!userId) {
      setSaveStatus({ kind: 'error', message: 'Sign in online before saving. Export JSON to keep a copy of your open book.' })
      return false
    }
    saveInProgress.current = true
    const id = bookIdRef.current ?? crypto.randomUUID()
    bookIdRef.current = id

    const record = {
      id,
      project_id: projectId,
      user_id: userId,
      type,
      name: name.trim() || `${type.toUpperCase()} Field Book`,
      data: dataOverride ?? currentDataPayload(),
      updated_at: now,
    }

    try {
      const fingerprint = JSON.stringify({ id, projectId, userId, type, name: record.name, data: record.data })
      const previous = lastRetained.current
      const origin = previous?.fingerprint === fingerprint ? previous.origin : bookOrigin.current
      const result = await persistWorkingBook(userId, record, origin, isOnline(), previous?.fingerprint === fingerprint ? previous.requestId : undefined)
      if (activeScope.current.ownerId !== userId || activeScope.current.projectId !== projectId || bookIdRef.current !== id) return false
      bookOrigin.current = { kind: 'operation', requestId: result.requestId }
      lastRetained.current = { fingerprint, requestId: result.requestId, origin }
      setFieldbookId(id)
      setSaveStatus({ kind: 'saved', when: now, ...result })
      setSavedFieldbooks(prev => [{ ...record, localEditId: result.requestId, _origin: 'device' }, ...prev.filter(book => book.id !== id)])
      await refreshPendingCount()
      resetFailureDelay()
      return true
    } catch (e: unknown) {
      setSaveStatus({ kind: 'error', message: e instanceof Error ? e.message : 'Save failed. Export JSON to keep a copy.' })
      return false
    } finally {
      saveInProgress.current = false
    }
  }

  async function importBook(book: FieldbookTransfer) {
    if (!projectId) throw new Error('Choose a project before importing.')
    readCaptureReferences(book.data, projectId)
    if (!(await saveBeforeLeaving())) throw new Error('Save the current book before importing. It has not been replaced.')
    // File IDs and project IDs never control database identity or ownership.
    const id = crypto.randomUUID()
    loadFieldbook({ id, name: book.name, type: book.type, data: book.data }, { kind: 'new' })
    bookIdRef.current = id
    setFieldbookId(null)
    setSaveStatus({ kind: 'idle' })
  }

  // Rows are never deleted. Rejection requires a reason, excludes the row from
  // computation, and appends to the audit trail. Restoration is audited too.
  function rejectLevelRow(rowId: string, reason: string) {
    const at = new Date().toISOString()
    const by = ownerId ?? 'unknown'
    setLevelRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: true, rejectedReason: reason, rejectedAt: at, rejectedBy: by } : x)))
    setLevelAudit((p) => [...p, { id: crypto.randomUUID(), rowId, at, by, action: 'rejected', reason }])
  }

  function restoreLevelRow(rowId: string) {
    const at = new Date().toISOString()
    const by = ownerId ?? 'unknown'
    setLevelRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: false, rejectedReason: undefined, rejectedAt: undefined, rejectedBy: undefined } : x)))
    setLevelAudit((p) => [...p, { id: crypto.randomUUID(), rowId, at, by, action: 'restored' }])
  }

  const rejectionStamp = () => ({ at: new Date().toISOString(), by: ownerId ?? 'unknown' })

  function rejectTravRow(rowId: string, reason: string) {
    const { at, by } = rejectionStamp()
    setTravRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: true, rejectedReason: reason, rejectedAt: at, rejectedBy: by } : x)))
  }

  function restoreTravRow(rowId: string) {
    setTravRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: false, rejectedReason: undefined, rejectedAt: undefined, rejectedBy: undefined } : x)))
  }

  function rejectControlRow(rowId: string, reason: string) {
    const { at, by } = rejectionStamp()
    setControlRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: true, rejectedReason: reason, rejectedAt: at, rejectedBy: by } : x)))
  }

  function restoreControlRow(rowId: string) {
    setControlRows((p) => p.map((x) => (x.id === rowId ? { ...x, rejected: false, rejectedReason: undefined, rejectedAt: undefined, rejectedBy: undefined } : x)))
  }

  function clearBook(options: { keepSession?: boolean } = {}) {    setSourceImport(undefined)
    bookIdRef.current = null
    bookOrigin.current = { kind: 'new' }
    lastRetained.current = null
    setFieldbookId(null)
    setName('')
    setLevelRows([])
    setLevelAudit([])
    setLevelSignOff(null)
    setTravRows([])
    setOpeningRL('')
    setClosingRL('')
    setDistanceKm(''); setStartStation('')
    setStartE(''); setStartN(''); setCloseE(''); setCloseN('')
    const setupId = crypto.randomUUID()
    setControlSetups([{ id: setupId, station: { name: '', e: '', n: '', z: '' }, rows: [] }])
    setActiveControlSetupId(setupId)
    setClosureCoefficient('10')
    if (!options.keepSession) {
      setSession({ ...EMPTY_FIELDBOOK_SESSION, date: new Date().toISOString().slice(0, 10) })
      setAttachments([])
    }
    setSaveStatus({ kind: 'idle' })
  }

  async function newBook() {
    if (await saveBeforeLeaving()) clearBook()
  }

  async function changeProject(next: string) {
    if (next === projectId || saveInProgress.current) return
    // The workspace asks the surveyor to save before switching; an existing
    // book's ID must never be carried into a different project.
    if (projectId && !(await saveBeforeLeaving())) return
    if (projectId) clearBook()
    setSaveStatus({ kind: 'idle' })
    setSyncStatus(null)
    setProjectId(next)
  }

  function exportJSON() {
    const payload = { version: 1, id: fieldbookId, type, name: name.trim() || `${type.toUpperCase()} Field Book`, projectId, createdAt: new Date().toISOString(), data: currentDataPayload() }
    downloadBlob(`metardu-fieldbook-${type}.json`, new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  }

   async function exportCSV() {
     let rows: Array<Record<string, string | boolean | undefined>> = []
     if (type === 'leveling') {
       rows = levelRows.map((r) => ({ Station: r.station, BS: r.bs, IS: r.is, FS: r.fs, OpeningRL: openingRL, ClosingRL: closingRL, DistanceKm: distanceKm, Method: levelMethod, Remarks: r.remarks, ...(r.rejected ? { Rejected: true, RejectedReason: r.rejectedReason ?? '' } : {}), ...captureReferenceColumns(sourceImport, r) }))
     } else if (type === 'traverse') {
       rows = travRows.map((r) => ({ Station: r.station, Bearing: r.bearing, SlopeDist: r.slopeDist, FaceLeftDeg: r.hclDeg, FaceLeftMin: r.hclMin, FaceLeftSec: r.hclSec, FaceRightDeg: r.hcrDeg, FaceRightMin: r.hcrMin, FaceRightSec: r.hcrSec, VerticalDeg: r.vaDeg, VerticalMin: r.vaMin, VerticalSec: r.vaSec, IH: r.ih, TH: r.th, StartStation: startStation, StartE: startE, StartN: startN, CloseE: closeE, CloseN: closeN, Mode: travMode, Remarks: r.remarks, ...captureReferenceColumns(sourceImport, r) }))
     } else if (type === 'control') {
       rows = controlSetups.flatMap((setup) =>
         setup.rows.map((r) => ({
           SetupID: setup.id,
           Station: setup.station.name,
           StationE: setup.station.e, StationN: setup.station.n, StationRL: setup.station.z,
           PointID: r.pointId,
           IH: r.instrumentHeight,
           TH: r.targetHeight,
           Bearing: r.bearing,
           VAngle: r.verticalAngle,
           SlopeDist: r.slopeDistance,
           Remarks: r.remarks,
           ...captureReferenceColumns(sourceImport, r),
         }))
       )
     }

     if (!rows.some(row => String(row.Station ?? row.PointID ?? '').trim())) throw new Error('Add an observation before exporting CSV. JSON can back up an empty setup.')
     const Papa = (await import('papaparse')).default
     const columns = Array.from(new Set(rows.flatMap(row => Object.keys(row))))
     downloadBlob(`metardu-fieldbook-${type}.csv`, new Blob([Papa.unparse(rows, { columns, escapeFormulae: true })], { type: 'text/csv' }))
   }

  async function exportPDF() {
    if (!currentComputed.ok) throw new Error('Complete the survey setup before exporting a calculated PDF. JSON and CSV keep your raw observations.')
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const title = name.trim() || `${type.toUpperCase()} Field Book`
    doc.setFontSize(14)
    doc.text('METARDU — Digital Field Book', 14, 14)
    doc.setFontSize(11)
    doc.text(title, 14, 22)
    doc.setFontSize(9)
    doc.text(`Type: ${type}   Project: ${projectId || '—'}   Generated: ${new Date().toLocaleString()}`, 14, 28)
    // Shared session header — recorded conditions, not a certification.
    doc.text(`Date: ${session.date || '—'}   Party: ${session.party || '—'}   Weather: ${session.weather || '—'}`, 14, 34, { maxWidth: 180 })
    doc.text(`Instrument: ${[session.instrumentMake, session.instrumentModel].filter(Boolean).join(' ') || '—'}   Serial: ${session.instrumentSerial || '—'}`, 14, 39, { maxWidth: 180 })
    doc.text(`Calibration: ${session.calibrationDate || '—'} (${session.calibrationReference || 'no reference recorded'})   Units: ${session.units}   CRS: ${session.crs || 'project declared grid'}`, 14, 44, { maxWidth: 180 })
    doc.text('Session details are declared field conditions, not a certification of accuracy.', 14, 49, { maxWidth: 180 })
    const tableStartY = 54

    if (type === 'leveling') {
      // Pair active observations with results in book order; rejected rows never
      // receive computed values even though they remain in the book.
      const activeLevelRows = levelRows.filter((row) => !row.rejected)
      const readings = levelingComputed.ok ? levelingComputed.calc.readings.slice(1) : []
      autoTable(doc, {
        startY: tableStartY,
        head: [['Station', 'BS', 'IS', 'FS', 'Rise', 'Fall', 'RL', 'Remarks']],
        body: activeLevelRows.map((row, index) => {
          const result = readings[index]
          return [row.station, row.bs, row.is, row.fs, result?.rise ?? '', result?.fall ?? '', result?.reducedLevel ?? '', row.remarks]
        }),
        styles: { fontSize: 8 },
        columnStyles: { 7: { cellWidth: 65 } },
      })
      if (levelingComputed.ok) {
        const calc = levelingComputed.calc
        const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStartY) + 5
        doc.setFontSize(9)
        doc.text(
          `Misclosure: ${calc.closingRLProvided ? `${calc.misclosure.toFixed(4)} m` : 'closing RL not provided'}   Allowable (±${closureCoefficient || '10'}√K mm, K in km): ${calc.allowableMisclosure === undefined ? 'run length required' : `${calc.allowableMisclosure.toFixed(4)} m`}   Verdict: ${!calc.closingRLProvided ? '—' : calc.isAcceptable ? 'PASS' : 'FAIL'}`,
          14, y, { maxWidth: 180 },
        )
      }
      const rejected = levelRows.filter((row) => row.rejected)
      if (rejected.length) {
        const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStartY) + 9
        autoTable(doc, {
          startY: y,
          head: [['Rejected station', 'Reason', 'Rejected by', 'Rejected at']],
          body: rejected.map((row) => [row.station || '—', row.rejectedReason ?? '—', row.rejectedBy ?? '—', row.rejectedAt ?? '—']),
          styles: { fontSize: 7 },
        })
      }
    } else if (type === 'traverse') {
      autoTable(doc, {
        startY: tableStartY,
        head: [['Station', 'Bearing', 'Distance', 'Lat (ΔN)', 'Dep (ΔE)', 'Easting', 'Northing', 'Remarks']],
        body: (() => {
          if (!traverseComputed.ok) return []
          if (traverseComputed.mode === 'open') return traverseComputed.raw.legs.map((l) => [l.to, l.bearingDMS, l.distance, l.deltaN, l.deltaE, l.easting, l.northing, ''])
          return traverseComputed.adjusted.legs.map((l) => [l.to, l.bearingDMS, l.distance, l.adjDeltaN, l.adjDeltaE, l.adjEasting, l.adjNorthing, ''])
        })(),
        styles: { fontSize: 8 },
      })
      if (traverseComputed.ok && traverseComputed.mode !== 'open') {
        const adjusted = traverseComputed.adjusted
        const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStartY) + 5
        doc.setFontSize(9)
        doc.text(`Linear misclosure: ${adjusted.linearError.toFixed(4)} m   Precision: ${Number.isFinite(adjusted.precisionRatio) ? `1:${Math.round(adjusted.precisionRatio)}` : '1:∞'}   Grade: ${adjusted.precisionGrade}`, 14, y, { maxWidth: 180 })
      }
      const rejected = travRows.filter((row) => row.rejected)
      if (rejected.length) {
        const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStartY) + 9
        autoTable(doc, {
          startY: y,
          head: [['Rejected station', 'Reason', 'Rejected by', 'Rejected at']],
          body: rejected.map((row) => [row.station || '—', row.rejectedReason ?? '—', row.rejectedBy ?? '—', row.rejectedAt ?? '—']),
          styles: { fontSize: 7 },
        })
      }
    } else if (type === 'control') {
      let y = tableStartY
      for (const setup of controlSetups) {
        const e0 = asNumber(setup.station.e)
        const n0 = asNumber(setup.station.n)
        const z0 = asNumber(setup.station.z)

        doc.setFontSize(10)
        doc.text(
          `Station: ${setup.station.name}   E: ${setup.station.e}   N: ${setup.station.n}   RL: ${setup.station.z}`,
          14,
          y
        )
        y += 4

        const body = (() => {
          if (e0 === null || n0 === null || z0 === null) return []
          return setup.rows.filter((row) => !row.rejected).map((r) => {
            const str = (v: unknown) => (typeof v === 'string' ? v : '')
            const b = asBearing(str(r.bearing))
            const v = asNumber(str(r.verticalAngle))
            const s = asNumber(str(r.slopeDistance))
            const hi = asNumber(str(r.instrumentHeight))
            const ht = asNumber(str(r.targetHeight))
            const computed =
              b !== null && v !== null && s !== null && hi !== null && ht !== null
                ? polar3DWithHeights({
                    station: { easting: e0, northing: n0, elevation: z0 },
                    bearing: b,
                    verticalAngle: v,
                    slopeDistance: s,
                    instrumentHeight: hi,
                    targetHeight: ht,
                  })
                : null
            const bearingOut = b !== null ? bearingToString(b) : r.bearing
            return [
              str(r.pointId),
              str(r.instrumentHeight),
              str(r.targetHeight),
              bearingOut,
              str(r.verticalAngle),
              str(r.slopeDistance),
              computed ? computed.easting : '',
              computed ? computed.northing : '',
              computed ? computed.elevation : '',
              str(r.remarks),
            ]
          })
        })()

        autoTable(doc, {
          startY: y,
          head: [['Point', 'IH', 'TH', 'Bearing', 'V.Ang', 'Slope', 'Easting', 'Northing', 'RL', 'Remarks']],
          body: body.map((row) => row.map((cell) => (cell === undefined ? '' : cell))),
          styles: { fontSize: 8 },
        })

        const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
        y = (typeof lastY === 'number' ? lastY : y) + 8
        if (y > 270) {
          doc.addPage()
          y = 20
        }
      }

      // Rejected observations remain part of the record; list them with reasons.
      const rejected = controlSetups.flatMap((setup) =>
        setup.rows
          .filter((row) => row.rejected)
          .map((row) => [`${setup.station.name || 'Unnamed'} / ${row.pointId || '—'}`, row.rejectedReason ?? '—', row.rejectedBy ?? '—', row.rejectedAt ?? '—']),
      )
      if (rejected.length) {
        autoTable(doc, {
          startY: y,
          head: [['Setup / rejected point', 'Reason', 'Rejected by', 'Rejected at']],
          body: rejected,
          styles: { fontSize: 7 },
        })
        y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8
      }
    }

    // Attachment appendix: field evidence only, kept because rows/photos are
    // never discarded from the book.
    const pageAttachments = attachments.filter((item) => item.page === type)
    const lastTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
    let attachmentsAddedPage = false
    if (pageAttachments.length) {
      doc.addPage()
      attachmentsAddedPage = true
      doc.setFontSize(11)
      doc.text('Sketches and photos - field evidence, not survey control', 14, 18)
      doc.setFontSize(9)
      let imageY = 26
      for (const item of pageAttachments) {
        if (imageY > 220) {
          doc.addPage()
          imageY = 20
        }
        doc.text(`${item.kind}: ${item.note || item.name}  (${new Date(item.capturedAt).toLocaleString()}, ${item.capturedBy})`, 14, imageY, { maxWidth: 180 })
        imageY += 5
        try {
          doc.addImage(item.dataUrl, 'JPEG', 14, imageY, 90, 68)
        } catch {
          doc.text('Image could not be embedded in this PDF; it is retained in the JSON backup.', 14, imageY + 4, { maxWidth: 180 })
        }
        imageY += 74
      }
    }

    // Sign-off: a declaration of who recorded and checked the book, not a
    // certification of accuracy.
    const cursorY = attachmentsAddedPage ? 280 : typeof lastTableY === 'number' ? lastTableY + 12 : 60
    if (cursorY > 250) {
      doc.addPage()
    }
    const signOffY = cursorY > 250 ? 24 : cursorY
    doc.setFontSize(9)
    doc.text(`Recorded by: ${session.party || '________________'}    Signature: ____________________    Date: ${session.date || '____________'}`, 14, signOffY, { maxWidth: 180 })
    doc.text('Checked by (field): ____________________    Signature: ____________________    Date: ____________', 14, signOffY + 6, { maxWidth: 180 })
    doc.setFontSize(8)
    doc.text('This page records field observations and who handled them. It is not a certification of accuracy or of survey control.', 14, signOffY + 14, { maxWidth: 180 })

    if (sourceImport) {
      doc.addPage()
      doc.setFontSize(11)
      doc.text('Raw capture references - draft, not field verification', 14, 18)
      doc.setFontSize(9)
      doc.text('Full original snapshots are retained in the JSON backup. Book edits do not change the archive.', 14, 25, { maxWidth: 180 })
      autoTable(doc, { startY: 36, head: [['Capture / batch', 'Input hash', 'Capture author']],
        body: sourceImport.sources.map(source => [`${source.clientId}\n${source.batchId}`, source.inputHash, source.capturedBy ?? 'unknown']),
        styles: { fontSize: 7, overflow: 'linebreak' }, columnStyles: { 0: { cellWidth: 65 }, 1: { cellWidth: 75 } } })
    }
    downloadBlob(`metardu-fieldbook-${type}.pdf`, doc.output('blob'))
  }

  // â”€â”€â”€ Build a "rows" array compatible with MobileFieldbookShell â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Each row is a string-keyed record so the mobile cards can render any
  // survey type with a single component.
  const mobileRows: Array<{ id: string; [key: string]: string | boolean | undefined }> = (() => {
    if (type === 'leveling') {
      return levelRows.map((r) => ({
        id: r.id,
        station: r.station,
        bs: r.bs,
        is: r.is,
        fs: r.fs,
        remarks: r.remarks,
        rejected: r.rejected === true,
        rejectedReason: r.rejectedReason,
      }))
    }
    if (type === 'traverse') {
      return travRows.map((r) => ({
        id: r.id,
        station: r.station,
        bearing: r.bearing,
        slopeDist: r.slopeDist,
        vaDeg: `${r.vaDeg}°${r.vaMin}'${r.vaSec}"`,
        ih: r.ih,
        th: r.th,
        remarks: r.remarks,
        rejected: r.rejected === true,
        rejectedReason: r.rejectedReason,
      }))
    }
    if (type === 'control') {
      return controlRows.map((r) => ({
        id: r.id,
        pointId: r.pointId,
        bearing: r.bearing,
        verticalAngle: r.verticalAngle,
        slopeDistance: r.slopeDistance,
        instrumentHeight: r.instrumentHeight,
        targetHeight: r.targetHeight,
        remarks: r.remarks,
        rejected: r.rejected === true,
        rejectedReason: r.rejectedReason,
      }))
    }
    return []
  })()

  /** Add a row produced by the mobile universal form to the active survey state. */
  async function handleMobileAddRow(row: Record<string, string>, photos: CapturedBeaconPhoto[] = []) {
    // Guard: never store a completely blank station/point â€” prevents ghost #01 cards
    const hasStation = (row.station ?? row.pointId ?? '').trim() !== ''
    if (!hasStation) return
    if (photos.length > 0) {
      if (!projectId) throw new Error('Select a project before attaching field photos.')
      const currentSession = await dbClient.auth.getSession()
      if (!ownerId || currentSession.data.session?.user?.id !== ownerId) throw new Error('The signed-in account changed. Reopen this fieldbook under its owner before attaching photos.')
      const pointName = (row.station ?? row.pointId ?? '').trim()
      const photoData = await prepareCapturedPhotoData(photos, projectId, {
        pointId: row.pointId?.trim() || pointName,
        pointName,
      })
      await offlineStorage.savePhotos(photoData.map(photo => ({ ...photo, ownerId })))
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void syncService.syncPending().catch(error => logger.error('Photo delivery pending:', { error }))
      }
    }
    trackFieldbookSave(type, 1)
    const id = row.id?.trim() || crypto.randomUUID()
    const currentPayload = currentDataPayload()
    // Store a clearly labelled reference to each field photo in the observation
    // remarks. Device EXIF is descriptive metadata, not survey control or legal proof.
    const photoAnnotation = photos.length > 0
      ? photos.map((p, i) => {
          const datum = p.exif?.gpsDatum ? `; device label ${p.exif.gpsDatum}` : '; datum not recorded'
          const gps = p.exif ? ` unverified device EXIF GPS ${p.exif.latitude.toFixed(5)},${p.exif.longitude.toFixed(5)}${datum} (not survey control)` : ''
          const cap = p.caption ? ` "${p.caption}"` : ''
          return `[photo${i + 1}${gps}${cap}]`
        }).join(' ')
      : ''

    const enrichedRemarks = photoAnnotation
      ? `${row.remarks ?? ''}${row.remarks ? ' ' : ''}${photoAnnotation}`.trim()
      : (row.remarks ?? '')

    if (type === 'leveling') {
      const newRow: LevelRow = {
        id,
        station: row.station ?? '',
        bs: row.bs ?? '',
        is: row.is ?? '',
        fs: row.fs ?? '',
        remarks: enrichedRemarks,
      }
      setLevelRows((p) => p.some(item => item.id === id) ? p.map(item => item.id === id ? newRow : item) : [...p, newRow])
      const saved = await handleSave({ ...currentPayload, rows: levelRows.some(item => item.id === id) ? levelRows.map(item => item.id === id ? newRow : item) : [...levelRows, newRow] })
      if (!saved) throw new Error('This reading is still open but could not be saved. Retry or export a JSON backup.')
    } else if (type === 'traverse') {
      const newRow: TravRow = {
        id,
        station: row.station ?? '',
        bearing: row.bearing ?? '',
        hclDeg: row.hclDeg ?? '', hclMin: row.hclMin ?? '', hclSec: row.hclSec ?? '',
        hcrDeg: row.hcrDeg ?? '', hcrMin: row.hcrMin ?? '', hcrSec: row.hcrSec ?? '',
        slopeDist: row.slopeDist ?? '',
        vaDeg: row.vaDeg ?? '', vaMin: row.vaMin ?? '', vaSec: row.vaSec ?? '',
        ih: row.ih ?? '1.5', th: row.th ?? '1.5',
        remarks: enrichedRemarks,
      }
      setTravRows((p) => p.some(item => item.id === id) ? p.map(item => item.id === id ? newRow : item) : [...p, newRow])
      const saved = await handleSave({ ...currentPayload, rows: travRows.some(item => item.id === id) ? travRows.map(item => item.id === id ? newRow : item) : [...travRows, newRow] })
      if (!saved) throw new Error('This reading is still open but could not be saved. Retry or export a JSON backup.')
    } else if (type === 'control') {
      const newRow: ControlRow = {
        id,
        pointId: row.pointId ?? '',
        instrumentHeight: row.instrumentHeight ?? '1.5',
        targetHeight: row.targetHeight ?? '1.5',
        bearing: row.bearing ?? '',
        verticalAngle: row.verticalAngle ?? '90',
        slopeDistance: row.slopeDistance ?? '',
        remarks: enrichedRemarks,
      }
      setControlRows((p) => p.some(item => item.id === id) ? p.map(item => item.id === id ? newRow : item) : [...p, newRow])
      const updatedSetups = controlSetups.map(setup => setup.id === activeControlSetupId
        ? { ...setup, rows: setup.rows.some(item => item.id === id) ? setup.rows.map(item => item.id === id ? newRow : item) : [...setup.rows, newRow] }
        : setup)
      const saved = await handleSave({ ...currentPayload, setups: updatedSetups })
      if (!saved) throw new Error('This reading is still open but could not be saved. Retry or export a JSON backup.')
    }
  }

  /** Mobile rows are rejected with a reason, never deleted. */
  function handleMobileRejectRow(id: string, reason: string) {
    if (type === 'leveling') rejectLevelRow(id, reason)
    else if (type === 'traverse') rejectTravRow(id, reason)
    else if (type === 'control') rejectControlRow(id, reason)
  }

  function handleMobileRestoreRow(id: string) {
    if (type === 'leveling') restoreLevelRow(id)
    else if (type === 'traverse') restoreTravRow(id)
    else if (type === 'control') restoreControlRow(id)
  }

  // â”€â”€â”€ Handle measurement capture from MobileMeasurementCapture â”€â”€â”€â”€â”€
  function _handleMeasurementCapture(m: CapturedMeasurement) {
    if (m.type === 'gps') {
      if (type === 'control') {
        setControlRows((p) => [...p, {
          id: m.id, pointId: m.station || 'GPS', instrumentHeight: '1.5', targetHeight: '0',
          bearing: '', verticalAngle: '', slopeDistance: '',
          remarks: `GPS: ${m.lat?.toFixed(6)}, ${m.lng?.toFixed(6)} Â±${m.accuracy?.toFixed(1)}m` + (m.remarks ? ` | ${m.remarks}` : ''),
        }])
      } else if (type === 'traverse') {
        setTravRows((p) => [...p, {
          id: m.id, station: m.station || 'GPS', bearing: '',
          hclDeg: '', hclMin: '', hclSec: '', hcrDeg: '', hcrMin: '', hcrSec: '',
          slopeDist: '', vaDeg: '', vaMin: '', vaSec: '', ih: '1.5', th: '0',
          remarks: `GPS: ${m.lat?.toFixed(6)}, ${m.lng?.toFixed(6)} Â±${m.accuracy?.toFixed(1)}m`,
        }])
      }
    } else if (m.type === 'bearing-distance') {
      if (type === 'traverse') {
        const bearingStr = m.bearing != null ? bearingToString(m.bearing) : ''
        setTravRows((p) => [...p, {
          id: m.id, station: m.station || '', bearing: bearingStr,
          hclDeg: '', hclMin: '', hclSec: '', hcrDeg: '', hcrMin: '', hcrSec: '',
          slopeDist: m.distance?.toFixed(3) || '', vaDeg: '', vaMin: '', vaSec: '',
          ih: '1.5', th: '1.5', remarks: m.remarks || `â†’ ${m.target}`,
        }])
      } else if (type === 'control') {
        setControlRows((p) => [...p, {
          id: m.id, pointId: m.target || '', instrumentHeight: '1.5', targetHeight: '1.5',
          bearing: m.bearing?.toFixed(6) || '', verticalAngle: '',
          slopeDistance: m.distance?.toFixed(3) || '', remarks: m.remarks || '',
        }])
      }
    } else if (m.type === 'angle') {
      if (type === 'traverse') {
        const fl = m.faceLeft || 0
        const fr = m.faceRight || 0
        const deg = Math.floor(fl)
        const minFull = (fl - deg) * 60
        const min = Math.floor(minFull)
        const sec = (minFull - min) * 60
        const rDeg = Math.floor(fr)
        const rMinFull = (fr - rDeg) * 60
        const rMin = Math.floor(rMinFull)
        const rSec = (rMinFull - rMin) * 60
        setTravRows((p) => [...p, {
          id: m.id, station: m.station || '', bearing: '',
          hclDeg: String(deg), hclMin: String(min), hclSec: sec.toFixed(1),
          hcrDeg: String(rDeg), hcrMin: String(rMin), hcrSec: rSec.toFixed(1),
          slopeDist: '', vaDeg: '', vaMin: '', vaSec: '', ih: '1.5', th: '1.5',
          remarks: m.remarks || `Mean: ${m.meanAngle?.toFixed(6)}Â° â†’ ${m.target}`,
        }])
      }
    } else if (m.type === 'offset') {
      if (type === 'control' || type === 'traverse') {
        setControlRows((p) => [...p, {
          id: m.id, pointId: m.target || 'Offset', instrumentHeight: '0', targetHeight: '0',
          bearing: '', verticalAngle: '', slopeDistance: '',
          remarks: `Offset: E=${m.offsetE}, N=${m.offsetN}` + (m.remarks ? ` | ${m.remarks}` : ''),
        }])
      }
    }
    handleSave()
  }

  // â”€â”€â”€ Mobile rendering: card-based shell with universal quick-add â”€â”€â”€â”€â”€
  const instrumentPanel = (
        <ErrorBoundary
          fallback={
            <div className="mx-3 my-4 p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs">
              <p className="text-amber-300 font-semibold mb-1">Instrument connection unavailable</p>
              <p className="text-amber-200/70 mb-2">The connection module could not load. Export a JSON backup of your current book before reloading.</p>
              <button onClick={() => window.location.reload()} className="px-3 py-1.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30">
                Reload
              </button>
            </div>
          }
        >
        <InstrumentStreamBar
          key={`${projectId}-${type}`}
          docked={false}
          onManualEntry={() => {
            if (isMobile) setEntryRequest(value => value + 1)
            else document.getElementById('fieldbook-entry')?.scrollIntoView({ behavior: 'smooth' })
          }}
          surveyType={type as StreamSurveyType}
          onReading={async (reading: StreamedReading) => {
            // Preserve hardware observations in the offline-first evidence
            // store before adding any derived values to the calculation form.
            if (reading.source) {
              if (!projectId) throw new Error('Select a project before saving an instrument observation.')
              const observation: FieldObservation = {
                projectId,
                pointName: reading.station?.trim() || 'UNNAMED',
                pointId: reading.station?.trim() || undefined,
                observationType: reading.source === 'gnss_receiver' ? 'gps' : 'total_station',
                easting: reading.easting,
                northing: reading.northing,
                latitude: reading.latitude,
                longitude: reading.longitude,
                elevation: reading.elevation,
                accuracy: reading.accuracy,
                accuracySource: reading.accuracySource,
                satellites: reading.satellites,
                solutionType: reading.solutionType,
                fixQuality: reading.fixQuality,
                hdop: reading.hdop,
                instrumentHeight: reading.instrumentHeight,
                rodHeight: reading.targetHeight,
                horizontalAngle: reading.bearing,
                verticalAngle: reading.verticalAngle,
                slopeDistance: reading.distance,
                horizontalCrs: reading.horizontalCrs,
                verticalDatum: reading.verticalDatum,
                instrumentName: reading.instrumentName,
                observationSource: reading.source,
                notes: [
                  reading.setupStation ? `Instrument setup station: ${reading.setupStation}` : undefined,
                  reading.rawData ? `Raw instrument record: ${reading.rawData}` : undefined,
                ].filter(Boolean).join('\n') || undefined,
                timestamp: Number.isFinite(Date.parse(reading.timestamp))
                  ? Date.parse(reading.timestamp)
                  : Date.now(),
              }
              await offlineStorage.saveFieldObservation(observation)
              if (isOnline()) {
                void syncService.syncPending().catch((error: unknown) => {
                  logger.error('[fieldbook] Instrument observation sync failed', { error })
                })
              }
              if (reading.source === 'gnss_receiver') return
              if (reading.bearing == null && reading.distance == null && reading.easting == null && reading.northing == null && reading.elevation == null) return
            }

            // Route the streamed reading into the appropriate field book rows
            if (type === 'traverse') {
              const bearingStr = reading.bearing != null ? bearingToString(reading.bearing) : ''
              setTravRows((p) => [...p, {
                id: crypto.randomUUID(),
                station: reading.station || '',
                bearing: bearingStr,
                hclDeg: '', hclMin: '', hclSec: '',
                hcrDeg: '', hcrMin: '', hcrSec: '',
                slopeDist: reading.distance?.toFixed(3) || '',
                vaDeg: reading.verticalAngle?.toString() ?? '', vaMin: '', vaSec: '',
                ih: reading.instrumentHeight?.toFixed(3) ?? '',
                th: reading.targetHeight?.toFixed(3) ?? '',
                remarks: '',
              }])
            } else if (type === 'control') {
              setControlRows((p) => [...p, {
                id: crypto.randomUUID(),
                pointId: reading.station || '',
                bearing: reading.bearing?.toString() || '',
                verticalAngle: reading.verticalAngle?.toString() || '',
                slopeDistance: reading.distance?.toFixed(3) || '',
                instrumentHeight: reading.instrumentHeight?.toFixed(3) ?? '',
                targetHeight: reading.targetHeight?.toFixed(3) ?? '',
                remarks: '',
              }])
            } else if (type === 'leveling') {
              // For leveling, GNSS/total station readings add a level entry
              setLevelRows((p) => [...p, {
                id: crypto.randomUUID(),
                station: reading.station || '',
                bs: '',
                is: '',
                fs: '',
                remarks: reading.elevation != null ? `RL: ${reading.elevation.toFixed(3)}` : '',
              }])
            }
          }}
          stationName={type === 'control' ? controlStation.name : startStation}
        />
        </ErrorBoundary>
  )

  async function prepareCaptureImport() {
    if (hasBookContent && !(await saveBeforeLeaving())) return false
    preparedCapture.current = { ownerId, projectId, bookId: bookIdRef.current, snapshot: JSON.stringify(latestEditable.current) }
    return true
  }

  async function openCapturedBook(book: CapturedBook) {
    const prepared = preparedCapture.current
    if (!prepared || activeScope.current.ownerId !== book.user_id || activeScope.current.projectId !== book.project_id) return false
    // Creation is already acknowledged. A cache failure must never imply that
    // the server draft was absent or cause the caller to create another book.
    setSavedFieldbooks(previous => [book, ...previous.filter(item => item.id !== book.id)])
    try { await saveFieldbookOffline({ ...book }) }
    catch { setSaveStatus({ kind: 'error', message: 'The new draft is saved on the server, but its device copy could not be retained. Your current book remains open; reconnect and open the draft from saved books.' }); return false }
    if (activeScope.current.ownerId !== prepared.ownerId || activeScope.current.projectId !== prepared.projectId
      || bookIdRef.current !== prepared.bookId || JSON.stringify(latestEditable.current) !== prepared.snapshot) return false
    loadFieldbook(book)
    return true
  }

  const workspace = <><FieldbookProjectPanel
    projectId={projectId} projects={projects} projectsError={projectsError}
    onRetryProjects={() => setProjectLoadAttempt(value => value + 1)}
    name={name} onNameChange={setName} onProjectChange={changeProject}
    saving={saveStatus.kind === 'saving'} onSave={saveBeforeLeaving} onNew={newBook}
    status={saveStatus.kind === 'error' ? saveStatus.message : syncStatus?.unresolved?.length ? `Sync paused: ${syncStatus.unresolved.length} record(s) changed on another device. Your copy is kept on this device until you choose which version to save.` : syncStatus?.failed ? `Sync needs attention: ${syncStatus.failed} operation(s) remain on this device. Export JSON for a backup and retry after checking your account and connection.` : syncStatus?.deferred ? `Sync pending: ${syncStatus.deferred} operation(s) are retained on this device and will retry automatically or await review. Your work is not lost.` : saveStatus.kind === 'saved' ? saveStatus.message ?? 'Saved.' : null}
    error={saveStatus.kind === 'error' || !!syncStatus?.failed}
    savedBooks={savedFieldbooks} activeBookId={fieldbookId} onOpen={openSavedFieldbook}
    onImport={importBook}
    onExportJSON={exportJSON} onExportCSV={exportCSV} onExportPDF={exportPDF}
  />
    {ownerId && projectId && <FieldbookRecovery key={`${ownerId}:${projectId}`} actorId={ownerId} projectId={projectId} refreshKey={recoveryKey}
      onOpen={openRecoveryBook} onReviewed={(book, revision) => openRecoveryBook(book, revision)} onCopy={book => openRecoveryBook(book, undefined, true)} onCount={setPendingCount} />}
    {ownerId && projectId && <FieldbookCaptureImport actorId={ownerId} projectId={projectId} onPrepare={prepareCaptureImport} onCreated={openCapturedBook} />}
    {sourceImport && <FieldbookSourceReferences key={`${projectId}:${fieldbookId}:${sourceImport.requestHash}`} imported={sourceImport}
      rows={type === 'leveling' ? levelRows : type === 'traverse' ? travRows : controlSetups.flatMap(setup => setup.rows)} />}
    {conflictPrompt && <SyncConflictDialog conflict={conflictPrompt} onResolve={resolveConflict} />}
  </>

  const selectedProject = projects.find((project) => project.id === projectId)
  const workspaceHeader = (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-[var(--border-color)] pb-4 lg:mb-6 lg:pb-5">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight lg:text-3xl">{t('field.fieldBook')}</h1>
        {isMobile && selectedProject && <p className="mt-1 break-words text-sm text-[var(--text-secondary)]">{selectedProject.name}</p>}
        <p className="mt-1 hidden text-sm text-[var(--text-secondary)] lg:block">{t('field.fieldBookSubtitle')}</p>
      </div>
      <nav aria-label="Fieldbook navigation" className="flex flex-wrap items-center gap-2">
        <a href="#fieldbook-project" className="btn btn-secondary min-h-11 text-sm">Book &amp; files</a>
        <a href="#fieldbook-entry" className="btn btn-primary min-h-11 text-sm">Observations</a>
        {!isMobile && (
          <button type="button" onClick={handleSyncNow} className="btn btn-secondary min-h-11 text-sm">
            {t('field.syncOffline')}
          </button>
        )}
      </nav>
    </header>
  )

  const methodPicker = (
    <FieldbookMethodPicker value={method} onChange={(next) => { void changeMethod(next) }} />
  )
  const captureMethod = method && getFieldbookMethod(method)?.family === 'capture' ? method : null
  const captureRoute = captureMethod ? (
    <MethodCaptureRoute
      method={captureMethod}
      onPrimaryAction={(descriptor) => {
        // Reuse the existing capture surfaces; a capture method is never saved
        // as a field book.
        const target = descriptor.capture === 'stakeout' ? '/field/setout' : '/field/collect'
        window.location.assign(`${target}${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`)
      }}
    />
  ) : null

  if (isMobile) {
    if (!method) {
      return (
        <div className="mx-auto max-w-3xl space-y-4 pb-8">
          <div className="px-4 pt-4">{workspaceHeader}</div>
          <div className="mx-4">{methodPicker}</div>
        </div>
      )
    }
    if (captureMethod) {
      return (
        <>
          <div className="mx-auto max-w-3xl space-y-4 pb-8">
            <div className="px-4 pt-4">{workspaceHeader}</div>
            <div className="mx-4 space-y-3">
              {methodPicker}
              {captureRoute}
            </div>
          </div>
          <FieldbookAuditDrawer
            open={auditDrawerOpen}
            onClose={() => setAuditDrawerOpen(false)}
            projectId={projectId || undefined}
          />
        </>
      )
    }
    const canShowCaptureFirst = !projectsError && !!selectedProject
    const bookTools = (
      <section key="book" id="fieldbook-project" tabIndex={-1} aria-label="Book and project tools" className="scroll-mt-20">
        <div className="mb-3">{methodPicker}</div>
        {workspace}
      </section>
    )
    const capture = (
      <MobileFieldbookShell
        key="capture"
        entryRequest={entryRequest}
        surveyType={type}
        method={method ?? undefined}
        onMethodChange={(id) => { void changeMethod(id) }}
        onSurveyTypeChange={(t) => { void changeMethod(t as FieldbookMethodId) }}
        rows={mobileRows}
        onAddRow={handleMobileAddRow}
        onRejectRow={handleMobileRejectRow}
        onRestoreRow={handleMobileRestoreRow}
        online={online}
        lastSaved={saveStatus.kind === 'saved' ? saveStatus.when : null}
        unsyncedCount={pendingCount}
        onSync={handleSyncNow}
        stationName={type === 'control' ? controlStation.name : undefined}
        onViewAuditLog={() => setAuditDrawerOpen(true)}
        qualitySummary={qualitySummary}
        summaryItems={mobileSummary.items}
        summaryErrors={mobileSummary.errors}
        openingRL={openingRL}
        setOpeningRL={setOpeningRL}
        closingRL={closingRL}
        setClosingRL={setClosingRL}
        distanceKm={distanceKm}
        setDistanceKm={setDistanceKm}
        closureCoefficient={closureCoefficient}
        setClosureCoefficient={setClosureCoefficient}
        levelMethod={levelMethod}
        setLevelMethod={setLevelMethod}
        travMode={travMode}
        setTravMode={setTravMode}
        startStation={startStation}
        setStartStation={setStartStation}
        startE={startE}
        setStartE={setStartE}
        startN={startN}
        setStartN={setStartN}
        closeE={closeE}
        setCloseE={setCloseE}
        closeN={closeN}
        setCloseN={setCloseN}
        controlSetups={controlSetups}
        setControlSetups={setControlSetups}
        activeControlSetupId={activeControlSetupId}
        setActiveControlSetupId={setActiveControlSetupId}
        controlStation={controlStation}
        setControlStation={setControlStation}
      />
    )

    return (
      <>
        <div className="mx-auto max-w-3xl space-y-4 pb-8">
          <div className="px-4 pt-4">{workspaceHeader}</div>
          {canShowCaptureFirst ? [capture, bookTools] : [bookTools, capture]}
          <div className="mx-4 space-y-3">
            <FieldbookSessionHeader compact session={session} onChange={updateSession} projectId={projectId} />
            <details className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)]">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold">Instrument connection</summary>
              <div className="px-3 pb-3">{instrumentPanel}</div>
            </details>
          </div>
          <div className="mx-4 mb-8">
            <FieldbookAttachments
              compact
              page={type}
              attachments={attachments}
              onChange={setAttachments}
              capturedBy={ownerId ?? 'unknown'}
            />
          </div>
        </div>
        <FieldbookAuditDrawer
          open={auditDrawerOpen}
          onClose={() => setAuditDrawerOpen(false)}
          projectId={projectId || undefined}
        />
      </>
    )
  }

  if (!method) {
    return (
      <div className="mx-auto max-w-[100rem] px-4 py-6 xl:px-6">
        {workspaceHeader}
        <div className="mx-auto max-w-3xl">{methodPicker}</div>
      </div>
    )
  }

  if (captureMethod) {
    return (
      <div className="mx-auto max-w-[100rem] px-4 py-6 xl:px-6">
        {workspaceHeader}
        <div className="mx-auto max-w-3xl space-y-4">
          {methodPicker}
          {captureRoute}
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[100rem] px-4 py-6 xl:px-6">
      {workspaceHeader}

      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)] xl:gap-6">
        {/* Left sidebar â€” organized into collapsible sections */}
        <aside id="fieldbook-project" aria-label="Book and project tools" tabIndex={-1} className="min-w-0 space-y-3 scroll-mt-20" ref={panelRef}>
          <div className="card p-3">{methodPicker}</div>
          {workspace}
          {instrumentPanel}

          {/* Quick actions â€” export, plan, sync */}
          <div className="card p-3 space-y-2">
            <button onClick={handleDevelopFullPlan} disabled={planGenerating || !projectId}
              className="w-full btn bg-green-600 hover:bg-green-700 text-white border-green-600 disabled:opacity-50 text-sm">
              {planGenerating ? planStep || 'Generating...' : 'Develop Full Plan'}
            </button>
            {planResult?.success && (
              <a href={planResult.downloadUrl} target="_blank" rel="noopener noreferrer" className="block text-xs text-green-400 underline text-center">
                Download Plan Package
              </a>
            )}

          </div>

          <div className="card p-4">
            <RealTimeQCPanel summary={qualitySummary} />
          </div>

          {/* GNSS & NTRIP â€” collapsible to save space */}
          <details className="card p-3">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              GNSS Rover & NTRIP
            </summary>
            <div className="mt-3 space-y-3">
              <ErrorBoundary
                fallback={
                  <p className="text-xs text-amber-300/70">
                    Connection module unavailable â€” reload to reconnect instrument.
                  </p>
                }
              >
                <GNSSRoverConnection />
                <NTRIPClientPanel />
              </ErrorBoundary>
            </div>
          </details>

          {/* GNSS Quality â€” collapsible */}
          <details className="card p-3">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              GNSS Quality Report
            </summary>
            <div className="mt-3">
              <ErrorBoundary
                fallback={
                  <p className="text-xs text-amber-300/70">
                    Quality module unavailable â€” reload to view stats.
                  </p>
                }
              >
                <GNSSQualityReport />
              </ErrorBoundary>
            </div>
          </details>
        </aside>

        <section id="fieldbook-entry" tabIndex={-1} aria-label="Observation entry" className="min-w-0 space-y-4 scroll-mt-20">
          <div role="group" aria-label="Survey type" className="sticky top-16 z-20 flex flex-wrap gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2">
            <TabButton active={type === 'leveling'} onClick={() => { void changeMethod('leveling') }}>
              {t('leveling.title')}
            </TabButton>
            <TabButton active={type === 'traverse'} onClick={() => { void changeMethod('traverse') }}>
              {t('traverse.title')}
            </TabButton>
            <TabButton active={type === 'control'} onClick={() => { void changeMethod('control') }}>
              {t('field.controlNotes')}
            </TabButton>
          </div>
          <FieldbookSessionHeader session={session} onChange={updateSession} projectId={projectId} />

          {!currentComputed.ok && (() => {
            const hasUserInput =
              (type === 'leveling' && levelRows.some((r) => r.station.trim() || r.bs.trim() || r.is.trim() || r.fs.trim())) ||
              (type === 'traverse' && (travRows.length > 1 || travRows.some((r) => r.station.trim()) || !!startE.trim() || !!startN.trim())) ||
              (type === 'control' && controlRows.some((r) => String(r.pointId ?? '').trim() || String(r.bearing ?? '').trim() || String(r.slopeDistance ?? '').trim()))
            if (!hasUserInput) return null
            return (
              <div className="p-3 bg-red-900/15 border border-red-700 rounded text-sm text-red-300">
                {currentComputed.errors.map((e: string, i: number) => (
                  <div key={`item-${i}`}>{e}</div>
                ))}
              </div>
            )
          })()}

          {type === 'leveling' && (
            <LevelingBook
              t={t}
              openingRL={openingRL}
              closingRL={closingRL}
              distanceKm={distanceKm}
              levelMethod={levelMethod}
              setOpeningRL={setOpeningRL}
              setClosingRL={setClosingRL}
              setDistanceKm={setDistanceKm}
              setLevelMethod={setLevelMethod}
              closureCoefficient={closureCoefficient}
              setClosureCoefficient={setClosureCoefficient}
              levelRows={levelRows}
              setLevelRows={setLevelRows}
              computed={levelingComputed}
              audit={levelAudit}
              onReject={rejectLevelRow}
              onRestore={restoreLevelRow}
              signOff={levelSignOff}
              onSignOff={setLevelSignOff}
            />
          )}

          {type === 'traverse' && (
            <>
              <TraverseBook
                t={t}
                travMode={travMode}
                setTravMode={setTravMode}
                startStation={startStation}
                startE={startE}
                startN={startN}
                closeE={closeE}
                closeN={closeN}
                setStartStation={setStartStation}
                setStartE={setStartE}
                setStartN={setStartN}
                setCloseE={setCloseE}
                setCloseN={setCloseN}
                travRows={travRows}
                setTravRows={setTravRows}
                computed={traverseComputed}
                onReject={rejectTravRow}
                onRestore={restoreTravRow}
              />

            </>
          )}

          {type === 'control' && (
            <div className="space-y-3">
              <div className="card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {controlSetups.map((s, idx) => {
                      const label = s.station.name?.trim() ? s.station.name.trim() : `Setup ${idx + 1}`
                      const active = s.id === activeControlSetupId
                      return (
                        <button
                          key={s.id}
                          onClick={() => setActiveControlSetupId(s.id)}
                          className={`px-3 py-2 rounded-lg text-sm border whitespace-nowrap transition-colors ${
                            active ? 'bg-amber-500/10 border-amber-500/40 text-amber-300' : 'bg-[color-mix(in_srgb,var(--bg-secondary)_40%,transparent)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-amber-500/30'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}

                    <button
                      className="px-3 py-2 rounded-lg text-sm border bg-[color-mix(in_srgb,var(--bg-secondary)_40%,transparent)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-amber-500/30 whitespace-nowrap"
                      onClick={() => {
                        const id = crypto.randomUUID()
                        const suffix = controlSetups.length + 1
                        const template = controlStation
                        setControlSetups((prev) => [
                          ...prev,
                          {
                            id,
                            station: { ...template, name: template.name ? `${template.name}_${suffix}` : `STN${suffix}` },
                            rows: [
                              {
                                id: crypto.randomUUID(),
                                pointId: `P1`,
                                instrumentHeight: '1.500',
                                targetHeight: '1.500',
                                bearing: '',
                                verticalAngle: '0',
                                slopeDistance: '',
                                remarks: '',
                              },
                            ],
                          },
                        ])
                        setActiveControlSetupId(id)
                      }}
                    >
                      + Setup
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      className="btn btn-secondary"
                      onClick={() => {
                        const src = controlSetups.find((s) => s.id === activeControlSetupId)
                        if (!src) return
                        const id = crypto.randomUUID()
                        const suffix = controlSetups.length + 1
                        setControlSetups((prev) => [
                          ...prev,
                          {
                            id,
                            station: { ...src.station, name: src.station.name ? `${src.station.name}_copy${suffix}` : `STN_copy${suffix}` },
                            rows: src.rows.map((r) => ({ ...r, id: crypto.randomUUID() })),
                          },
                        ])
                        setActiveControlSetupId(id)
                      }}
                    >
                      Duplicate
                    </button>
                    <button
                      className="btn btn-secondary"
                      disabled={controlSetups.length <= 1}
                      onClick={() => {
                        if (controlSetups.length <= 1) return
                        if (!confirm('Remove this setup?')) return
                        const next = controlSetups.filter((s) => s.id !== activeControlSetupId)
                        const nextActive = next[0]?.id ?? controlSetups[0]?.id
                        setControlSetups(next.length ? next : controlSetups)
                        if (nextActive) setActiveControlSetupId(nextActive)
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="text-xs text-[var(--text-muted)]">
                  Each setup groups observations from one instrument station. Use <span className="text-[var(--text-primary)] font-semibold">Add Row</span> to record more points.
                </div>
              </div>

              <ControlBook
                t={t}
                station={controlStation}
                setStation={setControlStation}
                rows={controlRows}
                setRows={setControlRows}
                computed={controlComputed}
                onReject={rejectControlRow}
                onRestore={restoreControlRow}
              />
            </div>
          )}

          <FieldbookAttachments
            page={type}
            attachments={attachments}
            onChange={setAttachments}
            capturedBy={ownerId ?? 'unknown'}
          />


        </section>
      </div>
    </div>
  )
 }
