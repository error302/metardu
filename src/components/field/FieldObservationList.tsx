'use client';

/**
 * FieldObservationList — scrollable list of captured measurements
 *
 * Shows recent measurements with:
 *   - Point ID + timestamp
 *   - Coordinates (E/N/Z for total station, lat/lon for GNSS)
 *   - Sync status (synced/pending)
 *   - Attributed supersession with a required operator reason
 *
 * Designed for field use: large touch targets, high contrast.
 */

import { memo, useState, type FormEvent } from 'react'
import { Trash2, CloudCheck, CloudOff, Clock } from 'lucide-react'
import type { FieldMeasurement } from '@/lib/field/fieldSession'
import { findFieldCode } from '@/lib/field/fieldCodePicker'
import { readFieldPointCode, readFieldQuality } from '@/lib/field/pointIds'

interface FieldObservationListProps {
  measurements: FieldMeasurement[]
  onSupersede?: (id: string, reason: string) => Promise<void> | void
}

export const FieldObservationList = memo(function FieldObservationList({
  measurements,
  onSupersede,
}: FieldObservationListProps) {
  const [message, setMessage] = useState('')
  if (measurements.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <Clock className="w-8 h-8 text-[var(--text-muted)] mb-2" />
        <p className="text-sm text-[var(--text-muted)]">No measurements yet</p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Set up your station and tap MEASURE to begin
        </p>
      </div>
    )
  }

  // Show most recent first
  const sorted = [...measurements].sort((a, b) => b.timestamp - a.timestamp)

  return (
    <div className="overflow-y-auto max-h-[max(10rem,calc(100dvh-20rem))]">
      <div className="px-4 py-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]">
        <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
          {measurements.length} Measurement{measurements.length !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="divide-y divide-[var(--border-color)]">
        {sorted.map((m) => (
          <ObservationRow
            key={m.id}
            measurement={m}
            onSupersede={onSupersede}
            onComplete={() => setMessage('Original observation preserved. Sync to record the supersession.')}
          />
        ))}
      </div>
      {message && <p role="status" className="border-t border-[var(--border-color)] px-4 py-3 text-sm text-[var(--survey)]">{message}</p>}
    </div>
  )
})

/** The observation's capture source, kept distinct from the coordinates themselves. */
function ObservationSource({ measurement }: { measurement: FieldMeasurement }) {
  const manualSource =
    measurement.instrumentType === null &&
    /(?:^|;\s*)INSTRUMENT_SOURCE=manual(?:;|$)/.test(measurement.notes ?? '')
  if (measurement.instrumentType === 'total_station') return <p>Source: total station</p>
  if (measurement.instrumentType === 'gnss_rover' || measurement.instrumentType === 'gnss_static') {
    return <p>Source: GNSS receiver</p>
  }
  if (measurement.instrumentType === 'level') return <p>Source: level</p>
  if (manualSource) return <p>Source: manual entry (keyed coordinates)</p>
  return <p>Instrument type unrecorded</p>
}

function ObservationRow({
  measurement,
  onSupersede,
  onComplete,
}: {
  measurement: FieldMeasurement
  onSupersede?: (id: string, reason: string) => Promise<void> | void
  onComplete: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const observedAt = new Date(measurement.timestamp)
  const recordedAt = Number.isFinite(observedAt.getTime()) ? observedAt.toISOString() : undefined
  const time = recordedAt ? observedAt.toLocaleTimeString('en-KE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }) : 'Time unrecorded'

  const isGNSS = measurement.instrumentType === 'gnss_rover'||measurement.instrumentType==='gnss_static'
  const hasGrid = measurement.easting != null && measurement.northing != null
  const hasGeographic = measurement.latitude != null && measurement.longitude != null
  // CODE=/QC= are machine-readable capture metadata. Show them as survey
  // language in the row instead of leaking raw tokens into the point log.
  const featureCode = readFieldPointCode(measurement.notes)
  const featureDefinition = findFieldCode(featureCode)
  const qualityToken = readFieldQuality(measurement.notes)
  const qualityLabel = ({
    RTK_FIXED: 'RTK Fixed',
    RTK_FLOAT: 'RTK Float',
    DGPS: 'DGPS',
    SINGLE: 'Autonomous GPS',
    NO_FIX: 'No fix',
    TOTAL_STATION: 'Total station',
  } as Record<string, string>)[qualityToken] ?? qualityToken.replace(/_/g, ' ')

  async function confirmSupersession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!onSupersede) return
    const trimmedReason = reason.trim()
    if (!trimmedReason) {
      setError('Enter a reason for superseding this observation.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSupersede(measurement.id, trimmedReason)
      setConfirming(false)
      setReason('')
      onComplete()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not record the supersession. The original observation is unchanged.')
    } finally {
      setBusy(false)
    }
  }

  const visibleNotes = measurement.notes?.split(';').map(note => note.trim())
    .filter(note => note && !/^(?:CODE|QC|ROAD_CODE|CHAINAGE_M|METARDU_POINT_ID|INSTRUMENT_READING_ID|INSTRUMENT_SOURCE|INSTRUMENT_POINT_NAME)=/.test(note))
    .join(' · ')

  return (
    <>
    <div className="flex items-start gap-3 px-4 py-2.5 hover:bg-[var(--bg-secondary)] transition-colors">
      {/* Sync icon */}
      <div className="mt-0.5 shrink-0">
        {measurement.synced ? (
          <CloudCheck className="w-4 h-4 text-[var(--success)]" />
        ) : (
          <CloudOff className="w-4 h-4 text-[var(--warning)]" />
        )}
      </div>

      {/* Main content */}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 break-all font-mono font-bold text-sm text-[var(--text-primary)]">
            {measurement.pointId}
          </span>
          <time dateTime={recordedAt} className="text-xs text-[var(--text-muted)] font-mono">{time}</time>
        </div>

        <div className="mt-1 space-y-1 text-xs text-[var(--text-secondary)]">
          {measurement.stationFrom && <p className="break-words">Station: {measurement.stationFrom}</p>}
          {hasGrid && <p className="font-mono tabular-nums">E {measurement.easting?.toFixed(3)} · N {measurement.northing?.toFixed(3)} m <span className="font-sans">({measurement.horizontalCrs ?? 'grid CRS unrecorded'})</span></p>}
          {hasGeographic && <p className="font-mono tabular-nums">Lat {measurement.latitude?.toFixed(7)} · Lon {measurement.longitude?.toFixed(7)} <span className="font-sans">({measurement.geographicCrs ?? 'geographic CRS unrecorded'})</span></p>}
          {measurement.elevation != null && <p className="font-mono tabular-nums">Recorded H {measurement.elevation.toFixed(3)} m</p>}
          {measurement.fixQuality && <p>Fix: {measurement.fixQuality.toUpperCase()}</p>}
          {qualityToken && <p>Capture quality: {qualityLabel}</p>}
          {featureCode && (
            <p>
              Code: <span className="font-mono font-semibold">{featureCode}</span>
              {featureDefinition ? ` · ${featureDefinition.label} → layer ${featureDefinition.layer}` : ' · code not in the survey table'}
            </p>
          )}
          <p aria-live="polite">{measurement.synced ? 'Synced to the office' : 'Saved on this device — sync pending'}</p>
          <ObservationSource measurement={measurement} />
        </div>

        {/* Measurement details */}
        {!isGNSS && measurement.slopeDistance != null && (
          <div className="mt-0.5 text-xs text-[var(--text-muted)] font-mono">
            SD: {measurement.slopeDistance.toFixed(3)}m
            {measurement.horizontalAngle && (
              <span className="ml-2">
                HA: {measurement.horizontalAngle.deg}°{measurement.horizontalAngle.min}'{measurement.horizontalAngle.sec}"
              </span>
            )}
            {measurement.verticalAngle && (
              <span className="ml-2">
                VA: {measurement.verticalAngle.deg}°{measurement.verticalAngle.min}'{measurement.verticalAngle.sec}"
              </span>
            )}
          </div>
        )}

        {/* GNSS quality */}
        {isGNSS && measurement.satellites != null && (
          <div className="mt-0.5 text-xs text-[var(--text-muted)] font-mono">
            SAT {measurement.satellites} sats
            {measurement.hdop != null && ` · HDOP ${measurement.hdop.toFixed(1)}`}
          </div>
        )}

        {/* Notes */}
        {visibleNotes && <p className="mt-1 break-words text-xs text-[var(--text-secondary)]">{visibleNotes}</p>}
      </div>

      {/* Supersede: the original observation remains in the field record. */}
      {onSupersede && (
        <button
          type="button"
          onClick={() => { setConfirming(true); setError(null) }}
          className="min-h-11 min-w-11 shrink-0 p-1 text-[var(--text-muted)] hover:text-[var(--error)] transition-colors"
          aria-label="Supersede measurement"
          title="Supersede measurement; preserve the original"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
    {confirming && onSupersede && (
      <form onSubmit={confirmSupersession} className="ml-7 mt-2 space-y-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3">
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Original observation is preserved in the field record. It leaves the active list and is marked superseded.
        </p>
        <label htmlFor={`supersession-reason-${measurement.id}`} className="block text-xs font-semibold text-[var(--text-primary)]">Reason for supersession</label>
        <input
          id={`supersession-reason-${measurement.id}`}
          value={reason}
          onChange={event => setReason(event.target.value)}
          maxLength={500}
          required
          disabled={busy}
          className="min-h-11 w-full rounded border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 text-sm text-[var(--text-primary)]"
          placeholder="Example: replaced by an accepted repeat reading"
        />
        {error && <p role="alert" className="text-xs text-[var(--error)]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !reason.trim()} className="min-h-11 rounded bg-[var(--accent)] px-3 text-sm font-semibold text-[var(--contrast-on-accent)] disabled:opacity-50">
            {busy ? 'Recording…' : 'Confirm supersession'}
          </button>
          <button type="button" disabled={busy} onClick={() => { setConfirming(false); setError(null) }} className="min-h-11 px-3 text-sm font-semibold text-[var(--text-secondary)]">
            Cancel
          </button>
        </div>
      </form>
    )}
  </>
  )
}
