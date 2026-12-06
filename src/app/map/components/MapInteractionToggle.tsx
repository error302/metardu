'use client'

import { useEffect, useState } from 'react'
import { Lock, Unlock } from 'lucide-react'
import { MapOverlaySlot } from './MapOverlayManager'
import { useMapContext } from '../MapReactContext'
import type Map from 'ol/Map'

/** Optional pan lock. Normal dragging is enabled by default, with native inertia. */
export function MapInteractionToggle({ mapInstance }: { mapInstance: React.MutableRefObject<Map | null> }) {
  const { isMobile, mapReady } = useMapContext()
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    const map = mapInstance.current
    if (!map || !mapReady || !isMobile) return
    let cancelled = false
    let restore: (() => void) | undefined
    void Promise.all([
      import('ol/interaction/DragPan'),
      import('ol/interaction/MouseWheelZoom'),
      import('ol/interaction/DoubleClickZoom'),
    ]).then(([dragPan, wheel, doubleClick]) => {
      if (cancelled) return
      const gestures = map.getInteractions().getArray().filter(interaction =>
        interaction instanceof dragPan.default
        || interaction instanceof wheel.default
        || interaction instanceof doubleClick.default,
      )
      const previous = gestures.map(gesture => gesture.getActive())
      gestures.forEach(gesture => gesture.setActive(!locked))
      restore = () => gestures.forEach((gesture, index) => gesture.setActive(previous[index]))
    }).catch(() => undefined)
    return () => { cancelled = true; restore?.() }
  }, [mapInstance, mapReady, isMobile, locked])
  if (!isMobile) return null
  return (
    <MapOverlaySlot id="gesture-lock" anchor="bottom-left" order={50} layer="CONTROLS" className="map-gesture-lock">
      <button type="button" onClick={() => setLocked(value => !value)} aria-label={locked ? 'Enable map gestures' : 'Lock map gestures'} aria-pressed={locked} title={locked ? 'Enable panning and zooming' : 'Lock gestures while working'} className="map-pan-lock">
        {locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
      </button>
    </MapOverlaySlot>
  )
}
