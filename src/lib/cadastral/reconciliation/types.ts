/**
 * Cadastral reconciliation contracts (directive §5.3, §5.9).
 *
 * These types are deliberately independent of any storage shape: a source
 * record may come from an import row, a CAD face, a register entry or a field
 * submission. Detectors return issues whose ids are stable across repeated
 * scans of unchanged input, so a reviewer can recognise the same exception
 * after a reload.
 */

/** A linear ring in working-CRS metres: [easting, northing]. */
export type Ring = Array<[number, number]>

/**
 * One source representation of a parcel.
 *
 * `parcelId` is the stable internal identity; `parcelNumber` is the human
 * string exactly as supplied (leading zeros and punctuation preserved).
 * `rings` holds the exterior ring first, then any holes.
 */
export interface ParcelSourceRecord {
  /** Immutable identity of this source representation (file/row/face). */
  sourceId: string
  /** Stable internal parcel identity, independent of the human number. */
  parcelId: string
  parcelNumber?: string | null
  rings: Ring[]
  blockId?: string | null
  /** Source revision (file hash, row revision) when known. */
  revision?: string | null
  /** Free-text owner as supplied; never treated as legal ownership. */
  ownerText?: string | null
}

export type IssueSeverity = 'blocking' | 'advisory'
export type IssueStatus = 'open' | 'reviewed' | 'waived' | 'not_evaluated'

/** One reviewable exception produced by a detector. */
export interface DetectionIssue {
  /** Stable for the same rule, version, sources and discriminator. */
  issueId: string
  ruleCode: string
  ruleVersion: string
  severity: IssueSeverity
  status: IssueStatus
  message: string
  /** Every source representation involved, sorted. */
  sourceIds: string[]
  metrics?: Record<string, number | string | boolean | null>
  nextAction: string
}

/** Inputs a rule could not judge. These are never counted as passed. */
export interface NotEvaluatedInput {
  reason: string
  sourceIds: string[]
}

export interface DetectionResult {
  ruleCode: string
  ruleVersion: string
  issues: DetectionIssue[]
  notEvaluated: NotEvaluatedInput[]
}

/** Project-configurable tolerances; defaults are comparison aids, not survey accuracy. */
export interface ReconciliationTolerance {
  /** Minimum intersection/union ratio before a polygon pair is flagged similar. */
  nearDuplicateAreaRatio: number
  /** Maximum boundary distance (m) for near-duplicate polygons. */
  nearDuplicateBoundaryDistanceM: number
  /** Narrow separation (m) between non-overlapping polygons treated as a sliver gap candidate. */
  sliverGapMaxWidthM: number
  /** Coordinate proximity (m) for duplicate vertex/point candidates. */
  vertexProximityM: number
  /** Minimum normalized identifier similarity (0-1) for identifier suggestions. */
  identifierSimilarity: number
}

export const DEFAULT_RECONCILIATION_TOLERANCE: ReconciliationTolerance = Object.freeze({
  nearDuplicateAreaRatio: 0.995,
  nearDuplicateBoundaryDistanceM: 0.05,
  sliverGapMaxWidthM: 0.05,
  vertexProximityM: 0.01,
  identifierSimilarity: 0.9,
})

/**
 * Canonical rule identifiers shared by detectors, fixtures and the review
 * queue. Changing a string is a contract change: bump the rule version too.
 */
export const RULE_CODES = Object.freeze({
  exactPolygon: 'cadastral.duplicate.exact_polygon',
  nearPolygon: 'cadastral.duplicate.near_polygon',
  parcelNumber: 'cadastral.duplicate.parcel_number',
  nearIdentifier: 'cadastral.duplicate.near_identifier',
  point: 'cadastral.duplicate.point',
  sliverGap: 'cadastral.topology.sliver_gap',
  overlap: 'cadastral.topology.overlap',
  missingNumber: 'cadastral.register.missing_number',
  degenerateRing: 'cadastral.geometry.degenerate',
})

/**
 * Stable, platform-independent id for an issue.
 *
 * FNV-1a 64-bit over the canonical fields. This is an identity, not a
 * security token: it only has to be deterministic so repeated scans of an
 * unchanged revision produce the same id. A changed discriminator (e.g. a
 * different geometry fingerprint) intentionally produces a new id.
 */
export function makeIssueId(
  ruleCode: string,
  ruleVersion: string,
  sourceIds: readonly string[],
  discriminator = '',
): string {
  const input = [ruleCode, ruleVersion, ...[...sourceIds].sort(), discriminator].join('\u0000')
  let hash = BigInt('0xcbf29ce484222325')
  const prime = BigInt('0x100000001b3')
  const mask = BigInt('0xffffffffffffffff')
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i))
    hash = (hash * prime) & mask
  }
  return `${ruleCode}:${hash.toString(16).padStart(16, '0')}`
}

/** Build a fully-formed issue with a stable id. */
export function makeIssue(input: {
  ruleCode: string
  ruleVersion: string
  severity: IssueSeverity
  message: string
  sourceIds: readonly string[]
  metrics?: DetectionIssue['metrics']
  nextAction: string
  discriminator?: string
  status?: IssueStatus
}): DetectionIssue {
  const sourceIds = [...new Set(input.sourceIds)].sort()
  return {
    issueId: makeIssueId(input.ruleCode, input.ruleVersion, sourceIds, input.discriminator),
    ruleCode: input.ruleCode,
    ruleVersion: input.ruleVersion,
    severity: input.severity,
    status: input.status ?? 'open',
    message: input.message,
    sourceIds,
    ...(input.metrics ? { metrics: input.metrics } : {}),
    nextAction: input.nextAction,
  }
}
