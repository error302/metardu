'use client'
/**
 * useMapInteractions — Map interaction hooks (draw, measure, edit, export, GPS, stakeout)
 *
 * All interaction logic extracted from MapClient for maintainability.
 * Uses useCallback for stable references to prevent unnecessary re-renders.
 *
 * Stakeout mode: Full GPS-guided point navigation with overlay, audio alerts,
 * bearing/distance computation, and proximity color-coding.
 */

import { useCallback, useRef, useEffect, useState } from 'react'
import type { DrawMode, MeasureMode } from '@/app/map/mapTypes'
import type { MapExtent } from '@/app/map/MapReactContext'
import type Map from 'ol/Map'
import type VectorSource from 'ol/source/Vector'
import type VectorLayer from 'ol/layer/Vector'
import type { Interaction as RealInteraction } from 'ol/interaction'
import type Select from 'ol/interaction/Select'
import type Feature from 'ol/Feature'
import type Polygon from 'ol/geom/Polygon'
import type LineString from 'ol/geom/LineString'
import type { MapBrowserEvent } from 'ol'
import type { DrawEvent } from 'ol/interaction/Draw'
import type MapPathDraw from '@/app/map/utils/MapPathDraw'
import type { ModifyEvent } from 'ol/interaction/Modify'
import type { FeatureLike } from 'ol/Feature'
import { downloadDXF } from '@/lib/export/generateDXF'
import { mapGeometryToDxfEntities, type MapDxfGeometryLike } from '@/lib/export/mapGeometryToDxf'
import { downloadLandXML, type LandXMLProject } from '@/lib/export/generateLandXML'
import { mapDrawingToLandXML } from '@/lib/export/mapDrawingLandXml'
import { describeCrs, geodesicDistanceWgs84, validateCoordinateRange } from '@/lib/spatial/projectCrs'
import { registerProjectProjection } from '@/lib/map/projection'
import { reportCrs } from '@/lib/generators/reportCrs'
import type { ProjectReferenceSystemRecord } from '@/lib/spatial/projectReferenceSystem'
import {
  endpointsBearingInCrs,
  polygonAreaInCrs,
  polygonPerimeterInCrs,
  polylineLengthInCrs,
} from '@/lib/surveyMapEngine/core/measure'
import { applyOverlayOpacity, isStandardBasemapId } from '@/lib/surveyMapEngine/ol/layers'
import {
  createStakeoutOverlay,
  updateStakeoutDirection,
  updateTargetProximityStyle,
  createStakeoutAudioAlert,
  stopStakeoutAudio,
  type StakeoutTarget,
  type StakeoutState,
  type StakeoutPosition,
} from '@/lib/surveyMapEngine/ol/stakeout'
import { logger } from '@/lib/logger'
import { measureMapGridDrawing } from '@/lib/mapDrawing/metrics'
import { encodeMapDrawing } from '@/lib/mapDrawing/codec'
import { zoomToSurveyPointCluster } from '@/lib/surveyMapEngine/ol/pointLoading'
import { createSketchStyle, type SketchAppearance } from '@/app/map/utils/sketchAppearance'
import { attachSketchHistory, emptySketchHistory } from '@/app/map/utils/sketchHistory'
import { surveyExportFeatures, tagSketchFeature } from '@/app/map/utils/sketchFeatures'

/** Raised when a stakeout target is implausibly far from the current view. */
export class StakeoutFarTargetError extends Error {
  constructor(message: string, readonly distanceM: number) {
    super(message)
    this.name = 'StakeoutFarTargetError'
  }
}

interface UseMapInteractionsParams {
  mapInstance: React.MutableRefObject<Map | null>
  drawSourceRef: React.MutableRefObject<VectorSource | null>
  drawLayerRef: React.MutableRefObject<VectorLayer | null>
  drawInteractionRef: React.MutableRefObject<import('ol/interaction/Draw').default | null>
  sketchAppearanceRef: { readonly current: SketchAppearance }
  selectInteractionRef: React.MutableRefObject<Select | null>
  modifyInteractionRef: React.MutableRefObject<RealInteraction | null>
  translateInteractionRef: React.MutableRefObject<RealInteraction | null>
  measureInteractionRef: React.MutableRefObject<RealInteraction | null>
  measureSourceRef: React.MutableRefObject<VectorSource | null>
  measureLayerRef: React.MutableRefObject<VectorLayer | null>
  annotationLayerRef: React.MutableRefObject<VectorLayer | null>
  cleanupRef: React.MutableRefObject<import('@/lib/map/olTypes').MapCleanupRefs | null>
  drawMode: DrawMode
  editMode: boolean
  moveMode: boolean
  measureMode: MeasureMode
  showAnnotations: boolean
  gpsTracking: boolean
  stakeoutActive: boolean
  stakeoutTarget: { e: number; n: number } | null
  /** True while the surveyor is placing a stakeout target by tapping the map. */
  stakeoutPicking: boolean
  gpsPos: { lon: number; lat: number; accuracy: number } | null
  /** GPS position already transformed to the declared project CRS. */
  gpsPosInSurveyCrs: { easting: number; northing: number; accuracy: number } | null
  hasFeature: (feature: string) => boolean
  setDrawMode: (m: DrawMode) => void
  setEditMode: (m: boolean) => void
  setMoveMode: (m: boolean) => void
  setMeasureMode: (m: MeasureMode) => void
  setMeasureResult: (s: string) => void
  setFeatureCount: (n: number) => void
  setSelectedFeature: (f: Feature | null) => void
  setFeatureName: (s: string) => void
  setGpsTracking: (v: boolean) => void
  setGpsPos: (v: { lon: number; lat: number; accuracy: number } | null) => void
  setStakeoutTarget: (v: { e: number; n: number } | null) => void
  setStakeoutActive: (v: boolean) => void
  setStakeoutState: (v: StakeoutState | null) => void
  setStakeoutPicking: (v: boolean) => void
  setShowAnnotations: (v: boolean) => void
  setSaveMsg: (s: string) => void
  /** Current project ID from URL params (null = no project linked) */
  projectId: string | null
  /** Saved project CRS, or an explicitly selected grid on an unlinked map. */
  currentSurveyCrs: string | null
  saveLinkedDrawing?: () => Promise<void>
  onProjectCreated?: (id: string) => void
  /** Called when a feature is drawn — used to compute live area/perimeter */
  onDrawEnd?: (areaSqM: number, perimeterM: number, featureType: string) => void
  /** Called when a feature is identified by single-click */
  onIdentify?: (feature: Feature | null) => void
  pushHistory: (completedSketch?: Feature) => void
  popupRef: React.MutableRefObject<HTMLDivElement | null>
  toggleGPS: () => void
}

export function useMapInteractions(p: UseMapInteractionsParams) {
  // The caller supplies the working projection explicitly. Project LandXML
  // export resolves the authoritative declaration separately below.
  const epsg = p.currentSurveyCrs
  const stakeoutScope = useRef({ projectId: p.projectId, epsg })
  stakeoutScope.current = { projectId: p.projectId, epsg }

  // ── SINGLE-CLICK IDENTIFY: click any feature → show its attributes ──
  useEffect(() => {
    if (!p.mapInstance.current) return
    const map = p.mapInstance.current

    const handleClick = (evt: MapBrowserEvent) => {
      const onIdentify = p.onIdentify
      // Don't interfere when drawing, measuring, or picking a stakeout target.
      if (p.drawMode !== 'none' || p.measureMode !== 'none' || p.stakeoutPicking) return

      const features: FeatureLike[] = []
      map.forEachFeatureAtPixel(evt.pixel, (f: FeatureLike) => {
        features.push(f)
        return false // collect all
      }, {
        hitTolerance: 5,
      })

      if (features.length > 0) {
        const feature = features[0] as Feature
        if (onIdentify) onIdentify(feature)
        if (feature.getGeometry()?.getType() === 'Point' && p.drawSourceRef.current?.hasFeature(feature)) return

        const pointType: unknown = feature.get('pointType')
        if (pointType === 'survey') {
          // The React side panel presents the exact stored point attributes.
          if (p.popupRef.current) p.popupRef.current.className = 'hidden'
          return
        }
        const isSurveyCluster = pointType === 'survey-cluster'
        if (isSurveyCluster) {
          // The cluster geometry is a display centroid only. Zoom to the
          // represented cell to request finer groups; never use it as a
          // measured or set-out coordinate.
          zoomToSurveyPointCluster(map, feature.get('clusterExtent'))
        }

        // Show popup with basic info
        if (p.popupRef.current) {
          const el = p.popupRef.current
          const name = (feature.get('pointName') as string | undefined) || (feature.get('parcelNumber') as string | undefined) || (feature.get('name') as string | undefined) || (feature.get('projectName') as string | undefined) || ''
          const code = (feature.get('code') as string | undefined) || ''
          const elev = feature.get('elevation') as number | undefined
          const isControl = feature.get('isControl') as boolean | undefined
          const type = (feature.get('pointType') as string | undefined) || (feature.get('featureType') as string | undefined) || ''

          el.replaceChildren()
          const build = (tag: string, text: string, css: string) => {
            const node = document.createElement(tag)
            node.textContent = text
            node.style.cssText = css
            el.append(node)
          }
          let hasContent = false
          if (name) { build('div', name, 'font-weight:600;color:#E8E4DE;font-size:13px;margin-bottom:4px'); hasContent = true }
          if (isSurveyCluster) {
            build('div', 'Scale summary only · centroid is not a survey coordinate', 'color:#E8E4DE;font-size:10px;margin-bottom:4px')
            hasContent = true
          }
          if (code) { build('div', `Code: ${code}`, 'color:#A89E92;font-size:11px;font-family:monospace'); hasContent = true }
          if (elev != null) { build('div', `Elevation: ${elev.toFixed(3)} m`, 'color:#A89E92;font-size:11px;font-family:monospace'); hasContent = true }
          if (isControl) { build('div', 'Control point', 'color:#D17B47;font-size:10px;font-family:monospace;text-transform:uppercase;letter-spacing:0.04em'); hasContent = true }
          if (type) { build('div', type, 'color:#787774;font-size:10px;font-family:monospace;text-transform:uppercase'); hasContent = true }
          if (!hasContent) build('div', 'Feature (no attributes)', 'color:#787774;font-size:11px')
          el.className = 'ol-popup'
          el.style.cssText = `
            background: #1F1C19; border: 1px solid #332E29; border-radius: 6px;
            padding: 10px 14px; font-family: 'Geist', sans-serif; font-size: 12px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.4); min-width: 120px; max-width: 240px;
            color: #E8E4DE; cursor: pointer;
          `
          el.onclick = () => { el.className = 'hidden'; el.onclick = null }
        }
      } else {
        // Clicked empty space — clear selection
        if (onIdentify) onIdentify(null)
        if (p.popupRef.current) p.popupRef.current.className = 'hidden'
      }
    }

    map.on('singleclick', handleClick)
    return () => map.un('singleclick', handleClick)
  }, [p.drawMode, p.measureMode, p.stakeoutPicking, p.onIdentify, p.popupRef, p.mapInstance, p.drawSourceRef])

  // ── Stakeout overlay refs (persist across renders) ──
  const stakeoutOverlayRef = useRef<import('ol/Overlay').default | null>(null)
  const stakeoutTargetSourceRef = useRef<VectorSource | null>(null)
  const stakeoutTargetLayerRef = useRef<VectorLayer | null>(null)
  const stakeoutDirectionSourceRef = useRef<VectorSource | null>(null)
  const stakeoutDirectionLayerRef = useRef<VectorLayer | null>(null)
  const stakeoutCleanupDone = useRef(false)

  const [sketchHistory, setSketchHistory] = useState(emptySketchHistory)
  const activeSketch = useRef<ReturnType<typeof attachSketchHistory> | null>(null)
  const activePath = useRef<MapPathDraw | null>(null)
  const [canFinishPath, setCanFinishPath] = useState(false)
  const toolRequest = useRef(0)
  const finishPath = useCallback(() => { activePath.current?.finishIfReady() }, [])
  /**
   * The sketch UI finishes an area with a double tap, so OpenLayers'
   * DoubleClickZoom must stand down while a draw or measure interaction is
   * live — otherwise finishing a boundary zooms the map instead. Touch and
   * pointer users get the same protection.
   */
  const setDoubleClickZoomActive = useCallback((map: Map | null, enabled: boolean) => {
    if (!map) return
    void import('ol/interaction/DoubleClickZoom').then(({ default: DoubleClickZoom }) => {
      map.getInteractions().forEach(interaction => {
        if (interaction instanceof DoubleClickZoom) interaction.setActive(enabled)
      })
    }).catch(() => undefined)
  }, [])
  const removeDrawInteraction = useCallback(() => {
    activeSketch.current?.reset()
    activeSketch.current = null
    const draw = p.drawInteractionRef.current
    if (!draw) return
    p.drawInteractionRef.current = null
    if (activePath.current === draw) {
      activePath.current = null
      setCanFinishPath(false)
    }
    p.mapInstance.current?.removeInteraction(draw)
    void setDoubleClickZoomActive(p.mapInstance.current, true)
  }, [p.mapInstance, p.drawInteractionRef, setDoubleClickZoomActive])
  const removeMeasureInteraction = useCallback(() => {
    const draw = p.measureInteractionRef.current
    if (!draw) return
    p.measureInteractionRef.current = null
    if (activePath.current === draw) {
      activePath.current = null
      setCanFinishPath(false)
    }
    p.mapInstance.current?.removeInteraction(draw)
    void setDoubleClickZoomActive(p.mapInstance.current, true)
  }, [p.mapInstance, p.measureInteractionRef, setDoubleClickZoomActive])
  /**
   * Drop whichever geometry-editing interaction is active. Editing modes are
   * exclusive: dragging a whole feature while vertex handles are live would
   * move the line and its vertex in the same gesture.
   */
  const removeEditInteractions = useCallback(() => {
    const map = p.mapInstance.current
    if (p.modifyInteractionRef.current) {
      map?.removeInteraction(p.modifyInteractionRef.current)
      p.modifyInteractionRef.current = null
    }
    if (p.translateInteractionRef.current) {
      map?.removeInteraction(p.translateInteractionRef.current)
      p.translateInteractionRef.current = null
    }
  }, [p.mapInstance, p.modifyInteractionRef, p.translateInteractionRef])
  const undoSketch = useCallback(() => activeSketch.current?.undo() ?? false, [])
  const redoSketch = useCallback(() => activeSketch.current?.redo() ?? false, [])

  // ── DRAW ──
  const toggleDraw = useCallback(async (mode: DrawMode) => {
    const map = p.mapInstance.current
    if (!map) return
    const request = ++toolRequest.current
    const [{ default: Draw }, { default: PathDraw }] = await Promise.all([
      import('ol/interaction/Draw'), import('@/app/map/utils/MapPathDraw'),
    ])
    if (request !== toolRequest.current || p.mapInstance.current !== map) return

    if (p.measureMode !== 'none') {
      removeMeasureInteraction()
      if (p.measureSourceRef.current) p.measureSourceRef.current.clear()
      p.setMeasureMode('none')
      p.setMeasureResult('')
    }
    if (p.editMode || p.moveMode) {
      removeEditInteractions()
      p.setEditMode(false)
      p.setMoveMode(false)
    }

    removeDrawInteraction()

    if (mode === 'none' || mode === p.drawMode) {
      p.setDrawMode('none')
      return
    }

    const surveyCrs = epsg
    if (!surveyCrs) {
      p.setSaveMsg('Set the project CRS before drawing survey geometry or calculating measurements.')
      return
    }

    const source = p.drawSourceRef.current
    if (!source) return

    const geomType = mode as 'Point' | 'LineString' | 'Polygon' | 'Circle'
    const style = createSketchStyle(p.sketchAppearanceRef, 'draft', geomType === 'LineString')
    const path = geomType === 'LineString' || geomType === 'Polygon'
      ? new PathDraw({ source, type: geomType, style }, setCanFinishPath)
      : null
    const draw = path ?? new Draw({ source, type: geomType, style })
    // Double tap now means "finish the sketch", never "zoom in".
    void setDoubleClickZoomActive(p.mapInstance.current, false)
    if (path) {
      activePath.current = path
      activeSketch.current = attachSketchHistory(path, setSketchHistory)
    }

    draw.on('drawend', (e: DrawEvent) => {
      // Everything from the sketch tools is a sketch: tagged once here so
      // styling, legend and survey-export filtering all agree.
      if (e.feature) tagSketchFeature(e.feature)
      // Compute live area/perimeter for the drawn feature — measured in the
      // project CRS (survey plane maths), never in Web Mercator display units.
      if (p.onDrawEnd && e.feature) {
        const geom = e.feature.getGeometry()
        if (geom) {
          const type = geom.getType()
          try {
            if (type === 'Polygon' || type === 'MultiPolygon') {
              const rings = (type === 'Polygon'
                ? (geom as Polygon).getCoordinates()
                : (geom as Polygon).getCoordinates()[0]) as number[][][]
              const outer = rings[0] || []
              p.onDrawEnd(polygonAreaInCrs(outer, surveyCrs), polygonPerimeterInCrs(outer, surveyCrs), 'Polygon')
            } else if (type === 'LineString') {
              p.onDrawEnd(0, polylineLengthInCrs((geom as LineString).getCoordinates(), surveyCrs), 'LineString')
            } else if (type === 'Point') {
              p.onDrawEnd(0, 0, 'Point')
            }
          } catch (err) {
            // Never turn an unavailable survey-plane measurement into a plausible zero.
            logger.warn('[drawend] Survey measurement unavailable', { error: err })
            p.setSaveMsg('Survey measurement unavailable. Confirm the project uses a supported projected CRS.')
          }
        }
      }
      p.selectInteractionRef.current?.getFeatures()?.clear()
      // OpenLayers emits drawend immediately before inserting the completed feature.
      source.once('addfeature', () => p.pushHistory(e.feature))
      if (path && p.drawInteractionRef.current === path) {
        removeDrawInteraction()
        p.setDrawMode('none')
      }
    })

    map.addInteraction(draw)
    p.drawInteractionRef.current = draw
    p.setDrawMode(mode)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.drawMode, p.editMode, p.moveMode, p.measureMode, p.pushHistory, epsg, p.setSaveMsg, removeDrawInteraction, removeMeasureInteraction, removeEditInteractions])

  // ── EDIT / MODIFY ──
  const toggleEdit = useCallback(async () => {
    const map = p.mapInstance.current
    if (!map) return
    const request = ++toolRequest.current

    if (p.editMode) {
      removeEditInteractions()
      p.setEditMode(false)
      return
    }

    if (p.moveMode) {
      removeEditInteractions()
      p.setMoveMode(false)
    }

    if (!epsg) {
      p.setSaveMsg('Set the project CRS before editing survey geometry.')
      return
    }

    removeDrawInteraction()
    p.setDrawMode('none')
    if (p.measureMode !== 'none') {
      removeMeasureInteraction()
      if (p.measureSourceRef.current) p.measureSourceRef.current.clear()
      p.setMeasureMode('none')
      p.setMeasureResult('')
    }

    const { default: Modify } = await import('ol/interaction/Modify')
    if (request !== toolRequest.current || p.mapInstance.current !== map) return
    const source = p.drawSourceRef.current
    if (!source) return

    const modify = new Modify({ source })
    modify.on('modifyend', (_event: ModifyEvent) => {
      p.pushHistory()

      if (p.projectId) p.setSaveMsg('Vertices edited locally. Use Save drawing to write a checked project version; the local draft is retained.')

    })
    map.addInteraction(modify)
    p.modifyInteractionRef.current = modify
    p.setEditMode(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.editMode, p.moveMode, p.measureMode, p.pushHistory, epsg, p.setSaveMsg, removeDrawInteraction, removeMeasureInteraction, removeEditInteractions])

  // ── MOVE WHOLE FEATURE ──
  /**
   * Drag a finished sketch as a whole. Modify only reaches a vertex, which is
   * why a line drawn in the wrong place could never be repositioned.
   */
  const toggleMove = useCallback(async () => {
    const map = p.mapInstance.current
    if (!map) return
    const request = ++toolRequest.current

    if (p.moveMode) {
      removeEditInteractions()
      p.setMoveMode(false)
      return
    }

    if (!epsg) {
      p.setSaveMsg('Set the project CRS before moving survey geometry.')
      return
    }

    removeDrawInteraction()
    p.setDrawMode('none')
    if (p.editMode) {
      removeEditInteractions()
      p.setEditMode(false)
    }
    if (p.measureMode !== 'none') {
      removeMeasureInteraction()
      if (p.measureSourceRef.current) p.measureSourceRef.current.clear()
      p.setMeasureMode('none')
      p.setMeasureResult('')
    }

    const source = p.drawSourceRef.current
    const drawLayer = p.drawLayerRef.current
    if (!source || !drawLayer) return

    const { default: Translate } = await import('ol/interaction/Translate')
    if (request !== toolRequest.current || p.mapInstance.current !== map) return

    const translate = new Translate({
      // Scoped to the sketch layer so project geometry and imported layers
      // cannot be dragged by accident.
      layers: [drawLayer],
      // Finger-sized tolerance: a 1 px stroke is otherwise impossible to grab.
      hitTolerance: 14,
    })
    translate.on('translateend', () => {
      p.pushHistory()
      if (p.projectId) p.setSaveMsg('Sketch moved locally. Use Save drawing to write a checked project version; the local draft is retained.')
    })
    map.addInteraction(translate)
    p.translateInteractionRef.current = translate
    p.setMoveMode(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.moveMode, p.editMode, p.measureMode, p.pushHistory, epsg, p.setSaveMsg, removeDrawInteraction, removeMeasureInteraction, removeEditInteractions])

  // ── DELETE SELECTED ──
  const deleteSelected = useCallback(() => {
    if (!p.selectInteractionRef.current || !p.drawSourceRef.current) return
    const drawSource = p.drawSourceRef.current
    const features = p.selectInteractionRef.current.getFeatures().getArray()
    features.forEach((f: Feature) => drawSource.removeFeature(f))
    p.selectInteractionRef.current.getFeatures().clear()
    const setSelectedFeature = p.setSelectedFeature
    const pushHistory = p.pushHistory
    setSelectedFeature(null)
    pushHistory()
  }, [p.pushHistory, p.selectInteractionRef, p.drawSourceRef, p.setSelectedFeature])

  // ── MEASURE ──
  const toggleMeasure = useCallback(async (mode: MeasureMode) => {
    const map = p.mapInstance.current
    if (!map) return
    const request = ++toolRequest.current
    const surveyCrs = epsg
    if (mode !== 'none' && mode !== p.measureMode && !surveyCrs) {
      p.setSaveMsg('Set the project CRS before calculating survey distances or areas.')
      return
    }
    const [{ default: PathDraw }, { default: Style }, { default: Fill }, { default: Stroke }, { default: CircleStyle }] = await Promise.all([
      import('@/app/map/utils/MapPathDraw'), import('ol/style/Style'), import('ol/style/Fill'),
      import('ol/style/Stroke'), import('ol/style/Circle'),
    ])
    if (request !== toolRequest.current || p.mapInstance.current !== map) return

    removeDrawInteraction()
    p.setDrawMode('none')
    if (p.editMode || p.moveMode) {
      removeEditInteractions()
      p.setEditMode(false)
      p.setMoveMode(false)
    }

    removeMeasureInteraction()
    if (p.measureSourceRef.current) p.measureSourceRef.current.clear()
    p.setMeasureResult('')

    if (mode === 'none' || mode === p.measureMode) {
      p.setMeasureMode('none')
      return
    }

    if (!surveyCrs) return

    const source = p.measureSourceRef.current
    if (!source) return

    const geomType = mode === 'distance' ? 'LineString' as const : 'Polygon' as const
    const draw = new PathDraw({
      source,
      type: geomType,
      style: new Style({
        fill: new Fill({ color: 'rgba(96,165,250,0.2)' }),
        stroke: new Stroke({ color: '#60a5fa', width: 2, lineDash: [6, 4] }),
        image: new CircleStyle({ radius: 5, fill: new Fill({ color: '#60a5fa' }), stroke: new Stroke({ color: '#fff', width: 1.5 }) }),
      }),
    }, setCanFinishPath)

    draw.on('drawend', (evt: DrawEvent) => {
      if (p.measureInteractionRef.current !== draw) return
      removeMeasureInteraction()
      p.setMeasureMode('none')
      const geom = evt.feature.getGeometry()
      if (!geom) return
      try {
        if (mode === 'distance') {
          // Survey plane maths in the project CRS — Web Mercator lengths are
          // inflated by 1/cos(latitude) and must never be shown to a surveyor.
          const coords = (geom as LineString).getCoordinates()
          const length = polylineLengthInCrs(coords, surveyCrs)
          const bearing = endpointsBearingInCrs(coords, surveyCrs)
          const bearingStr = bearing != null ? ` | Brg: ${bearing.toFixed(2)}\u00B0` : ''
          if (length > 1000) {
            p.setMeasureResult(`Distance: ${(length / 1000).toFixed(3)} km${bearingStr}`)
          } else {
            p.setMeasureResult(`Distance: ${length.toFixed(2)} m${bearingStr}`)
          }
        } else {
          const area = polygonAreaInCrs((geom as Polygon).getCoordinates()[0], surveyCrs)
          if (area > 1000000) {
            p.setMeasureResult(`Area: ${(area / 1000000).toFixed(4)} km\u00B2`)
          } else {
            p.setMeasureResult(`Area: ${area.toFixed(2)} m\u00B2`)
          }
        }
      } catch (err) {
        p.setMeasureResult(`Measurement unavailable: ${err instanceof Error ? err.message : 'set the project CRS'}`)
      }
    })

    map.addInteraction(draw)
    p.measureInteractionRef.current = draw
    activePath.current = draw
    void setDoubleClickZoomActive(map, false)
    p.setMeasureMode(mode)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.drawMode, p.editMode, p.measureMode, epsg, p.setSaveMsg, removeDrawInteraction, removeMeasureInteraction])

  // ── EXPORT ──
  const { hasFeature, drawSourceRef, projectId, setSaveMsg } = p
  const exportFeatures = useCallback(async (format: 'GeoJSON' | 'KML' | 'WKT' | 'DXF' | 'LandXML') => {
    if (!drawSourceRef.current || drawSourceRef.current.getFeatures().length === 0) return

    if (format === 'DXF') {
      if (!hasFeature('dxf_export')) return
      if (!projectId) {
        setSaveMsg('Link this map to a project and declare its CRS before exporting a survey DXF.')
        return
      }

      let declaration: ProjectReferenceSystemRecord | null = null
      try {
        const response = await fetch(`/api/project/${encodeURIComponent(projectId)}/reference-system`)
        if (!response.ok) throw new Error(`Project CRS request failed (${response.status})`)
        const data: unknown = await response.json()
        declaration = (data as { referenceSystem?: ProjectReferenceSystemRecord | null } | null)?.referenceSystem ?? null
      } catch (error) {
        setSaveMsg(error instanceof Error ? error.message : 'Project CRS could not be loaded.')
        return
      }
      const declared = declaration?.prs
      const crs = reportCrs({
        utmZone: declared?.zone,
        hemisphere: declared?.hemisphere,
        datum: declared?.datum,
      })
      if (!declared || !crs.verified || crs.epsgCode !== declared.horizontalCrs || !describeCrs(crs.epsgCode)) {
        setSaveMsg('Declare a supported project CRS in Project Settings before exporting a survey DXF.')
        return
      }

      const allFeatures = drawSourceRef.current.getFeatures()
      const features = surveyExportFeatures(allFeatures)
      if (features.length === 0) {
        setSaveMsg('Only sketches are on the map. Sketches are excluded from survey DXF exports — save the drawing to the project instead.')
        return
      }
      const { transform } = await import('ol/proj')
      const coordinateWarnings = new Set<string>()
      let mapEntities
      try {
        mapEntities = mapGeometryToDxfEntities(features.map((feature) => ({
          geometry: feature.getGeometry() as MapDxfGeometryLike | null,
          label: (feature.get('name') as string | undefined) || (feature.get('label') as string | undefined),
          dxfLayer: feature.get('dxfLayer') as string | undefined,
          dxfClosed: feature.get('dxfClosed') as boolean | undefined,
          dxfEntityType: feature.get('dxfEntityType') as string | undefined,
        })), (coordinate) => {
          const [easting, northing] = transform(coordinate, 'EPSG:3857', crs.epsgCode) as [number, number]
          const validation = validateCoordinateRange(easting, northing, crs.epsgCode)
          if (!validation.valid) throw new Error(validation.errors.join('; '))
          validation.warnings.forEach((warning) => coordinateWarnings.add(warning))
          return [easting, northing]
        })
      } catch (error) {
        setSaveMsg(error instanceof Error ? error.message : 'Map geometry could not be exported as DXF.')
        return
      }
      if (mapEntities.length === 0) {
        setSaveMsg('No supported map geometry is available for DXF export.')
        return
      }
      downloadDXF({ projectName: `metardu-${projectId}-map`, points: [], mapEntities })
      const rangeNote = coordinateWarnings.size ? ` Check the project extent: ${[...coordinateWarnings].join(' ')}` : ''
      const sketchNote = allFeatures.length > features.length ? ` ${allFeatures.length - features.length} sketch feature(s) excluded.` : ''
      setSaveMsg(`DXF exported in ${crs.crsName} (${crs.epsg}). DXF does not retain CRS metadata; keep the CRS with the file.${rangeNote}${sketchNote}`)
      return
    }

    if (format === 'LandXML') {
      if (!hasFeature('landxml')) return
      if (!projectId) {
        setSaveMsg('Link a project and declare its CRS before exporting LandXML.')
        return
      }

      // The map's working UTM code may be a central-Kenya fallback. Fetch the
      // authoritative project declaration before transforming or labeling data.
      let declaration: ProjectReferenceSystemRecord | null = null
      try {
        const response = await fetch(`/api/project/${encodeURIComponent(projectId)}/reference-system`)
        if (!response.ok) throw new Error(`Project CRS request failed (${response.status})`)
        const data: unknown = await response.json()
        declaration = (data as { referenceSystem?: ProjectReferenceSystemRecord | null } | null)?.referenceSystem ?? null
      } catch (error) {
        setSaveMsg(error instanceof Error ? error.message : 'Project CRS could not be loaded.')
        return
      }
      const declared = declaration?.prs
      const crs = reportCrs({
        utmZone: declared?.zone,
        hemisphere: declared?.hemisphere,
        datum: declared?.datum,
      })
      if (!declared || !crs.verified || crs.epsgCode !== declared.horizontalCrs ||
          !describeCrs(crs.epsgCode)) {
        setSaveMsg('Declare a supported project CRS in Project Settings before exporting LandXML.')
        return
      }

      const project: LandXMLProject = {
        name: `metardu-${projectId}-map`,
        utm_zone: crs.zone,
        hemisphere: crs.hemi,
        datum: crs.datum,
        // A declared project height datum does not establish the meaning of imported
        // GeoJSON Z. Retain that source ordinate without relabelling it as surveyed RL.
        metadata:{evidenceStatus:'map_drawing_unverified',heightStatus:'source_ordinates_unverified',
          projectVerticalDatum:declared.verticalDatum??'undeclared',projectVerticalReference:declared.verticalReference??'undeclared'},
      }
      const landXmlFeatures = surveyExportFeatures(drawSourceRef.current.getFeatures())
      if (landXmlFeatures.length === 0) {
        setSaveMsg('Only sketches are on the map. Sketches are excluded from LandXML survey exports — save the drawing to the project instead.')
        return
      }
      try {
        const exported=mapDrawingToLandXML(encodeMapDrawing(landXmlFeatures),crs.epsgCode)
        downloadLandXML(project,exported.points,exported.planFeatures)
        setSaveMsg(`LandXML exported: ${exported.points.length} coordinates and ${exported.planFeatures.length} plan features in ${crs.epsgCode}. Map drawings and source heights remain unverified.`)
      } catch (error) {
        setSaveMsg(`Error: ${error instanceof Error ? error.message : 'LandXML export failed.'}`)
      }
      return
    }

    let output = ''
    let filename = ''
    let mimeType = ''

    if (format === 'GeoJSON') {
      output = JSON.stringify(encodeMapDrawing(drawSourceRef.current.getFeatures()))
      filename = 'metardu-export.geojson'
      mimeType = 'application/geo+json'
    } else if (format === 'KML') {
      const { default: KMLFormat } = await import('ol/format/KML')
      const fmt = new KMLFormat()
      output = fmt.writeFeatures(drawSourceRef.current.getFeatures(), {
        featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326',
      })
      filename = 'metardu-export.kml'
      mimeType = 'application/vnd.google-earth.kml+xml'
    } else {
      const { default: WKTFormat } = await import('ol/format/WKT')
      const fmt = new WKTFormat()
      const features = drawSourceRef.current.getFeatures()
      output = features.map((f: Feature) => fmt.writeGeometry(f.getGeometry() as import('ol/geom/Geometry').default, {
        dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857', rightHanded: true,
      })).join('\n')
      filename = 'metardu-export.wkt'
      mimeType = 'text/plain'
    }

    const blob = new Blob([output], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }, [hasFeature, drawSourceRef, projectId, setSaveMsg])

  // ── CLEAR DRAWN ──
  const { drawSourceRef: clearSourceRef, measureSourceRef: clearMeasureRef,
    selectInteractionRef: clearSelectionRef, popupRef: clearPopupRef, mapInstance: clearMapRef,
    setFeatureCount: setClearCount, setSelectedFeature: setClearSelection, pushHistory: recordClear } = p
  const clearDrawn = useCallback(() => {
    const source = clearSourceRef.current
    if (!source?.getFeatures().length) return
    source.clear()
    setClearCount(0)
    clearMeasureRef.current?.clear()
    clearSelectionRef.current?.getFeatures().clear()
    setClearSelection(null)
    if (clearPopupRef.current) clearMapRef.current?.getOverlays().forEach(overlay => overlay.setPosition(undefined))
    recordClear()
  }, [clearSourceRef, clearMeasureRef, clearSelectionRef, clearPopupRef, clearMapRef, setClearCount, setClearSelection, recordClear])

  // ── GPS ──
  const toggleGPSInternal = useCallback(() => {
    const setGpsTracking = p.setGpsTracking
    const setStakeoutActive = p.setStakeoutActive
    if (!p.mapInstance.current) return
    if (!p.cleanupRef.current?.geolocation) return

    if (p.gpsTracking) {
      p.cleanupRef.current.geolocation.setTracking(false)
      setGpsTracking(false)
      setStakeoutActive(false)
    } else {
      p.cleanupRef.current.geolocation.setTracking(true)
      setGpsTracking(true)
      const mapInstance = p.mapInstance.current
      p.cleanupRef.current.geolocation.once('change:position', () => {
        const pos = p.cleanupRef.current?.geolocation?.getPosition()
        if (pos && mapInstance) mapInstance.getView().animate({ center: pos, zoom: 16, duration: 1000 })
      })
    }
  }, [p.gpsTracking, p.mapInstance, p.cleanupRef, p.setGpsTracking, p.setStakeoutActive])

  // ── STAKEOUT: Activate with full overlay ──
  // A walking-stakeout target is always near the area on screen. A target far
  // outside the current view is almost always a grid/hemisphere blunder (the
  // classic wrong-hemisphere northing), so it needs an explicit confirmation.
  const FAR_TARGET_CONFIRM_M = 100_000
  const activateStakeout = useCallback(async (target: StakeoutTarget, options: { allowFar?: boolean } = {}) => {
    const hasFeature = p.hasFeature
    if (!hasFeature('gps_stakeout')) throw new Error('Device GPS navigation requires a Pro plan.')
    const map = p.mapInstance.current
    if (!map || !epsg) throw new Error('Choose a survey grid before starting navigation.')
    if (!Number.isFinite(target.easting) || !Number.isFinite(target.northing)) throw new Error('Enter a valid grid coordinate.')
    const validation = validateCoordinateRange(target.easting, target.northing, epsg)
    if (!validation.valid) throw new Error(validation.errors[0] || 'Target lies outside the selected survey grid.')
    const projectId = p.projectId

    // Deactivate any existing stakeout first
    await deactivateStakeout()

    try {
      await registerProjectProjection(epsg)
      const { transform } = await import('ol/proj')
      const targetCoord = transform([target.easting, target.northing], epsg, map.getView().getProjection())
      if (!targetCoord.every(Number.isFinite)) throw new Error('Invalid projected target')

      if (!options.allowFar) {
        const viewCenter = map.getView().getCenter()
        if (viewCenter) {
          const targetLonLat = transform([target.easting, target.northing], epsg, 'EPSG:4326') as [number, number]
          const centerLonLat = transform(viewCenter, map.getView().getProjection(), 'EPSG:4326') as [number, number]
          if (targetLonLat.every(Number.isFinite) && centerLonLat.every(Number.isFinite)) {
            const farM = geodesicDistanceWgs84(centerLonLat[0], centerLonLat[1], targetLonLat[0], targetLonLat[1])
            if (Number.isFinite(farM) && farM > FAR_TARGET_CONFIRM_M) {
              const gridName = describeCrs(epsg)?.name ?? epsg
              throw new StakeoutFarTargetError(
                `The target is about ${(farM / 1000).toFixed(0)} km from the current map view — a stakeout is a walking-distance task. Check that the easting and northing belong to ${gridName} before continuing.`,
                farM,
              )
            }
          }
        }
      }

      const { overlay, targetSource, targetLayer, directionSource, directionLayer } =
        await createStakeoutOverlay(target, epsg)

      if (p.mapInstance.current !== map || stakeoutScope.current.epsg !== epsg || stakeoutScope.current.projectId !== projectId) return

      // Store refs
      stakeoutOverlayRef.current = overlay
      stakeoutTargetSourceRef.current = targetSource
      stakeoutTargetLayerRef.current = targetLayer
      stakeoutDirectionSourceRef.current = directionSource
      stakeoutDirectionLayerRef.current = directionLayer

      // Add overlay and layers to the map
      p.mapInstance.current.addOverlay(overlay)
      p.mapInstance.current.addLayer(targetLayer)
      p.mapInstance.current.addLayer(directionLayer)

      // Set the target state
      p.setStakeoutTarget({ e: target.easting, n: target.northing })
      p.setStakeoutActive(true)

      stakeoutCleanupDone.current = false
      p.setStakeoutState(null)
      if (!p.gpsTracking) p.toggleGPS()
      map.getView().animate({ center: targetCoord, zoom: 18, duration: 800 })
    } catch (err) {
      await deactivateStakeout()
      if (err instanceof StakeoutFarTargetError) throw err
      logger.error('[activateStakeout] Failed:', { error: err })
      throw new Error('Could not start navigation. Check the grid and target coordinate.')
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.hasFeature, p.gpsTracking, p.toggleGPS, p.projectId, epsg])

  // ── STAKEOUT: Deactivate and clean up ──
  const deactivateStakeout = useCallback(async () => {
    if (stakeoutCleanupDone.current) return
    stakeoutCleanupDone.current = true

    stopStakeoutAudio()

    if (p.mapInstance.current) {
      // Remove overlay
      if (stakeoutOverlayRef.current) {
        try {
          p.mapInstance.current.removeOverlay(stakeoutOverlayRef.current)
        } catch { /* already removed */ }
        stakeoutOverlayRef.current = null
      }

      // Remove target layer
      if (stakeoutTargetLayerRef.current) {
        try {
          stakeoutTargetSourceRef.current?.clear()
          p.mapInstance.current.removeLayer(stakeoutTargetLayerRef.current)
        } catch { /* already removed */ }
        stakeoutTargetLayerRef.current = null
        stakeoutTargetSourceRef.current = null
      }

      // Remove direction layer
      if (stakeoutDirectionLayerRef.current) {
        try {
          stakeoutDirectionSourceRef.current?.clear()
          p.mapInstance.current.removeLayer(stakeoutDirectionLayerRef.current)
        } catch { /* already removed */ }
        stakeoutDirectionLayerRef.current = null
        stakeoutDirectionSourceRef.current = null
      }
    }

    const setStakeoutTarget = p.setStakeoutTarget
    const setStakeoutActive = p.setStakeoutActive
    const setStakeoutState = p.setStakeoutState
    setStakeoutTarget(null)
    setStakeoutActive(false)
    setStakeoutState(null)
  }, [p.mapInstance, p.setStakeoutTarget, p.setStakeoutActive, p.setStakeoutState])

  // ── STAKEOUT: Update on GPS position change ──
  // A target belongs to the project/grid and GPS session that started it.
  useEffect(() => {
    return () => {
      if (stakeoutOverlayRef.current) void deactivateStakeout()
    }
  }, [p.projectId, epsg, deactivateStakeout])

  const updateStakeoutOnGPS = useCallback(async () => {
    if (!epsg || !p.stakeoutActive || !p.stakeoutTarget || !p.gpsPos) return
    if (!stakeoutDirectionSourceRef.current) return

    try {
      await registerProjectProjection(epsg)
      const { transform } = await import('ol/proj')
      const [gpsE, gpsN] = transform(
        [p.gpsPos.lon, p.gpsPos.lat],
        'EPSG:4326',
        epsg
      ) as [number, number]

      const currentPos: StakeoutPosition = {
        easting: gpsE,
        northing: gpsN,
        accuracy: p.gpsPos.accuracy,
      }

      const target: StakeoutTarget = {
        easting: p.stakeoutTarget.e,
        northing: p.stakeoutTarget.n,
      }

      // Update direction line on the map
      const state = await updateStakeoutDirection(
        stakeoutDirectionSourceRef.current,
        currentPos,
        target,
        epsg,
      )

      // Update target marker proximity color
      if (stakeoutTargetSourceRef.current) {
        await updateTargetProximityStyle(
          stakeoutTargetSourceRef.current,
          state.proximityColor
        )
      }

      // Update state for the panel
      const setStakeoutState = p.setStakeoutState
      setStakeoutState(state)

      // Trigger audio alert
      createStakeoutAudioAlert(state.distance)
    } catch { /* skip update */ }
  }, [p.stakeoutActive, p.stakeoutTarget, p.gpsPos, p.setStakeoutState, epsg])

  // ── STAKEOUT INFO (uses pre-transformed UTM position — no require()) ──
  const stakeoutInfo = useCallback(() => {
    if (!epsg || !p.stakeoutTarget || !p.gpsPosInSurveyCrs) return null

    // Use the already-transformed UTM coordinates (set by async import in MapClient)
    const gpsE = p.gpsPosInSurveyCrs.easting
    const gpsN = p.gpsPosInSurveyCrs.northing

    const dE = p.stakeoutTarget.e - gpsE
    const dN = p.stakeoutTarget.n - gpsN
    const dist = Math.sqrt(dE * dE + dN * dN)
    let bearing = (Math.atan2(dE, dN) * 180) / Math.PI
    if (bearing < 0) bearing += 360
    return { distance: dist, bearing, dE, dN }
  }, [p.stakeoutTarget, p.gpsPosInSurveyCrs, epsg])

  // ── STAKEOUT: Tap-to-pick a target on the map ──
  // The clicked view coordinate is already in the working display CRS, so a
  // picked target is inherently valid for the selected grid — no range gate.
  useEffect(() => {
    const map = p.mapInstance.current
    if (!map || !p.stakeoutPicking || !epsg) return

    const handlePick = (evt: MapBrowserEvent) => {
      // Only the primary button; ignore multi-touch pinch artefacts.
      if (evt.type !== 'singleclick') return
      const setStakeoutPicking = p.setStakeoutPicking
      setStakeoutPicking(false)
      void (async () => {
        try {
          await registerProjectProjection(epsg)
          const { transform } = await import('ol/proj')
          const viewProj = map.getView().getProjection()
          const [easting, northing] = transform(evt.coordinate, viewProj, epsg) as [number, number]
          if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
            p.setSaveMsg('That map position could not be read in the survey grid.')
            setTimeout(() => p.setSaveMsg(''), 4000)
            return
          }
          await activateStakeout({
            easting,
            northing,
            name: `Picked E:${easting.toFixed(1)} N:${northing.toFixed(1)}`,
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Could not start navigation from that point.'
          p.setSaveMsg(message)
          setTimeout(() => p.setSaveMsg(''), 6000)
        }
      })()
    }

    map.on('singleclick', handlePick)
    return () => map.un('singleclick', handlePick)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.stakeoutPicking, p.mapInstance, p.setStakeoutPicking, p.setSaveMsg, epsg])

  // ── SAVE TO PROJECT — saves drawn features to current project (not throwaway) ──
  const drawingSaveInFlight = useRef(false)
  const linkedProjectSave = p.saveLinkedDrawing
  const onProjectCreated = p.onProjectCreated
  const saveToProject = useCallback(async () => {
    if (drawingSaveInFlight.current) return
    const setSaveMsg = p.setSaveMsg
    if (p.projectId) {
      if (!linkedProjectSave) { setSaveMsg('Error: The project drawing has not loaded. Local features are retained.'); return }
      await linkedProjectSave()
      return
    }
    if (!epsg) {
      setSaveMsg('Declare or select a supported project CRS before saving survey geometry.')
      return
    }
    if (!p.drawSourceRef.current) return
    const features = p.drawSourceRef.current.getFeatures()
    if (features.length === 0) {
      setSaveMsg('Nothing to save — draw something first')
      setTimeout(() => setSaveMsg(''), 3000)
      return
    }

    drawingSaveInFlight.current = true
    try {
      const { createClient } = await import('@/lib/api-client/client')
      const dbClient = createClient()
      const { data: { session } } = await dbClient.auth.getSession()
      if (!session?.user) {
        setSaveMsg('Not authenticated')
        setTimeout(() => setSaveMsg(''), 3000)
        return
      }

      // Preserve native display circles explicitly; standard GeoJSON geometry remains WGS84.
      const featuresJson = encodeMapDrawing(features)

      const metrics = measureMapGridDrawing(featuresJson as import('geojson').FeatureCollection,epsg)
      const totalArea = metrics.areaSqM, totalPerimeter = metrics.totalLengthM

        // ── No project linked — create a new one ──
        const projectName = prompt('Enter a name for the new project:', `Map Drawing — ${new Date().toLocaleDateString()}`)
        if (!projectName) {
          setSaveMsg('Save cancelled')
          setTimeout(() => setSaveMsg(''), 3000)
          return
        }

        // Declare the CRS from the active map projection — never guess a zone.
        const crsInfo = describeCrs(epsg)
        if (!crsInfo || !crsInfo.projected || !crsInfo.zone || !crsInfo.hemisphere) {
          setSaveMsg('Cannot create project: the active map CRS has no declared UTM zone')
          setTimeout(() => setSaveMsg(''), 4000)
          return
        }

        const response = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: projectName,
            survey_type: 'cadastral',
            location: 'Drawn on map',
            utm_zone: crsInfo.zone,
            hemisphere: crsInfo.hemisphere,
            datum: crsInfo.datum,
            boundary_data: {
              source: 'map-drawing', createdFrom: 'map-client',
              coordinateCrs: 'EPSG:4326', measurementCrs: crsInfo.code,
              drawnFeatures: featuresJson,
              drawnAreaSqM: totalArea, drawnPerimeterM: totalPerimeter,
            },
          }),
        })
        const result = await response.json() as { data?: { id?: string; name?: string }; error?: string }
        if (!response.ok) throw new Error(result.error || `Project save failed (HTTP ${response.status}). Your drawing is retained.`)
        const newProject = result.data
        if (!newProject?.id || typeof newProject.name !== 'string') throw new Error('Project save was not confirmed. Your drawing is retained; review Projects before retrying.')
        const areaStr = totalArea != null ? ` · grid area sum ${totalArea.toFixed(1)} m²` : ' · grid measurements unavailable'
        setSaveMsg(`Saved to "${newProject.name}"${areaStr}`)
        onProjectCreated?.(newProject.id)
      setTimeout(() => setSaveMsg(''), 5000)
    } catch (err: unknown) {
      setSaveMsg(`Error: ${err instanceof Error ? err.message : 'Save failed'}. Your drawing remains on this map. If the save was interrupted, review Projects before retrying.`)
    } finally { drawingSaveInFlight.current = false }
  }, [p.projectId, p.setSaveMsg, p.drawSourceRef, linkedProjectSave, onProjectCreated, epsg])

  // ── ANNOTATIONS ──
  const annotationMapRef = p.mapInstance
  const annotationSourceRef = p.drawSourceRef
  const annotationLayerRef = p.annotationLayerRef
  const annotationsAreShown = p.showAnnotations
  const setAnnotationsShown = p.setShowAnnotations
  const setAnnotationMessage = p.setSaveMsg
  const toggleAnnotations = useCallback(async () => {
    if (!annotationMapRef.current) return

    if (annotationLayerRef.current) {
      // Remove ALL annotation layers (not just the first one)
      const allLayers = (annotationLayerRef.current as import('ol/layer/Vector').default & { _allAnnotationLayers?: import('ol/layer/Vector').default[] })._allAnnotationLayers
      if (allLayers && annotationMapRef.current) {
        for (const layer of allLayers) {
          try { annotationMapRef.current.removeLayer(layer) } catch { /* already removed */ }
        }
      } else {
        annotationMapRef.current.removeLayer(annotationLayerRef.current)
      }
      annotationLayerRef.current = null
    }

    if (annotationsAreShown) {
      setAnnotationsShown(false)
      return
    }

    if (!epsg) {
      setAnnotationMessage('Set the project CRS before creating bearing or area annotations.')
      return
    }

    if (!annotationSourceRef.current) return
    const features = annotationSourceRef.current.getFeatures()
    if (features.length === 0) { setAnnotationsShown(false); return }

    try {
      const { createDrawAnnotationLayer } = await import('@/lib/surveyMapEngine/ol/drawAnnotations')
      // Create annotation layers for ALL LineString and Polygon features, not just the first one
      const allAnnotationLayers: import('ol/layer/Vector').default[] = []

      for (const f of features) {
        const geom = f.getGeometry()
        if (!geom) continue
        const type = geom.getType()
        if (type !== 'LineString' && type !== 'Polygon') continue

        let coords: Array<[number, number]>
        if (type === 'LineString') {
          coords = (geom as LineString).getCoordinates() as Array<[number, number]>
        } else {
          coords = (geom as Polygon).getCoordinates()[0] as Array<[number, number]> || []
        }

        if (coords.length < 2) continue

        try {
          const layer = await createDrawAnnotationLayer({
            coords3857: coords,
            geomType: type as 'LineString' | 'Polygon',
            epsg, // T1.5: pass the active UTM EPSG
          })
          allAnnotationLayers.push(layer)
        } catch {
          // Skip features that fail to annotate
        }
      }

      if (allAnnotationLayers.length === 0) {
        setAnnotationsShown(false)
        return
      }

      // Add all annotation layers to the map
      // Store the first layer as the ref for cleanup; store all others via a closure
      for (const layer of allAnnotationLayers) {
        annotationMapRef.current.addLayer(layer)
      }

      // Use a composite cleanup: store the first layer in the ref,
      // and track all layers via a closure
      annotationLayerRef.current = allAnnotationLayers[0]
      // Store all layers on the ref for complete cleanup
      ;(annotationLayerRef.current as import('ol/layer/Vector').default & { _allAnnotationLayers?: import('ol/layer/Vector').default[] })._allAnnotationLayers = allAnnotationLayers

      setAnnotationsShown(true)
    } catch (err) {
      logger.warn('Failed to create annotations:', { error: err })
      setAnnotationsShown(false)
    }
  }, [annotationsAreShown, annotationMapRef, annotationLayerRef, annotationSourceRef, setAnnotationsShown, setAnnotationMessage, epsg])

  // ── NAVIGATION ──
  const fitToKenya = useCallback(async () => {
    if (!p.mapInstance.current) return
    try {
      const { fromLonLat, toLonLat } = await import('ol/proj')
      const extent = [
        ...fromLonLat([33.9, -4.7]),
        ...fromLonLat([41.9, 5.5]),
      ]
      p.mapInstance.current.getView().fit(extent, { padding: [50, 50, 50, 50], duration: 600 })

      setTimeout(() => {
        try {
          const view = p.mapInstance.current?.getView()
          if (!view) return
          const center = view.getCenter()
          if (!center) return
          const lonLat = toLonLat(center)
          const lon = lonLat[0]
          const lat = lonLat[1]
          if (lon < 30 || lon > 45 || lat < -10 || lat > 10) {
            logger.warn('[fitToKenya] View center out of Kenya bounds, falling back')
            view.setCenter(fromLonLat([37.0, -1.0]))
            view.setZoom(7)
          }
        } catch { /* ignore */ }
      }, 700)
    } catch (err) {
      logger.error('[fitToKenya] Extent transform failed, falling back:', { error: err })
      try {
        const { fromLonLat } = await import('ol/proj')
        p.mapInstance.current.getView().setCenter(fromLonLat([37.0, -1.0]))
        p.mapInstance.current.getView().setZoom(7)
      } catch { /* absolute fallback */ }
    }
  }, [p.mapInstance])

  const fitToDrawn = useCallback(() => {
    if (!p.mapInstance.current || !p.drawSourceRef.current) return
    const extent = p.drawSourceRef.current.getExtent()
    if (extent && extent[0] !== Infinity) {
      p.mapInstance.current.getView().fit(extent, { padding: [80, 80, 80, 80], duration: 400 })
    }
  }, [p.mapInstance, p.drawSourceRef])

  const resetToKenya = useCallback(() => {
    if (!p.mapInstance.current) return
    // Kenya bounds in EPSG:3857 (matches the View extent option). getExtent() is not a
    // real OL View method, so use the Kenya box directly.
    const KENYA_EXTENT: import('ol/extent').Extent = [-2.2e7, -1.2e7, 2.2e7, 1.5e7]
    p.mapInstance.current.getView().fit(KENYA_EXTENT, { duration: 400, padding: [0, 0, 0, 0] })
  }, [p.mapInstance])

  const getMapExtent = useCallback(async (): Promise<MapExtent | null> => {
    if (!p.mapInstance.current) return null
    try {
      const view = p.mapInstance.current.getView()
      const size = p.mapInstance.current.getSize()
      if (!size) return null
      const extent = view.calculateExtent(size)
      const { transform } = await import('ol/proj')
      const [minLon, minLat] = transform([extent[0], extent[1]], 'EPSG:3857', 'EPSG:4326')
      const [maxLon, maxLat] = transform([extent[2], extent[3]], 'EPSG:3857', 'EPSG:4326')
      return { minLat, minLon, maxLat, maxLon }
    } catch { return null }
  }, [p.mapInstance])

  const coordSearchMapRef = p.mapInstance
  const setCoordSearchMessage = p.setSaveMsg
  const handleCoordSearchLocal = useCallback(async (searchInput: string) => {
    const { handleCoordSearch } = await import('@/app/map/utils/coordSearch')
    await handleCoordSearch(searchInput, coordSearchMapRef, epsg, (message) => {
      setCoordSearchMessage(message)
      setTimeout(() => setCoordSearchMessage(''), 4500)
    })
  }, [epsg, coordSearchMapRef, setCoordSearchMessage])

  const updateFeatureName = useCallback((name: string, selectedFeature: Feature | null) => {
    if (selectedFeature) {
      selectedFeature.set('name', name)
      selectedFeature.set('label', name)
    }
  }, [])

  const handleOpacityChange = useCallback((val: number, setLayerOpacity: (v: number) => void) => {
    const opacity = Math.max(0, Math.min(1, val))
    setLayerOpacity(opacity)
    const mapInstance = p.mapInstance.current
    if (mapInstance) applyOverlayOpacity(mapInstance, opacity, isStandardBasemapId)
  }, [p.mapInstance])

  return {
    sketchHistory,
    canFinishPath,
    finishPath,
    undoSketch,
    redoSketch,
    toggleDraw,
    toggleEdit,
    toggleMove,
    deleteSelected,
    toggleMeasure,
    exportFeatures,
    clearDrawn,
    toggleGPS: toggleGPSInternal,
    stakeoutInfo,
    activateStakeout,
    deactivateStakeout,
    updateStakeoutOnGPS,
    saveToProject,
    toggleAnnotations,
    fitToKenya,
    fitToDrawn,
    resetToKenya,
    getMapExtent,
    handleCoordSearchLocal,
    updateFeatureName,
    handleOpacityChange,
  }
}
