/**
 * End-to-end cadastral subdivision review workflow.
 *
 * This module composes the existing survey primitives (project CRS checks,
 * equal-area subdivision, reconciliation detectors, reviewer decisions,
 * access-connectivity inspection, plan/schedule exports) into one auditable
 * draft job. Everything returned is a draft for professional review:
 *
 *  - It does not create legal ownership, official parcel numbers, registry
 *    acceptance or field-accuracy claims.
 *  - Coordinates are working-CRS projected metres. They are never transformed
 *    silently into another CRS or into Web Mercator.
 *  - Blocking exceptions cannot be acknowledged away; they require corrected
 *    source records and a fresh scan.
 *  - A missing or invalid input raises instead of producing a partial draft.
 */

import { importGeoJSON } from '@/lib/import/geojsonImport'
import {
  assertProjectedCrs,
  validateCoordinateRange,
  type CrsInfo,
} from '@/lib/spatial/projectCrs'
import { parseCsvRecords } from '@/lib/parcel/csvRecords'
import {
  boundarySchedule,
  legHeaders,
  parcelPdf,
  parcelReview,
} from '@/lib/export/parcelReview'
import { parcelExchange } from '@/lib/export/parcelExchange'
import { toCSV } from '@/lib/export/helpers'
import {
  buildAnnotationRegisterCsv,
  buildDeliverableAnnotations,
  composePlanSetPdf,
  exportProfessionalDxf,
  exportProfessionalGeoJson,
  normalizeCompanyTemplate,
  type CompanyTemplate,
  type CompanyTemplateInput,
  type DeliverableAnnotations,
} from './professionalDeliverables'
import {
  analyzeAccessConnectivity,
  type AccessConnectivityResult,
  type AccessRegion,
} from './reconciliation/accessConnectivity'
import { canonicalParcelNumberKey } from './reconciliation/identifierDuplicates'
import {
  applyIssueReviews,
  type IssueReviewDecision,
  type IssueReviewResult,
} from './reconciliation/issueReview'
import { runCadastralReconciliation, type CadastralScanResult } from './reconciliation/scan'
import type {
  ParcelSourceRecord,
  ReconciliationTolerance,
  Ring,
} from './reconciliation/types'
import type { DetectionIssue } from './reconciliation/types'

export type SubdivisionAxis = 'easting' | 'northing'

export interface BoundaryPoint {
  name: string
  easting: number
  northing: number
}

export interface LotRegisterEntry {
  /** Caller-supplied parcel identifier for the draft register. */
  parcelNumber: string
  /** Owner text as supplied by the source; never treated as legal title. */
  ownerText?: string | null
  blockId?: string | null
}

export interface CadastralProjectInput {
  /** Stable internal project id when the caller already has one. */
  id?: string
  name: string
  jobNumber: string
  revision: string
  /** Projected CRS code, e.g. `EPSG:21037`. */
  crs: string
  surveyDate?: string
  preparedBy?: string
}

export interface CadastralAnnotation {
  id?: string
  target: 'project' | 'boundary' | 'plot' | 'vertex'
  /** Plot parcel number for `plot`, vertex name for `vertex`. */
  targetId?: string | number
  text: string
  author: string
}

export interface ResolvedCadastralAnnotation {
  id: string
  target: 'project' | 'boundary' | 'plot' | 'vertex'
  targetId?: string | number
  text: string
  author: string
}

export type SubdivisionTemplateId = 'cadastral-review-draft' | 'subdivision-scheme-draft'

export interface SubdivisionTemplateDefinition {
  id: SubdivisionTemplateId
  title: string
  sheetJobPrefix: string
  scheduleTitle: string
  statusLabel: string
  notes: readonly string[]
}

export const SUBDIVISION_TEMPLATES: Readonly<Record<SubdivisionTemplateId, SubdivisionTemplateDefinition>> =
  Object.freeze({
    'cadastral-review-draft': Object.freeze({
      id: 'cadastral-review-draft',
      title: 'Cadastral subdivision review draft',
      sheetJobPrefix: 'Review draft',
      scheduleTitle: 'Boundary schedule',
      statusLabel: 'DRAFT FOR PROFESSIONAL REVIEW',
      notes: Object.freeze([
        'Draft geometry and schedules only; verify against authoritative survey records.',
        'Parcel numbers and owner text are caller-supplied review data, not registry records.',
      ]),
    }),
    'subdivision-scheme-draft': Object.freeze({
      id: 'subdivision-scheme-draft',
      title: 'Subdivision scheme working draft',
      sheetJobPrefix: 'Scheme draft',
      scheduleTitle: 'Scheme boundary schedule',
      statusLabel: 'WORKING DRAFT - NOT FOR FILING',
      notes: Object.freeze([
        'Working scheme draft; confirm planning, access and consent requirements separately.',
        'No state or legal approval is implied by this document.',
      ]),
    }),
  })

const DEFAULT_TEMPLATE: SubdivisionTemplateId = 'cadastral-review-draft'
const RESERVE_ACCESS_ID = 'PROPOSED_ROAD_RESERVE'

export interface CadastralSubdivisionInput {
  project: CadastralProjectInput
  boundary: BoundaryPoint[]
  subdivision: {
    plotCount: number
    axis: SubdivisionAxis
    roadReserveWidthM?: number
    minFrontageM?: number
  }
  /** One identifier/owner assignment per constructed plot, in plot order. */
  lotRegister: LotRegisterEntry[]
  /** Optional imported source representations participating in reconciliation. */
  importedParcels?: ParcelSourceRecord[]
  /** Extra declared access regions besides a constructed road reserve. */
  accessRegions?: AccessRegion[]
  annotations?: CadastralAnnotation[]
  template?: SubdivisionTemplateId
  tolerance?: Partial<ReconciliationTolerance>
  reviewDecisions?: IssueReviewDecision[]
  allowBlockingWaiver?: boolean
}

export interface CadastralLot {
  plotIndex: number
  parcelId: string
  sourceId: string
  parcelNumber: string
  ownerText: string | null
  blockId: string | null
  areaM2: number
  hectares: number
  ring: Ring
  directAccessRegionIds: string[]
  adjacentSourceIds: string[]
  connectedToAccess: boolean
}

export interface CadastralSubdivisionResult {
  project: {
    id: string
    name: string
    jobNumber: string
    revision: string
    declaredCrs: string
    surveyDate: string | null
    preparedBy: string | null
    status: 'draft-for-review'
  }
  crs: CrsInfo
  plan: ReturnType<typeof parcelReview>
  constructedRecords: ParcelSourceRecord[]
  lots: CadastralLot[]
  reserve: {
    accessRegionId: string
    widthM: number
    areaM2: number
    ring: Ring
  } | null
  boundarySchedule: {
    headers: string[]
    rows: string[][]
  }
  lotRegisterSchedule: {
    headers: string[]
    rows: string[][]
  }
  reconciliation: CadastralScanResult
  issueReview: IssueReviewResult
  access: AccessConnectivityResult
  annotations: ResolvedCadastralAnnotation[]
  annotationErrors: string[]
  template: SubdivisionTemplateDefinition
  qa: QaQcReport
}

export interface QaCheck {
  id: string
  label: string
  status: 'pass' | 'fail' | 'warning' | 'not_evaluated'
  detail: string
}

export interface QaQcReport {
  document: 'metardu.cadastral-subdivision.qa-qc'
  version: '1.0.0'
  title: string
  templateId: SubdivisionTemplateId
  statusLabel: string
  project: CadastralSubdivisionResult['project']
  crs: Pick<CrsInfo, 'code' | 'name' | 'datum' | 'units' | 'projected' | 'zone' | 'hemisphere'>
  totals: {
    plotCount: number
    targetAreaM2: number
    netAreaM2: number
    reserveAreaM2: number
    grossAreaM2: number
    maxAreaDeviationM2: number
    boundaryLegCount: number
    sourceRecordCount: number
    openBlockingIssues: number
    openAdvisoryIssues: number
    notEvaluatedRecords: number
  }
  checks: QaCheck[]
  issues: DetectionIssue[]
  access: {
    accessRegionCount: number
    withoutDirectAccessSourceIds: string[]
    strandedSourceIds: string[]
  }
  annotations: ResolvedCadastralAnnotation[]
  limitations: string[]
  draftReadyForReview: boolean
}

export interface SubdivisionDeliverables {
  filenames: {
    planPdf: string
    planSetPdf: string
    boundaryScheduleCsv: string
    lotRegisterCsv: string
    dxf: string
    landXml: string
    geojson: string
    annotationsCsv: string
    qaQcReportJson: string
    manifestJson: string
  }
  planPdf: Uint8Array
  /** Composed vector A3 plan set: plan sheet, schedules, annotation register and QA/QC record. */
  planSetPdf: Uint8Array
  boundaryScheduleCsv: string
  lotRegisterCsv: string
  dxf: string
  landXml: string
  geojson: string
  annotationsCsv: string
  qaQcReportJson: string
  manifestJson: string
  companyTemplate: CompanyTemplate
  deliverableAnnotations: DeliverableAnnotations
}

export interface ExportSubdivisionOptions {
  /** Presentation template for the plan set, DXF title block and manifest. */
  companyTemplate?: CompanyTemplateInput
}


function cleanText(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} is required.`)
  }
  return value.trim()
}

function normalizeBoundary(boundary: BoundaryPoint[]): BoundaryPoint[] {
  if (!Array.isArray(boundary) || boundary.length < 3) {
    throw new Error('At least three ordered boundary points are required.')
  }
  const points = boundary.map(point => ({ ...point }))
  const first = points[0]
  const last = points[points.length - 1]
  if (
    points.length > 3 &&
    typeof first?.easting === 'number' &&
    typeof first?.northing === 'number' &&
    first.easting === last?.easting &&
    first.northing === last?.northing
  ) {
    points.pop()
  }
  if (points.length < 3) {
    throw new Error('At least three distinct ordered boundary points are required.')
  }
  const names = new Set<string>()
  return points.map((point, index) => {
    const name = cleanText(point.name, `Boundary point ${index + 1} name`)
    if (names.has(name)) {
      throw new Error(`Boundary point name "${name}" is repeated.`)
    }
    names.add(name)
    if (!Number.isFinite(point.easting) || !Number.isFinite(point.northing)) {
      throw new Error(`Boundary point ${name} has a non-finite coordinate.`)
    }
    return { name, easting: point.easting, northing: point.northing }
  })
}

function assertPointRanges(points: BoundaryPoint[], crs: CrsInfo): void {
  for (const point of points) {
    const result = validateCoordinateRange(point.easting, point.northing, crs.code)
    if (!result.valid) {
      throw new Error(
        `Boundary point ${point.name} is outside ${crs.code}: ${result.errors.join('; ')}`,
      )
    }
  }
}

function ringFromPlanIds(plan: ReturnType<typeof parcelReview>, ids: number[]): Ring {
  const ring: Ring = ids.map(id => {
    const vertex = plan.vertices[id]
    if (!vertex) throw new Error(`Parcel vertex index ${id} is not available in the plan.`)
    return [vertex.easting, vertex.northing]
  })
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    ring.push([first[0], first[1]])
  }
  return ring
}

function normalizeImportedParcels(
  records: ParcelSourceRecord[] | undefined,
  reservedSourceIds: Set<string>,
): ParcelSourceRecord[] {
  const seen = new Set<string>(reservedSourceIds)
  const normalized: ParcelSourceRecord[] = []
  for (const [index, record] of (records ?? []).entries()) {
    const sourceId = cleanText(record?.sourceId, `Imported parcel ${index + 1} sourceId`)
    if (seen.has(sourceId)) {
      throw new Error(`Imported parcel sourceId "${sourceId}" is duplicated or reserved.`)
    }
    seen.add(sourceId)
    const parcelId = cleanText(record?.parcelId, `Imported parcel ${sourceId} parcelId`)
    if (!Array.isArray(record?.rings) || record.rings.length === 0) {
      throw new Error(`Imported parcel ${sourceId} has no polygon rings.`)
    }
    const rings = record.rings.map(ring => ring.map(([e, n]) => [e, n] as [number, number]))
    normalized.push({
      ...record,
      sourceId,
      parcelId,
      rings,
      parcelNumber: record.parcelNumber ?? null,
      ownerText: record.ownerText ?? null,
      blockId: record.blockId ?? null,
      revision: record.revision ?? null,
    })
  }
  return normalized
}

function resolveTemplate(id: SubdivisionTemplateId | undefined): SubdivisionTemplateDefinition {
  if (id === undefined) return SUBDIVISION_TEMPLATES[DEFAULT_TEMPLATE]
  const template = SUBDIVISION_TEMPLATES[id]
  if (!template) throw new Error(`Unknown subdivision template: ${String(id)}`)
  return template
}

function resolveAnnotations(
  annotations: CadastralAnnotation[] | undefined,
  boundary: BoundaryPoint[],
  lots: Array<{ parcelNumber: string }>,
): { resolved: ResolvedCadastralAnnotation[]; errors: string[] } {
  const resolved: ResolvedCadastralAnnotation[] = []
  const errors: string[] = []
  const boundaryNames = new Set(boundary.map(point => point.name))
  const parcelNumbers = new Set(lots.map(lot => lot.parcelNumber))
  const seenIds = new Set<string>()

  for (const [index, annotation] of (annotations ?? []).entries()) {
    const id = annotation.id?.trim() || `annotation-${index + 1}`
    if (seenIds.has(id)) {
      errors.push(`Annotation id "${id}" is repeated.`)
      continue
    }
    seenIds.add(id)
    const text = typeof annotation.text === 'string' ? annotation.text.trim() : ''
    const author = typeof annotation.author === 'string' ? annotation.author.trim() : ''
    if (!text) {
      errors.push(`Annotation ${id} has no text.`)
      continue
    }
    if (!author) {
      errors.push(`Annotation ${id} has no author.`)
      continue
    }
    if (annotation.target === 'plot') {
      if (typeof annotation.targetId !== 'string' || !parcelNumbers.has(annotation.targetId)) {
        errors.push(`Annotation ${id} targets an unknown plot "${String(annotation.targetId ?? '')}".`)
        continue
      }
    } else if (annotation.target === 'vertex') {
      if (typeof annotation.targetId !== 'string' || !boundaryNames.has(annotation.targetId)) {
        errors.push(`Annotation ${id} targets an unknown vertex "${String(annotation.targetId ?? '')}".`)
        continue
      }
    } else if (annotation.target !== 'project' && annotation.target !== 'boundary') {
      errors.push(`Annotation ${id} has an unsupported target.`)
      continue
    }
    resolved.push({
      id,
      target: annotation.target,
      ...(annotation.targetId !== undefined ? { targetId: annotation.targetId } : {}),
      text,
      author,
    })
  }
  return { resolved, errors }
}

function fileSlug(...parts: string[]): string {
  const value = parts.join('-').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-')
  return value.replace(/^-|-$/g, '').slice(0, 60) || 'cadastral-subdivision'
}

/**
 * Import ordered boundary points from CSV text.
 *
 * Accepted rows:
 *   `easting,northing` (names become P1, P2, ...)
 *   `name,easting,northing`
 * An optional header row is ignored. Coordinates remain in the caller's
 * declared projected CRS; no conversion is performed.
 */
export function importBoundaryCsv(text: string): BoundaryPoint[] {
  const rows = parseCsvRecords(text, { maxRecords: 5001 })
  if (rows.length === 0) throw new Error('Boundary CSV has no rows.')
  const points: BoundaryPoint[] = []
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index].map(cell => cell.trim())
    if (index === 0) {
      const lowered = row.map(cell => cell.toLowerCase())
      if (
        lowered.includes('easting') ||
        lowered.includes('northing') ||
        lowered.includes('point') ||
        lowered.includes('name')
      ) {
        continue
      }
    }
    if (row.length === 2) {
      const easting = Number(row[0])
      const northing = Number(row[1])
      if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
        throw new Error(`Boundary CSV row ${index + 1} has non-numeric coordinates.`)
      }
      points.push({ name: `P${points.length + 1}`, easting, northing })
    } else if (row.length === 3) {
      const name = row[0]
      const easting = Number(row[1])
      const northing = Number(row[2])
      if (!name || !Number.isFinite(easting) || !Number.isFinite(northing)) {
        throw new Error(`Boundary CSV row ${index + 1} must be name,easting,northing.`)
      }
      points.push({ name, easting, northing })
    } else {
      throw new Error(`Boundary CSV row ${index + 1} must have 2 or 3 columns.`)
    }
  }
  if (points.length < 3) throw new Error('Boundary CSV needs at least three points.')
  return points
}

export interface ProjectedParcelImportResult {
  records: ParcelSourceRecord[]
  errors: string[]
  warnings: string[]
}

function firstProperty(
  properties: Record<string, unknown>,
  keys: string[],
): unknown {
  for (const key of keys) {
    if (properties[key] !== undefined && properties[key] !== null) return properties[key]
  }
  return undefined
}

/**
 * Import parcel source representations from a projected GeoJSON
 * FeatureCollection. Coordinates are read as [easting, northing] metres in the
 * caller-declared CRS; RFC 7946 lon/lat data must be projected beforehand.
 * Source properties are preserved on each record, and invalid geometry is
 * returned in `errors` instead of being silently dropped.
 */
export function importProjectedParcelsGeoJson(text: string): ProjectedParcelImportResult {
  const report = importGeoJSON(text)
  const errors = [...report.errors]
  const warnings = [
    ...report.warnings,
    'GeoJSON coordinates are treated as projected [easting, northing] in the declared project CRS; no CRS transformation is applied.',
  ]
  const records: ParcelSourceRecord[] = []
  for (const skipped of report.skipped) {
    errors.push(`Feature ${skipped.sourceIndex} skipped: ${skipped.reason}`)
  }
  for (const feature of report.features) {
    if (feature.geometry.type !== 'Polygon') {
      errors.push(`Feature ${feature.id} is a ${feature.geometry.type}; parcel import needs Polygon geometry.`)
      continue
    }
    const properties = feature.properties ?? {}
    const sourceValue =
      firstProperty(properties, ['sourceId', 'source_id', 'parcelSourceId']) ?? feature.id
    const sourceId = String(sourceValue).trim()
    if (!sourceId) {
      errors.push(`Feature ${feature.id} has no usable sourceId.`)
      continue
    }
    const parcelIdValue =
      firstProperty(properties, ['parcelId', 'parcel_id', 'id']) ?? sourceId
    const parcelId = String(parcelIdValue).trim()
    if (!parcelId) {
      errors.push(`Feature ${sourceId} has no usable parcelId.`)
      continue
    }
    const numberValue = firstProperty(properties, ['parcelNumber', 'parcel_number', 'number'])
    const blockValue = firstProperty(properties, ['blockId', 'block_id', 'block'])
    const ownerValue = firstProperty(properties, ['ownerText', 'owner_text', 'owner'])
    const revisionValue = firstProperty(properties, ['revision', 'sourceRevision'])
    const rings = feature.geometry.coordinates.map(ring =>
      ring.map(position => [position[0], position[1]] as [number, number]),
    )
    records.push({
      sourceId,
      parcelId,
      parcelNumber:
        numberValue === undefined || numberValue === null ? null : String(numberValue),
      rings,
      blockId: blockValue === undefined || blockValue === null ? null : String(blockValue),
      ownerText: ownerValue === undefined || ownerValue === null ? null : String(ownerValue),
      revision:
        revisionValue === undefined || revisionValue === null ? null : String(revisionValue),
    })
  }
  if (records.length === 0 && errors.length === 0) {
    errors.push('No Polygon parcel features were found in the GeoJSON.')
  }
  return { records, errors, warnings }
}

function buildQaReport(
  result: Omit<CadastralSubdivisionResult, 'qa'>,
  boundary: BoundaryPoint[],
  sourceRecordCount: number,
): { qa: QaQcReport; ready: boolean } {
  const { project, crs, plan, lots, reconciliation, issueReview, access } = result
  const maxAreaDeviationM2 = Math.max(
    0,
    ...plan.plots.map(plot => Math.abs(plot.size - plan.target)),
  )
  const reserveAreaM2 = plan.reserve?.size ?? 0
  const grossReconciles =
    Number.isFinite(plan.gross) &&
    Math.abs(plan.gross - (plan.total + reserveAreaM2)) <= 0.0001
  const areaReconciles =
    Math.abs(plan.plots.reduce((sum, plot) => sum + plot.size, 0) - plan.total) <= 0.0001
  const registerKeys = new Set(lots.map(lot => canonicalParcelNumberKey(lot.parcelNumber)))
  const identifiersUnique = registerKeys.size === lots.length
  const missingOwners = lots.filter(lot => !lot.ownerText).map(lot => lot.parcelNumber)
  const notEvaluatedCount = reconciliation.notEvaluated.length
  const openBlocking = issueReview.issues.filter(
    issue => issue.severity === 'blocking' && issue.status === 'open',
  )
  const openAdvisory = issueReview.issues.filter(
    issue => issue.severity === 'advisory' && issue.status === 'open',
  )

  const checks: QaCheck[] = [
    {
      id: 'crs.projected-metres',
      label: 'Declared projected CRS and metre coordinates',
      status: 'pass',
      detail: `${crs.code} — ${crs.name}; boundary and constructed plots are in projected metres.`,
    },
    {
      id: 'boundary.ordered',
      label: 'Ordered boundary coordinates',
      status: 'pass',
      detail: `${boundary.length} supplied boundary points; plan contains ${plan.vertices.length} distinct vertex labels.`,
    },
    {
      id: 'areas.plot-reconciliation',
      label: 'Plot areas reconcile with target area',
      status: maxAreaDeviationM2 <= 0.0001 ? 'pass' : 'fail',
      detail: `Maximum plot area deviation ${maxAreaDeviationM2.toFixed(6)} m² (numeric tolerance 0.0001 m²).`,
    },
    {
      id: 'areas.gross-net',
      label: 'Gross area equals net plot area plus reserve',
      status: grossReconciles ? 'pass' : 'fail',
      detail: `Gross ${plan.gross.toFixed(4)} m², net ${plan.total.toFixed(4)} m², reserve ${reserveAreaM2.toFixed(4)} m².`,
    },
    {
      id: 'areas.legs-total',
      label: 'Boundary leg schedule sums to net plot area',
      status: areaReconciles ? 'pass' : 'fail',
      detail: `${plan.legs.length} boundary legs cover ${plan.total.toFixed(4)} m² net plot area.`,
    },
    {
      id: 'register.identifiers-unique',
      label: 'Assigned parcel identifiers are unique',
      status: identifiersUnique ? 'pass' : 'fail',
      detail: `${lots.length} lots, ${registerKeys.size} distinct normalized parcel identifiers.`,
    },
    {
      id: 'register.ownership-supplied',
      label: 'Owner text supplied for every lot',
      status: missingOwners.length === 0 ? 'pass' : 'warning',
      detail:
        missingOwners.length === 0
          ? 'Every lot has caller-supplied owner text; legal ownership is not verified.'
          : `Missing owner text on: ${missingOwners.join(', ')}.`,
    },
    {
      id: 'reconciliation.blocking',
      label: 'No open blocking reconciliation issues',
      status: openBlocking.length === 0 && notEvaluatedCount === 0 ? 'pass' : 'fail',
      detail:
        openBlocking.length === 0 && notEvaluatedCount === 0
          ? 'All blocking exceptions are closed and every input was evaluated.'
          : `${openBlocking.length} open blocking issue(s); ${notEvaluatedCount} not-evaluated input(s).`,
    },
    {
      id: 'reconciliation.advisory',
      label: 'Advisory reconciliation issues reviewed',
      status: openAdvisory.length === 0 ? 'pass' : 'warning',
      detail:
        openAdvisory.length === 0
          ? 'No open advisory exceptions remain.'
          : `${openAdvisory.length} advisory issue(s) remain open for reviewer confirmation.`,
    },
    {
      id: 'access.connectivity',
      label: 'Geometric access connectivity',
      status:
        access.accessRegionCount === 0
          ? 'not_evaluated'
          : access.strandedSourceIds.length === 0
            ? 'pass'
            : 'fail',
      detail:
        access.accessRegionCount === 0
          ? 'No access region declared; geometric access was not assessed and no legal access is inferred.'
          : access.strandedSourceIds.length === 0
            ? `All ${lots.length} constructed lots touch or connect to a declared access region.`
            : `No declared-access contact for: ${access.strandedSourceIds.join(', ')}.`,
    },
    {
      id: 'annotations.targets',
      label: 'Plan annotations have valid targets and authors',
      status: result.annotationErrors.length === 0 ? 'pass' : 'fail',
      detail:
        result.annotationErrors.length === 0
          ? `${result.annotations.length} annotation(s) resolved.`
          : result.annotationErrors.join(' '),
    },
    {
      id: 'template.applied',
      label: 'Output template applied',
      status: 'pass',
      detail: `${result.template.title} (${result.template.statusLabel}).`,
    },
  ]

  const accessBlocked = access.accessRegionCount > 0 && access.strandedSourceIds.length > 0
  const ready =
    openBlocking.length === 0 &&
    notEvaluatedCount === 0 &&
    maxAreaDeviationM2 <= 0.0001 &&
    grossReconciles &&
    areaReconciles &&
    identifiersUnique &&
    result.annotationErrors.length === 0 &&
    !accessBlocked

  const qa: QaQcReport = {
    document: 'metardu.cadastral-subdivision.qa-qc',
    version: '1.0.0',
    title: `${result.template.title} — QA/QC report`,
    templateId: result.template.id,
    statusLabel: result.template.statusLabel,
    project,
    crs: {
      code: crs.code,
      name: crs.name,
      datum: crs.datum,
      units: crs.units,
      projected: crs.projected,
      ...(crs.zone !== undefined ? { zone: crs.zone } : {}),
      ...(crs.hemisphere !== undefined ? { hemisphere: crs.hemisphere } : {}),
    },
    totals: {
      plotCount: lots.length,
      targetAreaM2: plan.target,
      netAreaM2: plan.total,
      reserveAreaM2,
      grossAreaM2: plan.gross,
      maxAreaDeviationM2,
      boundaryLegCount: plan.legs.length,
      sourceRecordCount,
      openBlockingIssues: openBlocking.length,
      openAdvisoryIssues: openAdvisory.length,
      notEvaluatedRecords: notEvaluatedCount,
    },
    checks,
    issues: issueReview.issues.map(issue => ({ ...issue, sourceIds: [...issue.sourceIds] })),
    access: {
      accessRegionCount: access.accessRegionCount,
      withoutDirectAccessSourceIds: [...access.withoutDirectAccessSourceIds],
      strandedSourceIds: [...access.strandedSourceIds],
    },
    annotations: result.annotations.map(annotation => ({ ...annotation })),
    limitations: [
      'Draft output only. Licensed-surveyor review and authoritative source records are required before any filing or field use.',
      'Areas are planar working-CRS grid values from supplied coordinates, not field-measured accuracy claims.',
      'Equal-area subdivision supports straight cuts across a convex single-ring boundary; separate review is needed for recesses, holes and irregular access.',
      'Access connectivity is a geometric boundary-touch check, not a legal right of way, easement or public-road determination.',
      'Parcel numbers and owner text are supplied for the review draft and are not a registry record of ownership.',
      'PDF, CSV, DXF and LandXML outputs require a second-application check before delivery.',
    ],
    draftReadyForReview: ready,
  }
  return { qa, ready }
}

/**
 * Run the complete draft cadastral subdivision workflow.
 *
 * Pure and deterministic for identical inputs: no clock, random value or
 * hidden I/O is used. PDF/DXF/LandXML serialization is deliberately kept in
 * `exportSubdivisionDeliverables` so this planning pass stays synchronous.
 */
export function runCadastralSubdivisionWorkflow(
  input: CadastralSubdivisionInput,
): CadastralSubdivisionResult {
  const projectName = cleanText(input.project?.name, 'Project name')
  const jobNumber = cleanText(input.project?.jobNumber, 'Job number')
  const revision = cleanText(input.project?.revision, 'Revision')
  const declaredCrs = cleanText(input.project?.crs, 'Declared CRS').toUpperCase()
  const crs = assertProjectedCrs(declaredCrs)
  if (crs.units !== 'metres') {
    throw new Error('Cadastral subdivision requires a projected CRS in metres.')
  }

  const boundary = normalizeBoundary(input.boundary)
  assertPointRanges(boundary, crs)

  const subdivision = input.subdivision
  if (!subdivision) throw new Error('Subdivision parameters are required.')
  if (!Number.isInteger(subdivision.plotCount) || subdivision.plotCount < 1 || subdivision.plotCount > 50) {
    throw new Error('Plot count must be an integer from 1 to 50.')
  }
  if (subdivision.axis !== 'easting' && subdivision.axis !== 'northing') {
    throw new Error('Subdivision cut direction must be easting or northing.')
  }
  const roadReserveWidthM = subdivision.roadReserveWidthM ?? 0
  const minFrontageM = subdivision.minFrontageM ?? 0
  if (!Number.isFinite(roadReserveWidthM) || roadReserveWidthM < 0) {
    throw new Error('Road reserve width must be a non-negative number of metres.')
  }
  if (!Number.isFinite(minFrontageM) || minFrontageM < 0) {
    throw new Error('Minimum frontage must be a non-negative number of metres.')
  }

  const plan = parcelReview(
    boundary.map(point => ({ easting: point.easting, northing: point.northing, name: point.name })),
    subdivision.plotCount,
    subdivision.axis,
    subdivision.plotCount > 1 ? roadReserveWidthM : 0,
    subdivision.plotCount > 1 ? minFrontageM : 0,
  )

  if (!Array.isArray(input.lotRegister) || input.lotRegister.length !== plan.plots.length) {
    throw new Error(
      `Provide exactly ${plan.plots.length} lot register entr${plan.plots.length === 1 ? 'y' : 'ies'}.`,
    )
  }
  const normalizedLots = input.lotRegister.map((entry, index) => {
    const parcelNumber = cleanText(entry.parcelNumber, `Lot ${index + 1} parcel number`)
    const ownerText =
      typeof entry.ownerText === 'string' && entry.ownerText.trim().length > 0
        ? entry.ownerText.trim()
        : null
    const blockId =
      typeof entry.blockId === 'string' && entry.blockId.trim().length > 0
        ? entry.blockId.trim()
        : null
    return { parcelNumber, ownerText, blockId }
  })
  const identifierKeys = new Set(normalizedLots.map(lot => canonicalParcelNumberKey(lot.parcelNumber)))
  if (identifierKeys.size !== normalizedLots.length) {
    throw new Error('Lot register parcel numbers must be unique after normalization.')
  }

  const projectKey = cleanText(input.project?.id ?? jobNumber, 'Project id')
  const constructedRecords: ParcelSourceRecord[] = plan.plots.map((plot, index) => {
    const lot = normalizedLots[index]
    const label = String(index + 1).padStart(2, '0')
    return {
      sourceId: `subdivision-lot-${String(index + 1).padStart(2, '0')}`,
      parcelId: `${projectKey}:lot-${label}`,
      parcelNumber: lot.parcelNumber,
      rings: [ringFromPlanIds(plan, plot.ids)],
      blockId: lot.blockId ?? jobNumber,
      revision,
      ownerText: lot.ownerText,
    }
  })

  const importedParcels = normalizeImportedParcels(
    input.importedParcels,
    new Set(constructedRecords.map(record => record.sourceId)),
  )
  const reconciliation = runCadastralReconciliation({
    records: [...importedParcels, ...constructedRecords],
    tolerance: input.tolerance,
    scopeByBlock: true,
  })
  const issueReview = applyIssueReviews(reconciliation.issues, input.reviewDecisions ?? [], {
    allowBlockingWaiver: input.allowBlockingWaiver === true,
  })

  const reserveRing = plan.reserve ? ringFromPlanIds(plan, plan.reserve.ids) : null
  let reserveInfo: CadastralSubdivisionResult['reserve'] = null
  if (plan.reserve && reserveRing) {
    reserveInfo = {
      accessRegionId: RESERVE_ACCESS_ID,
      widthM: plan.reserveWidth,
      areaM2: plan.reserve.size,
      ring: reserveRing,
    }
  }

  const declaredAccess: AccessRegion[] = [
    ...(reserveInfo ? [{ id: reserveInfo.accessRegionId, rings: [reserveInfo.ring] }] : []),
    ...(input.accessRegions ?? []),
  ]
  const accessIds = new Set<string>()
  for (const region of declaredAccess) {
    const id = cleanText(region?.id, 'Access region id')
    if (accessIds.has(id)) throw new Error(`Access region id "${id}" is duplicated.`)
    accessIds.add(id)
  }
  const access = analyzeAccessConnectivity(constructedRecords, declaredAccess)

  const lots: CadastralLot[] = plan.plots.map((plot, index) => {
    const record = constructedRecords[index]
    const accessSummary = access.parcels.find(parcel => parcel.sourceId === record.sourceId)
    if (!accessSummary) {
      throw new Error(`Access summary missing for constructed lot ${record.sourceId}.`)
    }
    return {
      plotIndex: index,
      parcelId: record.parcelId,
      sourceId: record.sourceId,
      parcelNumber: record.parcelNumber ?? '',
      ownerText: record.ownerText ?? null,
      blockId: record.blockId ?? null,
      areaM2: plot.size,
      hectares: plot.size / 10000,
      ring: ringFromPlanIds(plan, plot.ids),
      directAccessRegionIds: accessSummary.directAccessRegionIds,
      adjacentSourceIds: accessSummary.adjacentSourceIds.filter(
        id => id !== record.sourceId,
      ),
      connectedToAccess: accessSummary.connectedToAccess,
    }
  })

  const template = resolveTemplate(input.template)
  const { resolved: annotations, errors: annotationErrors } = resolveAnnotations(
    input.annotations,
    boundary,
    lots,
  )

  const project = {
    id: projectKey,
    name: projectName,
    jobNumber,
    revision,
    declaredCrs,
    surveyDate:
      typeof input.project?.surveyDate === 'string' && input.project.surveyDate.trim()
        ? input.project.surveyDate.trim()
        : null,
    preparedBy:
      typeof input.project?.preparedBy === 'string' && input.project.preparedBy.trim()
        ? input.project.preparedBy.trim()
        : null,
    status: 'draft-for-review' as const,
  }

  const boundarySched = boundarySchedule(plan, 'en', false)
  const lotRegisterSchedule = {
    headers: [
      'Plot',
      'Parcel number',
      'Owner (as supplied)',
      'Block',
      'Area (m²)',
      'Area (ha)',
      'Direct access regions',
    ],
    rows: lots.map(lot => [
      String(lot.plotIndex + 1),
      lot.parcelNumber,
      lot.ownerText ?? '',
      lot.blockId ?? '',
      lot.areaM2.toFixed(4),
      lot.hectares.toFixed(6),
      lot.directAccessRegionIds.join('; '),
    ]),
  }

  const partial: Omit<CadastralSubdivisionResult, 'qa'> = {
    project,
    crs,
    plan,
    constructedRecords,
    lots,
    reserve: reserveInfo,
    boundarySchedule: { headers: [...boundarySched.headers], rows: boundarySched.rows.map(row => [...row]) },
    lotRegisterSchedule,
    reconciliation,
    issueReview,
    access,
    annotations,
    annotationErrors,
    template,
  }
  const { qa } = buildQaReport(partial, boundary, importedParcels.length + constructedRecords.length)
  return { ...partial, qa }
}

/**
 * Serialize a completed workflow result into review deliverables. The input
 * result is not mutated. Outputs remain clearly marked drafts and carry the
 * declared CRS; PDF generation requires Latin-1 job text as enforced by the
 * A3 drawing renderer.
 */
export async function exportSubdivisionDeliverables(
  result: CadastralSubdivisionResult,
  options: ExportSubdivisionOptions = {},
): Promise<SubdivisionDeliverables> {
  const job = `${result.template.sheetJobPrefix} ${result.project.jobNumber}`
  const grid = result.crs.code
  const revision = result.project.revision
  const companyTemplate = normalizeCompanyTemplate(options.companyTemplate)
  const deliverableAnnotations = buildDeliverableAnnotations(result)

  const pdf = await parcelPdf(result.plan, job, grid, revision)
  const planPdfBytes = new Uint8Array(pdf.output('arraybuffer'))
  const planSetPdf = await composePlanSetPdf(result, companyTemplate, deliverableAnnotations)
  const dxf = exportProfessionalDxf(result, companyTemplate)
  const landXml = parcelExchange(result.plan, job, grid, revision, 'LandXML')
  const geojson = exportProfessionalGeoJson(result, companyTemplate)
  const annotationsCsv = buildAnnotationRegisterCsv(deliverableAnnotations)
  const boundaryScheduleCsv = toCSV(result.boundarySchedule.headers, result.boundarySchedule.rows)
  const lotRegisterCsv = toCSV(result.lotRegisterSchedule.headers, result.lotRegisterSchedule.rows)
  const qaQcReportJson = JSON.stringify(result.qa, null, 2)

  const base = fileSlug(result.project.jobNumber, result.project.revision)
  const filenames = {
    planPdf: `${base}-plan-draft.pdf`,
    planSetPdf: `${base}-plan-set-draft.pdf`,
    boundaryScheduleCsv: `${base}-boundary-schedule.csv`,
    lotRegisterCsv: `${base}-lot-register.csv`,
    dxf: `${base}-boundary-draft.dxf`,
    landXml: `${base}-boundary-draft.xml`,
    geojson: `${base}-parcels-draft.geojson`,
    annotationsCsv: `${base}-annotations.csv`,
    qaQcReportJson: `${base}-qa-qc.json`,
    manifestJson: `${base}-manifest.json`,
  }
  const encoder = new TextEncoder()

  const manifest = {
    document: 'metardu.cadastral-subdivision.deliverables-manifest',
    version: '1.0.0',
    status: result.template.statusLabel,
    project: result.project,
    crs: {
      code: result.crs.code,
      name: result.crs.name,
      datum: result.crs.datum,
      units: result.crs.units,
    },
    templateId: result.template.id,
    companyTemplate: {
      id: companyTemplate.id,
      name: companyTemplate.name,
      companyName: companyTemplate.companyName,
      accentColor: companyTemplate.accentColor,
      includeSchedules: companyTemplate.includeSchedules,
      includeAnnotations: companyTemplate.includeAnnotations,
      includeAuditTrail: companyTemplate.includeAuditTrail,
    },
    annotations: {
      automatic: deliverableAnnotations.automatic.length,
      manual: deliverableAnnotations.manual.length,
      total: deliverableAnnotations.all.length,
      registerFile: filenames.annotationsCsv,
    },
    files: Object.entries(filenames).map(([key, name]) => {
      const byteLength =
        key === 'manifestJson'
          ? undefined
          : key === 'planPdf'
            ? planPdfBytes.byteLength
            : key === 'planSetPdf'
              ? planSetPdf.byteLength
              : key === 'boundaryScheduleCsv'
                ? encoder.encode(boundaryScheduleCsv).byteLength
                : key === 'lotRegisterCsv'
                  ? encoder.encode(lotRegisterCsv).byteLength
                  : key === 'dxf'
                    ? encoder.encode(dxf).byteLength
                    : key === 'landXml'
                      ? encoder.encode(landXml).byteLength
                      : key === 'geojson'
                        ? encoder.encode(geojson).byteLength
                        : key === 'annotationsCsv'
                          ? encoder.encode(annotationsCsv).byteLength
                          : encoder.encode(qaQcReportJson).byteLength
      return {
        key,
        filename: name,
        ...(byteLength !== undefined ? { byteLength } : {}),
      }
    }),
    draftReadyForReview: result.qa.draftReadyForReview,
    issueCount: result.qa.issues.length,
    draftNotice:
      'Draft for professional review only. Not a registry filing, legal survey or field-accuracy certificate.',
  }

  return {
    filenames,
    planPdf: planPdfBytes,
    planSetPdf,
    boundaryScheduleCsv,
    lotRegisterCsv,
    dxf,
    landXml,
    geojson,
    annotationsCsv,
    qaQcReportJson,
    manifestJson: JSON.stringify(manifest, null, 2),
    companyTemplate,
    deliverableAnnotations,
  }
}

/** Boundary schedule column headers re-exported for CSV consumers. */
export { legHeaders }
