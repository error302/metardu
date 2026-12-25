'use client';

/**
 * MobileFieldbookShell
 * ---------------------
 * Renders the active survey type as a list of touch-friendly cards
 * instead of wide desktop tables.  Designed for the field â€” where
 * the surveyor's primary device is a phone.
 *
 * Includes:
 *   â€¢ Online/offline status, sync and last-saved information
 *   â€¢ Survey type selector with touch-sized controls
 *   â€¢ Card list of readings with swipe-to-reject (reason required, never deleted)
 *   â€¢ Quick-add control for a new reading
 *   â€¢ Pull-to-refresh-style sync affordance
 */

import { useEffect, useRef, useState } from 'react'
import { Wifi, WifiOff, CloudUpload, Plus, ChevronUp, ChevronDown, CheckCircle2, AlertTriangle, Clock, History, Settings, BookOpen, Crosshair } from 'lucide-react'
import type { MobileSurveyType } from './UniversalMobileObservationForm'
import { UniversalMobileObservationForm } from './UniversalMobileObservationForm'
import { bookMethods, captureMethods, getFieldbookMethod, type FieldbookMethodDescriptor, type FieldbookMethodId } from '@/lib/fieldbook/bookMethods'
import type { CapturedBeaconPhoto } from './BeaconPhotoCapture'
import { OfflineCacheIndicator } from './MobileFieldUX'
import { RealTimeQCPanel } from '@/components/survey/RealTimeQCPanel'
import type { BookQualitySummary } from '@/lib/fieldbook/qualitySummary'
import type { ControlRow, ControlSetup } from '@/app/fieldbook/types'
import { SwipeableRow } from './FieldbookSwipeWrapper'
import { logger } from '@/lib/logger'
import { useTr } from '@/lib/i18n/client'

export type Row = { id: string; rejected?: boolean; rejectedReason?: string; [key: string]: string | boolean | undefined }

type ControlStation = { name: string; e: string; n: string; z: string }

export type { ControlSetup }

interface MobileFieldbookShellProps {
  entryRequest?: number
  /**
   * Legacy form type. Kept optional so the shell can honestly start with no
   * method chosen (directive §7.1: levelling is never an implicit default).
   * Existing callers that pass it keep the exact previous behaviour.
   */
  surveyType?: MobileSurveyType
  onSurveyTypeChange: (t: MobileSurveyType) => void
  /** Selected fieldbook method. When omitted the shell owns the selection. */
  method?: FieldbookMethodId
  /** Called when the surveyor chooses a method. */
  onMethodChange?: (id: FieldbookMethodId) => void
  rows: Row[]
  onAddRow: (row: Record<string, string>, photos: CapturedBeaconPhoto[]) => void | Promise<void>
  /** Rows are never deleted: this marks the row rejected and keeps it visible. */
  onRejectRow: (id: string, reason: string) => void
  onRestoreRow: (id: string) => void
  online: boolean
  lastSaved?: string | null
  unsyncedCount?: number
  onSync?: () => void
  stationName?: string
  /** When provided, shows a "Pull from instrument" button in the add form. */
  onPullInstrumentReading?: () => Promise<Partial<Record<string, string>>>
  /** When provided, shows an audit-trail button in the status bar. */
  onViewAuditLog?: () => void

  // --- Computations ---
  qualitySummary: BookQualitySummary
  /** Read-only computed values for the active page (never mixed with inputs). */
  summaryItems: Array<{ label: string; value: string }>
  summaryErrors: string[]

  // --- Leveling setup props ---
  openingRL: string
  setOpeningRL: (val: string) => void
  closingRL: string
  setClosingRL: (val: string) => void
  distanceKm: string
  setDistanceKm: (val: string) => void
  /** Allowable-misclosure coefficient k in mm/√km (default 10, editable). */
  closureCoefficient: string
  setClosureCoefficient: (val: string) => void
  levelMethod: 'rise_and_fall' | 'height_of_collimation'
  setLevelMethod: (val: 'rise_and_fall' | 'height_of_collimation') => void

  // --- Traverse setup props ---
  travMode: 'open' | 'closed' | 'link'
  setTravMode: (val: 'open' | 'closed' | 'link') => void
  startStation: string
  setStartStation: (val: string) => void
  startE: string
  setStartE: (val: string) => void
  startN: string
  setStartN: (val: string) => void
  closeE: string
  setCloseE: (val: string) => void
  closeN: string
  setCloseN: (val: string) => void

  // --- Control setups props ---
  controlSetups: ControlSetup[]
  setControlSetups: React.Dispatch<React.SetStateAction<ControlSetup[]>>
  activeControlSetupId: string
  setActiveControlSetupId: (id: string) => void
  controlStation: { name: string; e: string; n: string; z: string }
  setControlStation: (val: ControlStation | ((p: ControlStation) => ControlStation)) => void

  // --- Mining setup props removed in v1 scope narrowing (see metardu-industrial repo) ---
}

/**
 * The observation form still speaks in the legacy three-type vocabulary
 * (spelling included), so the shell keeps that translation in one place.
 * The method list itself is always read from the registry.
 */
const FORM_TYPE_LABELS: Record<MobileSurveyType, string> = {
  leveling: 'Leveling',
  traverse: 'Traverse',
  control: 'Control',
}

/** Which legacy form editor a registry method needs, if any. */
function formTypeForMethod(method: FieldbookMethodDescriptor): MobileSurveyType | null {
  switch (method.rows) {
    case 'level': return 'leveling'
    case 'traverse': return 'traverse'
    case 'control': return 'control'
    default: return null
  }
}

function MethodChooser({
  activeMethodId,
  onSelect,
}: {
  activeMethodId: FieldbookMethodId | null
  onSelect: (id: FieldbookMethodId) => void
}) {
  const groups = [
    { title: 'Books', methods: bookMethods(), icon: BookOpen },
    { title: 'Point capture', methods: captureMethods(), icon: Crosshair },
  ]

  return (
    <div className="space-y-3">
      {!activeMethodId && (
        <p className="text-xs text-[var(--text-secondary)]">
          No method is assumed. Choose what this book records.
        </p>
      )}
      {groups.map((group) => (
        <fieldset key={group.title}>
          <legend className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <group.icon aria-hidden="true" className="h-3.5 w-3.5" />
            {group.title}
          </legend>
          <div className="grid grid-cols-1 gap-1.5">
            {group.methods.map((method) => {
              const active = method.id === activeMethodId
              return (
                <button
                  key={method.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(method.id)}
                  className={[
                    'flex min-h-12 w-full min-w-0 items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]',
                    active
                      ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[color-mix(in_srgb,var(--accent)_40%,transparent)]',
                  ].join(' ')}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{method.label}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-muted)]">{method.purpose}</span>
                  </span>
                  <span className={[
                    'shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider',
                    active
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-[var(--border-color)] text-[var(--text-muted)]',
                  ].join(' ')}>
                    {method.family === 'book' ? 'Closure' : 'Capture'}
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

/** Per-survey-type primary fields to display on each card (in order). */
const CARD_FIELDS: Record<MobileSurveyType, { key: string; label: string; mono?: boolean }[]> = {
  leveling: [
    { key: 'station', label: 'Station' },
    { key: 'bs', label: 'BS', mono: true },
    { key: 'is', label: 'IS', mono: true },
    { key: 'fs', label: 'FS', mono: true },
  ],
  traverse: [
    { key: 'station', label: 'Station' },
    { key: 'bearing', label: 'Bearing', mono: true },
    { key: 'slopeDist', label: 'Dist', mono: true },
    { key: 'vaDeg', label: 'VA', mono: true },
  ],
  control: [
    { key: 'pointId', label: 'Point' },
    { key: 'bearing', label: 'Bearing', mono: true },
    { key: 'slopeDistance', label: 'Dist', mono: true },
    { key: 'verticalAngle', label: 'VA', mono: true },
  ],
}

export function MobileFieldbookShell({
  entryRequest = 0,
  surveyType,
  onSurveyTypeChange,
  method,
  onMethodChange,
  rows,
  onAddRow,
  onRejectRow,
  onRestoreRow,
  online,
  lastSaved,
  unsyncedCount = 0,
  onSync,
  stationName,
  onPullInstrumentReading,
  onViewAuditLog,
  qualitySummary,
  summaryItems,
  summaryErrors,
  openingRL,
  setOpeningRL,
  closingRL,
  setClosingRL,
  distanceKm,
  setDistanceKm,
  closureCoefficient,
  setClosureCoefficient,
  levelMethod,
  setLevelMethod,
  travMode,
  setTravMode,
  startStation,
  setStartStation,
  startE,
  setStartE,
  startN,
  setStartN,
  closeE,
  setCloseE,
  closeN,
  setCloseN,
  controlSetups,
  setControlSetups,
  activeControlSetupId,
  setActiveControlSetupId,
  controlStation,
  setControlStation,
}: MobileFieldbookShellProps) {
  const tr = useTr()
  const [showForm, setShowForm] = useState(false)
  const [editingRow, setEditingRow] = useState<Row | undefined>(undefined)
  const [methodChooserOpen, setMethodChooserOpen] = useState(false)
  // Uncontrolled selection. A legacy `surveyType` is an explicit choice, not a
  // default, so it seeds the selection; without either prop nothing is chosen.
  const [chosenMethod, setChosenMethod] = useState<FieldbookMethodId | null>(surveyType ?? null)
  const activeMethodId = method ?? chosenMethod
  const activeMethod = getFieldbookMethod(activeMethodId)
  const activeFormType = activeMethod ? formTypeForMethod(activeMethod) : (surveyType ?? null)
  const isBookMethod = activeMethod?.family === 'book' && activeFormType !== null
  const isCaptureMethod = activeMethod?.family === 'capture'
  const formLabel = activeFormType ? FORM_TYPE_LABELS[activeFormType] : activeMethod?.label ?? 'Observation'

  function selectMethod(id: FieldbookMethodId) {
    const descriptor = getFieldbookMethod(id)
    if (!descriptor) return
    setChosenMethod(id)
    setMethodChooserOpen(false)
    setShowForm(false)
    setEditingRow(undefined)
    onMethodChange?.(id)
    const nextFormType = formTypeForMethod(descriptor)
    if (nextFormType) onSurveyTypeChange(nextFormType)
  }

  // A legacy parent can still change surveyType from elsewhere; follow it
  // unless the new `method` prop is controlling the selection.
  const lastSurveyType = useRef(surveyType)
  useEffect(() => {
    if (method !== undefined) return
    if (surveyType && surveyType !== lastSurveyType.current) {
      lastSurveyType.current = surveyType
      setChosenMethod(surveyType)
    }
  }, [surveyType, method])

  // Keep the latest form type available to the entry-request effect without
  // reopening the sheet when the surveyor merely changes method.
  const activeFormTypeRef = useRef(activeFormType)
  activeFormTypeRef.current = activeFormType
  useEffect(() => {
    if (entryRequest > 0 && activeFormTypeRef.current) {
      setEditingRow(undefined)
      setShowForm(true)
    }
  }, [entryRequest])

  // Manual entry starts with setup visible until the required opening
  // values exist - a collapsed panel hid where coordinates are entered (P0 mobile).
  const setupIncomplete = activeFormType === 'leveling'
    ? !openingRL.trim()
    : activeFormType === 'traverse'
      ? !(startStation.trim() && startE.trim() && startN.trim())
      : activeFormType === 'control'
        ? !(controlStation.name.trim() && controlStation.e.trim() && controlStation.n.trim())
        : false
  const [setupOpen, setSetupOpen] = useState(setupIncomplete)
  // Opening a method with missing setup values reveals them once.
  const previousFormType = useRef(activeFormType)
  useEffect(() => {
    if (previousFormType.current === activeFormType) return
    previousFormType.current = activeFormType
    if (setupIncomplete) setSetupOpen(true)
  }, [activeFormType, setupIncomplete])
  // Rejection is a decision with a reason; it never deletes the observation.
  const [rejectTarget, setRejectTarget] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState('')

  const visibleRows = rows.filter((row) => String(row.station ?? row.pointId ?? '').trim() !== '')
  const lastRow = visibleRows.at(-1)
  const lastStation = String(lastRow?.station ?? lastRow?.pointId ?? '')

  // The form only accepts string values. Flags such as `rejected` are audit
  // state, not observation input, so they stay on the stored row instead of
  // being round-tripped through the form as text.
  const editingValues: Record<string, string> | undefined = editingRow
    ? Object.fromEntries(
        Object.entries(editingRow).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      )
    : undefined

  const cardFields = activeFormType ? CARD_FIELDS[activeFormType] : []

  return (
    <section id="fieldbook-entry" tabIndex={-1} aria-label="Observation entry" className="flex min-w-0 scroll-mt-20 flex-col bg-[var(--bg-primary)] pb-[max(1rem,env(safe-area-inset-bottom))]">
      {/* One header: project book, active method and capture status. */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-primary)_94%,transparent)] px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Field book</p>
            <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
              {activeMethod?.label ?? 'Choose a method'}
            </h2>
            <p className="truncate text-[10px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                {online ? <Wifi aria-hidden="true" className="h-3 w-3 text-emerald-400" /> : <WifiOff aria-hidden="true" className="h-3 w-3 text-amber-400" />}
                <span className={online ? 'text-emerald-400' : 'text-amber-400'}>{online ? 'Online' : 'Offline'}</span>
              </span>
              {unsyncedCount > 0 && (
                <span className="text-amber-400">
                  {' · '}
                  <AlertTriangle aria-hidden="true" className="inline h-3 w-3" /> {unsyncedCount} pending
                </span>
              )}
              {lastSaved && (
                <span>
                  {' · '}
                  <Clock aria-hidden="true" className="inline h-3 w-3" /> saved {new Date(lastSaved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onViewAuditLog && (
              <button
                type="button"
                onClick={onViewAuditLog}
                className="grid min-h-11 min-w-11 place-items-center rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-muted)] transition hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                aria-label="View audit log"
                title={tr('ui.auditTrail')}
              >
                <History aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onSync}
              disabled={!online || !onSync || unsyncedCount === 0}
              aria-label="Sync pending readings"
              className={[
                'grid min-h-11 min-w-11 place-items-center rounded-lg transition',
                online && onSync && unsyncedCount > 0
                  ? 'bg-[var(--accent)] text-black active:scale-95'
                  : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] cursor-not-allowed',
              ].join(' ')}
            >
              <CloudUpload aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Method context: one line, then the chooser only when asked for. */}
      <div className="border-b border-[var(--border-color)] px-4 py-2">
        {activeMethod && (
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-xs leading-snug text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">
                {activeMethod.family === 'book' ? 'Book' : 'Point capture'}
              </span>
              {' · '}
              <span className="break-words">{activeMethod.purpose}</span>
            </p>
            <button
              type="button"
              onClick={() => setMethodChooserOpen((open) => !open)}
              aria-expanded={methodChooserOpen}
              className="min-h-11 shrink-0 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 text-xs font-semibold text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              Change
            </button>
          </div>
        )}
        {(!activeMethod || methodChooserOpen) && (
          <div className={activeMethod ? 'mt-2' : ''}>
            <MethodChooser activeMethodId={activeMethodId} onSelect={selectMethod} />
          </div>
        )}
      </div>

      {/* A closure summary exists only for book methods. Capture-only methods
          show their instruction instead, never a fabricated closure. */}
      {isBookMethod && (
        <>
          <details className="group mx-4 mb-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-sm font-semibold">
              <span>Results &amp; quality</span>
              <span className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                {qualitySummary.needsInput && visibleRows.length > 0 && 'Check inputs'}
                <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" />
              </span>
            </summary>
            <div className="space-y-3 border-t border-[var(--border-color)] p-3">
              <RealTimeQCPanel summary={qualitySummary} />
              {/* Computed values are read-only and separate from the observation cards. */}
              <div className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
                  Computed · read-only
                </div>
                {summaryErrors.length > 0 ? (
                  <ul className="mt-1 space-y-0.5 text-xs text-red-300">
                    {summaryErrors.slice(0, 3).map((message, index) => <li key={`summary-error-${index}`}>{message}</li>)}
                  </ul>
                ) : summaryItems.length > 0 ? (
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
                    {summaryItems.map((item) => (
                      <div key={item.label} className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] truncate">{item.label}</dt>
                        <dd className="font-mono text-sm text-[var(--text-primary)] truncate">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">Enter the setup and observations to compute.</p>
                )}
              </div>
            </div>
          </details>

          <details className="mx-4 mb-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-xs font-semibold">
              <span>Storage &amp; sync</span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
            </summary>
            <div className="border-t border-[var(--border-color)] pb-2">
              <OfflineCacheIndicator
                online={online}
                cachedReadings={visibleRows.length}
                pendingSync={unsyncedCount}
                lastSync={lastSaved}
              />
            </div>
          </details>
        </>
      )}

      {isCaptureMethod && activeMethod && (
        <section aria-labelledby="capture-method-heading" className="mx-4 my-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4">
          <h3 id="capture-method-heading" className="text-sm font-semibold text-[var(--text-primary)]">Capture only</h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">{activeMethod.instruction}</p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            No closure is computed for this method. Observations are saved to the journal and are available under Points.
          </p>
        </section>
      )}

      {/* Book workspace: setup, reading cards and their actions. */}
      {isBookMethod && (
      <div className="min-w-0 px-4 py-3">
        
        {/* Setup & Coordinates Panel */}
        <div className="mb-4 bg-[var(--bg-card)] rounded-xl border border-[var(--border-color)] overflow-hidden shadow-sm">
          <button
            aria-expanded={setupOpen}
              onClick={() => setSetupOpen(!setupOpen)}
            className="w-full flex min-h-12 items-center justify-between px-4 py-3 bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] text-sm font-semibold text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[var(--accent)]" />
              Setup & Coordinates
            </span>
            {setupOpen ? <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />}
          </button>

          {setupOpen && (
            <div className="p-4 border-t border-[var(--border-color)] space-y-3 bg-[color-mix(in_srgb,var(--bg-secondary)_25%,transparent)]">
              {activeFormType === 'leveling' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2 flex gap-2">
                    <button
                      onClick={() => setLevelMethod('rise_and_fall')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg border transition ${
                        levelMethod === 'rise_and_fall' ? 'bg-[var(--accent)] text-black border-transparent font-bold' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                      }`}
                    >
                      Rise & Fall
                    </button>
                    <button
                      onClick={() => setLevelMethod('height_of_collimation')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg border transition ${
                        levelMethod === 'height_of_collimation' ? 'bg-[var(--accent)] text-black border-transparent font-bold' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                      }`}
                    >
                      HOC (Collimation)
                    </button>
                  </div>
                  <div>
                    <label htmlFor="mfs-opening-rl" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Opening RL (m)</label>
                    <input id="mfs-opening-rl"
                      type="number"
                      inputMode="decimal"
                      className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      value={openingRL}
                      onChange={(e) => setOpeningRL(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="mfs-closing-rl" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Closing RL (m)</label>
                    <input
                      id="mfs-closing-rl"
                      type="number"
                      inputMode="decimal"
                      className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      value={closingRL}
                      placeholder="Optional"
                      onChange={(e) => setClosingRL(e.target.value)}
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="mfs-distance-km" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Distance (km)</label>
                    <input id="mfs-distance-km"
                      type="number"
                      inputMode="decimal"
                      className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      value={distanceKm}
                      onChange={(e) => setDistanceKm(e.target.value)}
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="mfs-closure-k" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">
                      Closure coefficient k (mm/√km)
                    </label>
                    <input
                      id="mfs-closure-k"
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      value={closureCoefficient}
                      onChange={(e) => setClosureCoefficient(e.target.value)}
                    />
                    <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                      Default 10 from RDM 1.1 Kenya 2025 Table 5.1. Editable — confirm the value your specification requires.
                    </p>
                  </div>
                </div>
              )}

              {activeFormType === 'traverse' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    {(['open', 'closed', 'link'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setTravMode(m)}
                        className={`flex-1 py-2 text-xs font-semibold rounded-lg border capitalize transition ${
                          travMode === m ? 'bg-[var(--accent)] text-black border-transparent font-bold' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="mfs-start-stn" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Start Stn</label>
                      <input id="mfs-start-stn"
                        type="text"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] uppercase focus:outline-none focus:border-[var(--accent)]"
                        value={startStation}
                        onChange={(e) => setStartStation(e.target.value.toUpperCase())}
                      />
                    </div>
                    <div>
                      <label htmlFor="mfs-start-e" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Start E (m)</label>
                      <input id="mfs-start-e"
                        type="number"
                        inputMode="decimal"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        value={startE}
                        onChange={(e) => setStartE(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="mfs-start-n" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Start N (m)</label>
                      <input id="mfs-start-n"
                        type="number"
                        inputMode="decimal"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        value={startN}
                        onChange={(e) => setStartN(e.target.value)}
                      />
                    </div>
                  </div>
                  {travMode === 'link' && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[color-mix(in_srgb,var(--border-color)_50%,transparent)]">
                      <div>
                        <label htmlFor="mfs-close-e" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Close E (m) *</label>
                        <input id="mfs-close-e"
                          type="number"
                          inputMode="decimal"
                          className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                          value={closeE}
                          onChange={(e) => setCloseE(e.target.value)}
                        />
                      </div>
                      <div>
                        <label htmlFor="mfs-close-n" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Close N (m) *</label>
                        <input id="mfs-close-n"
                          type="number"
                          inputMode="decimal"
                          className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                          value={closeN}
                          onChange={(e) => setCloseN(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeFormType === 'control' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {controlSetups.map((s, idx) => {
                      const label = s.station.name?.trim() ? s.station.name.trim() : `Setup ${idx + 1}`
                      const active = s.id === activeControlSetupId
                      return (
                        <button
                          key={s.id}
                          onClick={() => setActiveControlSetupId(s.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs border whitespace-nowrap transition-colors ${
                            active ? 'bg-[var(--accent)] text-black border-transparent font-semibold shadow-sm' : 'bg-[var(--bg-secondary)] border-[var(--border-color)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                    <button
                      onClick={() => {
                        const id = crypto.randomUUID()
                        const suffix = controlSetups.length + 1
                        const template = controlStation
                        setControlSetups((prev) => [
                          ...prev,
                          {
                            id,
                            station: { ...template, name: template.name ? `${template.name}_${suffix}` : `STN${suffix}` },
                            rows: [{ id: crypto.randomUUID(), pointId: `P1`, instrumentHeight: '1.500', targetHeight: '1.500', bearing: '', verticalAngle: '0', slopeDistance: '', remarks: '' }],
                          },
                        ])
                        setActiveControlSetupId(id)
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] text-[var(--accent)] font-semibold whitespace-nowrap"
                    >
                      + Setup
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[color-mix(in_srgb,var(--border-color)_50%,transparent)]">
                    <div className="col-span-2">
                      <label htmlFor="mfs-station-name" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Station Name</label>
                      <input id="mfs-station-name"
                        type="text"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] uppercase focus:outline-none focus:border-[var(--accent)]"
                        value={controlStation.name}
                        onChange={(e) => setControlStation((p: ControlStation) => ({ ...p, name: e.target.value.toUpperCase() }))}
                      />
                    </div>
                    <div>
                      <label htmlFor="mfs-station-e" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Station E (m)</label>
                      <input id="mfs-station-e"
                        type="number"
                        inputMode="decimal"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        value={controlStation.e}
                        onChange={(e) => setControlStation((p: ControlStation) => ({ ...p, e: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label htmlFor="mfs-station-n" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Station N (m)</label>
                      <input id="mfs-station-n"
                        type="number"
                        inputMode="decimal"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        value={controlStation.n}
                        onChange={(e) => setControlStation((p: ControlStation) => ({ ...p, n: e.target.value }))}
                      />
                    </div>
                    <div className="col-span-2">
                      <label htmlFor="mfs-station-z" className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Elevation Z (m)</label>
                      <input id="mfs-station-z"
                        type="number"
                        inputMode="decimal"
                        className="w-full min-h-12 px-3 py-2 text-base bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        value={controlStation.z}
                        onChange={(e) => setControlStation((p: ControlStation) => ({ ...p, z: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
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
                            rows: src.rows.map((r: ControlRow) => ({ ...r, id: crypto.randomUUID() })),
                          },
                        ])
                        setActiveControlSetupId(id)
                      }}
                      className="flex-1 py-2 text-xs font-semibold bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] rounded-lg"
                    >
                      Duplicate Setup
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {visibleRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-color)] px-4 py-8 text-center">
            <p className="text-base font-medium text-[var(--text-secondary)] mb-1">No readings yet</p>
            <p className="text-sm text-[var(--text-muted)]">
              Use Add reading to record your first observation.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Summary line at top */}
            <div className="flex items-center justify-between px-1 pb-1 text-xs text-[var(--text-muted)]">
              <span>{visibleRows.length} reading{visibleRows.length !== 1 ? 's' : ''}</span>
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {lastSaved ? `Last save ${new Date(lastSaved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Save before leaving site'}
              </span>
            </div>

            {visibleRows.map((row, idx) => (
                <SwipeableRow
                  key={row.id}
                  id={row.id}
                  onDuplicate={(id) => {
                    const src = rows.find((r) => r.id === id)
                    if (!src) return
                    const clone: Record<string, string> = {}
                    for (const [k, v] of Object.entries(src)) clone[k] = typeof v === 'string' ? v : String(v)
                    clone.id = ''
                    void Promise.resolve().then(() => onAddRow(clone, [])).catch((error: unknown) => {
                      logger.error('Could not duplicate field reading:', { error })
                    })
                  }}
                  onReject={(id) => { setRejectTarget(id); setRejectReason(''); setRejectError('') }}
                  onEdit={() => { setEditingRow(row); setShowForm(true) }}
                  isRejected={row.rejected === true}
                >
                <div
                  className={[
                    'relative bg-[var(--bg-card)] rounded-xl border transition-all overflow-hidden',
                    row.rejected ? 'border-amber-500/40 opacity-75' : 'border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)]',
                  ].join(' ')}
                >
                  <div className="flex items-stretch">
                    {/* Card body */}
                    <div className={`flex-1 p-3.5 ${row.rejected ? 'line-through decoration-amber-400/70' : ''}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[var(--text-muted)]">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] font-mono">
                          {row._timestamp ? new Date(String(row._timestamp)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                        {cardFields.map((f) => {
                          const val = row[f.key]
                          return (
                            <div key={f.key} className="min-w-0">
                              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] truncate">{f.label}</div>
                              <div className={[
                                'text-sm truncate',
                                f.mono ? 'font-mono text-[var(--text-primary)]' : 'font-semibold text-[var(--accent)]',
                              ].join(' ')}>
                                {val || '—'}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      {row.remarks && (
                        <p className="mt-2 text-xs text-[var(--text-secondary)] italic line-clamp-2">
                          {row.remarks}
                        </p>
                      )}
                      {row.rejected && (
                        <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-300 no-underline">
                          Rejected — {row.rejectedReason || 'reason not recorded'}
                        </div>
                      )}
                    </div>

                    {row.rejected ? (
                      <button type="button" onClick={() => onRestoreRow(row.id)} aria-label={`Restore reading ${row.station || row.pointId}`} className="min-h-12 min-w-12 px-3 text-xs font-semibold text-amber-400">Restore</button>
                    ) : (
                      <button type="button" onClick={() => { setEditingRow(row); setShowForm(true) }} aria-label={`Edit reading ${row.station || row.pointId}`} className="min-h-12 min-w-12 px-3 text-xs font-semibold text-[var(--accent)]">Edit</button>
                    )}
                    {/* Hint nudge */}
                    <div className="flex flex-col items-center justify-center w-6 bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)]">
                      <span className="text-[8px] text-[var(--text-muted)] [writing-mode:vertical-lr] opacity-40">swipe</span>
                    </div>
                  </div>
                </div>
                </SwipeableRow>
              ))}
          </div>
        )}

      </div>
      )}

      {/* Reject-with-reason dialog. The observation is never deleted. */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[75] flex items-end bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Reject observation">
          <div className="max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Reject this observation?</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              It stays in the book, struck through, is excluded from computation, and the rejection is recorded in the audit trail.
            </p>
            <label className="mt-3 block text-xs font-medium text-[var(--text-secondary)]">
              Reason (required)
              <textarea
                value={rejectReason}
                onChange={(event) => { setRejectReason(event.target.value); setRejectError('') }}
                rows={2}
                className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-base text-[var(--text-primary)]"
              />
            </label>
            {rejectError && <p role="alert" className="mt-1 text-xs text-red-400">{rejectError}</p>}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="min-h-11 flex-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2.5 text-sm font-semibold text-amber-300"
                onClick={() => {
                  const reason = rejectReason.trim()
                  if (!reason) { setRejectError('Enter the reason for rejecting this observation.'); return }
                  onRejectRow(rejectTarget, reason)
                  setRejectTarget(null)
                  setRejectReason('')
                }}
              >
                Reject observation
              </button>
              <button
                type="button"
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm font-semibold text-[var(--text-secondary)]"
                onClick={() => { setRejectTarget(null); setRejectReason(''); setRejectError('') }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One primary action, always reachable above the phone's safe area. */}
      {activeMethod && (
        <div className="sticky bottom-0 z-20 mt-auto border-t border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-primary)_94%,transparent)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          {isBookMethod ? (
            <button
              type="button"
              onClick={() => { setEditingRow(undefined); setShowForm(true) }}
              className="btn btn-primary min-h-12 w-full gap-2 text-sm font-semibold"
              aria-label={`Add ${formLabel} reading`}
            >
              <Plus aria-hidden="true" className="h-5 w-5" />
              Add reading
            </button>
          ) : (
            <a
              href={activeMethod.capture === 'stakeout' ? '/field/setout' : '/field/collect'}
              className="btn btn-primary min-h-12 w-full gap-2 text-sm font-semibold"
            >
              <Crosshair aria-hidden="true" className="h-5 w-5" />
              {activeMethod.capture === 'stakeout' ? 'Open set-out' : 'Open capture workspace'}
            </a>
          )}
        </div>
      )}

      {showForm && isBookMethod && activeFormType && (
        <UniversalMobileObservationForm
          initialValues={editingValues}
          surveyType={activeFormType}
          stationName={stationName}
          lastStation={lastStation}
          online={online}
          unsyncedCount={unsyncedCount}
          onPullInstrumentReading={onPullInstrumentReading}
          onAdd={async (row, photos) => {
            await onAddRow({ ...row, _timestamp: new Date().toISOString() }, photos)
          }}
          onClose={() => { setShowForm(false); setEditingRow(undefined) }}
        />
      )}
    </section>
  )
}
