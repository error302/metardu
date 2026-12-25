/**
 * Professional cadastral deliverables (Phase 4).
 *
 * Extends the draft subdivision workflow with:
 *  - deterministic automatic annotations (lot labels, road reserve, boundary points)
 *  - reusable company templates (validated, caller-supplied, persisted by the UI)
 *  - a composed vector A3 plan set (plan sheet, parcel schedules, annotation register, QA/QC record)
 *  - a CAD-ready DXF with labels, annotations, layers and a title block
 *  - a projected GIS GeoJSON export in the declared working CRS
 *
 * Everything remains a draft for professional review. Company templates change
 * presentation only; they cannot remove the draft status, alter computed areas
 * or declare ownership/regulatory approval.
 */

import Drawing from 'dxf-writer'
import { parcelPdf } from '@/lib/export/parcelReview'
import { toCSV } from '@/lib/export/helpers'
import { assertProjectedCrs, validateCoordinateRange } from '@/lib/spatial/projectCrs'
import type { Ring } from './reconciliation/types'
import type { CadastralSubdivisionResult } from './subdivisionWorkflow'

type Plan = Parameters<typeof parcelPdf>[0]
type PdfDoc = Awaited<ReturnType<typeof parcelPdf>>
type WorkingCrs = ReturnType<typeof assertProjectedCrs>

const DRAFT_DISCLAIMER =
  'DRAFT FOR PROFESSIONAL REVIEW ONLY. Not a registry filing, legal survey or field-accuracy certificate.'

const PDF_PAGE_WIDTH = 420
const PDF_PAGE_HEIGHT = 297
const PDF_MARGIN = 18

export interface CompanyTemplate {
  id: string
  name: string
  companyName: string
  companyAddress: string
  companyContact: string
  surveyorName: string
  registrationNo: string
  accentColor: string
  footerNote: string
  includeSchedules: boolean
  includeAnnotations: boolean
  includeAuditTrail: boolean
}

export type CompanyTemplateInput = Partial<CompanyTemplate>

export const DEFAULT_COMPANY_TEMPLATE: Readonly<CompanyTemplate> = Object.freeze({
  id: 'metardu-company-draft',
  name: 'METARDU draft template',
  companyName: 'METARDU',
  companyAddress: '',
  companyContact: '',
  surveyorName: '',
  registrationNo: '',
  accentColor: '#12624e',
  footerNote: 'Draft for professional review only; not a registry filing or legal survey.',
  includeSchedules: true,
  includeAnnotations: true,
  includeAuditTrail: true,
})

function requiredText(value: string | undefined, label: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} is required.`)
  }
  const text = value.trim()
  if (text.length > maxLength) {
    throw new Error(`${label} must be ${maxLength} characters or fewer.`)
  }
  return text
}

function optionalText(value: string | undefined, label: string, maxLength: number): string {
  if (value === undefined) return ''
  if (typeof value !== 'string') throw new Error(`${label} must be text.`)
  const text = value.trim()
  if (text.length > maxLength) {
    throw new Error(`${label} must be ${maxLength} characters or fewer.`)
  }
  return text
}

/** Validate and fill a company template. Presentation only; never changes geometry or status gates. */
export function normalizeCompanyTemplate(
  input?: CompanyTemplateInput | null,
): CompanyTemplate {
  const source = input ?? {}
  const companyName =
    source.companyName === undefined
      ? DEFAULT_COMPANY_TEMPLATE.companyName
      : requiredText(source.companyName, 'Company name', 80)
  const accentColor =
    source.accentColor === undefined
      ? DEFAULT_COMPANY_TEMPLATE.accentColor
      : source.accentColor.trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(accentColor)) {
    throw new Error('Accent colour must be a six-digit hex colour such as #12624e.')
  }
  return {
    id: optionalText(source.id, 'Template id', 64) || DEFAULT_COMPANY_TEMPLATE.id,
    name:
      optionalText(source.name, 'Template name', 80) ||
      (source.companyName !== undefined ? companyName : DEFAULT_COMPANY_TEMPLATE.name),
    companyName,
    companyAddress: optionalText(source.companyAddress, 'Company address', 160),
    companyContact: optionalText(source.companyContact, 'Company contact', 120),
    surveyorName: optionalText(source.surveyorName, 'Surveyor name', 100),
    registrationNo: optionalText(source.registrationNo, 'Registration number', 60),
    accentColor,
    footerNote:
      source.footerNote === undefined
        ? DEFAULT_COMPANY_TEMPLATE.footerNote
        : optionalText(source.footerNote, 'Footer note', 240),
    includeSchedules: source.includeSchedules !== false,
    includeAnnotations: source.includeAnnotations !== false,
    includeAuditTrail: source.includeAuditTrail !== false,
  }
}

export type DeliverableAnnotationCategory =
  | 'lot-label'
  | 'road-reserve'
  | 'boundary-point'
  | 'project-note'
  | 'boundary-note'
  | 'plot-note'
  | 'vertex-note'

export interface DeliverableAnnotation {
  id: string
  kind: 'automatic' | 'manual'
  category: DeliverableAnnotationCategory
  target: 'project' | 'boundary' | 'plot' | 'vertex'
  targetId?: string | number
  /** Full text retained in the annotation register and composed plan set. */
  text: string
  /** Compact text used on the drawing where space is limited. */
  drawText: string
  author: string
  easting: number
  northing: number
}

export interface DeliverableAnnotations {
  automatic: DeliverableAnnotation[]
  manual: DeliverableAnnotation[]
  all: DeliverableAnnotation[]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function ringCentroid(ring: Ring): { easting: number; northing: number } {
  const points =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring
  if (points.length === 0) return { easting: 0, northing: 0 }
  let twiceArea = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[(i + 1) % points.length]
    const cross = x0 * y1 - x1 * y0
    twiceArea += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(twiceArea) < 1e-12) {
    const average = points.reduce(
      (sum, [e, n]) => ({ easting: sum.easting + e, northing: sum.northing + n }),
      { easting: 0, northing: 0 },
    )
    return {
      easting: average.easting / points.length,
      northing: average.northing / points.length,
    }
  }
  return {
    easting: cx / (3 * twiceArea),
    northing: cy / (3 * twiceArea),
  }
}

function boundaryAnchor(plan: Plan): { easting: number; northing: number; span: number; minE: number; maxN: number } {
  const points = plan.vertices.slice(0, plan.originalCount)
  const eastings = points.map(point => point.easting)
  const northings = points.map(point => point.northing)
  const minE = Math.min(...eastings)
  const maxE = Math.max(...eastings)
  const minN = Math.min(...northings)
  const maxN = Math.max(...northings)
  return {
    easting: (minE + maxE) / 2,
    northing: (minN + maxN) / 2,
    span: Math.max(maxE - minE, maxN - minN, 1),
    minE,
    maxN,
  }
}

/**
 * Build deterministic automatic labels plus resolved manual notes with drawing anchors.
 * Automatic annotations are presentation metadata; they do not change recorded geometry.
 */
export function buildDeliverableAnnotations(
  result: CadastralSubdivisionResult,
): DeliverableAnnotations {
  const automatic: DeliverableAnnotation[] = []

  result.lots.forEach((lot, index) => {
    const anchor = ringCentroid(lot.ring)
    const label = `PLOT ${pad2(index + 1)} · ${lot.parcelNumber} · ${lot.areaM2.toFixed(2)} m²`
    automatic.push({
      id: `auto-lot-${pad2(index + 1)}`,
      kind: 'automatic',
      category: 'lot-label',
      target: 'plot',
      targetId: lot.parcelNumber,
      text: label,
      drawText: label,
      author: 'Automatic annotation',
      easting: anchor.easting,
      northing: anchor.northing,
    })
  })

  if (result.reserve) {
    const anchor = ringCentroid(result.reserve.ring)
    const label = `ROAD RESERVE ${result.reserve.widthM} m · ${result.reserve.areaM2.toFixed(2)} m²`
    automatic.push({
      id: 'auto-road-reserve',
      kind: 'automatic',
      category: 'road-reserve',
      target: 'boundary',
      targetId: result.reserve.accessRegionId,
      text: label,
      drawText: label,
      author: 'Automatic annotation',
      easting: anchor.easting,
      northing: anchor.northing,
    })
  }

  result.plan.vertices.slice(0, result.plan.originalCount).forEach((vertex, index) => {
    const name = result.plan.names[index]
    automatic.push({
      id: `auto-boundary-${name}`,
      kind: 'automatic',
      category: 'boundary-point',
      target: 'vertex',
      targetId: name,
      text: `${name} · ${vertex.easting.toFixed(3)} E / ${vertex.northing.toFixed(3)} N`,
      drawText: name,
      author: 'Automatic annotation',
      easting: vertex.easting,
      northing: vertex.northing,
    })
  })

  const boundary = boundaryAnchor(result.plan)
  const lotsByParcelNumber = new Map(result.lots.map(lot => [lot.parcelNumber, lot]))
  const manual: DeliverableAnnotation[] = result.annotations.map((annotation, index) => {
    let target: DeliverableAnnotation['target'] = annotation.target
    const targetId = annotation.targetId
    let easting = boundary.easting
    let northing = boundary.northing
    let category: DeliverableAnnotationCategory = 'boundary-note'

    if (annotation.target === 'project') {
      category = 'project-note'
      northing = boundary.maxN + boundary.span * 0.05
    } else if (annotation.target === 'boundary') {
      category = 'boundary-note'
    } else if (annotation.target === 'plot') {
      category = 'plot-note'
      const lot = lotsByParcelNumber.get(String(annotation.targetId ?? ''))
      if (lot) {
        const anchor = ringCentroid(lot.ring)
        easting = anchor.easting
        northing = anchor.northing - boundary.span * 0.035
      }
    } else if (annotation.target === 'vertex') {
      category = 'vertex-note'
      const vertexIndex = result.plan.names.indexOf(String(annotation.targetId ?? ''))
      if (vertexIndex >= 0) {
        const vertex = result.plan.vertices[vertexIndex]
        easting = vertex.easting + boundary.span * 0.01
        northing = vertex.northing + boundary.span * 0.015
      }
    } else {
      target = 'project'
      category = 'project-note'
    }

    const text = annotation.text.trim()
    return {
      id: annotation.id || `manual-${pad2(index + 1)}`,
      kind: 'manual',
      category,
      target,
      ...(targetId !== undefined ? { targetId } : {}),
      text,
      drawText: text,
      author: annotation.author,
      easting,
      northing,
    }
  })

  return { automatic, manual, all: [...automatic, ...manual] }
}

/** CSV register of automatic and manual annotations with their drawing anchors. */
export function buildAnnotationRegisterCsv(annotations: DeliverableAnnotations): string {
  const headers = [
    'Type',
    'Annotation ID',
    'Category',
    'Target',
    'Target ID',
    'Author',
    'Text',
    'Easting (m)',
    'Northing (m)',
  ]
  const rows = annotations.all.map(annotation => [
    annotation.kind === 'automatic' ? 'Automatic' : 'Manual',
    annotation.id,
    annotation.category,
    annotation.target,
    annotation.targetId !== undefined ? String(annotation.targetId) : '',
    annotation.author,
    annotation.text,
    annotation.easting.toFixed(3),
    annotation.northing.toFixed(3),
  ])
  return toCSV(headers, rows)
}

function validateRing(ring: Ring, label: string, crs: WorkingCrs): Ring {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new Error(`${label} has fewer than four ring positions.`)
  }
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) {
    throw new Error(`${label} is not a closed ring.`)
  }
  const copy: Ring = ring.map(([easting, northing], index) => {
    if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
      throw new Error(`${label} position ${index + 1} has a non-finite coordinate.`)
    }
    const range = validateCoordinateRange(easting, northing, crs.code)
    if (!range.valid) {
      throw new Error(`${label} position ${index + 1} is outside ${crs.code}: ${range.errors.join('; ')}`)
    }
    return [easting, northing]
  })
  return copy
}

interface DeliverableGeometry {
  crs: WorkingCrs
  parentRing: Ring
  lots: Array<{ parcelNumber: string; ring: Ring }>
  reserveRing: Ring | null
}

function validateDeliverableGeometry(result: CadastralSubdivisionResult): DeliverableGeometry {
  const crs = assertProjectedCrs(result.project.declaredCrs)
  if (crs.units !== 'metres' || !crs.projected) {
    throw new Error('Professional deliverables require a projected CRS in metres.')
  }
  const parentPoints = result.plan.vertices.slice(0, result.plan.originalCount)
  if (parentPoints.length < 3) {
    throw new Error('Parent boundary needs at least three vertices.')
  }
  const parentRing: Ring = parentPoints.map(point => [point.easting, point.northing])
  parentRing.push([parentRing[0][0], parentRing[0][1]])
  const validatedParent = validateRing(parentRing, 'Parent boundary', crs)
  const lots = result.lots.map((lot, index) => ({
    parcelNumber: lot.parcelNumber,
    ring: validateRing(lot.ring, `Lot ${index + 1} boundary`, crs),
  }))
  const reserveRing = result.reserve
    ? validateRing(result.reserve.ring, 'Road reserve boundary', crs)
    : null
  return { crs, parentRing: validatedParent, lots, reserveRing }
}

/** Projected GeoJSON for GIS handoff. Coordinates remain in the declared working CRS. */
export function exportProfessionalGeoJson(
  result: CadastralSubdivisionResult,
  templateInput?: CompanyTemplateInput | null,
): string {
  const template = normalizeCompanyTemplate(templateInput)
  const geometry = validateDeliverableGeometry(result)
  const annotations = buildDeliverableAnnotations(result)

  const features: Array<Record<string, unknown>> = [
    {
      type: 'Feature',
      id: 'parent-boundary',
      properties: {
        featureType: 'parent_boundary',
        name: result.project.name,
        jobNumber: result.project.jobNumber,
        revision: result.project.revision,
        crs: geometry.crs.code,
        status: result.template.statusLabel,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [geometry.parentRing],
      },
    },
    ...result.lots.map((lot, index) => ({
      type: 'Feature',
      id: lot.sourceId,
      properties: {
        featureType: 'lot',
        plotIndex: index + 1,
        parcelNumber: lot.parcelNumber,
        parcelId: lot.parcelId,
        sourceId: lot.sourceId,
        ownerText: lot.ownerText,
        blockId: lot.blockId,
        areaM2: lot.areaM2,
        hectares: lot.hectares,
        connectedToAccess: lot.connectedToAccess,
        directAccessRegionIds: lot.directAccessRegionIds,
        adjacentSourceIds: lot.adjacentSourceIds,
        crs: geometry.crs.code,
        jobNumber: result.project.jobNumber,
        revision: result.project.revision,
        status: result.template.statusLabel,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [geometry.lots[index].ring],
      },
    })),
  ]

  if (result.reserve && geometry.reserveRing) {
    features.push({
      type: 'Feature',
      id: result.reserve.accessRegionId,
      properties: {
        featureType: 'road_reserve',
        accessRegionId: result.reserve.accessRegionId,
        widthM: result.reserve.widthM,
        areaM2: result.reserve.areaM2,
        crs: geometry.crs.code,
        jobNumber: result.project.jobNumber,
        revision: result.project.revision,
        status: result.template.statusLabel,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [geometry.reserveRing],
      },
    })
  }

  const collection = {
    type: 'FeatureCollection',
    name: `${result.project.jobNumber} rev ${result.project.revision} - projected draft parcels`,
    // Legacy CRS member for GIS clients that still read it; coordinates are not WGS 84.
    crs: { type: 'name', properties: { name: geometry.crs.code } },
    metardu: {
      document: 'metardu.cadastral-subdivision.geojson',
      version: '1.0.0',
      status: result.template.statusLabel,
      draftReadyForReview: result.qa.draftReadyForReview,
      companyTemplate: {
        id: template.id,
        name: template.name,
        companyName: template.companyName,
      },
      annotations: annotations.all.map(annotation => ({
        id: annotation.id,
        kind: annotation.kind,
        category: annotation.category,
        target: annotation.target,
        targetId: annotation.targetId,
        author: annotation.author,
        text: annotation.text,
        easting: annotation.easting,
        northing: annotation.northing,
      })),
      coordinateNote:
        'Coordinates are [easting, northing] in the declared projected CRS; no WGS 84 transform was applied.',
      draftNotice: DRAFT_DISCLAIMER,
    },
    features,
  }
  return JSON.stringify(collection, null, 2)
}

function printableText(value: string, label: string): string {
  const normalized = value
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
  if (/[^\x20-\x7e\xa0-\xff]/.test(normalized)) {
    throw new Error(
      `${label} contains a character the draft PDF/DXF fonts cannot print. Use a Latin transcription for this draft.`,
    )
  }
  return normalized
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ]
}

function contrastText(hex: string): string {
  const [r, g, b] = hexToRgb(hex)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.6 ? '#173e34' : '#ffffff'
}

function pdfText(value: string, label: string): string {
  return printableText(value, label)
}

function drawPageChrome(
  doc: PdfDoc,
  template: CompanyTemplate,
  title: string,
  subtitle: string,
  pageLabel: string,
): void {
  const ink = '#173e34'
  const muted = '#46645c'
  doc.setDrawColor(ink).setLineWidth(0.45)
  doc.rect(PDF_MARGIN, PDF_MARGIN, PDF_PAGE_WIDTH - 2 * PDF_MARGIN, PDF_PAGE_HEIGHT - 2 * PDF_MARGIN)
  doc.setFillColor(template.accentColor)
  doc.rect(PDF_MARGIN, PDF_MARGIN, 3.5, 12, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(ink)
  doc.text(pdfText(template.companyName, 'Company name'), PDF_MARGIN + 8, PDF_MARGIN + 6)
  const identity = [template.companyAddress, template.companyContact, template.surveyorName, template.registrationNo]
    .filter(part => part.trim().length > 0)
    .join('  /  ')
  if (identity) {
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(muted)
    const lines = doc.splitTextToSize(pdfText(identity, 'Company details'), 240) as string[]
    if (lines.length > 2) throw new Error('Shorten the company template details to fit the page header.')
    lines.forEach((line, index) => doc.text(line, PDF_MARGIN + 8, PDF_MARGIN + 11 + index * 3.5))
  }
  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(ink)
  doc.text(pdfText(title, 'Page title'), PDF_MARGIN, PDF_MARGIN + 24)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(muted)
  doc.text(pdfText(subtitle, 'Page subtitle'), PDF_MARGIN, PDF_MARGIN + 30)
  doc.setDrawColor(ink).setLineWidth(0.35)
  doc.line(PDF_MARGIN, PDF_MARGIN + 34, PDF_PAGE_WIDTH - PDF_MARGIN, PDF_MARGIN + 34)
  doc.line(PDF_MARGIN, PDF_PAGE_HEIGHT - PDF_MARGIN - 12, PDF_PAGE_WIDTH - PDF_MARGIN, PDF_PAGE_HEIGHT - PDF_MARGIN - 12)
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(muted)
  const footer = [template.footerNote, DRAFT_DISCLAIMER].filter(part => part.trim().length > 0).join('  ')
  doc.text(pdfText(footer, 'Footer note'), PDF_MARGIN, PDF_PAGE_HEIGHT - PDF_MARGIN - 6, {
    maxWidth: PDF_PAGE_WIDTH - 2 * PDF_MARGIN - 60,
  })
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(ink)
  doc.text(pdfText(pageLabel, 'Page label'), PDF_PAGE_WIDTH - PDF_MARGIN, PDF_PAGE_HEIGHT - PDF_MARGIN - 6, {
    align: 'right',
  })
}

function drawTableHeader(
  doc: PdfDoc,
  headers: string[],
  widths: number[],
  x: number,
  y: number,
  accent: string,
): number {
  const accentInk = contrastText(accent)
  const cellLines = headers.map((header, index) =>
    doc.splitTextToSize(pdfText(header, 'Table heading'), widths[index] - 4) as string[],
  )
  const height = Math.max(1, ...cellLines.map(lines => lines.length)) * 4 + 3
  doc.setFillColor(accent)
  doc.rect(x, y - 3, widths.reduce((sum, width) => sum + width, 0), height, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(accentInk)
  let cursor = x
  cellLines.forEach((lines, index) => {
    lines.forEach((line, lineIndex) => {
      doc.text(line, cursor + 2, y + 1 + lineIndex * 4)
    })
    cursor += widths[index]
  })
  doc.setDrawColor('#46645c').setLineWidth(0.2)
  doc.rect(x, y - 3, widths.reduce((sum, width) => sum + width, 0), height)
  return height
}

function drawTablePages(
  doc: PdfDoc,
  template: CompanyTemplate,
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  weights?: number[],
): void {
  if (headers.length === 0) throw new Error('A schedule table needs at least one column.')
  if (rows.some(row => row.length !== headers.length)) {
    throw new Error('Schedule headings and row widths differ.')
  }
  const ink = '#173e34'
  const muted = '#46645c'
  const tableX = PDF_MARGIN + 4
  const tableWidth = PDF_PAGE_WIDTH - 2 * tableX
  const totalWeight = (weights ?? headers.map(() => 1)).reduce((sum, weight) => sum + weight, 0)
  const columnWeights = weights ?? headers.map(() => 1)
  const widths = columnWeights.map(weight => (tableWidth * weight) / totalWeight)
  const bottom = PDF_PAGE_HEIGHT - PDF_MARGIN - 18
  let pageNumber = doc.getNumberOfPages() + 1
  let y = 0

  const startPage = () => {
    doc.addPage('a3', 'landscape')
    drawPageChrome(doc, template, title, subtitle, `Plan set page ${pageNumber}`)
    pageNumber += 1
    y = PDF_MARGIN + 42
    y += drawTableHeader(doc, headers, widths, tableX, y, template.accentColor)
    y += 2
  }

  startPage()
  if (rows.length === 0) {
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(muted)
    doc.text('No rows recorded for this section.', tableX, y + 4)
    return
  }

  rows.forEach((row, rowIndex) => {
    const cellLines = row.map((cell, columnIndex) =>
      doc.splitTextToSize(pdfText(cell, 'Schedule value'), widths[columnIndex] - 4) as string[],
    )
    const rowHeight = Math.max(1, ...cellLines.map(lines => lines.length)) * 4 + 3
    if (rowHeight > bottom - (PDF_MARGIN + 46)) {
      throw new Error('A schedule row is too long to print. Shorten the source text and export again.')
    }
    if (y + rowHeight > bottom) startPage()
    if (rowIndex % 2 === 0) {
      doc.setFillColor('#edf4f0')
      doc.rect(tableX, y - 3, tableWidth, rowHeight, 'F')
    }
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(ink)
    let cursor = tableX
    cellLines.forEach((lines, columnIndex) => {
      lines.forEach((line, lineIndex) => {
        doc.text(line, cursor + 2, y + 1 + lineIndex * 4)
      })
      cursor += widths[columnIndex]
    })
    doc.setDrawColor('#9db5aa').setLineWidth(0.15)
    doc.rect(tableX, y - 3, tableWidth, rowHeight)
    y += rowHeight
  })
}

function drawCoverPage(
  doc: PdfDoc,
  result: CadastralSubdivisionResult,
  template: CompanyTemplate,
  annotations: DeliverableAnnotations,
): void {
  const ink = '#173e34'
  const muted = '#46645c'
  const accent = template.accentColor
  drawPageChrome(
    doc,
    template,
    'Professional cadastral plan set',
    `${result.project.jobNumber} rev ${result.project.revision} - ${result.crs.code}`,
    'Plan set cover',
  )

  let y = PDF_MARGIN + 50
  doc.setFont('helvetica', 'bold').setFontSize(24).setTextColor(accent)
  doc.text(pdfText(result.template.title, 'Template title'), PDF_MARGIN, y)
  y += 10
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(ink)
  doc.text(pdfText(result.project.name, 'Project name'), PDF_MARGIN, y)
  y += 8

  doc.setFillColor(accent)
  doc.rect(PDF_MARGIN, y, 160, 11, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(contrastText(accent))
  doc.text(pdfText(result.template.statusLabel, 'Status label'), PDF_MARGIN + 4, y + 7)
  y += 20

  const details: Array<[string, string]> = [
    ['Project', result.project.name],
    ['Job number', result.project.jobNumber],
    ['Revision', result.project.revision],
    ['Survey date', result.project.surveyDate ?? 'Not supplied'],
    ['Prepared by', result.project.preparedBy || template.surveyorName || 'Not supplied'],
    ['Company', template.companyName],
    ['Address', template.companyAddress || 'Not supplied'],
    ['Contact', template.companyContact || 'Not supplied'],
    ['Surveyor', template.surveyorName || 'Not supplied'],
    ['Registration no.', template.registrationNo || 'Not supplied'],
    ['Declared CRS', `${result.crs.code} - ${result.crs.name}`],
    ['Units', `${result.crs.units} (projected grid metres; no Web Mercator area)`],
    ['Draft ready for review', result.qa.draftReadyForReview ? 'Yes - draft checks passed' : 'No - resolve open checks'],
  ]

  const leftX = PDF_MARGIN
  const rightX = PDF_MARGIN + 165
  details.forEach(([label, value], index) => {
    const column = index < 7 ? 0 : 1
    const row = column === 0 ? index : index - 7
    const x = column === 0 ? leftX : rightX
    const lineY = y + row * 11
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(muted)
    doc.text(pdfText(label.toUpperCase(), 'Cover label'), x, lineY)
    doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(ink)
    const lines = doc.splitTextToSize(pdfText(value, 'Cover value'), 145) as string[]
    if (lines.length > 1) {
      throw new Error('Shorten a cover detail value so it fits on one line.')
    }
    doc.text(lines[0], x, lineY + 4.5)
  })

  const contentsX = PDF_MARGIN + 320
  let contentsY = y - 2
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(ink)
  doc.text('PLAN SET CONTENTS', contentsX, contentsY)
  contentsY += 6
  const contents = [
    'Plan sheet (A3 vector) and coordinate register',
    template.includeSchedules ? `Parcel schedule (${result.lots.length} lots)` : null,
    template.includeSchedules ? `Boundary schedule (${result.boundarySchedule.rows.length} legs)` : null,
    template.includeAnnotations
      ? `Annotation register (${annotations.automatic.length} automatic, ${annotations.manual.length} manual)`
      : null,
    template.includeAuditTrail
      ? `QA/QC checks (${result.qa.checks.length}) and review record`
      : null,
    'DXF, GeoJSON, LandXML and CSV exchange files listed in the manifest',
  ].filter((entry): entry is string => entry !== null)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(muted)
  contents.forEach(entry => {
    const lines = doc.splitTextToSize(pdfText(entry, 'Contents entry'), 82) as string[]
    lines.forEach(line => {
      doc.text(line, contentsX, contentsY)
      contentsY += 4
    })
    contentsY += 1.5
  })

  const noteY = 198
  doc.setDrawColor(ink).setLineWidth(0.3)
  doc.line(PDF_MARGIN, noteY, PDF_PAGE_WIDTH - PDF_MARGIN, noteY)
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(ink)
  doc.text('REVIEW AND ISSUE NOTES', PDF_MARGIN, noteY + 7)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(muted)
  const notes = [
    DRAFT_DISCLAIMER,
    ...result.template.notes,
    template.footerNote,
  ].filter(note => note.trim().length > 0)
  let noteLineY = noteY + 12
  notes.forEach(note => {
    const lines = doc.splitTextToSize(pdfText(note, 'Review note'), PDF_PAGE_WIDTH - 2 * PDF_MARGIN) as string[]
    lines.forEach(line => {
      if (noteLineY > PDF_PAGE_HEIGHT - PDF_MARGIN - 16) {
        throw new Error('Shorten template notes so they fit in the plan set cover notes.')
      }
      doc.text(line, PDF_MARGIN, noteLineY)
      noteLineY += 4
    })
  })
}

/**
 * Compose the vector A3 plan set: plan sheet(s), cover, parcel schedules,
 * annotation register, QA/QC checks and append-only reviewer decisions.
 */
export async function composePlanSetPdf(
  result: CadastralSubdivisionResult,
  templateInput: CompanyTemplateInput | null | undefined,
  annotations: DeliverableAnnotations,
): Promise<Uint8Array> {
  const template = normalizeCompanyTemplate(templateInput)
  validateDeliverableGeometry(result)
  const job = `${result.template.sheetJobPrefix} ${result.project.jobNumber}`
  const doc = await parcelPdf(result.plan, job, result.crs.code, result.project.revision)

  // Cover sheet is drawn on a new page and moved in front of the plan sheets.
  doc.addPage('a3', 'landscape')
  drawCoverPage(doc, result, template, annotations)
  doc.movePage(doc.getNumberOfPages(), 1)

  if (template.includeSchedules) {
    drawTablePages(
      doc,
      template,
      'Parcel schedule (lot register)',
      `${result.project.jobNumber} rev ${result.project.revision} - caller-supplied owner text is not verified title`,
      result.lotRegisterSchedule.headers,
      result.lotRegisterSchedule.rows,
      [0.7, 1.4, 1.7, 0.9, 1.2, 1.2, 1.6],
    )
    drawTablePages(
      doc,
      template,
      'Boundary schedule',
      `${job} - grid bearings clockwise from grid north; lengths and coordinates in metres`,
      result.boundarySchedule.headers,
      result.boundarySchedule.rows,
      [0.7, 1.2, 0.8, 0.8, 1.4, 1.4, 1.4, 1.1],
    )
  }

  if (template.includeAnnotations) {
    drawTablePages(
      doc,
      template,
      'Annotation register',
      `${annotations.automatic.length} automatic annotation(s) and ${annotations.manual.length} manual annotation(s)`,
      ['Type', 'Category', 'Target', 'Target ID', 'Author', 'Annotation text', 'Easting (m)', 'Northing (m)'],
      annotations.all.map(annotation => [
        annotation.kind === 'automatic' ? 'Automatic' : 'Manual',
        annotation.category,
        annotation.target,
        annotation.targetId !== undefined ? String(annotation.targetId) : '',
        annotation.author,
        annotation.text,
        annotation.easting.toFixed(3),
        annotation.northing.toFixed(3),
      ]),
      [0.8, 1.1, 0.8, 1.0, 1.2, 3.2, 1.1, 1.1],
    )
  }

  if (template.includeAuditTrail) {
    drawTablePages(
      doc,
      template,
      'QA/QC checks',
      `${result.qa.document} v${result.qa.version} - draft ready for review: ${result.qa.draftReadyForReview ? 'yes' : 'no'}`,
      ['Check', 'Status', 'Detail'],
      result.qa.checks.map(check => [check.label, check.status.replace('_', ' '), check.detail]),
      [2.6, 0.9, 5.5],
    )
    drawTablePages(
      doc,
      template,
      'Reconciliation issue register',
      `${result.qa.issues.length} issue(s) - open blocking issues block draft deliverables until source correction and a fresh scan`,
      ['Issue ID', 'Rule', 'Severity', 'Status', 'Message', 'Next action'],
      result.qa.issues.map(issue => [
        issue.issueId,
        issue.ruleCode,
        issue.severity,
        issue.status,
        issue.message,
        issue.nextAction,
      ]),
      [1.3, 1.8, 0.9, 0.9, 2.8, 2.8],
    )
    if (result.reconciliation.notEvaluated.length > 0) {
      drawTablePages(
        doc,
        template,
        'Not-evaluated inputs',
        'Inputs a rule could not judge are reported separately and never counted as passed',
        ['Rule', 'Source IDs', 'Reason'],
        result.reconciliation.notEvaluated.map(entry => [
          entry.ruleCode,
          entry.sourceIds.join(', '),
          entry.reason,
        ]),
        [2.2, 2.0, 4.8],
      )
    }
    drawTablePages(
      doc,
      template,
      'Append-only reviewer decisions',
      `${result.issueReview.acceptedDecisions.length} accepted, ${result.issueReview.rejectedDecisions.length} rejected`,
      ['Issue ID', 'Action', 'Reviewer', 'Reason', 'Decided at'],
      result.issueReview.acceptedDecisions.map(decision => [
        decision.issueId,
        decision.action,
        decision.reviewer,
        decision.reason ?? '',
        decision.decidedAt,
      ]),
      [1.5, 0.8, 1.4, 3.4, 1.8],
    )
    if (result.issueReview.rejectedDecisions.length > 0) {
      drawTablePages(
        doc,
        template,
        'Rejected reviewer decisions',
        'Rejected decisions are retained for the audit record and were not applied',
        ['Issue ID', 'Action', 'Reviewer', 'Decided at', 'Rejection reason'],
        result.issueReview.rejectedDecisions.map(rejected => [
          rejected.decision.issueId,
          rejected.decision.action,
          rejected.decision.reviewer,
          rejected.decision.decidedAt,
          rejected.rejectionReason,
        ]),
        [1.5, 0.8, 1.4, 1.8, 3.6],
      )
    }
  }

  return new Uint8Array(doc.output('arraybuffer'))
}

/**
 * DXF exchange with explicit layers, LOT/annotation text and a draft title block.
 * Coordinates remain in the declared projected CRS in metres.
 */
export function exportProfessionalDxf(
  result: CadastralSubdivisionResult,
  templateInput?: CompanyTemplateInput | null,
): string {
  const template = normalizeCompanyTemplate(templateInput)
  const geometry = validateDeliverableGeometry(result)
  const annotations = buildDeliverableAnnotations(result)
  const drawing = new Drawing()
  drawing.setUnits('Meters')
  const layer = `DRAFT_${geometry.crs.code.replace(':', '_')}`
  drawing.addLayer(layer, 7, 'CONTINUOUS')
  drawing.addLayer('PARENT_BOUNDARY', 8, 'CONTINUOUS')
  drawing.addLayer('PROPOSED_ROAD', 30, 'CONTINUOUS')
  drawing.addLayer('INPUT_POINTS', 3, 'CONTINUOUS')
  drawing.addLayer('PROPOSED_POINTS', 4, 'CONTINUOUS')
  drawing.addLayer('LOT_LABELS', 2, 'CONTINUOUS')
  drawing.addLayer('ANNOTATIONS', 6, 'CONTINUOUS')
  drawing.addLayer('TITLE_BLOCK', 7, 'CONTINUOUS')

  const toPoints = (ring: Ring): Array<[number, number]> => {
    const points: Array<[number, number]> = ring.map(([easting, northing]) => [easting, northing])
    const first = points[0]
    const last = points[points.length - 1]
    if (first && last && first[0] === last[0] && first[1] === last[1]) points.pop()
    return points
  }

  drawing.setActiveLayer('PARENT_BOUNDARY').drawPolyline(toPoints(geometry.parentRing), true)
  geometry.lots.forEach(item => {
    drawing.setActiveLayer(layer).drawPolyline(toPoints(item.ring), true)
  })
  if (geometry.reserveRing) {
    drawing.setActiveLayer('PROPOSED_ROAD').drawPolyline(toPoints(geometry.reserveRing), true)
  }

  const plan = result.plan
  plan.vertices.forEach((point, index) => {
    drawing
      .setActiveLayer(index < plan.originalCount ? 'INPUT_POINTS' : 'PROPOSED_POINTS')
      .drawPoint(point.easting, point.northing)
  })

  const eastings = plan.vertices.map(point => point.easting)
  const northings = plan.vertices.map(point => point.northing)
  const minE = Math.min(...eastings)
  const maxE = Math.max(...eastings)
  const minN = Math.min(...northings)
  const maxN = Math.max(...northings)
  const span = Math.max(maxE - minE, maxN - minN, 1)
  const textHeight = Math.min(Math.max(span * 0.018, 0.4), 20)

  annotations.automatic.forEach(annotation => {
    const value = printableText(annotation.drawText, 'Automatic annotation')
    if (annotation.category === 'lot-label') {
      drawing
        .setActiveLayer('LOT_LABELS')
        .drawText(
          annotation.easting,
          annotation.northing,
          textHeight,
          0,
          value,
          'center',
          'middle',
        )
    } else if (annotation.category === 'road-reserve') {
      drawing
        .setActiveLayer('LOT_LABELS')
        .drawText(
          annotation.easting,
          annotation.northing,
          textHeight,
          plan.axis === 'northing' ? 90 : 0,
          value,
          'center',
          'middle',
        )
    } else {
      drawing
        .setActiveLayer('ANNOTATIONS')
        .drawText(
          annotation.easting + textHeight * 0.4,
          annotation.northing + textHeight * 0.4,
          textHeight,
          0,
          value,
        )
    }
  })

  let projectNoteIndex = 0
  let boundaryNoteIndex = 0
  let plotNoteIndex = 0
  let vertexNoteIndex = 0
  annotations.manual.forEach(annotation => {
    const value = printableText(annotation.drawText, 'Manual annotation')
    const x = annotation.easting
    let y = annotation.northing
    if (annotation.category === 'project-note') {
      y += projectNoteIndex * textHeight * 1.5
      projectNoteIndex += 1
    } else if (annotation.category === 'boundary-note') {
      y -= boundaryNoteIndex * textHeight * 1.5
      boundaryNoteIndex += 1
    } else if (annotation.category === 'plot-note') {
      y -= plotNoteIndex * textHeight * 1.5
      plotNoteIndex += 1
    } else {
      y += vertexNoteIndex * textHeight * 1.5
      vertexNoteIndex += 1
    }
    drawing.setActiveLayer('ANNOTATIONS').drawText(x, y, textHeight, 0, value, 'left', 'middle')
  })

  const titleLines = [
    `${template.companyName} - ${result.template.statusLabel}`,
    `${result.template.title}`,
    `Project: ${result.project.name}`,
    `Job: ${result.project.jobNumber}  |  Rev: ${result.project.revision}  |  CRS: ${geometry.crs.code}  |  Units: metres`,
    template.surveyorName || template.registrationNo
      ? `Surveyor: ${template.surveyorName || 'not supplied'}  |  Reg: ${template.registrationNo || 'not supplied'}`
      : null,
    template.companyAddress || template.companyContact
      ? `${template.companyAddress}${template.companyAddress && template.companyContact ? '  |  ' : ''}${template.companyContact}`
      : null,
    `Automatic annotations: ${annotations.automatic.length}  |  Manual annotations: ${annotations.manual.length}`,
    template.footerNote || null,
    DRAFT_DISCLAIMER,
  ].filter((line): line is string => line !== null && line.trim().length > 0)

  const titleX = minE
  const titleTop = minN - span * 0.18
  const titleLineHeight = textHeight * 1.6
  const titleBoxFrom = titleTop - titleLines.length * titleLineHeight - textHeight
  const titleBoxWidth = Math.max(span * 1.05, 80)
  drawing
    .setActiveLayer('TITLE_BLOCK')
    .drawPolyline(
      [
        [titleX, titleBoxFrom],
        [titleX + titleBoxWidth, titleBoxFrom],
        [titleX + titleBoxWidth, titleTop + textHeight],
        [titleX, titleTop + textHeight],
      ],
      true,
    )
  titleLines.forEach((line, index) => {
    drawing
      .setActiveLayer('TITLE_BLOCK')
      .drawText(
        titleX + textHeight * 0.6,
        titleTop - (index + 1) * titleLineHeight + textHeight,
        textHeight * 0.75,
        0,
        printableText(line, 'Title block text'),
      )
  })

  return drawing.toDxfString()
}
