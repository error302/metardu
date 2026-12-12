'use client';

/**
 * ManualPointEntry — keyed point capture for the field collector.
 *
 * A crew without a connected instrument (or with a dead battery, or a
 * total station the phone cannot reach over serial) must still be able to
 * record points. Typed coordinates go through the same retained observation
 * pipeline as instrument captures and are marked `INSTRUMENT_SOURCE=manual`,
 * so the office can tell keyed points from measured ones.
 */

import { useState } from 'react'
import { Keyboard } from 'lucide-react'

interface ManualPointEntryProps {
  /** The next point ID the session would hand out, e.g. "P7". */
  nextPointId: string
  disabled?: boolean
  /** Why recording is unavailable, shown instead of letting taps fail silently. */
  disabledReason?: string
  /** Receives the typed coordinates in the project grid, metres. */
  onCapture: (reading: { easting: number; northing: number; elevation?: number }) => Promise<boolean>
}

const numeric = (value: string): number | null => {
  const parsed = Number(value)
  return value.trim() && Number.isFinite(parsed) ? parsed : null
}

export function ManualPointEntry({ nextPointId, disabled = false, disabledReason, onCapture }: ManualPointEntryProps) {
  const [open, setOpen] = useState(false)
  const [easting, setEasting] = useState('')
  const [northing, setNorthing] = useState('')
  const [elevation, setElevation] = useState('')
  const [status, setStatus] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const [recording, setRecording] = useState(false)

  const east = numeric(easting)
  const north = numeric(northing)
  const height = elevation.trim() ? numeric(elevation) : undefined
  const valid = east !== null && north !== null && (height === undefined || height !== null)

  const record = async () => {
    if (!valid || disabled || recording) return
    setRecording(true); setStatus(null)
    try {
      const saved = await onCapture({ easting: east, northing: north, ...(height !== undefined ? { elevation: height } : {}) })
      if (saved) {
        setEasting(''); setNorthing(''); setElevation('')
        setStatus({ tone: 'info', text: `Recorded ${nextPointId} from manual entry. It delivers with the rest of the session.` })
      } else {
        setStatus({ tone: 'error', text: 'The point was not recorded — check the point ID and the session setup, then retry.' })
      }
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : 'The point could not be recorded.' })
    } finally {
      setRecording(false)
    }
  }

  return (
    <div className="mt-4 w-full max-w-md rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
          <Keyboard className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          Manual point entry
        </span>
        <span className="text-xs text-[var(--text-muted)]">{open ? 'Hide' : `No instrument needed · next: ${nextPointId}`}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-[var(--border-color)] p-4">
          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
            Type the coordinates in the project grid. The point is recorded as manually entered —
            the office can tell it apart from instrument measurements.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Easting
              <input
                inputMode="decimal"
                value={easting}
                onChange={(event) => setEasting(event.target.value)}
                placeholder="e.g. 500123.456"
                aria-label="Easting (manual entry)"
                className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
              />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Northing
              <input
                inputMode="decimal"
                value={northing}
                onChange={(event) => setNorthing(event.target.value)}
                placeholder="e.g. 9850123.456"
                aria-label="Northing (manual entry)"
                className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
              />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Elevation
              <input
                inputMode="decimal"
                value={elevation}
                onChange={(event) => setElevation(event.target.value)}
                placeholder="optional"
                aria-label="Elevation (manual entry, optional)"
                className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => void record()}
            disabled={!valid || disabled || recording}
            className="min-h-11 w-full rounded-lg border border-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] disabled:opacity-50"
          >
            {recording ? 'Recording…' : `Record ${nextPointId} (manual)`}
          </button>
          {disabled && disabledReason && (
            <p role="status" className="text-xs text-amber-400">{disabledReason}</p>
          )}
          {status && (
            <p role={status.tone === 'error' ? 'alert' : 'status'} className={`text-xs ${status.tone === 'error' ? 'text-rose-400' : 'text-emerald-400'}`}>
              {status.text}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
