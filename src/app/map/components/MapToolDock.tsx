'use client'

import { linePointerShapes } from '@/app/map/utils/sketchAppearance'
/** Shared desktop/mobile tool groups with one scrollable context panel at a time. */

import React, { memo, useState, useCallback, useEffect, useMemo } from 'react'
import Link from 'next/link'
import GeomaticsIcon from '@/components/icons/GeomaticsIcon'
import {
  Binoculars, Crosshair, Calculator, Target,
  Layers, Download,
  X,
  MapPin, PenTool, Hexagon, Circle,
  Undo2, Redo2, Trash2, Edit3, Move,
  Navigation,
  Ruler, Globe, Building2,
  Printer,
  Eye, MapPinned,
  Scissors, GitMerge, RefreshCw, Magnet, Info,
  FolderOpen, Link2,
} from 'lucide-react'
import { useMapContext } from '@/app/map/MapReactContext'
import { useTr } from '@/lib/i18n/client'
import { validateCoordinateRange } from '@/lib/spatial/projectCrs'
import { CogoInfoPanel } from '@/app/map/components/CogoInfoPanel'
import { CogoToolsPanel } from '@/app/map/components/CogoToolsPanel'
import { BookmarkPanel } from '@/app/map/components/BookmarkPanel'
import { GpsTrackPanel } from '@/app/map/components/GpsTrackPanel'
import { InstantClosureFeedback } from '@/app/map/components/InstantClosureFeedback'
import { VertexEditToolbarContext } from '@/components/map/VertexEditToolbar'
import { SchemeLayerPanel } from './SchemeLayerPanel'
import { ManualPointEntry } from './ManualPointEntry'
import { MapBasemapBar } from './MapWorkspaceHeader'
import { MapCoordSearch } from './MapCoordSearch'
import { MapCaptureBranding } from './MapCaptureBranding'
import { getCaptureAvailability } from '@/app/map/utils/captureAvailability'
import { useVisibleBasemap } from '../hooks/useVisibleBasemap'
import { TopologyGuardrail } from '@/components/survey/TopologyGuardrail'
import { useSearchParams } from 'next/navigation'
import { mapTopologyVertices } from '@/lib/survey/mapTopologyInput'
import type { SurveyPoint } from '@/lib/map/turfHelpers'
import type { CachedSourceInfo } from '@/lib/offline/tileCache'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type DockCategory = 'recon' | 'capture' | 'compute' | 'setout' | 'layers' | 'export'

interface CategoryDef {
  id: DockCategory
  icon: React.ComponentType<{ className?: string }>
  label: string
  shortcut: string
  accent: string
}

const LAYERS_CATEGORY: CategoryDef = { id: 'layers', icon: Layers, label: 'ui.mapDock.catLayers', shortcut: '5', accent: '#D17B47' }

// `label` holds the translation key; resolved with tr() at render time so the
// dock follows the active language without remounting.
const CATEGORIES: CategoryDef[] = [
  { id: 'recon',   icon: Binoculars,  label: 'ui.mapDock.catRecon',   shortcut: '1', accent: '#D17B47' },
  { id: 'capture', icon: Crosshair,   label: 'ui.mapDock.catCapture', shortcut: '2', accent: '#D17B47' },
  { id: 'compute', icon: Calculator,  label: 'ui.mapDock.catCompute', shortcut: '3', accent: '#D17B47' },
  { id: 'setout',  icon: Target,      label: 'ui.mapDock.catSetout',  shortcut: '4', accent: '#D17B47' },
  { id: 'export',  icon: Download,    label: 'ui.mapDock.catExport',  shortcut: '6', accent: '#D17B47' },
]

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-1 pt-3 pb-1.5 first:pt-1">
      <span className="text-[10px] uppercase tracking-[0.15em] text-[var(--text-muted)] font-semibold">
        {children}
      </span>
    </div>
  )
}

function ActionBtn({ label, icon, isActive, onClick, danger, shortcut, disabled, pressed }: {
  label: string
  icon: React.ReactNode
  isActive: boolean
  onClick: () => void
  danger?: boolean
  shortcut?: string
  disabled?: boolean
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={`
        flex items-center gap-2.5 w-full min-h-11 px-3 py-2 rounded-lg transition-all duration-150 text-xs font-medium
        ${disabled
          ? 'opacity-30 cursor-not-allowed text-[var(--text-muted)] border border-transparent'
          : danger && isActive
            ? 'bg-red-500/10 border border-red-500/30 text-red-400'
            : isActive
              ? 'bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-[var(--text-primary)] border border-transparent'}
      `}
    >
      <span className="w-4 h-4 shrink-0">{icon}</span>
      <span className="flex-1 text-start">{label}</span>
      {shortcut && !disabled && (
        <kbd className="px-1 py-0.5 rounded bg-white/[0.03] border border-white/[0.06] text-[8px] text-[var(--text-muted)] font-mono">
          {shortcut}
        </kbd>
      )}
    </button>
  )
}

function ToolBtn({ label, icon, isActive, onClick, disabled, disabledReason }: {
  label: string
  icon: React.ReactNode
  isActive: boolean
  onClick: () => void
  disabled?: boolean
  disabledReason?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={isActive}
      aria-disabled={disabled || undefined}
      title={disabled && disabledReason ? `${label} — ${disabledReason}` : label}
      className={`
        flex flex-col items-center justify-center gap-1 rounded-xl transition-all duration-150
        w-full min-h-[50px] shrink-0 relative
        ${disabled
          ? 'opacity-40 cursor-not-allowed bg-white/[0.02] border border-white/[0.05] text-[var(--text-muted)]'
          : isActive
            ? 'bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[var(--accent)]'
            : 'bg-white/[0.02] border border-white/[0.05] text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'}
      `}
    >
      <span className="w-5 h-5">{icon}</span>
      <span className="text-[9px] leading-tight font-medium">{label}</span>
    </button>
  )
}

// ---------------------------------------------------------------------------
// Project badge — shows linked project in panel header
// ---------------------------------------------------------------------------

function ProjectBadge() {
  const tr = useTr()
  const searchParams = useSearchParams()
  const projectId = searchParams.get('projectId')
  if (!projectId) return null
  return (
    <a
      href={`/project/${projectId}`}
      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] border border-[color-mix(in_srgb,var(--accent)_20%,transparent)] text-[9px] font-semibold text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] transition-colors no-underline"
      title={tr('ui.mapDock.goToLinkedProject')}
    >
      <Link2 className="w-2.5 h-2.5" />
      {tr('ui.mapDock.projectBadge')}
    </a>
  )
}

// ---------------------------------------------------------------------------
// DockPanel — reusable wrapper for each panel card
// ---------------------------------------------------------------------------





// ---------------------------------------------------------------------------
// Helper: polygon vertices from OL feature
// ---------------------------------------------------------------------------

function extractPolygonVertices(feature: import('ol/Feature').default | null, viewCrs: string | null, surveyCrs: string | null): SurveyPoint[] {
  if (!feature) return []
  try {
    const geom = feature.getGeometry()
    if (!geom) return []
    const type = geom.getType()
    if (type === 'Polygon') {
      const rings = (geom as import('ol/geom/Polygon').default).getCoordinates()
      if (rings.length !== 1) return [] // This guardrail assesses a single exterior boundary.
      return mapTopologyVertices(rings[0], viewCrs, surveyCrs)
    }
    if (type === 'LineString') {
      const coords = (geom as import('ol/geom/LineString').default).getCoordinates()
      return mapTopologyVertices(coords, viewCrs, surveyCrs)
    }
  } catch {}
  return []
}

// ---------------------------------------------------------------------------
// Panel content components
// ---------------------------------------------------------------------------

export const ReconContent = memo(function ReconContent({ onFitProject }: { onFitProject: () => void }) {
  const tr = useTr()
  const { fitToKenya, fitToDrawn, gpsTracking, gpsPos, toggleGPS, featureCount, schemeProjectId, currentSurveyCrs } = useMapContext()

  return (
    <div className="space-y-0.5">
      <SectionLabel>{tr('ui.mapDock.search')}</SectionLabel>
      <MapCoordSearch />
      <p className="px-1 pt-1 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.searchHint')}</p>

      <SectionLabel>{tr('ui.mapDock.fitView')}</SectionLabel>
      <ActionBtn label={tr('ui.mapDock.fitToKenya')} icon={<Globe className="w-4 h-4" />} isActive={false} onClick={fitToKenya} />
      {schemeProjectId && <ActionBtn label={tr('ui.mapDock.fitToProjectPoints')} icon={<MapPinned className="w-4 h-4" />} isActive={false} onClick={onFitProject} disabled={!currentSurveyCrs} />}
      <ActionBtn label={tr('ui.mapDock.fitToSketches')} icon={<PenTool className="w-4 h-4" />} isActive={false} onClick={fitToDrawn} disabled={featureCount === 0} />

      <SectionLabel>GPS</SectionLabel>
      <ActionBtn
        label={gpsTracking ? tr('ui.mapDock.stopDeviceGps') : tr('ui.mapDock.locateDeviceGps')}
        icon={<Navigation className="w-4 h-4" />}
        isActive={gpsTracking}
        pressed={gpsTracking}
        onClick={toggleGPS}
      />
      {gpsTracking && <p role="status" className="px-1 text-xs text-[var(--text-secondary)]">
        {gpsPos ? tr('ui.mapDock.gpsActiveHint') : tr('ui.mapDock.gpsWaitingHint')}
      </p>}

      <SectionLabel>{tr('ui.mapDock.bookmarks')}</SectionLabel>
      <BookmarkPanel />
    </div>
  )
})

/**
 * Project picker shown in Capture when no project is linked. Capture tools
 * stay disabled (with the reason) until a project is active — a register
 * needs a project, and sketches without one have nowhere durable to live.
 */
function CaptureProjectPicker() {
  const tr = useTr()
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([])
  const [selected, setSelected] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/projects')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`Projects request failed (${response.status})`))))
      .then((data: unknown) => {
        if (cancelled) return
        const rows = (data as { data?: unknown })?.data
        const list = Array.isArray(rows)
          ? rows.flatMap((row) => {
              const item = row as { id?: unknown; name?: unknown }
              return typeof item?.id === 'string' && typeof item?.name === 'string' ? [{ id: item.id, name: item.name }] : []
            })
          : []
        setProjects(list)
      })
      .catch(() => { if (!cancelled) setLoadError(tr('ui.mapDock.projectsLoadError')) })
    return () => { cancelled = true }
    // `tr` is the stable module-level translator; listed to satisfy exhaustive-deps.
  }, [tr])

  return (
    <div className="grid gap-2" data-testid="capture-project-picker">
      <label htmlFor="capture-project-picker" className="text-xs font-medium text-[var(--text-secondary)]">
        {tr('ui.mapDock.linkProjectLabel')}
      </label>
      <select
        id="capture-project-picker"
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        className="min-h-12 w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-sm text-[var(--text-primary)]"
      >
        <option value="">{tr('ui.mapDock.chooseProject')}</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>{project.name}</option>
        ))}
      </select>
      {loadError && <p role="alert" className="text-xs text-red-300">{loadError}</p>}
      {!loadError && projects.length === 0 && (
        <p className="text-xs text-[var(--text-muted)]">{tr('ui.mapDock.noProjectsYet')}</p>
      )}
      <Link
        href={selected ? `/map?projectId=${encodeURIComponent(selected)}` : '#'}
        aria-disabled={!selected || undefined}
        className={`btn btn-secondary min-h-12 ${selected ? '' : 'pointer-events-none opacity-40'}`}
      >
        {tr('ui.mapDock.openProjectMap')}
      </Link>
    </div>
  )
}

export const CaptureContent = memo(function CaptureContent({
  onPointSaved, onSketchStart,
}: { onPointSaved: () => void; onSketchStart: () => void }) {
  const ctx = useMapContext()
  const tr = useTr()
  const { selectedFeature, currentSurveyCrs, schemeProjectId } = ctx
  const availability = getCaptureAvailability({ projectId: schemeProjectId, surveyCrs: currentSurveyCrs })
  const viewCrs = ctx.mapInstance.current?.getView().getProjection().getCode() ?? null
  const geometryRevision = selectedFeature?.getGeometry()?.getRevision() ?? 0
  const polygonVertices: SurveyPoint[] = useMemo(() => {
    if (selectedFeature?.getGeometry()?.getRevision() !== geometryRevision) return []
    return extractPolygonVertices(selectedFeature, viewCrs, currentSurveyCrs)
  }, [selectedFeature, geometryRevision, viewCrs, currentSurveyCrs])

  return (
    <div className="space-y-0.5">
      <SectionLabel>{tr('ui.mapDock.projectPoints')}</SectionLabel>
      {availability.reason && (
        <p role="status" className="mb-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          {availability.reason}
        </p>
      )}
      <div className="grid gap-2">
        {schemeProjectId ? <ManualPointEntry projectId={schemeProjectId} onSaved={onPointSaved} /> : <CaptureProjectPicker />}
        {availability.canRegisterPoints ? (
          <>
            <Link href={schemeProjectId ? `/field/collect?projectId=${encodeURIComponent(schemeProjectId)}` : '/field/collect'} prefetch={false} className="btn btn-secondary min-h-11">{tr('ui.mapDock.measureWithInstrument')}</Link>
            <Link href={schemeProjectId ? `/import?projectId=${encodeURIComponent(schemeProjectId)}` : '/import'} prefetch={false} className="btn btn-secondary min-h-11">{tr('ui.mapDock.importControllerFile')}</Link>
          </>
        ) : (
          <>
            <button type="button" disabled title={availability.reason ?? undefined} className="btn btn-secondary min-h-11 opacity-40 cursor-not-allowed">{tr('ui.mapDock.measureWithInstrument')}</button>
            <button type="button" disabled title={availability.reason ?? undefined} className="btn btn-secondary min-h-11 opacity-40 cursor-not-allowed">{tr('ui.mapDock.importControllerFile')}</button>
          </>
        )}
      </div>
      <SectionLabel>{tr('ui.mapDock.mapSketch')}</SectionLabel>
      <p className="px-1 pb-1 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.sketchHint')}</p>
      <div className="grid grid-cols-3 gap-1.5">
        <ToolBtn label={tr('ui.mapDock.sketchPoint')}   icon={<MapPin className="w-5 h-5" />}  isActive={ctx.drawMode === 'Point'}      onClick={() => ctx.toggleDraw('Point')}      disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.line')}    icon={<PenTool className="w-5 h-5" />} isActive={ctx.drawMode === 'LineString'} onClick={() => { ctx.toggleDraw('LineString'); onSketchStart() }} disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.polygon')} icon={<Hexagon className="w-5 h-5" />} isActive={ctx.drawMode === 'Polygon'}    onClick={() => { ctx.toggleDraw('Polygon'); onSketchStart() }}    disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.circle')}  icon={<Circle className="w-5 h-5" />}  isActive={ctx.drawMode === 'Circle'}     onClick={() => ctx.toggleDraw('Circle')}     disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
      </div>

      <SectionLabel>{tr('ui.mapDock.measure')}</SectionLabel>
      <div className="grid grid-cols-2 gap-1.5">
        <ToolBtn label={tr('ui.mapDock.measureDistance')} icon={<Ruler className="w-5 h-5" />}  isActive={ctx.measureMode === 'distance'} onClick={() => { ctx.toggleMeasure('distance'); onSketchStart() }} disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.measureArea')}     icon={<Hexagon className="w-5 h-5" />} isActive={ctx.measureMode === 'area'}     onClick={() => { ctx.toggleMeasure('area'); onSketchStart() }}         disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
      </div>
      {ctx.measureResult && (
        <div className="mt-1 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-[0.15em] font-semibold">{tr('ui.mapDock.result')}</span>
              <p className="text-sm text-[var(--text-primary)] font-mono mt-1">{ctx.measureResult}</p>
            </div>
            {/* A finished measurement used to stay on the canvas forever: it is
                drawn on its own source, so it is not selectable like a sketch. */}
            <button
              type="button"
              onClick={() => ctx.toggleMeasure('none')}
              className="shrink-0 rounded-md border border-white/10 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-white/25 hover:text-[var(--text-primary)] min-h-[44px]"
            >
              {tr('ui.mapDock.clear')}
            </button>
          </div>
        </div>
      )}

      <SectionLabel>{tr('ui.mapDock.annotations')}</SectionLabel>
      <Link href="/tools/survey-markup" className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-color)] px-3 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]">
        <MapPinned className="h-4 w-4 shrink-0" /> {tr('ui.mapDock.surveyIssueMarkup')}
      </Link>
      <ActionBtn
        label={ctx.showAnnotations ? tr('ui.mapDock.annotationsOn') : tr('ui.mapDock.bearingAnnotations')}
        icon={<Eye className="w-4 h-4" />}
        isActive={ctx.showAnnotations}
        onClick={ctx.toggleAnnotations}
      />

      <SectionLabel>{tr('ui.mapDock.edit')}</SectionLabel>
      <ActionBtn label={tr('ui.mapDock.moveSketch')} icon={<Move className="w-4 h-4" />} isActive={ctx.moveMode} onClick={ctx.toggleMove} disabled={!availability.canSketch} />
      <ActionBtn label={tr('ui.mapDock.modifyVertices')} icon={<Edit3 className="w-4 h-4" />} isActive={ctx.editMode} onClick={ctx.toggleEdit} disabled={!availability.canSketch} />
      <details className="py-2 text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer py-2">{tr('ui.mapDock.precisionVertexControls')}</summary>
        <VertexEditToolbarContext />
      </details>
      <ActionBtn label={tr('ui.mapDock.deleteSelected')} icon={<Trash2 className="w-4 h-4" />} isActive={false} onClick={ctx.deleteSelected} disabled={!ctx.selectedFeature} danger shortcut="Del" />

      <SectionLabel>{tr('ui.mapDock.advanced')}</SectionLabel>
      <div className="grid grid-cols-3 gap-1">
        <ToolBtn label={tr('ui.mapDock.split')}   icon={<Scissors className="w-4 h-4" />}  isActive={ctx.activeDigitizingTool === 'split'}   onClick={() => ctx.setActiveDigitizingTool(ctx.activeDigitizingTool === 'split'   ? null : 'split')}   disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.merge')}   icon={<GitMerge className="w-4 h-4" />}  isActive={ctx.activeDigitizingTool === 'merge'}   onClick={() => ctx.setActiveDigitizingTool(ctx.activeDigitizingTool === 'merge'   ? null : 'merge')}   disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.reshape')} icon={<RefreshCw className="w-4 h-4" />} isActive={ctx.activeDigitizingTool === 'reshape'} onClick={() => ctx.setActiveDigitizingTool(ctx.activeDigitizingTool === 'reshape' ? null : 'reshape')} disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.rotate')}  icon={<RefreshCw className="w-4 h-4" />} isActive={ctx.activeDigitizingTool === 'rotate'}  onClick={() => ctx.setActiveDigitizingTool(ctx.activeDigitizingTool === 'rotate'  ? null : 'rotate')}  disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
        <ToolBtn label={tr('ui.mapDock.offset')}  icon={<Ruler className="w-4 h-4" />}     isActive={ctx.activeDigitizingTool === 'offset'}  onClick={() => ctx.setActiveDigitizingTool(ctx.activeDigitizingTool === 'offset'  ? null : 'offset')}  disabled={!availability.canSketch} disabledReason={availability.reason ?? undefined} />
      </div>

      {ctx.activeDigitizingTool === 'offset' && (
        <div className="mt-1 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] text-[var(--text-muted)] uppercase">{tr('ui.mapDock.distanceLabel')}</span>
            <input aria-label={tr('ui.mapDock.offsetDistanceAria')} type="range" min="-50" max="50" step="1" value={ctx.offsetDistance} onChange={e => ctx.setOffsetDistance(parseFloat(e.target.value))} className="flex-1" />
            <span className="font-mono text-[10px] text-[var(--text-primary)] w-10 text-right">{ctx.offsetDistance}m</span>
          </div>
          <button onClick={ctx.applyOneShotTool} className="w-full py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[10px] font-semibold text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_25%,transparent)] transition-colors">
            {tr('ui.mapDock.createOffset')}
          </button>
        </div>
      )}

      {ctx.activeDigitizingTool === 'rotate' && (
        <div className="mt-1 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] text-[var(--text-muted)] uppercase">{tr('ui.mapDock.angleLabel')}</span>
            <input aria-label={tr('ui.mapDock.rotationAngleAria')} type="range" min="-180" max="360" step="1" value={ctx.rotateAngle} onChange={e => ctx.setRotateAngle(parseFloat(e.target.value))} className="flex-1" />
            <span className="font-mono text-[10px] text-[var(--text-primary)] w-10 text-right">{ctx.rotateAngle}°</span>
          </div>
          <button onClick={ctx.applyOneShotTool} className="w-full py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[10px] font-semibold text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_25%,transparent)] transition-colors">
            {tr('ui.mapDock.applyRotation')}
          </button>
        </div>
      )}

      {ctx.activeDigitizingTool === 'merge' && (
        <div className="mt-1 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06]">
          <button onClick={ctx.applyOneShotTool} className="w-full py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[10px] font-semibold text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_25%,transparent)] transition-colors">
            {tr('ui.mapDock.mergeSelectedPolygons')}
          </button>
        </div>
      )}

      {ctx.activeDigitizingTool && ctx.activeDigitizingTool !== 'draw' && (
        <div className="mt-1 p-2.5 rounded-lg bg-[var(--accent)]/[0.06] border border-[color-mix(in_srgb,var(--accent)_20%,transparent)] flex items-start gap-2">
          <Info className="w-3 h-3 text-[var(--accent)] shrink-0 mt-0.5" />
          <p className="text-[10px] text-[var(--text-secondary)]">
            {ctx.activeDigitizingTool === 'split'   && tr('ui.mapDock.splitHint')}
            {ctx.activeDigitizingTool === 'merge'   && tr('ui.mapDock.mergeHint')}
            {ctx.activeDigitizingTool === 'reshape' && tr('ui.mapDock.reshapeHint')}
            {ctx.activeDigitizingTool === 'rotate'  && tr('ui.mapDock.rotateHint')}
            {ctx.activeDigitizingTool === 'offset'  && tr('ui.mapDock.offsetHint')}
          </p>
        </div>
      )}

      <ActionBtn
        label={tr('ui.mapDock.snappingSettings')}
        icon={<Magnet className="w-4 h-4" />}
        isActive={ctx.showSnappingOptions}
        pressed={ctx.showSnappingOptions}
        onClick={() => ctx.setShowSnappingOptions(!ctx.showSnappingOptions)}
      />

      {ctx.selectedFeature && (
        <ActionBtn label={tr('ui.mapDock.fitSelectedSketch')} icon={<Crosshair className="h-4 w-4" />}
          isActive={false} onClick={ctx.fitSelectedSketch} />
      )}
      {ctx.selectedFeature && (
        <div className="mt-1 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-1.5">
          <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-[0.15em] font-semibold">{tr('ui.mapDock.featureName')}</span>
          <input
            type="text"
            value={ctx.featureName}
            onChange={(e) => ctx.updateFeatureName(e.target.value)}
            aria-label={tr('ui.mapDock.featureName')}
            placeholder={tr('ui.mapDock.featureNamePlaceholder')}
            className="w-full h-7 bg-white/[0.03] border border-white/[0.07] rounded-md px-2 text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[color-mix(in_srgb,var(--accent)_40%,transparent)] transition-colors"
          />
        </div>
      )}

      {ctx.selectedFeature && ['Polygon', 'LineString'].includes(ctx.selectedFeature.getGeometry()?.getType() ?? '') && polygonVertices.length === 0 && (
        <p role="status" className="text-xs text-[var(--text-muted)]">{tr('ui.mapDock.topologyNotAssessed')}</p>
      )}
      {polygonVertices.length >= 3 && (
        <>
          <SectionLabel>{tr('ui.mapDock.topologyCheck')}</SectionLabel>
          <TopologyGuardrail vertices={polygonVertices} epsg={ctx.currentSurveyCrs} compact />
        </>
      )}
    </div>
  )
})

export const ComputeContent = memo(function ComputeContent() {
  const tr = useTr()
  const { schemeProjectId } = useMapContext()
  return (
    <div className="space-y-0.5">
      <SectionLabel>{tr('ui.mapDock.cogoComputation')}</SectionLabel>
      <CogoToolsPanel />
      <SectionLabel>{tr('ui.mapDock.traverseReadout')}</SectionLabel>
      <CogoInfoPanel />
      <InstantClosureFeedback />
      <SectionLabel>{tr('ui.mapDock.parcelBoundaryReview')}</SectionLabel>
      {schemeProjectId ? (
        <div className="space-y-2 px-1 text-xs">
          <p>{tr('ui.mapDock.parcelReviewHint')}</p>
          <Link href={`/project/${schemeProjectId}/scheme/blocks`} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 underline underline-offset-4">
            <GeomaticsIcon symbol="parcel" className="h-4 w-4" />{tr('ui.mapDock.openParcelRegisters')}
          </Link>
        </div>
      ) : <p className="px-1 text-xs text-[var(--text-muted)]">{tr('ui.mapDock.openProjectForBoundary')}</p>}
    </div>
  )
})

export const SetOutContent = memo(function SetOutContent({ onStakeoutStarted }: { onStakeoutStarted?: () => void } = {}) {
  const tr = useTr()
  const { gpsTracking, toggleGPS, stakeoutActive, startStakeout, deactivateStakeout, currentSurveyCrs, schemeProjectId, hasFeature, stakeoutPicking, setStakeoutPicking } = useMapContext()
  const [target, setTarget] = useState({ easting: '', northing: '' })
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState<{ easting: number; northing: number; messages: string[] } | null>(null)
  const canNavigate = hasFeature('gps_stakeout')

  const beginStakeout = useCallback(async (easting: number, northing: number, name?: string, options?: { allowFar?: boolean }) => {
    setError('')
    setStarting(true)
    try {
      await startStakeout({ easting, northing, name }, options)
      setTarget({ easting: '', northing: '' })
      setWarning(null)
      setStakeoutPicking(false)
      // Navigation HUD lives at workspace level; free the map view.
      onStakeoutStarted?.()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('ui.mapDock.couldNotStartNavigation'))
    } finally {
      setStarting(false)
    }
  }, [startStakeout, setStakeoutPicking, onStakeoutStarted, tr])

  const rangeCheck = useCallback((easting: number, northing: number) => {
    if (!currentSurveyCrs) return null
    try {
      return validateCoordinateRange(easting, northing, currentSurveyCrs)
    } catch {
      return null // unregistered grid: the engine re-checks on activation
    }
  }, [currentSurveyCrs])

  async function submitTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!currentSurveyCrs || !canNavigate || starting || stakeoutActive) return
    const values = [target.easting, target.northing].map(value => value.trim())
    const [easting, northing] = values.map(Number)
    if (!values.every(value => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) || !Number.isFinite(easting) || !Number.isFinite(northing)) {
      setError(tr('ui.mapDock.enterNumericError'))
      return
    }
    setError('')
    const check = rangeCheck(easting, northing)
    if (check && !check.valid) {
      setError(check.errors.join(' '))
      return
    }
    if (check && check.warnings.length > 0) {
      setWarning({ easting, northing, messages: check.warnings })
      return
    }
    await beginStakeout(easting, northing)
  }

  return (
    <div className="space-y-0.5">
      <SectionLabel>{tr('ui.mapDock.projectSetout')}</SectionLabel>
      {schemeProjectId
        ? <Link href={'/field/setout?projectId=' + encodeURIComponent(schemeProjectId)} prefetch={false} className="btn btn-secondary min-h-11">{tr('ui.mapDock.openFieldSetoutRegister')}</Link>
        : <p className="px-1 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.setoutNeedsProject')}</p>}

      <SectionLabel>{tr('ui.mapDock.deviceGpsNavigation')}</SectionLabel>
      <p className="px-1 pb-2 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.gpsNavigationHint')}</p>
      {stakeoutActive ? (
        <ActionBtn label={tr('ui.mapDock.endNavigation')} icon={<Target className="h-4 w-4" />} isActive onClick={deactivateStakeout} />
      ) : (
        <form onSubmit={submitTarget} className="space-y-2">
          <fieldset disabled={!canNavigate || !currentSurveyCrs || starting} className="grid grid-cols-2 gap-2 disabled:opacity-50">
            <legend className="mb-2 text-xs text-[var(--text-secondary)]">{currentSurveyCrs ?? tr('ui.mapDock.chooseSurveyGrid')}</legend>
            {(['easting', 'northing'] as const).map(axis => (
              <label key={axis} className="min-w-0 text-xs capitalize text-[var(--text-secondary)]">
                {axis}
                <input required inputMode="decimal" value={target[axis]} onChange={event => {
                  setTarget(previous => ({ ...previous, [axis]: event.target.value }))
                  setError('')
                  setWarning(null)
                }} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] px-2 tabular-nums text-[var(--text-primary)]" />
              </label>
            ))}
            <button type="button"
              aria-pressed={stakeoutPicking}
              disabled={!canNavigate || !currentSurveyCrs || starting}
              onClick={() => { setError(''); setWarning(null); setStakeoutPicking(!stakeoutPicking) }}
              className="btn btn-secondary col-span-2 min-h-11 data-[active=true]:border-[var(--accent)] data-[active=true]:text-[var(--accent)]"
              data-active={stakeoutPicking}
            >
              <Crosshair className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
              {stakeoutPicking ? tr('ui.mapDock.pickingCancel') : tr('ui.mapDock.pickOnMap')}
            </button>
            <button type="submit" className="btn btn-secondary col-span-2 min-h-11">{starting ? tr('ui.mapDock.starting') : tr('ui.mapDock.navigateToTarget')}</button>
          </fieldset>
          {stakeoutPicking && <p role="status" className="px-1 text-xs text-[var(--accent)]">{tr('ui.mapDock.tapMapToNavigate')}</p>}
          {!canNavigate && <p className="px-1 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.gpsNavigationProRequired')}</p>}
          {warning && (
            <div role="alert" className="rounded-lg border border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] p-2.5 text-xs text-[var(--text-primary)]">
              <p className="mb-2">{warning.messages.join(' ')}</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary min-h-9 flex-1" disabled={starting}
                  onClick={() => { void beginStakeout(warning.easting, warning.northing, undefined, { allowFar: true }) }}>
                  {tr('ui.mapDock.startAnyway')}
                </button>
                <button type="button" className="btn btn-secondary min-h-9 flex-1" onClick={() => setWarning(null)}>
                  {tr('ui.mapDock.editCoordinates')}
                </button>
              </div>
            </div>
          )}
          {error && <p role="alert" className="px-1 text-xs text-[var(--error)]">{error}</p>}
        </form>
      )}

      <SectionLabel>{tr('ui.mapDock.gpsTrack')}</SectionLabel>
      <ActionBtn
        label={gpsTracking ? tr('ui.mapDock.gpsActive') : tr('ui.mapDock.enableGps')}
        icon={<Navigation className="w-4 h-4" />}
        isActive={gpsTracking}
        onClick={toggleGPS}
      />
      <GpsTrackPanel />

    </div>
  )
})

export const LayersContent = memo(function LayersContent() {
  const {
    mapInstance, basemap, toggleBasemap, setOfflineDialogOpen,
    layerOpacity, handleOpacityChange, sketchAppearance, setSketchAppearance,
    showOsmBuildings, toggleOsmBuildings,
    hasProjectId, featureCount, currentSurveyCrs,
  } = useMapContext()
  const tr = useTr()
  const [section, setSection] = useState<'base' | 'survey' | 'reference'>('base')
  const [cachedTileSources, setCachedTileSources] = useState<CachedSourceInfo[]>([])
  const [cachedTilesLoading, setCachedTilesLoading] = useState(false)
  const [cachedTilesError, setCachedTilesError] = useState<string | null>(null)
  const visibleBasemap = useVisibleBasemap()
  const activeCachedSourceId = visibleBasemap.startsWith('offline-') ? visibleBasemap.slice('offline-'.length) : null

  const refreshCachedTileSources = useCallback(async () => {
    setCachedTilesLoading(true)
    setCachedTilesError(null)
    try {
      const { listCachedSources } = await import('@/lib/offline/tileCache')
      setCachedTileSources(await listCachedSources())
    } catch {
      setCachedTilesError('Could not read downloaded map packages on this device.')
    } finally {
      setCachedTilesLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshCachedTileSources()
  }, [refreshCachedTileSources])

  useEffect(() => {
    window.addEventListener('metardu:offline-tiles-updated', refreshCachedTileSources)
    return () => window.removeEventListener('metardu:offline-tiles-updated', refreshCachedTileSources)
  }, [refreshCachedTileSources])

  const selectCachedBasemap = useCallback(async (source: CachedSourceInfo) => {
    const map = mapInstance.current
    if (!map) return

    if (activeCachedSourceId === source.sourceId) {
      toggleBasemap(basemap)
      return
    }

    setCachedTilesError(null)
    try {
      const { createCachedXyzLayer, isUsableCachedTileSource } = await import('@/lib/offline/cachedXyzLayer')
      if (!isUsableCachedTileSource(source)) {
        throw new Error('This cached source predates map-source registration. Download it again to use it as a basemap.')
      }

      const offlineLayerId = `offline-${source.sourceId}`
      let offlineLayer = map.getLayers().getArray().find(
        (layer) => layer.get('basemapId') === offlineLayerId,
      ) as import('ol/layer/Tile').default | undefined
      if (!offlineLayer) {
        offlineLayer = await createCachedXyzLayer(source)
        map.addLayer(offlineLayer)
      }

      for (const layer of map.getLayers().getArray()) {
        const basemapId = layer.get('basemapId') as string | undefined
        if (basemapId && (['osm', 'satellite', 'dark', 'terrain'].includes(basemapId) || basemapId.startsWith('offline-'))) {
          layer.setVisible(layer === offlineLayer)
        }
      }
      offlineLayer.setVisible(true)
      map.render()
    } catch (error) {
      setCachedTilesError(error instanceof Error ? error.message : 'Could not activate this cached map.')
    }
  }, [mapInstance, activeCachedSourceId, basemap, toggleBasemap])

  return (
    <div className="space-y-0.5">
      <div className="map-layer-tabs mb-2 flex flex-wrap gap-1" role="group" aria-label={tr('ui.mapDock.layerGroups')}>
        {(['base', 'survey', 'reference'] as const).map(group => (
          <button type="button" key={group} aria-pressed={section === group} onClick={() => setSection(group)}
            className="min-h-11 rounded-lg border border-transparent px-3 text-xs text-[var(--text-secondary)] aria-pressed:border-[var(--border-color)] aria-pressed:bg-white/[0.08] aria-pressed:text-[var(--text-primary)]">
            {tr(`ui.mapDock.tab${group.charAt(0).toUpperCase() + group.slice(1)}`)}
          </button>
        ))}
      </div>
      <div hidden={section !== 'base'}>
      <SectionLabel>{tr('ui.mapDock.downloadedBasemaps')}</SectionLabel>
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => void refreshCachedTileSources()}
          disabled={cachedTilesLoading}
          className="flex w-full items-center gap-1.5 px-1 py-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${cachedTilesLoading ? 'animate-spin' : ''}`} />
          {cachedTilesLoading ? tr('ui.mapDock.checkingDevice') : tr('ui.mapDock.refreshCachedMaps')}
        </button>
        {cachedTileSources.length === 0 && !cachedTilesLoading && (
          <p className="px-1 text-[10px] leading-relaxed text-[var(--text-muted)]">
            {tr('ui.mapDock.downloadAreaHint')}
          </p>
        )}
        {cachedTileSources.map((source) => (
          <div key={source.sourceId}>
            <ActionBtn
              label={source.label}
              icon={<Layers className="h-4 w-4" />}
              isActive={activeCachedSourceId === source.sourceId}
              onClick={() => void selectCachedBasemap(source)}
            />
            <p className="px-2 pb-1 text-[9px] text-[var(--text-muted)]">
              {source.stats.count.toLocaleString()} tiles · zoom {source.minZoom ?? '?'}–{source.maxZoom ?? '?'}
            </p>
          </div>
        ))}
        {cachedTilesError && <p role="alert" className="px-1 text-[10px] text-red-400">{cachedTilesError}</p>}
      </div>

      <SectionLabel>{tr('ui.mapDock.basemapOpacity')}</SectionLabel>
      <div className="flex items-center gap-2 px-1">
        <input
          type="range" min={0} max={1} step={0.05}
          value={layerOpacity}
          onChange={(e) => handleOpacityChange(parseFloat(e.target.value))}
          className="flex-1 h-11 accent-[#D17B47] cursor-pointer"
          aria-label={tr('ui.mapDock.layerOpacity')}
        />
        <span className="text-[10px] text-[var(--text-muted)] font-mono w-8 text-right">{Math.round(layerOpacity * 100)}%</span>
      </div>

      <SectionLabel>{tr('ui.mapDock.offline')}</SectionLabel>
      <ActionBtn label={tr('ui.mapDock.downloadTiles')} icon={<Download className="w-4 h-4" />} isActive={false} onClick={() => setOfflineDialogOpen(true)} />
      </div>
      <div hidden={section !== 'survey'}>
        <SectionLabel>{tr('ui.mapDock.sketchAppearance')}</SectionLabel>
        <div className="mb-3 space-y-2 px-1">
          <label className="block text-xs text-[var(--text-secondary)]">
            <span className="flex justify-between gap-2">{tr('ui.mapDock.lineOpacity')} <span aria-hidden="true">{sketchAppearance.lineOpacity}%</span></span>
            <input type="range" min={10} max={100} step={5} value={sketchAppearance.lineOpacity}
              aria-label={tr('ui.mapDock.lineOpacity')} aria-valuetext={sketchAppearance.lineOpacity + '%'}
              onChange={event => setSketchAppearance({ ...sketchAppearance, lineOpacity: event.currentTarget.valueAsNumber })}
              className="h-11 w-full accent-[#D17B47]" />
          </label>
          <label className="block text-xs text-[var(--text-secondary)]">
            {tr('ui.mapDock.linePointerShape')}
            <select value={sketchAppearance.linePointerShape} className="input mt-1 min-h-11 w-full capitalize"
              onChange={event => {
                const shape = linePointerShapes.find(option => option === event.currentTarget.value)
                if (shape) setSketchAppearance({ ...sketchAppearance, linePointerShape: shape })
              }}>
              {linePointerShapes.map(shape => <option key={shape} value={shape}>{shape.charAt(0).toUpperCase() + shape.slice(1)}</option>)}
            </select>
          </label>
          <label className="block text-xs text-[var(--text-secondary)]">
            <span className="flex justify-between gap-2">{tr('ui.mapDock.sketchPointSize')} <span aria-hidden="true">{sketchAppearance.pointSize} px</span></span>
            <input type="range" min={6} max={28} step={1} value={sketchAppearance.pointSize}
              aria-label={tr('ui.mapDock.sketchPointSize')} aria-valuetext={tr('ui.mapDock.sketchPointSizePixels', { size: sketchAppearance.pointSize })}
              onChange={event => setSketchAppearance({ ...sketchAppearance, pointSize: event.currentTarget.valueAsNumber })}
              className="h-11 w-full accent-[#D17B47]" />
          </label>
        </div>
        <p className="mb-3 text-xs text-[var(--text-secondary)]">{tr('ui.mapDock.drawnFeatures', { count: featureCount })}</p>
        {hasProjectId ? <SchemeLayerPanel /> : <p className="text-xs leading-relaxed text-[var(--text-muted)]">{tr('ui.mapDock.openFromProjectLayers')} <a href="/projects" className="text-[var(--accent)] underline">{tr('ui.mapDock.chooseProjectLink')}</a></p>}
      </div>
      <div hidden={section !== 'reference'}>
        <SectionLabel>{tr('ui.mapDock.contextLayers')}</SectionLabel>
        <ActionBtn label={showOsmBuildings ? tr('ui.mapDock.osmBuildingsActive') : tr('ui.mapDock.osmBuildings')} icon={<Building2 className="w-4 h-4" />} isActive={showOsmBuildings} onClick={toggleOsmBuildings} />
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">{tr('ui.mapDock.osmFootprintsHint')}</p>
        <SectionLabel>{tr('ui.mapDock.coordinateReference')}</SectionLabel>
        <p className="text-xs text-[var(--text-secondary)]">{currentSurveyCrs ?? tr('ui.mapDock.surveyGridNotSet')}</p>
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">{tr('ui.mapDock.mapDisplayCrsHint')}</p>
      </div>
    </div>
  )
})

export const ExportContent = memo(function ExportContent() {
  const tr = useTr()
  const { saveToProject, exportFeatures, clearDrawn, featureCount, printMap, captureMap, isPrinting } = useMapContext()
  const searchParams = useSearchParams()
  const projectId = searchParams.get('projectId')

  return (
    <div className="space-y-0.5">
      <SectionLabel>{tr('ui.mapDock.saveToProject')}</SectionLabel>
      {projectId ? (
        <ActionBtn label={tr('ui.mapDock.saveToProject')} icon={<FolderOpen className="w-4 h-4" />} isActive={false} onClick={saveToProject} />
      ) : (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-400">
          {tr('ui.mapDock.openProjectToSave')} <a href="/dashboard" className="underline text-[var(--accent)]">{tr('ui.mapDock.goToDashboard')}</a>
        </div>
      )}

      <SectionLabel>{tr('ui.mapDock.exportFormat')}</SectionLabel>
      <div className="grid grid-cols-3 gap-1 mt-1">
        {(['GeoJSON','KML','DXF','WKT'] as const).map(fmt => (
          <button key={fmt} onClick={() => exportFeatures(fmt)} className="min-h-[44px] rounded-lg border border-white/[0.06] px-2 text-xs font-medium text-[var(--text-secondary)] transition-all hover:bg-white/[0.04] hover:text-[var(--text-primary)]">{fmt}</button>
        ))}
        <button onClick={() => exportFeatures('LandXML')} className="col-span-2 min-h-[44px] rounded-lg border border-white/[0.06] px-2 text-xs font-medium text-[var(--text-secondary)] transition-all hover:bg-white/[0.04] hover:text-[var(--text-primary)]">LandXML</button>
      </div>

      <SectionLabel>{tr('ui.mapDock.currentMap')}</SectionLabel>
      <ActionBtn label={isPrinting ? tr('ui.mapDock.preparingMap') : tr('ui.mapDock.captureMapPng')} icon={<Download className="w-4 h-4" />}
        isActive={false} disabled={isPrinting} onClick={() => void captureMap()} />
      <ActionBtn label={tr('ui.mapDock.printPdf')} icon={<Printer className="w-4 h-4" />}
        isActive={false} disabled={isPrinting} onClick={() => void printMap()} />
      <MapCaptureBranding />

      {featureCount > 0 && (
        <>
          <SectionLabel>{tr('ui.mapDock.clear')}</SectionLabel>
          <ActionBtn label={tr('ui.mapDock.clearAll', { count: featureCount })} icon={<Trash2 className="w-4 h-4" />} isActive={false} onClick={clearDrawn} danger />
        </>
      )}
    </div>
  )
})

// ---------------------------------------------------------------------------
// METARDU Watermark
// ---------------------------------------------------------------------------

const MetarduWatermark = memo(function MetarduWatermark() {
  return (
    <div className="absolute bottom-2 right-3 z-10 pointer-events-none select-none" aria-hidden>
      <span className="text-[10px] font-bold tracking-[0.25em] text-[var(--text-primary)]/[0.06] uppercase">METARDU</span>
    </div>
  )
})

// ---------------------------------------------------------------------------
// Main: MapToolDock
// ---------------------------------------------------------------------------

export const MapToolDock = memo(function MapToolDock({
  expanded = true, onExpandedChange, onPointSaved, onFitProject,
}: { expanded?: boolean; onExpandedChange?: (expanded: boolean) => void; onPointSaved: () => void; onFitProject: () => void }) {
  const [openPanel, setOpenPanel] = useState<DockCategory | null>(null)
  const [sheetSnap, setSheetSnap] = useState<'peek' | 'half' | 'full'>('half')
  const {
    drawMode, editMode, moveMode, measureMode, gpsTracking, stakeoutActive, schemeProjectId, currentSurveyCrs,
    hasTraverse, showAnnotations, undo, redo, canUndo, canRedo, sketchHistory,
    canFinishPath, finishPath, toggleDraw, toggleEdit, toggleMove, toggleMeasure, measureResult,
    stakeoutPicking, setStakeoutPicking,
  } = useMapContext()
  const tr = useTr()
  const finishLabel = measureMode === 'area' ? tr('ui.mapDock.finishArea') : measureMode === 'distance' ? tr('ui.mapDock.finishDistance')
    : drawMode === 'LineString' ? tr('ui.mapDock.finishLine') : drawMode === 'Polygon' ? tr('ui.mapDock.finishPolygon') : null
  const sketchActive = drawMode !== 'none' || measureMode !== 'none'
  const closePanel = useCallback(() => setOpenPanel(null), [])

  const togglePanel = useCallback((cat: DockCategory) => {
    if (cat !== 'layers') onExpandedChange?.(true)
    setOpenPanel(previous => previous === cat ? null : cat)
    // Reopening always starts at the half sheet: a peek that hides every
    // control would look broken, and a full sheet would hide the map.
    setSheetSnap('half')
  }, [onExpandedChange])

  // Leaving the Set Out tab cancels a half-armed map pick so the next map tap
  // reads as a normal identification click, not a surprise navigation start.
  useEffect(() => {
    if (openPanel !== 'setout' && stakeoutPicking) setStakeoutPicking(false)
  }, [openPanel, stakeoutPicking, setStakeoutPicking])

  // Keyboard shortcuts
  useEffect(() => {
    const keyMap: Record<string, DockCategory> = {
      '1': 'recon', '2': 'capture', '3': 'compute',
      '4': 'setout', '5': 'layers', '6': 'export',
    }
    function handleKey(e: KeyboardEvent) {
      if (e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable) return
      const cat = keyMap[e.key]
      if (cat) { e.preventDefault(); togglePanel(cat) }
      if (e.key === 'Escape') setOpenPanel(null)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [togglePanel])

  const isActive = (cat: DockCategory) => {
    switch (cat) {
      case 'recon':   return gpsTracking
      case 'capture': return drawMode !== 'none' || editMode || moveMode || measureMode !== 'none' || showAnnotations
      case 'compute': return hasTraverse
      case 'setout':  return stakeoutActive
      default:        return false
    }
  }

  const renderPanelContent = (cat: DockCategory) => {
    switch (cat) {
      case 'recon':   return <ReconContent onFitProject={onFitProject} />
      case 'capture': return <CaptureContent onPointSaved={onPointSaved} onSketchStart={closePanel} />
      case 'compute': return <ComputeContent />
      case 'setout':  return <SetOutContent key={(schemeProjectId ?? '') + ':' + (currentSurveyCrs ?? '')} onStakeoutStarted={closePanel} />
      case 'layers':  return <LayersContent />
      case 'export':  return <ExportContent />
    }
  }

  return (
    <>
      <MetarduWatermark />
      <MapBasemapBar layersOpen={openPanel === 'layers'} onToggleLayers={() => togglePanel('layers')} />

      {!expanded && <button
        type="button"
        className="map-mobile-tools-toggle"
        aria-expanded={expanded}
        aria-controls="map-mobile-tool-groups"
        onClick={() => {
          setOpenPanel(null)
          onExpandedChange?.(!expanded)
        }}
      >
        <Layers className="h-4 w-4" />
        {tr('ui.mapDock.mapTools')}
      </button>}

      {/* Active panel — styled gracefully on both mobile & desktop */}
      {openPanel && (expanded || openPanel === 'layers') && (() => {
        const cat = openPanel
        const catDef = cat === 'layers' ? LAYERS_CATEGORY : CATEGORIES.find(c => c.id === cat) ?? CATEGORIES[0]
        return (
          <div
            id={`map-tools-${cat}`}
            className={`map-mobile-tool-panel map-sheet-snap-${sheetSnap} bg-[var(--bg-secondary)] shadow-xl`}
            role="region"
            aria-label={tr('ui.mapDock.toolsAria', { category: tr(catDef.label) })}
          >
            <div className="flex justify-center pt-1 pb-1">
              <button
                type="button"
                className="map-sheet-handle"
                aria-label={tr('ui.mapDock.resizePanelAria', { category: tr(catDef.label) })}
                title={tr('ui.mapDock.resizePanelTitle')}
                onClick={() => setSheetSnap(previous => previous === 'peek' ? 'half' : previous === 'half' ? 'full' : 'peek')}
              >
                <span className="w-10 h-1.5 rounded-full bg-white/[0.25]" />
              </button>
            </div>
            <div
              className="flex items-center justify-between px-4 pb-2 border-b border-white/[0.06]"
              style={{ borderTop: `2px solid ${catDef.accent}` }}
            >
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: catDef.accent }} />
                <span className="text-xs text-[var(--text-secondary)] font-semibold">{tr(catDef.label)}</span>
                <ProjectBadge />
              </div>
              <button
                onClick={() => setOpenPanel(null)}
                className="min-h-11 min-w-11 shrink-0 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]"
                aria-label={tr('ui.mapDock.closePanel')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="map-mobile-panel-body overflow-y-auto px-3 pb-4 custom-scrollbar">
              {renderPanelContent(cat)}
            </div>
          </div>
        )
      })()}

      {/* Horizontal tool bar / dock */}
      {(expanded || sketchActive || measureResult) && (
        <div id="map-mobile-tool-groups" className="map-tools-dock">
          {sketchActive ? (
            <div className="flex flex-wrap items-center gap-x-2 border-t border-[var(--border-color)] px-2" role="group" aria-label={tr('ui.mapDock.activeSketch')}>
              <p className="flex-1 text-xs text-[var(--text-secondary)]" role="status">
                {measureMode === 'area' ? tr('ui.mapDock.hintCloseArea')
                  : finishLabel ? tr('ui.mapDock.hintFinish')
                  : drawMode === 'Point' ? tr('ui.mapDock.hintPlacePoint') : tr('ui.mapDock.hintCentreEdge')}
              </p>
              {finishLabel && <button type="button" className="btn btn-secondary min-h-11" disabled={!canFinishPath} onClick={finishPath}>{finishLabel}</button>}
              <button type="button" className="btn btn-secondary min-h-11" onClick={() => {
                if (measureMode !== 'none') toggleMeasure('none')
                else toggleDraw('none')
              }}>{tr('ui.mapDock.cancelSketch')}</button>
            </div>
          ) : moveMode ? (
            <div className="flex flex-wrap items-center gap-x-2 border-t border-[var(--border-color)] px-2" role="group" aria-label={tr('ui.mapDock.moveSketchGroup')}>
              <p className="flex-1 text-xs text-[var(--text-secondary)]" role="status">
                {tr('ui.mapDock.moveHint')}
              </p>
              <button type="button" className="btn btn-secondary min-h-11" onClick={toggleMove}>{tr('ui.mapDock.doneMoving')}</button>
            </div>
          ) : editMode ? (
            <div className="flex flex-wrap items-center gap-x-2 border-t border-[var(--border-color)] px-2" role="group" aria-label={tr('ui.mapDock.editVerticesGroup')}>
              <p className="flex-1 text-xs text-[var(--text-secondary)]" role="status">
                {tr('ui.mapDock.editHint')}
              </p>
              <button type="button" className="btn btn-secondary min-h-11" onClick={toggleEdit}>{tr('ui.mapDock.doneEditing')}</button>
            </div>
          ) : measureResult && openPanel !== 'capture' && (
            <p role="status" className="border-t border-[var(--border-color)] px-3 py-2 text-xs font-mono">{measureResult}</p>
          )}
          {expanded && <>
          <div className="map-sketch-history" role="group" aria-label={tr('ui.mapDock.sketchHistoryLabel')}>
            <button type="button" onClick={undo} disabled={!canUndo}
              title={sketchHistory ? tr('ui.mapDock.undoVertexTitle') : tr('ui.mapDock.undoTitle')}>
              <Undo2 className="h-4 w-4" aria-hidden="true" /> {sketchHistory ? tr('ui.mapDock.undoVertex') : tr('ui.mapDock.undo')}
            </button>
            <button type="button" onClick={redo} disabled={!canRedo}
              title={sketchHistory ? tr('ui.mapDock.redoVertexTitle') : tr('ui.mapDock.redoTitle')}>
              <Redo2 className="h-4 w-4" aria-hidden="true" /> {sketchHistory ? tr('ui.mapDock.redoVertex') : tr('ui.mapDock.redo')}
            </button>
          </div>
          <div className="map-mobile-tool-bar" role="toolbar" aria-label={tr('ui.mapDock.mapToolsAria')}>
          {CATEGORIES.map(cat => {
            const Icon = cat.icon
            const open = openPanel === cat.id
            const active = isActive(cat.id)
            return (
              <button
                key={cat.id}
                onClick={() => togglePanel(cat.id)}
                aria-label={tr(cat.label)}
                aria-keyshortcuts={cat.shortcut}
                aria-expanded={open}
                aria-controls={open ? `map-tools-${cat.id}` : undefined}
                title={`${tr(cat.label)} (${cat.shortcut})`}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all duration-200 w-12 h-12 shrink-0 relative
                  ${open ? 'bg-white/[0.08] border border-white/[0.12] text-[var(--text-primary)]'
                    : active ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'}`}
                style={open ? { boxShadow: `0 0 12px ${cat.accent}30` } : undefined}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[8px] leading-tight font-medium">{tr(cat.label)}</span>
                {open && <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-4 h-0.5 rounded-full" style={{ backgroundColor: cat.accent }} />}
              </button>
            )
          })}
          <button type="button" aria-label={tr('ui.mapDock.hideMapTools')} onClick={() => { setOpenPanel(null); onExpandedChange?.(false) }} className="flex flex-col items-center justify-center gap-0.5 text-[var(--text-secondary)]">
            <X className="w-4 h-4" aria-hidden="true" />
            <span className="text-[10px]">{tr('ui.mapDock.hide')}</span>
          </button>
          </div>
          </>}
        </div>
      )}
    </>
  )
})
