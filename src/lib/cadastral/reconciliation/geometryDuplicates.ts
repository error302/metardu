/**
 * Cadastral reconciliation detectors: exact and near duplicate polygons
 * (master directive §5.3 / §5.4).
 *
 * Design notes
 * - Ring order, ring orientation and a duplicated closing vertex are
 *   representation details, not geometry. `canonicalRing` removes them so a
 *   fingerprint can be used as a cheap candidate filter. A fingerprint is
 *   NEVER the verdict for exact duplicates: turf `booleanEqual` confirms each
 *   group on the working-CRS geometry (holes included).
 * - Near-duplicate candidates come from the shared STR R-tree
 *   (`src/lib/spatial/spatialIndex.ts`) queried with the record bbox expanded
 *   by the boundary-distance tolerance. All pairs are never enumerated.
 * - Areas and distances are computed with planar maths: the working CRS is
 *   metres, so turf's geodesic area/distance helpers (which assume lon/lat)
 *   would return the wrong units. Turf is used only for topology
 *   (`booleanEqual`, `intersect`, `booleanPointInPolygon`).
 * - Stored geometry is never mutated: inputs are read, canonical copies are
 *   made for comparison.
 */

import {
  booleanEqual,
  booleanPointInPolygon,
  featureCollection,
  intersect,
  polygon,
} from '@turf/turf'
import type { Feature, Geometry, Polygon as GeoJsonPolygon } from 'geojson'
import { SpatialRTree, type SpatialItem } from '@/lib/spatial/spatialIndex'
import {
  DEFAULT_RECONCILIATION_TOLERANCE,
  makeIssue,
  RULE_CODES,
  type DetectionIssue,
  type DetectionResult,
  type NotEvaluatedInput,
  type ParcelSourceRecord,
  type ReconciliationTolerance,
  type Ring,
} from './types'

/** Rule identifiers are part of the persisted issue contract. */
export const EXACT_DUPLICATE_RULE_CODE = RULE_CODES.exactPolygon
export const NEAR_DUPLICATE_RULE_CODE = RULE_CODES.nearPolygon
/** Bumped when the detector semantics change, so old issues stay distinguishable. */
export const DUPLICATE_RULE_VERSION = '1.0.0'
/** Part of the fingerprint string: a fingerprint is only comparable within one version. */
export const GEOMETRY_FINGERPRINT_VERSION = 'ring-fp-v1'

export type Vertex = [number, number]
export type Segment = [Vertex, Vertex]

export interface ValidatedRecord {
  record: ParcelSourceRecord
  /** Exterior first (CCW), holes after (CCW), each deduplicated and rotated. */
  canonicalRings: Ring[]
}

interface BoundingBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

// ─── ring normalisation ─────────────────────────────────────────────────────

function normalizeNumber(value: number): number {
  return Object.is(value, -0) ? 0 : value
}

function sameVertex(a: Vertex, b: Vertex): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

/** Planar shoelace signed area (positive = counter-clockwise). */
function signedArea(coords: number[][]): number {
  let area = 0
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    area += coords[j][0] * coords[i][1] - coords[i][0] * coords[j][1]
  }
  return area / 2
}

function compareVertex(a: Vertex, b: Vertex): number {
  return a[0] - b[0] || a[1] - b[1]
}

function compareRotation(ring: Ring, startA: number, startB: number): number {
  const n = ring.length
  for (let k = 0; k < n; k++) {
    const cmp = compareVertex(ring[(startA + k) % n], ring[(startB + k) % n])
    if (cmp !== 0) return cmp
  }
  return 0
}

/** Smallest lexicographic rotation; ties (self-touching rings) resolve deterministically. */
function rotateToSmallest(ring: Ring): Ring {
  const n = ring.length
  let best = 0
  for (let i = 1; i < n; i++) {
    if (compareRotation(ring, i, best) < 0) best = i
  }
  if (best === 0) return ring
  const rotated: Ring = []
  for (let k = 0; k < n; k++) rotated.push(ring[(best + k) % n])
  return rotated
}

/**
 * Normalised COPY of a ring: consecutive duplicates and the closing vertex are
 * removed, orientation is forced counter-clockwise, then the ring is rotated
 * to its smallest vertex sequence. The input array is never mutated.
 *
 * Throws on non-finite or malformed coordinates: callers that accept untrusted
 * records validate first (see the detectors' `notEvaluated` handling).
 */
export function canonicalRing(ring: Ring): Ring {
  if (!Array.isArray(ring)) {
    throw new TypeError('canonicalRing: ring must be an array of vertices')
  }
  const cleaned: Ring = []
  for (const vertex of ring) {
    if (!Array.isArray(vertex) || vertex.length < 2) {
      throw new TypeError('canonicalRing: vertex must be [x, y]')
    }
    const x = vertex[0]
    const y = vertex[1]
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('canonicalRing: coordinates must be finite numbers')
    }
    const next: Vertex = [normalizeNumber(x), normalizeNumber(y)]
    const last = cleaned[cleaned.length - 1]
    if (last && sameVertex(last, next)) continue
    cleaned.push(next)
  }
  while (cleaned.length > 1 && sameVertex(cleaned[0], cleaned[cleaned.length - 1])) {
    cleaned.pop()
  }
  if (cleaned.length < 2) return cleaned
  if (signedArea(cleaned) < 0) cleaned.reverse()
  return rotateToSmallest(cleaned)
}

// ─── fingerprint ───────────────────────────────────────────────────────────

function formatNumber(value: number): string {
  return String(normalizeNumber(value))
}

function ringKey(ring: Ring): string {
  let key = ''
  for (const [x, y] of ring) key += `${formatNumber(x)},${formatNumber(y)};`
  return key
}

function fnv1a64(input: string): string {
  // BigInt() constructor rather than literals: the project targets es2017,
  // where BigInt literal syntax is rejected even though the runtime supports it.
  let hash = BigInt('0xcbf29ce484222325')
  const prime = BigInt('0x100000001b3')
  const mask = BigInt('0xffffffffffffffff')
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0')
}

/**
 * Deterministic hash of the canonical exterior + hole component ordering.
 * Equal for reversed rotation, reversed orientation and duplicated closing
 * vertex equivalents; holes are order-independent. Different shapes collide
 * only by hash accident, which is why exact duplicates are still confirmed
 * with `booleanEqual`.
 */
export function geometryFingerprint(rings: Ring[]): string {
  if (!Array.isArray(rings) || rings.length === 0) {
    throw new TypeError('geometryFingerprint: at least one ring is required')
  }
  const canonical = rings.map(canonicalRing)
  const exterior = ringKey(canonical[0])
  const holes = canonical.slice(1).map(ringKey).sort()
  const payload = [
    GEOMETRY_FINGERPRINT_VERSION,
    exterior,
    ...holes,
  ].join('\u0000')
  return `${GEOMETRY_FINGERPRINT_VERSION}:${fnv1a64(payload)}`
}

// ─── validation ────────────────────────────────────────────────────────────

export type ValidationOutcome =
  | { ok: true; value: ValidatedRecord }
  | { ok: false; reason: string }

export function validateRecord(record: ParcelSourceRecord): ValidationOutcome {
  if (!record || typeof record.sourceId !== 'string' || record.sourceId.length === 0) {
    return { ok: false, reason: 'record is missing a sourceId' }
  }
  const rings = record.rings
  if (!Array.isArray(rings) || rings.length === 0) {
    return { ok: false, reason: 'record has no rings' }
  }
  const canonicalRings: Ring[] = []
  for (let index = 0; index < rings.length; index++) {
    let ring: Ring
    try {
      ring = canonicalRing(rings[index])
    } catch (error) {
      return { ok: false, reason: `ring ${index} is invalid: ${(error as Error).message}` }
    }
    if (ring.length < 3) {
      return { ok: false, reason: `ring ${index} has fewer than 3 distinct vertices` }
    }
    if (!(Math.abs(signedArea(ring)) > 0)) {
      return { ok: false, reason: `ring ${index} is degenerate (zero area)` }
    }
    canonicalRings.push(ring)
  }

  // The contract is [exterior, ...holes]. A ring that is not contained by the
  // exterior means a second component is being smuggled in as a "hole"; that is
  // multipart input, which this detector does not pretend to evaluate.
  const exteriorFeature = polygon([closeRing(canonicalRings[0])])
  for (let index = 1; index < canonicalRings.length; index++) {
    const hole = canonicalRings[index]
    const contained = hole.every((vertex) => booleanPointInPolygon(vertex, exteriorFeature))
    if (!contained) {
      return {
        ok: false,
        reason: `multipart geometry: ring ${index} is not contained by the exterior ring (multiple exterior components are not evaluated)`,
      }
    }
  }

  return { ok: true, value: { record, canonicalRings } }
}

// ─── geometry helpers ──────────────────────────────────────────────────────

function closeRing(ring: Ring): Vertex[] {
  const closed: Vertex[] = ring.map((vertex) => [vertex[0], vertex[1]])
  closed.push([ring[0][0], ring[0][1]])
  return closed
}

/**
 * GeoJSON polygon feature: exterior CCW, holes CW (RFC 7946 winding), which is
 * also what turf's clippers expect. Rings are already canonical copies.
 */
export function polygonFeature(canonicalRings: Ring[]): Feature<GeoJsonPolygon> {
  const coordinates: Vertex[][] = [closeRing(canonicalRings[0])]
  for (let index = 1; index < canonicalRings.length; index++) {
    const hole = [...canonicalRings[index]].reverse()
    coordinates.push(closeRing(hole))
  }
  return polygon(coordinates)
}

export function ringsBoundingBox(rings: Ring[]): BoundingBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  return { minX, minY, maxX, maxY }
}

export function planarPolygonArea(coordinates: number[][][]): number {
  if (coordinates.length === 0) return 0
  let area = Math.abs(signedArea(coordinates[0]))
  for (let index = 1; index < coordinates.length; index++) {
    area -= Math.abs(signedArea(coordinates[index]))
  }
  return Math.max(0, area)
}

export function planarGeometryArea(geometry: Geometry | null | undefined): number {
  if (!geometry) return 0
  switch (geometry.type) {
    case 'Polygon':
      return planarPolygonArea(geometry.coordinates)
    case 'MultiPolygon':
      return geometry.coordinates.reduce((sum, polygonCoords) => sum + planarPolygonArea(polygonCoords), 0)
    case 'GeometryCollection':
      return geometry.geometries.reduce((sum, child) => sum + planarGeometryArea(child), 0)
    default:
      // Points and lines have no area.
      return 0
  }
}

export function intersectionArea(
  a: Feature<GeoJsonPolygon>,
  b: Feature<GeoJsonPolygon>,
): number {
  const intersection = intersect(featureCollection([a, b]))
  return planarGeometryArea(intersection?.geometry)
}

export function ringSegments(ring: Ring): Segment[] {
  const segments: Segment[] = []
  for (let index = 0; index < ring.length; index++) {
    const from = ring[index]
    const to = ring[(index + 1) % ring.length]
    segments.push([from, to])
  }
  return segments
}

export function pointToSegmentDistance(point: Vertex, a: Vertex, b: Vertex): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return Math.hypot(point[0] - a[0], point[1] - a[1])
  let t = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy))
}

function minDistanceToSegments(point: Vertex, segments: Segment[]): number {
  let min = Infinity
  for (const [a, b] of segments) {
    const distance = pointToSegmentDistance(point, a, b)
    if (distance < min) min = distance
  }
  return min
}

/**
 * Discrete symmetric boundary distance (metres): the largest vertex-to-
 * opposite-boundary distance in either direction. This is a Hausdorff
 * approximation over ring vertices; adequate as a tolerance measure, and it
 * distinguishes a real shift from a merely shared edge.
 */
function boundaryDistance(ringsA: Ring[], ringsB: Ring[]): number {
  const segmentsA = ringsA.flatMap(ringSegments)
  const segmentsB = ringsB.flatMap(ringSegments)
  let max = 0
  for (const ring of ringsA) {
    for (const vertex of ring) max = Math.max(max, minDistanceToSegments(vertex, segmentsB))
  }
  for (const ring of ringsB) {
    for (const vertex of ring) max = Math.max(max, minDistanceToSegments(vertex, segmentsA))
  }
  return max
}

// ─── shared result plumbing ────────────────────────────────────────────────

function validateAll(records: ParcelSourceRecord[]): {
  valid: ValidatedRecord[]
  notEvaluated: NotEvaluatedInput[]
} {
  const valid: ValidatedRecord[] = []
  const notEvaluated: NotEvaluatedInput[] = []
  for (const record of records ?? []) {
    const outcome = validateRecord(record)
    if (outcome.ok) {
      valid.push(outcome.value)
    } else {
      notEvaluated.push({
        reason: outcome.reason,
        sourceIds: [record?.sourceId ?? '(missing sourceId)'],
      })
    }
  }
  notEvaluated.sort((a, b) => {
    const byReason = a.reason.localeCompare(b.reason)
    return byReason !== 0 ? byReason : a.sourceIds.join(',').localeCompare(b.sourceIds.join(','))
  })
  return { valid, notEvaluated }
}

function sortIssues(issues: DetectionIssue[]): DetectionIssue[] {
  return issues.sort((a, b) => a.issueId.localeCompare(b.issueId))
}

// ─── exact duplicates ──────────────────────────────────────────────────────

/**
 * Groups source representations whose parcel geometry is topologically equal.
 * One blocking issue per duplicate group; `sourceIds` lists every member.
 */
export function findExactDuplicatePolygons(records: ParcelSourceRecord[]): DetectionResult {
  const { valid, notEvaluated } = validateAll(records)

  const byFingerprint = new Map<string, ValidatedRecord[]>()
  for (const entry of valid) {
    const fingerprint = geometryFingerprint(entry.record.rings)
    const bucket = byFingerprint.get(fingerprint)
    if (bucket) bucket.push(entry)
    else byFingerprint.set(fingerprint, [entry])
  }

  const issues: DetectionIssue[] = []
  for (const [fingerprint, members] of byFingerprint) {
    if (members.length < 2) continue

    // Confirm the candidate group topologically. Clusters guard against a
    // fingerprint hash collision between genuinely different shapes.
    const clusters: ValidatedRecord[][] = []
    for (const member of members) {
      const feature = polygonFeature(member.canonicalRings)
      const cluster = clusters.find((candidate) =>
        booleanEqual(polygonFeature(candidate[0].canonicalRings), feature),
      )
      if (cluster) cluster.push(member)
      else clusters.push([member])
    }

    for (const cluster of clusters) {
      if (cluster.length < 2) continue
      const sourceIds = cluster.map((member) => member.record.sourceId)
      const representative = cluster[0]
      const areaM2 = planarPolygonArea(polygonFeature(representative.canonicalRings).geometry.coordinates)
      issues.push(
        makeIssue({
          ruleCode: EXACT_DUPLICATE_RULE_CODE,
          ruleVersion: DUPLICATE_RULE_VERSION,
          severity: 'blocking',
          message: `${cluster.length} source representations share identical parcel geometry (${[...sourceIds].sort().join(', ')})`,
          sourceIds,
          metrics: {
            areaM2,
            groupSize: cluster.length,
            holeCount: representative.canonicalRings.length - 1,
          },
          nextAction:
            'Review the duplicate sources; keep the authoritative representation and retire or correct the others before approval.',
          discriminator: fingerprint,
        }),
      )
    }
  }

  return {
    ruleCode: EXACT_DUPLICATE_RULE_CODE,
    ruleVersion: DUPLICATE_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated,
  }
}

// ─── near duplicates ───────────────────────────────────────────────────────

function mergeTolerance(
  tolerance: Partial<ReconciliationTolerance> | undefined,
): ReconciliationTolerance {
  const merged = { ...DEFAULT_RECONCILIATION_TOLERANCE, ...(tolerance ?? {}) }
  const areaRatio = Number.isFinite(merged.nearDuplicateAreaRatio)
    ? Math.min(1, Math.max(0, merged.nearDuplicateAreaRatio))
    : DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateAreaRatio
  const boundary = Number.isFinite(merged.nearDuplicateBoundaryDistanceM)
    ? Math.max(0, merged.nearDuplicateBoundaryDistanceM)
    : DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateBoundaryDistanceM
  return {
    ...merged,
    nearDuplicateAreaRatio: areaRatio,
    nearDuplicateBoundaryDistanceM: boundary,
  }
}

/**
 * Finds pairs of records that occupy almost the same area and whose boundaries
 * are within tolerance. Candidate pairs come from the R-tree (bbox expanded by
 * the boundary tolerance), then require BOTH an intersection/union area ratio
 * and a boundary distance within tolerance. Adjacent parcels that only share a
 * boundary fail the area ratio. Results are advisory: never auto-merged.
 */
export function findNearDuplicatePolygons(
  records: ParcelSourceRecord[],
  options?: { tolerance?: Partial<ReconciliationTolerance> },
): DetectionResult {
  const tolerance = mergeTolerance(options?.tolerance)
  const areaRatioThreshold = tolerance.nearDuplicateAreaRatio
  const boundaryTolerance = tolerance.nearDuplicateBoundaryDistanceM
  const { valid, notEvaluated } = validateAll(records)

  const tree = new SpatialRTree<number>()
  const items: SpatialItem<number>[] = valid.map((entry, index) => {
    const box = ringsBoundingBox(entry.canonicalRings)
    return {
      minX: box.minX,
      minY: box.minY,
      maxX: box.maxX,
      maxY: box.maxY,
      data: index,
    }
  })
  tree.load(items)

  const issues: DetectionIssue[] = []
  for (let index = 0; index < valid.length; index++) {
    const a = valid[index]
    const boxA = ringsBoundingBox(a.canonicalRings)
    const candidates = tree.search({
      minX: boxA.minX - boundaryTolerance,
      minY: boxA.minY - boundaryTolerance,
      maxX: boxA.maxX + boundaryTolerance,
      maxY: boxA.maxY + boundaryTolerance,
    })

    const featureA = polygonFeature(a.canonicalRings)
    const areaA = planarPolygonArea(featureA.geometry.coordinates)

    for (const candidate of candidates) {
      // Each unordered pair is evaluated once: from the lower index.
      if (candidate.data <= index) continue
      const b = valid[candidate.data]
      const featureB = polygonFeature(b.canonicalRings)
      const areaB = planarPolygonArea(featureB.geometry.coordinates)

      let shared: number
      try {
        shared = intersectionArea(featureA, featureB)
      } catch (error) {
        notEvaluated.push({
          reason: `pair ${a.record.sourceId}/${b.record.sourceId} could not be evaluated: ${(error as Error).message}`,
          sourceIds: [a.record.sourceId, b.record.sourceId],
        })
        continue
      }

      const union = areaA + areaB - shared
      if (!(union > 0)) continue
      const areaRatio = shared / union
      if (areaRatio < areaRatioThreshold) continue

      const distance = boundaryDistance(a.canonicalRings, b.canonicalRings)
      if (!(distance <= boundaryTolerance)) continue

      const symmetricDifference = areaA + areaB - 2 * shared
      const fingerprints = [
        geometryFingerprint(a.record.rings),
        geometryFingerprint(b.record.rings),
      ].sort()
      issues.push(
        makeIssue({
          ruleCode: NEAR_DUPLICATE_RULE_CODE,
          ruleVersion: DUPLICATE_RULE_VERSION,
          severity: 'advisory',
          message: `Parcel geometry of ${a.record.sourceId} and ${b.record.sourceId} nearly coincides (area ratio ${areaRatio.toFixed(6)}, boundary distance ${distance.toFixed(4)} m)`,
          sourceIds: [a.record.sourceId, b.record.sourceId],
          metrics: {
            areaRatio,
            areaAM2: areaA,
            areaBM2: areaB,
            intersectionAreaM2: shared,
            unionAreaM2: union,
            symmetricDifferenceAreaM2: symmetricDifference,
            boundaryDistanceM: distance,
          },
          nextAction:
            'Confirm whether both sources describe the same parcel; merge only after a reviewer decision (never automatically).',
          discriminator: fingerprints.join('|'),
        }),
      )
    }
  }

  notEvaluated.sort((a, b) => {
    const byReason = a.reason.localeCompare(b.reason)
    return byReason !== 0 ? byReason : a.sourceIds.join(',').localeCompare(b.sourceIds.join(','))
  })

  return {
    ruleCode: NEAR_DUPLICATE_RULE_CODE,
    ruleVersion: DUPLICATE_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated,
  }
}
