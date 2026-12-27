'use client'

import { memo, useState, useEffect } from 'react'
import { useMapContext } from '@/app/map/MapReactContext'
import { describeCrs } from '@/lib/spatial/projectCrs'
import { useTr } from '@/lib/i18n/client'

export const MapStatusBar = memo(function MapStatusBar() {
  const { mouseCoord, projectCount, currentSurveyCrs, gpsTracking, gpsPos, schemeProjectId } = useMapContext()
  const t = useTr()
  const [isOnline, setIsOnline] = useState(true)
  const [activeProjectName, setActiveProjectName] = useState<string | null>(null)
  useEffect(() => {
    setIsOnline(navigator.onLine)
    const online = () => setIsOnline(true)
    const offline = () => setIsOnline(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline) }
  }, [])

  // The active project name is authoritative from the project record, not
  // inferred from the URL. A failed lookup leaves the id visible so the
  // surveyor still knows which project the map is writing into.
  useEffect(() => {
    if (!schemeProjectId) { setActiveProjectName(null); return }
    let cancelled = false
    fetch(`/api/project/${encodeURIComponent(schemeProjectId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((payload: unknown) => {
        if (cancelled) return
        const name = (payload as { data?: { name?: unknown } })?.data?.name
        setActiveProjectName(typeof name === 'string' && name ? name : null)
      })
      .catch(() => { if (!cancelled) setActiveProjectName(null) })
    return () => { cancelled = true }
  }, [schemeProjectId])

  // Datum and transformation provenance for the active survey CRS. The
  // registry is the single source of truth; the status bar never infers a
  // datum from a code.
  const surveyCrsInfo = currentSurveyCrs ? describeCrs(currentSurveyCrs) : null
  const surveyLabel = surveyCrsInfo
    ? t('map.status.surveyCrs', { code: surveyCrsInfo.code, datum: surveyCrsInfo.datum })
    : t('map.status.surveyCrsNotSet')
  const transformationNote = surveyCrsInfo?.notes
    ? ` · ${surveyCrsInfo.notes}`
    : ''
  const unitsLabel = surveyCrsInfo?.units ?? t('map.status.unitsNotSet')
  const projectLabel = schemeProjectId
    ? t('map.status.project', { name: activeProjectName ?? schemeProjectId })
    : t('map.status.noProject')

  return (
    <footer className="map-status-strip" aria-label={t('map.status.aria')}>
      <div className="map-status-coordinates">
        {mouseCoord ? <>
          <span><abbr title={t('map.status.lat')}>Lat</abbr>{mouseCoord.lat.toFixed(6)}°</span>
          <span><abbr title={t('map.status.lon')}>Lon</abbr>{mouseCoord.lon.toFixed(6)}°</span>
          {mouseCoord.epsg && mouseCoord.e !== null && mouseCoord.n !== null ? <>
            <span className="text-[var(--accent)]"><abbr title={t('map.status.eastingIn', { units: unitsLabel })}>E</abbr>{mouseCoord.e.toFixed(3)}</span>
            <span className="text-[var(--accent)]"><abbr title={t('map.status.northingIn', { units: unitsLabel })}>N</abbr>{mouseCoord.n.toFixed(3)}</span>
          </> : null}
        </> : <span>{t('map.status.movePointerForCoords')}</span>}
        <span title={`${t('map.status.surveyCrsName', { name: surveyCrsInfo?.name ?? t('map.status.unitsNotSet') })}${transformationNote}`}>
          {surveyLabel}
        </span>
        <span className="hidden lg:inline" title="WGS 84 / Pseudo-Mercator (Web Mercator). Display only — never used for survey mathematics.">
          {t('map.status.displayCrs')}
        </span>
        <span title="Units used by the survey CRS for displayed eastings, northings and distances.">{unitsLabel}</span>
        <span title={schemeProjectId ? t('map.status.activeProject', { name: projectLabel }) : t('map.status.captureDisabled')}>{projectLabel}</span>
      </div>
      <div className="map-device-status">
        <span title="Browser online/offline state. Field edits are kept locally while offline.">{isOnline ? t('common.online') : t('common.offline')}</span>
        <span title={gpsTracking && gpsPos ? 'Device location (browser geolocation). Not an RTK/GNSS solution; satellite count is unavailable because no receiver is connected.' : 'Browser device location does not establish an RTK solution.'}>
          {gpsTracking ? (gpsPos ? t('map.status.deviceAccuracy', { accuracy: Math.round(gpsPos.accuracy) }) : t('map.status.locating')) : t('map.status.deviceOff')}
        </span>
        <span>{t(projectCount === 1 ? 'map.status.oneProject' : 'map.status.projects', { count: projectCount })}</span>
      </div>
    </footer>
  )
})
