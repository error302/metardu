'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { decodeMarkup, isMarkupGeometryInBounds, MARKUP_CATEGORIES, markupGeoJSON, type MarkupCategory, type SurveyMarkup } from '@/lib/map/surveyMarkup'
import { importGeoJSON } from '@/lib/import/geojsonImport'
import { GEOMETRY_IMPORT_LIMITS } from '@/lib/import/geometryImport'
import Map from 'ol/Map'
import View from 'ol/View'
import GeoJSON from 'ol/format/GeoJSON'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import Draw from 'ol/interaction/Draw'
import { fromLonLat } from 'ol/proj'
import { Circle, Fill, Stroke, Style } from 'ol/style'
import 'ol/ol.css'
import { useTr } from '@/lib/i18n/client'

type DrawShape = 'Point' | 'LineString' | 'Polygon'
const CATEGORY_KEYS: Record<MarkupCategory, string> = {
  'Missing beacon': 'missingBeacon',
  'Disputed boundary': 'disputedBoundary',
  'Proposed access': 'proposedAccess',
  'Parcel issue': 'parcelIssue',
  'Field note': 'fieldNote',
}
const SHAPE_KEYS: Record<DrawShape, string> = {
  Point: 'point',
  LineString: 'line',
  Polygon: 'polygon',
}
const format = new GeoJSON()
const projection = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
const controlClass = 'w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)]'

export default function SurveyMarkupWorkspace({ authorId }: { authorId: string }) {
  const tr = useTr()
  const categoryLabel = (value: MarkupCategory) => tr(`surveyMarkup.categories.${CATEGORY_KEYS[value]}`)
  const statusLabel = (value: 'open' | 'reviewed') => tr(`surveyMarkup.${value}`)
  const storageKey = `metardu:survey-markup:v1:${authorId}`
  const target = useRef<HTMLDivElement>(null)
  const instance = useRef<Map | null>(null)
  const drawing = useRef<Draw | null>(null)
  const currentRaw = useRef<string | null>(null)
  const [referenceSource] = useState(() => new VectorSource())
  const [markupSource] = useState(() => new VectorSource())
  const [rows, setRows] = useState<SurveyMarkup[]>([])
  const [storageReady, setStorageReady] = useState(false)
  const [category, setCategory] = useState<MarkupCategory>('Field note')
  const [description, setDescription] = useState('')
  const [shape, setShape] = useState<DrawShape>('Point')
  const [active, setActive] = useState(false)
  const [filter, setFilter] = useState<MarkupCategory | 'all'>('all')
  const [status, setStatus] = useState<'all' | 'open' | 'reviewed'>('all')
  const [message, setMessage] = useState('')
  const [referenceName, setReferenceName] = useState('')
  const visible = useMemo(() => rows.filter(row => (filter === 'all' || row.category === filter) && (status === 'all' || row.status === status)), [rows, filter, status])

  useEffect(() => {
    try {
      currentRaw.current = localStorage.getItem(storageKey)
      setRows(decodeMarkup(currentRaw.current, authorId))
      setStorageReady(true)
    } catch { setMessage(tr('surveyMarkup.savedReadError')) }
  }, [storageKey, authorId, tr])

  useEffect(() => {
    if (!target.current) return
    const map = new Map({ target: target.current, layers: [
      new VectorLayer({ source: referenceSource, style: new Style({ stroke: new Stroke({ color: '#94a3b8', width: 2 }), fill: new Fill({ color: '#94a3b822' }), image: new Circle({ radius: 4, fill: new Fill({ color: '#94a3b8' }) }) }) }),
      new VectorLayer({ source: markupSource, style: new Style({ stroke: new Stroke({ color: '#d97706', width: 3, lineDash: [7, 5] }), fill: new Fill({ color: '#f59e0b33' }), image: new Circle({ radius: 7, fill: new Fill({ color: '#f59e0b' }), stroke: new Stroke({ color: '#fff', width: 2 }) }) }) }),
    ], view: new View({ center: fromLonLat([37.5, -1]), zoom: 6 }) })
    instance.current = map
    return () => { map.setTarget(undefined); instance.current = null }
  }, [referenceSource, markupSource])

  useEffect(() => {
    markupSource.clear()
    markupSource.addFeatures(format.readFeatures(markupGeoJSON(visible), projection))
    const extent = markupSource.getExtent()
    if (extent && visible.length && !referenceSource.getFeatures().length) instance.current?.getView().fit(extent, { padding: [30, 30, 30, 30], maxZoom: 19 })
  }, [visible, markupSource, referenceSource])

  function save(next: SurveyMarkup[]) {
    if (!storageReady) return false
    try {
      if (localStorage.getItem(storageKey) !== currentRaw.current) {
        setMessage(tr('surveyMarkup.collectionChanged'))
        return false
      }
      const encoded = JSON.stringify(markupGeoJSON(next))
      localStorage.setItem(storageKey, encoded)
      currentRaw.current = encoded
      setRows(next)
      setMessage(tr('surveyMarkup.savedOnDevice'))
      return true
    } catch {
      setMessage(tr('surveyMarkup.saveFailed'))
      return false
    }
  }

  function stopDrawing() {
    if (drawing.current) instance.current?.removeInteraction(drawing.current)
    drawing.current = null
    setActive(false)
  }

  function startDrawing() {
    if (!instance.current || !storageReady || !description.trim()) return
    const draw = new Draw({ type: shape, stopClick: true })
    drawing.current = draw
    draw.once('drawend', event => {
      const geometry = event.feature.getGeometry()
      stopDrawing()
      if (!geometry) return
      const report = importGeoJSON(JSON.stringify(format.writeFeatureObject(event.feature, projection)))
      if (report.errors.length || report.skipped.length || report.features.length !== 1 || !isMarkupGeometryInBounds(report.features[0].geometry)) {
        setMessage(tr('surveyMarkup.geometrySaveFailed'))
        return
      }
      const row: SurveyMarkup = { id: crypto.randomUUID(), geometry: report.features[0].geometry, category,
        description: description.trim(), status: 'open', authorId, createdAt: new Date().toISOString() }
      if (save([...rows, row])) setDescription('')
    })
    instance.current.addInteraction(draw)
    setActive(true)
    setMessage(shape === 'Point' ? tr('surveyMarkup.tapPoint') : tr('surveyMarkup.tapVertices'))
  }

  async function loadReference(file?: File) {
    if (!file) return
    if (file.size > GEOMETRY_IMPORT_LIMITS.maxBytes) { setMessage(tr('surveyMarkup.referenceTooLarge')); return }
    try {
      const report = importGeoJSON(await file.text())
      if (report.errors.length || report.skipped.length || report.truncated || report.metadata.legacyCrs || !report.features.length || report.features.some(feature => !isMarkupGeometryInBounds(feature.geometry))) {
        setMessage(tr('surveyMarkup.invalidReference'))
        return
      }
      const features = format.readFeatures({ type: 'FeatureCollection', features: report.features.map(feature => ({ type: 'Feature', geometry: feature.geometry, properties: {} })) }, projection)
      referenceSource.clear()
      referenceSource.addFeatures(features)
      const extent = referenceSource.getExtent()
      if (extent) instance.current?.getView().fit(extent, { padding: [30, 30, 30, 30], maxZoom: 19 })
      setReferenceName(file.name)
      setMessage(tr('surveyMarkup.referenceLoaded'))
    } catch { setMessage(tr('surveyMarkup.referenceReadFailed')) }
  }

  function exportMarkups() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(markupGeoJSON(rows), null, 2)], { type: 'application/geo+json' }))
    const link = document.createElement('a')
    link.href = url; link.download = 'survey-markups.geojson'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] p-3 text-sm">
        <label className="min-w-0">{tr('surveyMarkup.readOnlyReference')}<input type="file" className="mt-1 block max-w-full text-xs" accept=".geojson,.json" disabled={active} onChange={event => void loadReference(event.target.files?.[0])} /></label>
        <span className="max-w-full truncate text-xs text-[var(--text-secondary)]">{referenceName || tr('surveyMarkup.noReferenceLoaded')}</span>
      </div>
      <div ref={target} className="h-[min(60dvh,560px)] min-h-64 overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]" aria-label={tr('surveyMarkup.mapAriaLabel')} />
      <p role="status" className="min-h-6 text-sm text-[var(--text-secondary)]">{message}</p>
      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]"><span>{tr('surveyMarkup.orangeLegend')}</span><span>{tr('surveyMarkup.greyLegend')}</span></div>
    </div>
    <aside className="min-w-0 space-y-4">
      <section className="space-y-3 rounded-lg border border-[var(--border-color)] p-4">
        <h2 className="font-semibold">{tr('surveyMarkup.addMarkup')}</h2>
        <label className="block text-sm">{tr('surveyMarkup.issueType')}<select className={controlClass} value={category} disabled={active} onChange={event => setCategory(event.target.value as MarkupCategory)}>{MARKUP_CATEGORIES.map(value => <option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label>
        <label className="block text-sm">{tr('surveyMarkup.geometry')}<select className={controlClass} value={shape} disabled={active} onChange={event => setShape(event.target.value as DrawShape)}><option value="Point">{tr('surveyMarkup.point')}</option><option value="LineString">{tr('surveyMarkup.line')}</option><option value="Polygon">{tr('surveyMarkup.area')}</option></select></label>
        <label className="block text-sm">{tr('surveyMarkup.description')}<textarea className={controlClass} value={description} disabled={active} maxLength={1000} rows={3} onChange={event => setDescription(event.target.value)} /></label>
        {active ? <Button className="w-full" variant="outline" onClick={stopDrawing}>{tr('surveyMarkup.cancelPlacement')}</Button> : <Button className="w-full" disabled={!storageReady || !description.trim()} onClick={startDrawing}>{tr('surveyMarkup.drawMarkup')}</Button>}
      </section>
      <section className="space-y-3 rounded-lg border border-[var(--border-color)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{tr('surveyMarkup.savedIssues', { count: rows.length })}</h2><Button size="sm" variant="outline" disabled={!rows.length || active} onClick={exportMarkups}>{tr('surveyMarkup.exportGeoJSON')}</Button></div>
        <label className="block text-sm">{tr('surveyMarkup.filterCategory')}<select className={controlClass} value={filter} disabled={active} onChange={event => setFilter(event.target.value as MarkupCategory | 'all')}><option value="all">{tr('surveyMarkup.allCategories')}</option>{MARKUP_CATEGORIES.map(value => <option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label>
        <label className="block text-sm">{tr('surveyMarkup.reviewStatus')}<select className={controlClass} value={status} disabled={active} onChange={event => setStatus(event.target.value as typeof status)}><option value="all">{tr('surveyMarkup.allStatuses')}</option><option value="open">{tr('surveyMarkup.open')}</option><option value="reviewed">{tr('surveyMarkup.reviewed')}</option></select></label>
        {!visible.length && <p className="text-sm text-[var(--text-secondary)]">{tr('surveyMarkup.noIssues')}</p>}
        <ul className="max-h-96 space-y-3 overflow-auto">{visible.map(row => <li key={row.id} className="border-b border-[var(--border-color)] pb-3 text-sm">
          <button className="text-start font-semibold underline" onClick={() => { const [feature] = format.readFeatures({ type: 'Feature', geometry: row.geometry, properties: {} }, projection); const geometry = feature?.getGeometry(); if (geometry) instance.current?.getView().fit(geometry.getExtent(), { maxZoom: 19, padding: [30, 30, 30, 30] }) }}>{categoryLabel(row.category)} · {statusLabel(row.status)}</button>
          <p className="break-words">{row.description}</p><time className="text-xs text-[var(--text-secondary)]" dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
          {row.status === 'open' && <Button size="sm" variant="outline" className="mt-2" disabled={active} onClick={() => save(rows.map(candidate => candidate.id === row.id ? { ...candidate, status: 'reviewed', reviewedAt: new Date().toISOString() } : candidate))}>{tr('surveyMarkup.markReviewed')}</Button>}
        </li>)}</ul>
      </section>
    </aside>
  </div>
}
