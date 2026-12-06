'use client'

/**
 * Fullscreen field mode for the map workspace (mobile). One tap expands the
 * workspace to the whole screen — chrome, bottom nav and browser UI step
 * aside — so the surveyor works one-handed like in a dedicated field app.
 * `fullscreenchange` keeps the button honest when the user exits with the
 * system back gesture instead of the button.
 */

import { useEffect, useRef, useState } from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { MapOverlaySlot } from './MapOverlayManager'
import { useMapContext } from '../MapReactContext'

export function MapFullscreenToggle() {
  const { isMobile, mapReady } = useMapContext()
  const [active, setActive] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!isMobile || !mapReady) return
    const workspace = buttonRef.current?.closest('.map-workspace')
    if (!workspace) return
    const sync = () => setActive(document.fullscreenElement === workspace)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [isMobile, mapReady])

  useEffect(() => {
    // Leaving the page must not leave the workspace expanded.
    if (!active) return
    const exitOnUnload = () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined) }
    window.addEventListener('pagehide', exitOnUnload)
    return () => window.removeEventListener('pagehide', exitOnUnload)
  }, [active])

  if (!isMobile) return null

  const toggle = async () => {
    const workspace = buttonRef.current?.closest('.map-workspace')
    if (!workspace) return
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await workspace.requestFullscreen()
    } catch {
      // Fullscreen can be refused by the browser (permissions policy or
      // unsupported); the map stays fully usable in place.
    }
  }

  return (
    <MapOverlaySlot id="fullscreen-toggle" anchor="bottom-left" order={60} layer="CONTROLS" className="map-fullscreen-lock">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => void toggle()}
        aria-label={active ? 'Exit fullscreen map' : 'Fullscreen map'}
        aria-pressed={active}
        title={active ? 'Exit fullscreen map' : 'Fullscreen map'}
        className="map-pan-lock"
      >
        {active ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
      </button>
    </MapOverlaySlot>
  )
}
