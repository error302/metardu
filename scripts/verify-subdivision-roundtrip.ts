/* eslint-disable no-restricted-syntax -- Explicit synthetic EPSG:21037 round-trip fixture, never a production default. */
/**
 * Independent second-application round-trip verification for the
 * cadastral subdivision deliverables.
 *
 * Runs the real workflow, exports every deliverable, then verifies each file
 * with a parser that did not produce it:
 *   - PDF   : pdfjs-dist (page size, text content)
 *   - DXF   : group-code reader + shoelace areas (dxf-writer was the writer)
 *   - XML   : fast-xml-parser (LandXML 1.2 structure, points, plan features)
 *   - CSV   : parseCsvRecords reparse with reconciliation sums
 *   - JSON  : JSON.parse with manifest byte-length recheck
 *
 * Run with: npx tsx scripts/verify-subdivision-roundtrip.ts
 */

import zlib from 'node:zlib'
import { XMLParser } from 'fast-xml-parser'
import {
  exportSubdivisionDeliverables,
  runCadastralSubdivisionWorkflow,
  type CadastralSubdivisionInput,
} from '../src/lib/cadastral/subdivisionWorkflow'
import { parseCsvRecords } from '../src/lib/parcel/csvRecords'

const failures: string[] = []
function check(label: string, ok: boolean, detail: string): void {
  if (ok) {
    console.log(`PASS ${label} — ${detail}`)
  } else {
    console.error(`FAIL ${label} — ${detail}`)
    failures.push(label)
  }
}

const boundary = [
  { name: 'A', easting: 500000, northing: 9600000 },
  { name: 'B', easting: 500060, northing: 9600000 },
  { name: 'C', easting: 500060, northing: 9600040 },
  { name: 'D', easting: 500000, northing: 9600040 },
]
const input: CadastralSubdivisionInput = {
  project: {
    id: 'roundtrip-check',
    name: 'Round-trip verification job',
    jobNumber: 'JOB-RT-01',
    revision: 'A',
    crs: 'EPSG:21037',
  },
  boundary,
  subdivision: { plotCount: 4, axis: 'easting', roadReserveWidthM: 10, minFrontageM: 15 },
  lotRegister: [
    { parcelNumber: 'RT-01', ownerText: 'Roundtrip Owner One', blockId: 'BLK-RT' },
    { parcelNumber: 'RT-02', ownerText: 'Roundtrip Owner Two', blockId: 'BLK-RT' },
    { parcelNumber: 'RT-03', ownerText: 'Roundtrip Owner Three', blockId: 'BLK-RT' },
    { parcelNumber: 'RT-04', ownerText: 'Roundtrip Owner Four', blockId: 'BLK-RT' },
  ],
}

async function main(): Promise<void> {
  const result = runCadastralSubdivisionWorkflow(input)
  const files = await exportSubdivisionDeliverables(result)

  // ------------------------------------------------------------------ PDF ---
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(files.planPdf),
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise
  check('pdf.opens', doc.numPages >= 1, `${doc.numPages} page(s)`)
  const page1 = await doc.getPage(1)
  const viewport = page1.getViewport({ scale: 1 })
  // A3 landscape: 420 mm x 297 mm = 1190.55 x 841.89 pt.
  check(
    'pdf.a3-landscape-size',
    Math.abs(viewport.width - 1190.55) < 1.5 && Math.abs(viewport.height - 841.89) < 1.5,
    `${viewport.width.toFixed(2)} x ${viewport.height.toFixed(2)} pt`,
  )
  const textContent = await page1.getTextContent()
  const pdfText = textContent.items.map(item => ('str' in item ? item.str : '')).join(' ')
  check(
    'pdf.text-content',
    pdfText.includes('EPSG:21037') && pdfText.includes('JOB-RT-01') && pdfText.includes('450.00'),
    'declared CRS, job number and 450.00 m² plot area found in PDF text layer',
  )
  check(
    'pdf.draft-wording',
    /DRAFT/i.test(pdfText),
    'draft status wording present',
  )

  // ------------------------------------------------------------------ DXF ---
  const lines = files.dxf.split(/\r?\n/)
  interface Polyline { layer: string; closed: boolean; verts: Array<[number, number]> }
  const polylines: Polyline[] = []
  const points: Array<{ layer: string; x: number; y: number }> = []
  let currentType = ''
  let current: { layer: string; closed: boolean; xs: number[]; ys: number[] } | null = null
  for (let i = 0; i < lines.length - 1; i += 2) {
    const code = lines[i].trim()
    const value = lines[i + 1] ?? ''
    if (code === '0') {
      if (currentType === 'LWPOLYLINE' && current) {
        const ys = current.ys
        polylines.push({ layer: current.layer, closed: current.closed, verts: current.xs.map((x, k) => [x, ys[k]] as [number, number]) })
      }
      if (currentType === 'POINT' && current && current.xs.length === 1) {
        points.push({ layer: current.layer, x: current.xs[0], y: current.ys[0] })
      }
      currentType = value.trim()
      current = currentType === 'LWPOLYLINE' || currentType === 'POINT'
        ? { layer: '', closed: false, xs: [], ys: [] }
        : null
      continue
    }
    if (!current) continue
    if (code === '8') current.layer = value.trim()
    else if (code === '70' && currentType === 'LWPOLYLINE') current.closed = (parseInt(value, 10) & 1) === 1
    else if (code === '10') current.xs.push(parseFloat(value))
    else if (code === '20') current.ys.push(parseFloat(value))
  }
  if (currentType === 'LWPOLYLINE' && current) {
    const ys = current.ys
    polylines.push({ layer: current.layer, closed: current.closed, verts: current.xs.map((x, k) => [x, ys[k]] as [number, number]) })
  }
  if (currentType === 'POINT' && current && current.xs.length === 1) {
    points.push({ layer: current.layer, x: current.xs[0], y: current.ys[0] })
  }
  const closedPlots = polylines.filter(p => p.closed && p.layer === 'DRAFT_EPSG_21037')
  const closedRoad = polylines.filter(p => p.closed && p.layer === 'PROPOSED_ROAD')
  check(
    'dxf.closed-polylines',
    closedPlots.length === 4 && closedRoad.length === 1,
    `${closedPlots.length} plot polylines on DRAFT_EPSG_21037, ${closedRoad.length} on PROPOSED_ROAD`,
  )
  const ringArea = (ring: Array<[number, number]>): number => {
    let sum = 0
    for (let i = 0; i < ring.length; i += 1) {
      const [x1, y1] = ring[i]
      const [x2, y2] = ring[(i + 1) % ring.length]
      sum += x1 * y2 - x2 * y1
    }
    return Math.abs(sum) / 2
  }
  const plotAreas = closedPlots.map(p => ringArea(p.verts)).sort((a, b) => a - b)
  check(
    'dxf.plot-areas',
    plotAreas.length === 4 && plotAreas.every(a => Math.abs(a - 450) < 0.01),
    plotAreas.map(a => a.toFixed(4)).join(', '),
  )
  check(
    'dxf.reserve-area',
    closedRoad.length === 1 && Math.abs(ringArea(closedRoad[0].verts) - 600) < 0.01,
    closedRoad.length === 1 ? ringArea(closedRoad[0].verts).toFixed(4) : 'missing',
  )
  const planVertexKeys = new Set(
    result.plan.vertices.map(v => `${v.easting.toFixed(6)},${v.northing.toFixed(6)}`),
  )
  const dxfVertexKeys = new Set(points.map(p => `${p.x.toFixed(6)},${p.y.toFixed(6)}`))
  const sameVertices =
    planVertexKeys.size === dxfVertexKeys.size &&
    [...planVertexKeys].every(k => dxfVertexKeys.has(k))
  check(
    'dxf.vertices-match-plan',
    sameVertices,
    `${dxfVertexKeys.size} DXF points vs ${planVertexKeys.size} plan vertices`,
  )
  const inputPointLayer = points.filter(p => p.layer === 'INPUT_POINTS').length
  const proposedPointLayer = points.filter(p => p.layer === 'PROPOSED_POINTS').length
  check(
    'dxf.point-layers',
    inputPointLayer === result.plan.originalCount &&
      proposedPointLayer === points.length - inputPointLayer,
    `${inputPointLayer} input + ${proposedPointLayer} proposed points`,
  )

  // -------------------------------------------------------------- LandXML ---
  interface LandXmlCgPoint { '#text'?: string }
  interface LandXmlPlanFeature { '@_name'?: string }
  interface LandXmlDocument {
    LandXML?: {
      '@_version'?: string
      Units?: { Metric?: { '@_linearUnit'?: string; '@_areaUnit'?: string } }
      CoordinateSystem?: { '@_epsgCode'?: string }
      CgPoints?: { CgPoint?: LandXmlCgPoint | LandXmlCgPoint[] }
      PlanFeatures?: { PlanFeature?: LandXmlPlanFeature | LandXmlPlanFeature[] }
    }
  }
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, parseAttributeValue: false })
  const xml = parser.parse(files.landXml) as LandXmlDocument
  const root = xml?.LandXML
  check('landxml.root', !!root && root['@_version'] === '1.2', `version ${root?.['@_version'] ?? 'missing'}`)
  const units = root?.Units?.Metric
  check(
    'landxml.metric-units',
    units?.['@_linearUnit'] === 'meter' && units?.['@_areaUnit'] === 'squareMeter',
    `linear ${units?.['@_linearUnit'] ?? '?'} / area ${units?.['@_areaUnit'] ?? '?'}`,
  )
  const crsNode = root?.CoordinateSystem
  check(
    'landxml.epsg',
    crsNode?.['@_epsgCode'] === '21037',
    `epsgCode ${crsNode?.['@_epsgCode'] ?? 'missing'}`,
  )
  const cgPoints = root?.CgPoints?.CgPoint
  const cgList = Array.isArray(cgPoints) ? cgPoints : [cgPoints]
  check(
    'landxml.point-count',
    Array.isArray(cgList) && cgList.length === result.plan.vertices.length,
    `${cgList.length} CgPoint entries vs ${result.plan.vertices.length} plan vertices`,
  )
  const cgCoordinates = new Set(
    (cgList ?? []).map(p => {
      const [northing, easting] = String(p?.['#text'] ?? '').trim().split(/\s+/)
      return `${parseFloat(easting).toFixed(6)},${parseFloat(northing).toFixed(6)}`
    }),
  )
  check(
    'landxml.coordinates-match-plan',
    planVertexKeys.size === cgCoordinates.size && [...planVertexKeys].every(k => cgCoordinates.has(k)),
    'LandXML CgPoint coordinates equal plan vertices (northing/easting order handled)',
  )
  const planFeatures = root?.PlanFeatures?.PlanFeature
  const planList = Array.isArray(planFeatures) ? planFeatures : [planFeatures]
  const planNames = planList.map(f => f?.['@_name'])
  check(
    'landxml.plan-features',
    planNames.length === 5 && planNames.includes('ROAD_RESERVE'),
    planNames.join(', '),
  )

  // ----------------------------------------------------------------- CSVs ---
  const scheduleRows = parseCsvRecords(files.boundaryScheduleCsv)
  const scheduleData = scheduleRows.slice(1)
  const plotLegs = scheduleData.filter(r => r[0] !== 'ROAD')
  const roadLegs = scheduleData.filter(r => r[0] === 'ROAD')
  check(
    'csv.schedule-rows',
    plotLegs.length === 16 && roadLegs.length === 7,
    `${plotLegs.length} plot legs + ${roadLegs.length} road legs`,
  )
  check(
    'csv.plot-areas',
    plotLegs.every(r => r[1] === '450.0000') && roadLegs.every(r => r[1] === '600.0000'),
    'all plot legs 450.0000 m², road legs 600.0000 m²',
  )
  // The schedule repeats the plot area on every leg of that plot; the surveyor
  // sums one area per plot. Verify within-plot consistency, leg counts, and
  // the one-area-per-plot sum.
  const distinctPlots = [...new Set(plotLegs.map(r => r[0]))].sort()
  const perPlotAreas = distinctPlots.map(plot => {
    const legs = plotLegs.filter(r => r[0] === plot)
    const areaValues = [...new Set(legs.map(r => r[1]))]
    return { plot, legCount: legs.length, areaValues }
  })
  const oneAreaPerPlotSum = perPlotAreas.reduce((s, p) => s + parseFloat(p.areaValues[0] ?? '0'), 0)
  check(
    'csv.per-plot-reconciliation',
    distinctPlots.length === 4 &&
      perPlotAreas.every(p => p.legCount === 4 && p.areaValues.length === 1 && p.areaValues[0] === '450.0000') &&
      Math.abs(oneAreaPerPlotSum - 1800) < 0.001,
    `4 plots x 4 legs; one area per plot sums to ${oneAreaPerPlotSum.toFixed(4)} m²`,
  )
  const registerRows = parseCsvRecords(files.lotRegisterCsv).slice(1)
  check(
    'csv.lot-register',
    registerRows.length === 4 &&
      registerRows.map(r => r[1]).join('|') === 'RT-01|RT-02|RT-03|RT-04' &&
      registerRows.every(r => r[2].startsWith('Roundtrip Owner')),
    registerRows.map(r => `${r[1]}:${r[2]}`).join(', '),
  )

  // The Phase 4 package includes a plan set, projected GIS features and the annotation register.
  // Reparse them independently rather than accepting manifest entries we have not measured.
  const planSet = await pdfjs.getDocument({
    data: new Uint8Array(files.planSetPdf),
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise
  check('plan-set.opens', planSet.numPages >= 6, `${planSet.numPages} page(s)`)
  const geo = JSON.parse(files.geojson) as {
    type: string
    crs: { properties: { name: string } }
    features: Array<{
      properties: { featureType: string; parcelNumber?: string; ownerText?: string }
      geometry: { type: string; coordinates: Array<Array<[number, number]>> }
    }>
  }
  const geoLots = geo.features.filter(f => f.properties.featureType === 'lot')
  const geoParents = geo.features.filter(f => f.properties.featureType === 'parent_boundary')
  const geoRoads = geo.features.filter(f => f.properties.featureType === 'road_reserve')
  check('geojson.crs-and-rings',
    geo.type === 'FeatureCollection' && geo.crs.properties.name === 'EPSG:21037' &&
      geo.features.length === 6 && geo.features.every(f => {
        const ring = f.geometry.coordinates[0]
        return f.geometry.type === 'Polygon' && ring.length >= 4 &&
          ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] &&
          ring.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
      }), 'six closed projected polygons with declared CRS')
  check('geojson.reconciled-areas',
    geoLots.length === 4 && geoParents.length === 1 && geoRoads.length === 1 &&
      geoLots.every(f => Math.abs(ringArea(f.geometry.coordinates[0]) - 450) < 0.01) &&
      Math.abs(ringArea(geoParents[0].geometry.coordinates[0]) - 2400) < 0.01 &&
      Math.abs(ringArea(geoRoads[0].geometry.coordinates[0]) - 600) < 0.01 &&
      geoLots.map(f => f.properties.parcelNumber).sort().join('|') === 'RT-01|RT-02|RT-03|RT-04' &&
      geoLots.every(f => f.properties.ownerText?.startsWith('Roundtrip Owner')),
    'parent, lots, reserve areas and lot-register identifiers reconcile')
  const annotationRows = parseCsvRecords(files.annotationsCsv).slice(1)
  check('csv.annotation-register',
    annotationRows.length === files.deliverableAnnotations.all.length &&
      new Set(annotationRows.map(r => r[1])).size === annotationRows.length &&
      annotationRows.every(r => r[6].length > 0 && r[7].length > 0 && r[8].length > 0 &&
        Number.isFinite(Number(r[7])) && Number.isFinite(Number(r[8]))),
    `${annotationRows.length} uniquely identified, anchored annotations`)
  // --------------------------------------------------------------- QA/JSON ---
  const qa = JSON.parse(files.qaQcReportJson) as { document: string; draftReadyForReview: boolean; totals: { netAreaM2: number; reserveAreaM2: number; grossAreaM2: number } }
  check(
    'json.qa-report',
    qa.document === 'metardu.cadastral-subdivision.qa-qc' &&
      qa.draftReadyForReview === true &&
      Math.abs(qa.totals.netAreaM2 - 1800) < 1e-6 &&
      Math.abs(qa.totals.reserveAreaM2 - 600) < 1e-6 &&
      Math.abs(qa.totals.grossAreaM2 - 2400) < 1e-6,
    'QA totals reconcile with independent reparse',
  )
  const manifest = JSON.parse(files.manifestJson) as {
    files: Array<{ key: string; filename: string; byteLength?: number }>
  }
  const encoder = new TextEncoder()
  const sizes: Record<string, number | undefined> = {
    planPdf: files.planPdf.byteLength,
    planSetPdf: files.planSetPdf.byteLength,
    boundaryScheduleCsv: encoder.encode(files.boundaryScheduleCsv).byteLength,
    lotRegisterCsv: encoder.encode(files.lotRegisterCsv).byteLength,
    dxf: encoder.encode(files.dxf).byteLength,
    landXml: encoder.encode(files.landXml).byteLength,
    geojson: encoder.encode(files.geojson).byteLength,
    annotationsCsv: encoder.encode(files.annotationsCsv).byteLength,
    qaQcReportJson: encoder.encode(files.qaQcReportJson).byteLength,
    manifestJson: undefined,
  }
  const manifestKeys = manifest.files.map(entry => entry.key)
  const manifestOk = manifestKeys.length === Object.keys(sizes).length &&
    new Set(manifestKeys).size === manifestKeys.length && manifest.files.every(entry => {
      if (!Object.prototype.hasOwnProperty.call(sizes, entry.key)) return false
      const expected = sizes[entry.key]
      return expected === undefined ? entry.byteLength === undefined : entry.byteLength === expected
    })
  check(
    'json.manifest-byte-lengths',
    manifestOk,
    'manifest byteLength entries match actual file sizes (manifest itself excluded)',
  )

  console.log('')
  if (failures.length > 0) {
    console.error(`ROUND-TRIP VERIFICATION FAILED: ${failures.length} check(s) failed.`)
    process.exit(1)
  }
  console.log('ROUND-TRIP VERIFICATION PASSED: all independent parser checks succeeded.')
}

main().catch(error => {
  console.error('ROUND-TRIP VERIFICATION ERROR:', error instanceof Error ? error.message : error)
  process.exit(1)
})

// Keep zlib referenced for potential future compressed-stream extensions; the
// PDF path uses pdfjs-dist which handles FlateDecode internally.
void zlib
