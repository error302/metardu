'use client'

import { InstrumentConnectionPanel } from '@/components/InstrumentConnectionPanel'
import { selectIsConnected, useInstrumentStore } from '@/stores/instrumentStore'
import { useTr } from '@/lib/i18n/client'

export function GNSSRoverConnection() {
  const tr = useTr()
  const connected = useInstrumentStore(selectIsConnected)
  const latestPoint = useInstrumentStore(state => state.latestPoint)
  const fix = connected && latestPoint?.source === 'nmea' ? latestPoint : null

  return (
    <section className="space-y-4" aria-label="GNSS receiver">
      <InstrumentConnectionPanel defaultTransport="ble" />
      {fix && (
        <div>
        <p className="mb-2 text-sm text-[var(--text-secondary)]">Confirm the receiver reference frame and height datum against project control before using these coordinates.</p>
        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-color)] p-4 text-sm">
          <div><dt>Latitude</dt><dd>{fix.latitude?.toFixed(8) ?? 'Unavailable'}</dd></div>
          <div><dt>Longitude</dt><dd>{fix.longitude?.toFixed(8) ?? 'Unavailable'}</dd></div>
          <div><dt>{tr('ui.elevationM')}</dt><dd>{fix.elevation?.toFixed(3) ?? 'Unavailable'}</dd></div>
          <div><dt>Satellites</dt><dd>{fix.satellites ?? 'Unavailable'}</dd></div>
          <div><dt>HDOP</dt><dd>{fix.hdop ?? 'Unavailable'}</dd></div>
          <div><dt>Reading time</dt><dd>{fix.timestamp.toLocaleTimeString()}</dd></div>
        </dl>
        </div>
      )}
    </section>
  )
}
