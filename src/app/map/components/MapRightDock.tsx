'use client'

import { memo, useCallback } from 'react'
import { Plus, Minus, LocateFixed, LocateOff, Printer } from 'lucide-react'
import { useMapContext } from '@/app/map/MapReactContext'
import { NorthArrowOverlay } from './NorthArrowOverlay'
import { useTr } from '@/lib/i18n/client'

export const MapRightDock = memo(function MapRightDock() {
  const { mapInstance, gpsTracking, gpsPos, toggleGPS, printMap, isPrinting, paperSize, orientation } = useMapContext()
  const t = useTr()
  const zoom = useCallback((step: number) => {
    const view = mapInstance.current?.getView()
    if (!view) return
    view.animate({ zoom: Math.min(view.getMaxZoom(), Math.max(view.getMinZoom(), (view.getZoom() ?? 0) + step)), duration: 200 })
  }, [mapInstance])

  // Three honest locate states: off, searching (no fix yet), fixed.
  // Device geolocation is never a GNSS/RTK solution, so the fixed label
  // reports the achieved accuracy instead of implying survey control.
  const locateState = !gpsTracking ? 'off' : gpsPos ? 'fixed' : 'searching'
  const locateLabel = locateState === 'off'
    ? t('map.dock.locate')
    : locateState === 'searching'
      ? t('map.dock.locating')
      : `±${Math.round(gpsPos?.accuracy ?? 0)} m`
  const locateTitle = locateState === 'off'
    ? t('map.dock.locateTitle')
    : locateState === 'searching'
      ? t('map.dock.searchTitle')
      : t('map.dock.fixedTitle', { accuracy: Math.round(gpsPos?.accuracy ?? 0) })

  return (
    <div className="map-navigation-dock absolute z-30 flex flex-col items-end gap-2 select-none" role="region" aria-label={t('map.dock.aria')}>
      <div className="map-zoom-buttons" role="group" aria-label={t('map.dock.zoomAria')}>
        <button type="button" onClick={() => zoom(1)} aria-label={t('map.dock.zoomIn')} title={t('map.dock.zoomIn')}><Plus className="h-4 w-4" /></button>
        <button type="button" onClick={() => zoom(-1)} aria-label={t('map.dock.zoomOut')} title={t('map.dock.zoomOut')}><Minus className="h-4 w-4" /></button>
      </div>
      <NorthArrowOverlay mapInstance={mapInstance} />
      <button
        type="button"
        className={`map-gps-toggle map-gps-toggle--${locateState}`}
        onClick={toggleGPS}
        aria-pressed={gpsTracking}
        aria-label={gpsTracking ? t('map.dock.locateOff') : t('map.dock.locateOn')}
        title={locateTitle}
      >
        {gpsTracking ? <LocateFixed className={`h-4 w-4${locateState === 'searching' ? ' animate-pulse' : ''}`} /> : <LocateOff className="h-4 w-4" />}
      </button>
      <span className="map-locate-readout" role="status" aria-live="polite">{locateLabel}</span>
      <button
        type="button"
        className="map-print-button"
        onClick={() => void printMap({ paperSize, orientation })}
        disabled={isPrinting}
        aria-label={isPrinting ? t('map.dock.printing') : t('map.dock.print')}
        title={t('map.dock.printTitle')}
      >
        <Printer className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
})
