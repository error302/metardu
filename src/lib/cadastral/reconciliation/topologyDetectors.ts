/**
 * Cadastral topology detectors: degenerate geometry, missing identifiers,
 * interior overlaps and sliver gaps (working-CRS metres).
 *
 * These detectors only report. They never move a boundary, merge parcels,
 * renumber records or waive an exception. Candidate pairs come from the shared
 * STR R-tree so scans stay near-linear on large contiguous blocks instead of
 * evaluating every unordered pair.
 *
 * Determinism: issue ids are produced by `makeIssue` from the rule, sorted
 * source ids and a geometry fingerprint discriminator. Repeated scans of
 * unchanged input therefore return the same ids.
 */

import { SpatialRTree, type SpatialItem } from '@/lib/spatial/spatialIndex'
import {
  geometryFingerprint,
  intersectionArea,
  planarPolygonArea,
  polygonFeature,
  ringsBoundingBox,
  validateRecord,
  type ValidatedRecord,
} from './geometryDuplicates'
import { ringsBoundaryDistance } from './boundaryDistance'
import {
  DEFAULT_RECONCILIATION_TOLERANCE,
  makeIssue,
  RULE_CODES,
  type DetectionIssue,
  type DetectionResult,
  type NotEvaluatedInput,
  type ParcelSourceRecord,
  type ReconciliationTolerance,
} from './types'

export const TOPOLOGY_RULE_VERSION = '1.0.0'
export const OVERLAP_RULE_CODE = RULE_CODES.overlap
export const SLIVER_GAP_RULE_CODE = RULE_CODES.sliverGap
export const MISSING_NUMBER_RULE_CODE = RULE_CODES.missingNumber
export const DEGENERATE_RING_RULE_CODE = RULE_CODES.degenerateRing

/** Boundaries closer than this are treated as touching, not as a gap. */
const TOUCH_EPSILON_M = 1e-7
/** Intersections smaller than this are treated as shared-edge noise. */
const MIN_OVERLAP_AREA_M2 = 1e-6

export interface TopologyDetectorOptions {
  tolerance?: Partial<ReconciliationTolerance>
  /**
   * Unordered source-id pairs already reported by a duplicate detector.
   * Overlap and gap detectors skip these pairs so one representation conflict
   * is not reported as a topology defect as well.
   */
  ignoredPairs?: Iterable<readonly [string, string]>
  /** Minimum interior overlap area (m²) to report. Defaults to 1e-6. */
  minOverlapAreaM2?: number
}

function mergeTolerance(partial?: Partial<ReconciliationTolerance>): ReconciliationTolerance {
  const merged = { ...DEFAULT_RECONCILIATION_TOLERANCE, ...(partial ?? {}) }
  const gap = Number.isFinite(merged.sliverGapMaxWidthM)
    ? Math.max(0, merged.sliverGapMaxWidthM)
    : DEFAULT_RECONCILIATION_TOLERANCE.sliverGapMaxWidthM
  return { ...merged, sliverGapMaxWidthM: gap }
}

function pairKey(a: string, b: string): string {
  return a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`
}

function sourceIdOf(record: ParcelSourceRecord | null | undefined): string {
  return typeof record?.sourceId === 'string' && record.sourceId.length > 0
    ? record.sourceId
    : '(missing sourceId)'
}

function validateAll(records: ParcelSourceRecord[] | null | undefined): {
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
        sourceIds: [sourceIdOf(record)],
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

function sortNotEvaluated(entries: NotEvaluatedInput[]): NotEvaluatedInput[] {
  return entries.sort((a, b) => {
    const byReason = a.reason.localeCompare(b.reason)
    return byReason !== 0 ? byReason : a.sourceIds.join(',').localeCompare(b.sourceIds.join(','))
  })
}

function buildIgnoredPairSet(
  ignoredPairs: Iterable<readonly [string, string]> | undefined,
): Set<string> {
  const ignored = new Set<string>()
  for (const pair of ignoredPairs ?? []) {
    if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
      ignored.add(pairKey(pair[0], pair[1]))
    }
  }
  return ignored
}

/**
 * Report every source representation whose rings cannot be evaluated as a
 * parcel polygon (non-finite coordinates, fewer than three distinct vertices,
 * zero area, rings not contained by the exterior). These are blocking input
 * defects, never a silent pass.
 */
export function findDegenerateRings(records: ParcelSourceRecord[]): DetectionResult {
  const issues: DetectionIssue[] = []
  for (const record of records ?? []) {
    const outcome = validateRecord(record)
    if (outcome.ok) continue
    const sourceId = sourceIdOf(record)
    issues.push(
      makeIssue({
        ruleCode: DEGENERATE_RING_RULE_CODE,
        ruleVersion: TOPOLOGY_RULE_VERSION,
        severity: 'blocking',
        message: `Parcel source ${sourceId} geometry cannot be evaluated: ${outcome.reason}`,
        sourceIds: [sourceId],
        metrics: {
          ringCount: Array.isArray(record?.rings) ? record.rings.length : 0,
        },
        nextAction:
          'Correct or replace the source geometry, then rerun the scan; do not approve a parcel with invalid geometry.',
        discriminator: outcome.reason,
      }),
    )
  }
  return {
    ruleCode: DEGENERATE_RING_RULE_CODE,
    ruleVersion: TOPOLOGY_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated: [],
  }
}

/** Report parcels without a usable (non-empty, trimmed) parcel number. */
export function findMissingParcelNumbers(records: ParcelSourceRecord[]): DetectionResult {
  const issues: DetectionIssue[] = []
  for (const record of records ?? []) {
    const value = record?.parcelNumber
    if (typeof value === 'string' && value.trim().length > 0) continue
    const sourceId = sourceIdOf(record)
    issues.push(
      makeIssue({
        ruleCode: MISSING_NUMBER_RULE_CODE,
        ruleVersion: TOPOLOGY_RULE_VERSION,
        severity: 'blocking',
        message: `Parcel source ${sourceId} has no usable parcel number`,
        sourceIds: [sourceId],
        metrics: {
          parcelId: record?.parcelId ?? null,
          ownerText: record?.ownerText ?? null,
        },
        nextAction:
          'Assign the authoritative parcel number from the source register; never invent a number for a draft schedule.',
        discriminator: `parcel:${record?.parcelId ?? ''}`,
      }),
    )
  }
  return {
    ruleCode: MISSING_NUMBER_RULE_CODE,
    ruleVersion: TOPOLOGY_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated: [],
  }
}

function hasPositiveBboxOverlap(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
  return width > 0 && height > 0
}

/**
 * Find pairs of distinct parcels whose interiors overlap. Shared parcel
 * boundaries (zero-area contact) are valid and never reported. Pairs already
 * reported as duplicate representations are skipped via `ignoredPairs`.
 */
export function findInteriorOverlaps(
  records: ParcelSourceRecord[],
  options: TopologyDetectorOptions = {},
): DetectionResult {
  const { valid, notEvaluated } = validateAll(records)
  const ignored = buildIgnoredPairSet(options.ignoredPairs)
  const minArea =
    options.minOverlapAreaM2 !== undefined && Number.isFinite(options.minOverlapAreaM2)
      ? Math.max(0, options.minOverlapAreaM2)
      : MIN_OVERLAP_AREA_M2

  const boxes = valid.map((entry) => ringsBoundingBox(entry.canonicalRings))
  const items: SpatialItem<number>[] = valid.map((_, index) => ({
    minX: boxes[index].minX,
    minY: boxes[index].minY,
    maxX: boxes[index].maxX,
    maxY: boxes[index].maxY,
    data: index,
  }))
  const tree = new SpatialRTree<number>().load(items)
  const issues: DetectionIssue[] = []

  for (let index = 0; index < valid.length; index++) {
    const a = valid[index]
    const boxA = boxes[index]
    const candidates = tree.search(boxA)
    const featureA = polygonFeature(a.canonicalRings)
    const areaA = planarPolygonArea(featureA.geometry.coordinates)

    for (const candidate of candidates) {
      if (candidate.data <= index) continue
      const b = valid[candidate.data]
      if (
        a.record.parcelId &&
        b.record.parcelId &&
        a.record.parcelId === b.record.parcelId
      ) {
        continue
      }
      if (ignored.has(pairKey(a.record.sourceId, b.record.sourceId))) continue
      if (!hasPositiveBboxOverlap(boxA, boxes[candidate.data])) continue

      const featureB = polygonFeature(b.canonicalRings)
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
      if (!(shared > minArea)) continue

      const areaB = planarPolygonArea(featureB.geometry.coordinates)
      const smallerArea = Math.min(areaA, areaB)
      if (!(smallerArea > 0)) continue

      const fingerprints = [
        geometryFingerprint(a.record.rings),
        geometryFingerprint(b.record.rings),
      ].sort()
      issues.push(
        makeIssue({
          ruleCode: OVERLAP_RULE_CODE,
          ruleVersion: TOPOLOGY_RULE_VERSION,
          severity: 'blocking',
          message: `Parcels ${a.record.sourceId} and ${b.record.sourceId} overlap by ${shared.toFixed(4)} m²`,
          sourceIds: [a.record.sourceId, b.record.sourceId],
          metrics: {
            overlapAreaM2: shared,
            areaAM2: areaA,
            areaBM2: areaB,
            overlapRatioOfSmaller: shared / smallerArea,
          },
          nextAction:
            'Confirm the authoritative boundary and correct the overlapping geometry; do not hide the conflict in a drawing.',
          discriminator: fingerprints.join('|'),
        }),
      )
    }
  }

  return {
    ruleCode: OVERLAP_RULE_CODE,
    ruleVersion: TOPOLOGY_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated: sortNotEvaluated(notEvaluated),
  }
}

/**
 * Find narrow positive separations (sliver gaps) between distinct parcels.
 * Touching boundaries (distance ~0), overlaps (handled by the overlap
 * detector or duplicate detectors) and wider separations are not reported.
 */
export function findSliverGaps(
  records: ParcelSourceRecord[],
  options: TopologyDetectorOptions = {},
): DetectionResult {
  const tolerance = mergeTolerance(options.tolerance)
  const maxGapWidth = tolerance.sliverGapMaxWidthM
  const { valid, notEvaluated } = validateAll(records)
  const ignored = buildIgnoredPairSet(options.ignoredPairs)

  const boxes = valid.map((entry) => ringsBoundingBox(entry.canonicalRings))
  const items: SpatialItem<number>[] = valid.map((_, index) => ({
    minX: boxes[index].minX,
    minY: boxes[index].minY,
    maxX: boxes[index].maxX,
    maxY: boxes[index].maxY,
    data: index,
  }))
  const tree = new SpatialRTree<number>().load(items)
  const issues: DetectionIssue[] = []

  if (!(maxGapWidth > 0)) {
    return {
      ruleCode: SLIVER_GAP_RULE_CODE,
      ruleVersion: TOPOLOGY_RULE_VERSION,
      issues,
      notEvaluated: sortNotEvaluated(notEvaluated),
    }
  }

  for (let index = 0; index < valid.length; index++) {
    const a = valid[index]
    const boxA = boxes[index]
    const candidates = tree.search({
      minX: boxA.minX - maxGapWidth,
      minY: boxA.minY - maxGapWidth,
      maxX: boxA.maxX + maxGapWidth,
      maxY: boxA.maxY + maxGapWidth,
    })

    for (const candidate of candidates) {
      if (candidate.data <= index) continue
      const b = valid[candidate.data]
      if (
        a.record.parcelId &&
        b.record.parcelId &&
        a.record.parcelId === b.record.parcelId
      ) {
        continue
      }
      if (ignored.has(pairKey(a.record.sourceId, b.record.sourceId))) continue

      const gapWidth = ringsBoundaryDistance(a.canonicalRings, b.canonicalRings)
      if (!(gapWidth > TOUCH_EPSILON_M)) continue
      if (gapWidth > maxGapWidth) continue

      const featureA = polygonFeature(a.canonicalRings)
      const featureB = polygonFeature(b.canonicalRings)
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
      // Overlapping pairs are not gaps; they belong to the overlap detector
      // (or to the duplicate detectors when `ignoredPairs` excluded them).
      if (shared > MIN_OVERLAP_AREA_M2) continue

      const areaA = planarPolygonArea(featureA.geometry.coordinates)
      const areaB = planarPolygonArea(featureB.geometry.coordinates)
      const fingerprints = [
        geometryFingerprint(a.record.rings),
        geometryFingerprint(b.record.rings),
      ].sort()
      issues.push(
        makeIssue({
          ruleCode: SLIVER_GAP_RULE_CODE,
          ruleVersion: TOPOLOGY_RULE_VERSION,
          severity: 'blocking',
          message: `Parcels ${a.record.sourceId} and ${b.record.sourceId} are separated by a ${gapWidth.toFixed(4)} m sliver gap`,
          sourceIds: [a.record.sourceId, b.record.sourceId],
          metrics: {
            gapWidthM: gapWidth,
            toleranceM: maxGapWidth,
            areaAM2: areaA,
            areaBM2: areaB,
          },
          nextAction:
            'Resolve the narrow gap against the authoritative boundary, then rerun the scan before approval; do not close it blindly.',
          discriminator: fingerprints.join('|'),
        }),
      )
    }
  }

  return {
    ruleCode: SLIVER_GAP_RULE_CODE,
    ruleVersion: TOPOLOGY_RULE_VERSION,
    issues: sortIssues(issues),
    notEvaluated: sortNotEvaluated(notEvaluated),
  }
}
