'use client'

import { memo } from 'react'
import { Layers, MapPin } from 'lucide-react'
import { useMapContext } from '@/app/map/MapReactContext'
import { MapCoordSearch } from './MapCoordSearch'
import { ProjectionSwitcher } from '@/components/map/ProjectionSwitcher'
import { useVisibleBasemap } from '../hooks/useVisibleBasemap'
import { useTr } from '@/lib/i18n/client'

export const MapWorkspaceHeader = memo(function MapWorkspaceHeader() {
  const { mouseCoord, currentSurveyCrs, schemeProjectId } = useMapContext()
  const t = useTr()
  return (
    <header className="map-workspace-header" aria-label={t('map.workspace.ariaHeader')}>
      <h1 className="sr-only">{t('map.workspace.surveyMap')}</h1>
      <MapCoordSearch />
      <div className="map-cursor-readout" aria-label={t('map.workspace.cursorLocation')}>
        <MapPin className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <div className="min-w-0">
          <p>{mouseCoord ? `${mouseCoord.lat.toFixed(6)}°, ${mouseCoord.lon.toFixed(6)}°` : t('map.workspace.movePointer')}</p>
          <span>{currentSurveyCrs ? t('map.workspace.surveyCrs', { crs: currentSurveyCrs }) : t('map.workspace.chooseGrid')} · {schemeProjectId ? t('map.workspace.linkedProject') : t('map.workspace.globalMap')}</span>
        </div>
      </div>
      <ProjectionSwitcher compact />
    </header>
  )
})

export const MapBasemapBar = memo(function MapBasemapBar({
  layersOpen, onToggleLayers,
}: { layersOpen: boolean; onToggleLayers: () => void }) {
  const { toggleBasemap } = useMapContext()
  const visibleBasemap = useVisibleBasemap()
  const t = useTr()
  return (
    <div className="map-basemap-bar" role="group" aria-label={t('map.basemap.ariaGroup')}>
      {([
        ['osm', 'basemap.osm'], ['satellite', 'basemap.satellite'], ['terrain', 'basemap.terrain'], ['dark', 'basemap.dark'],
      ] as const).map(([mode, key]) => (
        <button type="button" key={mode} onClick={() => toggleBasemap(mode)} aria-pressed={visibleBasemap === mode}>{t(`map.${key}`)}</button>
      ))}
      <button type="button" className="map-layer-settings" onClick={onToggleLayers}
        aria-expanded={layersOpen} aria-controls={layersOpen ? 'map-tools-layers' : undefined}
        aria-keyshortcuts="5">
        <Layers className="h-4 w-4" aria-hidden="true" /> {t('map.basemap.layers')}
      </button>
    </div>
  )
})
