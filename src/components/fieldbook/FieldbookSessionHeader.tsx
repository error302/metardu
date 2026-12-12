'use client'

/**
 * FieldbookSessionHeader — one collapsible header shared by every observation
 * tab (leveling, traverse, control). It records the conditions an observation
 * was made under, not a certification: the values are saved with the book and
 * printed with the export.
 */

import { useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import type { FieldbookSession } from '@/app/fieldbook/types'
import { CrsPicker } from '@/components/spatial/CrsPicker'
import { applyDeclaredCrsIfEmpty, useProjectReferenceCrs } from '@/components/spatial/useProjectReferenceCrs'

/**
 * Separated status channels. Each is optional and rendered only when the
 * caller supplies it, so an unused instrument or collaboration socket never
 * leaves a permanent generic "Disconnected" message in the header.
 */
export interface FieldbookHeaderStatus {
  /** The instrument is part of this book only when this is supplied. */
  instrument?: { state: 'connected' | 'disconnected'; name?: string }
  /** Durable local save is distinct from server receipt. */
  localSave?: 'saved' | 'pending' | 'error'
  /** Cloud delivery is distinct from a local save. */
  cloudSync?: 'delivered' | 'pending' | 'offline' | 'error'
  /** Project/book revision, shown only when there is one. */
  revision?: string
  /** Optional live-collaboration state; omitted when not in use. */
  collaboration?: string
}

type Props = {
  session: FieldbookSession
  onChange: (patch: Partial<FieldbookSession>) => void
  /** Mobile renders the same fields with larger touch targets. */
  compact?: boolean
  /**
   * When set, the project's declared reference system is auto-applied to an
   * empty session CRS — one less choice to get wrong in the field. The
   * surveyor can still pick a different grid for the book.
   */
  projectId?: string
  /** Optional project name, shown first on the one summary line. */
  projectName?: string
  /** Optional name of the open book, shown on the one summary line. */
  bookName?: string
  /** Optional method label (Levelling, Traverse, Control…). */
  methodLabel?: string
  /** Optional separated status channels. Absent channels are not rendered. */
  status?: FieldbookHeaderStatus
}

const inputClass =
  'mt-1 block min-h-11 w-full min-w-0 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-base md:text-sm'

export function FieldbookSessionHeader({
  session,
  onChange,
  compact = false,
  projectId,
  projectName,
  bookName,
  methodLabel,
  status,
}: Props) {
  const declared = useProjectReferenceCrs(projectId)
  // Once the surveyor picks a CRS (or clears the field), auto-apply stands
  // down for this header — the tool never fights the user's choice.
  const userPickedRef = useRef(false)

  // Auto-apply the declared project grid while the session CRS is empty.
  // A value the surveyor picked is never overwritten.
  useEffect(() => {
    if (userPickedRef.current) return
    const applied = applyDeclaredCrsIfEmpty(session.crs, declared)
    if (applied) onChange({ crs: applied })
  }, [session.crs, declared, onChange])

  const handleCrsChange = (crs: string) => {
    userPickedRef.current = true
    onChange({ crs })
  }

  const provenance = session.crs && session.crs === declared.crs
    ? declared.source === 'declared'
      ? 'from the project\u2019s declared reference system'
      : declared.source === 'legacy'
        ? 'from the project\u2019s saved datum and zone fields'
        : undefined
    : undefined

  const summaryParts = [
    session.date ? `Date ${session.date}` : 'Date not set',
    session.party.trim() || 'Party not set',
    [session.instrumentMake, session.instrumentModel].filter(Boolean).join(' ') || 'Instrument not set',
    session.crs.trim() ? `CRS ${session.crs}` : 'CRS not set',
  ]

  // One line for the identity of the book; status channels stay separate.
  const primaryLine = [projectName, bookName, methodLabel, ...summaryParts].filter(Boolean).join(' · ')

  const statusEntries: Array<{ key: string; label: string; glyph: string; tone: 'ok' | 'pending' | 'error' | 'neutral' }> = []
  if (status?.instrument) {
    const connected = status.instrument.state === 'connected'
    statusEntries.push({
      key: 'instrument',
      label: connected
        ? `Instrument connected${status.instrument.name ? `: ${status.instrument.name}` : ''}`
        : 'Instrument disconnected',
      glyph: connected ? '✓' : '!',
      tone: connected ? 'ok' : 'error',
    })
  }
  if (status?.localSave) {
    statusEntries.push({
      key: 'local-save',
      label: status.localSave === 'saved' ? 'Saved locally'
        : status.localSave === 'pending' ? 'Saving locally'
          : 'Local save failed',
      glyph: status.localSave === 'saved' ? '▣' : status.localSave === 'pending' ? '…' : '!',
      tone: status.localSave === 'saved' ? 'ok' : status.localSave === 'pending' ? 'pending' : 'error',
    })
  }
  if (status?.cloudSync) {
    statusEntries.push({
      key: 'cloud-sync',
      label: status.cloudSync === 'delivered' ? 'Cloud delivered'
        : status.cloudSync === 'pending' ? 'Cloud sync pending'
          : status.cloudSync === 'offline' ? 'Cloud unavailable'
            : 'Cloud sync failed',
      glyph: status.cloudSync === 'delivered' ? '✓' : status.cloudSync === 'pending' ? '…' : '!',
      tone: status.cloudSync === 'delivered' ? 'ok' : status.cloudSync === 'pending' ? 'pending' : 'error',
    })
  }
  if (status?.revision) {
    statusEntries.push({ key: 'revision', label: `Revision ${status.revision}`, glyph: '↻', tone: 'neutral' })
  }
  if (status?.collaboration) {
    statusEntries.push({ key: 'collaboration', label: `Live collaboration: ${status.collaboration}`, glyph: '◉', tone: 'neutral' })
  }

  const toneClass = {
    ok: 'text-emerald-400 border-emerald-700/60',
    pending: 'text-amber-300 border-amber-700/60',
    error: 'text-red-300 border-red-700/60',
    neutral: 'text-[var(--text-secondary)] border-[var(--border-color)]',
  } as const

  return (
    <details className="card group p-3" data-testid="fieldbook-session">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            {bookName ?? 'Session header'}
          </span>
          <span className="mt-0.5 block truncate text-xs text-[var(--text-muted)]" data-testid="fieldbook-session-primary">
            {primaryLine}
          </span>
          {statusEntries.length > 0 && (
            <span
              className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"
              role="list"
              aria-label="Fieldbook status"
              data-testid="fieldbook-session-status"
            >
              {statusEntries.map((entry) => (
                <span
                  key={entry.key}
                  role="listitem"
                  className={`inline-flex items-center gap-1 rounded border bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[11px] font-medium ${toneClass[entry.tone]}`}
                >
                  <span aria-hidden="true">{entry.glyph}</span>
                  {entry.label}
                </span>
              ))}
            </span>
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className={`mt-3 grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Date
          <input
            type="date"
            className={inputClass}
            value={session.date}
            onChange={(event) => onChange({ date: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Party / crew
          <input
            type="text"
            className={inputClass}
            placeholder="Names of the survey party"
            value={session.party}
            onChange={(event) => onChange({ party: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Weather
          <input
            type="text"
            className={inputClass}
            placeholder="e.g. overcast, light wind"
            value={session.weather}
            onChange={(event) => onChange({ weather: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Instrument make
          <input
            type="text"
            className={inputClass}
            placeholder="e.g. Leica"
            value={session.instrumentMake}
            onChange={(event) => onChange({ instrumentMake: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Instrument model
          <input
            type="text"
            className={inputClass}
            placeholder="e.g. TS16"
            value={session.instrumentModel}
            onChange={(event) => onChange({ instrumentModel: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Serial number
          <input
            type="text"
            className={inputClass}
            placeholder="Instrument serial"
            value={session.instrumentSerial}
            onChange={(event) => onChange({ instrumentSerial: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Calibration date
          <input
            type="date"
            className={inputClass}
            value={session.calibrationDate}
            onChange={(event) => onChange({ calibrationDate: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Calibration reference
          <input
            type="text"
            className={inputClass}
            placeholder="Certificate or baseline report"
            value={session.calibrationReference}
            onChange={(event) => onChange({ calibrationReference: event.target.value })}
          />
        </label>

        <label className="text-xs font-medium text-[var(--text-secondary)]">
          Units
          <select
            className={inputClass}
            value={session.units}
            onChange={(event) => onChange({ units: event.target.value === 'feet' ? 'feet' : 'metres' })}
          >
            <option value="metres">Metres</option>
            <option value="feet">Feet</option>
          </select>
        </label>

        {/* The survey grid is selected from the registry, never typed: a
            mistyped EPSG code silently moves every recorded observation. */}
        <div className="text-xs font-medium text-[var(--text-secondary)]">
          <CrsPicker
            id="fieldbook-session-crs"
            label="CRS / survey grid"
            value={session.crs}
            onChange={handleCrsChange}
            provenance={provenance}
            hint="Recorded with the book and printed with exports."
          />
        </div>
      </div>

      <p className="mt-3 text-xs text-[var(--text-muted)]">
        Recorded with the book and printed with exports. These are declared field conditions — not a
        certification of accuracy. The map and computations use the project&apos;s declared survey grid.
      </p>
    </details>
  )
}
