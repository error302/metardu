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

import { useEffect, useState } from 'react'
import { Wifi, WifiOff, CloudUpload, Plus, ChevronUp, ChevronDown, CheckCircle2, AlertTriangle, Clock, History, Settings, Ruler, Compass, MapPin } from 'lucide-react'
import type { MobileSurveyType } from './UniversalMobileObservationForm'
import { UniversalMobileObservationForm } from './UniversalMobileObservationForm'
import type { CapturedBeaconPhoto } from './BeaconPhotoCapture'
import { OfflineCacheIndicator } from './MobileFieldUX'
import { RealTimeQCPanel } from '@/components/survey/RealTimeQCPanel'
import type { BookQualitySummary } from '@/lib/fieldbook/qualitySummary'
import type { ControlRow, ControlSetup } from '@/app/fieldbook/types'
import { SwipeableRow } from './FieldbookSwipeWrapper'
import { logger } from '@/lib/logger'

export type Row = { id: string; rejected?: boolean; rejectedReason?: string; [key: string]: string | boolean | undefined }

type ControlStation = { name: string; e: string; n: string; z: string }

export type { ControlSetup }

interface MobileFieldbookShellProps {
  entryRequest?: number
  surveyType: MobileSurveyType
  onSurveyTypeChange: (t: MobileSurveyType) => void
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

const TYPE_LABELS: Record<MobileSurveyType, { label: string; icon: typeof Ruler }> = {
  leveling:     { label: 'Leveling',     icon: Ruler },
  traverse:     { label: 'Traverse',     icon: Compass },
  control:      { label: 'Control',      icon: MapPin },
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
  const [showForm, setShowForm] = useState(false)
  const [editingRow, setEditingRow] = useState<Row | undefined>(undefined)
  useEffect(() => { if (entryRequest > 0) { setEditingRow(undefined); setShowForm(true) } }, [entryRequest])
  // Manual entry starts with setup visible until the required opening
  // values exist — a collapsed panel hid where coordinates are entered (P0 mobile).
  const setupIncomplete = surveyType === 'leveling'
    ? !openingRL.trim()
    : surveyType === 'traverse'
      ? !(startStation.trim() && startE.trim() && startN.trim())
      : surveyType === 'control'
        ? !(controlStation.name.trim() && controlStation.e.trim() && controlStation.n.trim())
        : false
  const [setupOpen, setSetupOpen] = useState(setupIncomplete)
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

  const cardFields = CARD_FIELDS[surveyType]

  return (
    <section id="fieldbook-entry" tabIndex={-1} aria-label="Observation entry" className="flex min-w-0 scroll-mt-20 flex-col bg-[var(--bg-primary)]">
      {/* â”€â”€â”€ Capture status â”€â”€â”€ */}
      <div className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className={[
            'flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium',
            online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
          ].join(' ')}>
            {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{online ? 'Online' : 'Offline'}</span>
          </div>
          {unsyncedCount > 0 && (
            <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-500/15 text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              {unsyncedCount} pending
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {lastSaved && (
            <span className="text-[10px] text-[var(--text-muted)] hidden xs:inline">
              <Clock className="w-3 h-3 inline mr-0.5" />
              {new Date(lastSaved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          {onViewAuditLog && (
            <button
              onClick={onViewAuditLog}
              className="grid place-items-center min-w-11 min-h-11 rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
              aria-label="View audit log"
              title="Audit trail"
            >
              <History className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onSync}
            disabled={!online || !onSync || unsyncedCount === 0}
            className={[
              'flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg text-xs font-medium transition',
              online && onSync && unsyncedCount > 0
                ? 'bg-[var(--accent)] text-black active:scale-95'
                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] cursor-not-allowed',
            ].join(' ')}
          >
            <CloudUpload className="w-3.5 h-3.5" />
            Sync
          </button>
        </div>
      </div>

      {/* â”€â”€â”€ Survey type chips â”€â”€â”€ */}
      <div className="space-y-2 px-4 py-3">
        <div role="group" aria-label="Survey type" className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {(Object.keys(TYPE_LABELS) as MobileSurveyType[]).map((t) => {
            const meta = TYPE_LABELS[t]
            const active = t === surveyType
            return (
              <button
                key={t}
                type="button"
                aria-pressed={active}
                onClick={() => onSurveyTypeChange(t)}
                className={[
                  'flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md border px-1 py-2 text-center text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-black'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_40%,transparent)]',
                ].join(' ')}
              >
                <meta.icon aria-hidden="true" className="hidden h-3.5 w-3.5 shrink-0 min-[360px]:block" />
                <span>{meta.label}</span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => { setEditingRow(undefined); setShowForm(true) }}
          className="btn btn-primary min-h-12 w-full gap-2 text-sm font-semibold"
          aria-label={`Add ${TYPE_LABELS[surveyType].label} reading`}
        >
          <Plus aria-hidden="true" className="h-5 w-5" />
          Add reading
        </button>
      </div>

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

      <OfflineCacheIndicator
        online={online}
        cachedReadings={visibleRows.length}
        pendingSync={unsyncedCount}
        lastSync={lastSaved}
      />

      {/* â”€â”€â”€ Card list â”€â”€â”€ */}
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
              {surveyType === 'leveling' && (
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

              {surveyType === 'traverse' && (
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

              {surveyType === 'control' && (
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

      {showForm && (
        <UniversalMobileObservationForm
          initialValues={editingValues}
          surveyType={surveyType}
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
