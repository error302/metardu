/**
 * Identifier and point duplicate detection for cadastral reconciliation
 * (directive §5.3/§5.5).
 *
 * These detectors only report. They never renumber a parcel, merge records or
 * rewrite coordinates: every issue asks a reviewer to confirm the
 * authoritative source and correct the register.
 *
 * Determinism: issues are built with `makeIssue`, whose id hashes the rule, the
 * sorted source ids and a discriminator derived from the canonical identifier /
 * coordinate fingerprint. Repeated scans of unchanged input therefore produce
 * the same ids, while a changed number or coordinate produces a new id.
 */

import { SpatialRTree } from '../../spatial/spatialIndex'
import type {
  DetectionIssue,
  DetectionResult,
  NotEvaluatedInput,
  ParcelSourceRecord,
  ReconciliationTolerance,
} from './types'
import { DEFAULT_RECONCILIATION_TOLERANCE, makeIssue } from './types'

const RULE_VERSION = '1.0.0'
const PARCEL_NUMBER_RULE = 'cadastral.duplicate.parcel_number'
const NEAR_IDENTIFIER_RULE = 'cadastral.duplicate.near_identifier'
const POINT_RULE = 'cadastral.duplicate.point'

/**
 * Characters ignored when two identifiers are compared for *similarity*.
 * They are never ignored for exact-duplicate detection, so "A-12" and "A 12"
 * remain distinct strings that only produce an advisory suggestion.
 */
export const DEFAULT_IDENTIFIER_SEPARATORS: readonly string[] = Object.freeze([
  ' ', '\t', '\n', '\r', '-', '_', '/', '\\', '.', ',', ':', ';', '#', '·',
])

/** A point-like input for {@link findDuplicatePoints}. */
export interface DuplicatePointInput {
  sourceId: string
  pointId?: string | null
  x: number
  y: number
  epoch?: string | null
}

interface ConfusableGroup {
  hint: string
  chars: readonly string[]
}

/** Visually confusable groups reported as hints, never as equality. */
const CONFUSABLE_GROUPS: readonly ConfusableGroup[] = Object.freeze([
  { hint: '0/O', chars: ['0', 'O'] },
  { hint: '1/l/I', chars: ['1', 'I', 'L'] },
  { hint: '5/S', chars: ['5', 'S'] },
])

/**
 * Fuzzy-similarity candidate generation.
 *
 * Candidates are blocked by the first {@link SIMILARITY_PREFIX_LENGTH}
 * comparison characters and, inside a block, only the
 * {@link SIMILARITY_WINDOW} lexicographic neighbours of each identifier are
 * compared. Both bounds are cheap and keep a 10,000-identifier scan linear-ish.
 * False-negative risk: a similar pair whose prefixes differ, or that is more
 * than `SIMILARITY_WINDOW` entries apart in lexicographic order inside its
 * prefix block, is not compared. Exact, leading-zero and confusable classes are
 * found through their own complete buckets before this stage.
 */
const SIMILARITY_PREFIX_LENGTH = 4
const SIMILARITY_WINDOW = 8

/** Cap on distinct comparison strings used for confusable hint pairing. */
const MAX_HINT_COMPARISONS = 8

function mergeTolerance(partial?: Partial<ReconciliationTolerance>): ReconciliationTolerance {
  return { ...DEFAULT_RECONCILIATION_TOLERANCE, ...partial }
}

function hasUsableNumber(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Canonical key for exact parcel-number collisions.
 *
 * Conservative on purpose: Unicode NFKC, trim, collapse internal whitespace and
 * case-fold. Separators and leading zeros are preserved, so "012" and "12" are
 * never exact duplicates and "A-12" and "A 12" only produce a near-duplicate
 * suggestion.
 */
export function canonicalParcelNumberKey(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase()
}

/**
 * Comparison-only normalisation for near-duplicate suggestions: Unicode NFKC,
 * trim, case-fold and removal of the configured separators. The original string
 * is always preserved in the issue.
 */
export function normalizeIdentifierForComparison(
  value: string,
  separators: readonly string[] = DEFAULT_IDENTIFIER_SEPARATORS,
): string {
  const separatorSet = new Set(separators)
  const normalized = value.normalize('NFKC').trim().toUpperCase()
  let result = ''
  for (const char of normalized) {
    if (!separatorSet.has(char)) result += char
  }
  return result
}

function stripLeadingZeros(value: string): string {
  return value.replace(/(^|\D)0+(?=\d)/g, '$1')
}

function confusableFold(value: string): string {
  let result = ''
  for (const char of value) {
    if (char === 'O') result += '0'
    else if (char === 'I' || char === 'L') result += '1'
    else if (char === 'S') result += '5'
    else result += char
  }
  return result
}

function confusableHints(a: string, b: string): string[] {
  const hints: string[] = []
  for (const group of CONFUSABLE_GROUPS) {
    const aChars = new Set([...a].filter(char => group.chars.includes(char)))
    const bChars = new Set([...b].filter(char => group.chars.includes(char)))
    if (aChars.size === 0 || bChars.size === 0) continue
    const differs =
      [...aChars].some(char => !bChars.has(char)) || [...bChars].some(char => !aChars.has(char))
    if (differs) hints.push(group.hint)
  }
  return hints
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current: number[] = [i]
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution)
    }
    previous = current
  }
  return previous[b.length]
}

/** Union-find used to keep one issue per connected duplicate group. */
class DisjointSet {
  private readonly parent: number[]
  private readonly rank: number[]

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index)
    this.rank = new Array<number>(size).fill(0)
  }

  find(value: number): number {
    let root = value
    while (this.parent[root] !== root) root = this.parent[root]
    let current = value
    while (this.parent[current] !== root) {
      const next = this.parent[current]
      this.parent[current] = root
      current = next
    }
    return root
  }

  union(a: number, b: number): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA === rootB) return
    if (this.rank[rootA] < this.rank[rootB]) this.parent[rootA] = rootB
    else if (this.rank[rootA] > this.rank[rootB]) this.parent[rootB] = rootA
    else {
      this.parent[rootB] = rootA
      this.rank[rootA]++
    }
  }
}

interface ParcelNumberGroup {
  groupKey: string
  canonicalKey: string
  scope: 'block' | 'project'
  blockId: string | null
  originals: string[]
  sourceIds: string[]
}

/**
 * Exact parcel-number collisions.
 *
 * Uniqueness scope is the block when `scopeByBlock` is enabled *and* the record
 * has a block id; otherwise it is project-wide. Missing/blank numbers are not
 * judged and are not reported as passed. One blocking issue is emitted per
 * colliding group; nothing is renumbered.
 */
export function findDuplicateParcelNumbers(
  records: ParcelSourceRecord[],
  options: { scopeByBlock?: boolean } = {},
): DetectionResult {
  const groups = new Map<string, ParcelNumberGroup>()

  for (const record of records) {
    const number = record.parcelNumber
    if (!hasUsableNumber(number)) continue
    const canonicalKey = canonicalParcelNumberKey(number)
    const blockId =
      typeof record.blockId === 'string' && record.blockId.trim().length > 0
        ? record.blockId.trim()
        : null
    const scope: 'block' | 'project' = options.scopeByBlock === true && blockId ? 'block' : 'project'
    const groupKey =
      scope === 'block'
        ? `block\u0000${blockId}\u0000${canonicalKey}`
        : `project\u0000${canonicalKey}`

    let group = groups.get(groupKey)
    if (!group) {
      group = { groupKey, canonicalKey, scope, blockId, originals: [], sourceIds: [] }
      groups.set(groupKey, group)
    }
    group.originals.push(number)
    group.sourceIds.push(record.sourceId)
  }

  const issues: DetectionIssue[] = []
  const colliding = [...groups.values()]
    .filter(group => group.sourceIds.length > 1)
    .sort((a, b) => a.groupKey.localeCompare(b.groupKey))

  for (const group of colliding) {
    const originals = [...new Set(group.originals)].sort()
    const scopeText =
      group.scope === 'block'
        ? `within block "${group.blockId}" (uniqueness scope: block)`
        : 'across the project (uniqueness scope: project)'
    issues.push(
      makeIssue({
        ruleCode: PARCEL_NUMBER_RULE,
        ruleVersion: RULE_VERSION,
        severity: 'blocking',
        message: `Parcel number ${originals.map(value => `"${value}"`).join(', ')} collides on ${
          group.sourceIds.length
        } source records ${scopeText}; canonical key "${group.canonicalKey}".`,
        sourceIds: group.sourceIds,
        metrics: {
          canonicalKey: group.canonicalKey,
          parcelNumbers: originals.join(' | '),
          recordCount: group.sourceIds.length,
          scope: group.scope,
          blockId: group.blockId,
        },
        nextAction:
          'Review the colliding records, confirm which parcel number is authoritative in the source register, then correct or re-allocate the number before parcel allocation; records are never renumbered automatically.',
        discriminator: group.groupKey,
      }),
    )
  }

  return { ruleCode: PARCEL_NUMBER_RULE, ruleVersion: RULE_VERSION, issues, notEvaluated: [] }
}

interface IdentifierCandidate {
  sourceId: string
  original: string
  comparison: string
  canonical: string
}

interface IdentifierPair {
  a: number
  b: number
  reasons: string[]
  hints: string[]
}

/**
 * Connect the distinct comparison strings of one exact bucket. Members that
 * share a comparison string are equivalent for grouping (each of them pairs
 * with every member of the other groups), so only the representatives need a
 * pair record; this keeps a bucket of thousands of identical strings linear
 * instead of quadratic.
 */
function collectComparisonGroupPairs(
  groups: Map<string, number[]>,
  dsu: DisjointSet,
  pairs: IdentifierPair[],
  reason: string,
  candidates: IdentifierCandidate[],
  withHints: boolean,
): void {
  const reps: number[] = []
  for (const indices of groups.values()) {
    for (const index of indices) dsu.union(indices[0], index)
    reps.push(indices[0])
  }
  for (let k = 1; k < reps.length; k++) {
    dsu.union(reps[0], reps[k])
    pairs.push({
      a: reps[0],
      b: reps[k],
      reasons: [reason],
      hints: withHints
        ? confusableHints(candidates[reps[0]].comparison, candidates[reps[k]].comparison)
        : [],
    })
  }
  if (!withHints) return
  // Extra hint coverage across distinct strings, bounded so a large bucket
  // cannot reintroduce quadratic work.
  const hintReps = reps.slice(0, MAX_HINT_COMPARISONS)
  for (let i = 1; i < hintReps.length; i++) {
    for (let j = i + 1; j < hintReps.length; j++) {
      const hints = confusableHints(
        candidates[hintReps[i]].comparison,
        candidates[hintReps[j]].comparison,
      )
      if (hints.length > 0) pairs.push({ a: hintReps[i], b: hintReps[j], reasons: [], hints })
    }
  }
}

/**
 * Near-duplicate identifier suggestions.
 *
 * Comparison-only normalisation (NFKC, trim, case-fold, separator removal) is
 * used to compare strings; the original strings are preserved. Leading-zero
 * variants are similar but never equal. Issues are advisory and never propose a
 * merge.
 */
export function findNearDuplicateIdentifiers(
  records: ParcelSourceRecord[],
  options: { tolerance?: Partial<ReconciliationTolerance> } = {},
): DetectionResult {
  const tolerance = mergeTolerance(options.tolerance)
  const threshold = Math.min(1, Math.max(0, tolerance.identifierSimilarity))

  const candidates: IdentifierCandidate[] = []
  for (const record of records) {
    const number = record.parcelNumber
    if (!hasUsableNumber(number)) continue
    candidates.push({
      sourceId: record.sourceId,
      original: number,
      comparison: normalizeIdentifierForComparison(number),
      canonical: canonicalParcelNumberKey(number),
    })
  }

  const dsu = new DisjointSet(candidates.length)
  const pairs: IdentifierPair[] = []

  // ── Cheap exact buckets ─────────────────────────────────────────────────
  // 1. Same comparison string: separator/case variants.
  const comparisonBuckets = new Map<string, number[]>()
  candidates.forEach((candidate, index) => {
    const bucket = comparisonBuckets.get(candidate.comparison) ?? []
    bucket.push(index)
    comparisonBuckets.set(candidate.comparison, bucket)
  })
  for (const bucket of comparisonBuckets.values()) {
    const canonicalGroups = new Map<string, number[]>()
    for (const index of bucket) {
      const group = canonicalGroups.get(candidates[index].canonical) ?? []
      group.push(index)
      canonicalGroups.set(candidates[index].canonical, group)
    }
    // A single canonical group is an exact duplicate, handled by the blocking rule.
    if (canonicalGroups.size < 2) continue
    const reps: number[] = []
    for (const group of canonicalGroups.values()) {
      for (const index of group) dsu.union(group[0], index)
      reps.push(group[0])
    }
    for (let k = 1; k < reps.length; k++) {
      dsu.union(reps[0], reps[k])
      pairs.push({ a: reps[0], b: reps[k], reasons: ['separator_or_case'], hints: [] })
    }
  }

  // 2. Same leading-zero-stripped form: leading-zero variants.
  const leadingBuckets = new Map<string, Map<string, number[]>>()
  candidates.forEach((candidate, index) => {
    const key = stripLeadingZeros(candidate.comparison)
    const groups = leadingBuckets.get(key) ?? new Map<string, number[]>()
    const group = groups.get(candidate.comparison) ?? []
    group.push(index)
    groups.set(candidate.comparison, group)
    leadingBuckets.set(key, groups)
  })
  for (const groups of leadingBuckets.values()) {
    if (groups.size < 2) continue
    collectComparisonGroupPairs(groups, dsu, pairs, 'leading_zero', candidates, false)
  }

  // 3. Same confusable-folded form: confusable variants.
  const confusableBuckets = new Map<string, Map<string, number[]>>()
  candidates.forEach((candidate, index) => {
    const key = confusableFold(candidate.comparison)
    const groups = confusableBuckets.get(key) ?? new Map<string, number[]>()
    const group = groups.get(candidate.comparison) ?? []
    group.push(index)
    groups.set(candidate.comparison, group)
    confusableBuckets.set(key, groups)
  })
  for (const groups of confusableBuckets.values()) {
    if (groups.size < 2) continue
    collectComparisonGroupPairs(groups, dsu, pairs, 'confusable', candidates, true)
  }

  // ── Fuzzy similarity: prefix blocking plus a bounded neighbourhood ─────
  const prefixBuckets = new Map<string, number[]>()
  candidates.forEach((candidate, index) => {
    const key = candidate.comparison.slice(0, SIMILARITY_PREFIX_LENGTH)
    const bucket = prefixBuckets.get(key) ?? []
    bucket.push(index)
    prefixBuckets.set(key, bucket)
  })
  for (const bucket of prefixBuckets.values()) {
    const sorted = [...bucket].sort((a, b) => {
      const byComparison = candidates[a].comparison.localeCompare(candidates[b].comparison)
      if (byComparison !== 0) return byComparison
      const byOriginal = candidates[a].original.localeCompare(candidates[b].original)
      return byOriginal !== 0 ? byOriginal : a - b
    })
    for (let position = 0; position < sorted.length; position++) {
      const end = Math.min(position + 1 + SIMILARITY_WINDOW, sorted.length)
      for (let other = position + 1; other < end; other++) {
        const a = candidates[sorted[position]]
        const b = candidates[sorted[other]]
        if (a.canonical === b.canonical) continue
        // Exact-bucket classes already own these pairs.
        if (a.comparison === b.comparison) continue
        if (stripLeadingZeros(a.comparison) === stripLeadingZeros(b.comparison)) continue
        if (confusableFold(a.comparison) === confusableFold(b.comparison)) continue
        const maxLength = Math.max(a.comparison.length, b.comparison.length)
        const minLength = Math.min(a.comparison.length, b.comparison.length)
        if (maxLength === 0 || maxLength - minLength > (1 - threshold) * maxLength) continue
        const similarity = 1 - levenshtein(a.comparison, b.comparison) / maxLength
        if (similarity < threshold) continue
        dsu.union(sorted[position], sorted[other])
        pairs.push({
          a: sorted[position],
          b: sorted[other],
          reasons: ['similarity'],
          hints: confusableHints(a.comparison, b.comparison),
        })
      }
    }
  }

  const byRoot = new Map<
    number,
    { members: Set<number>; reasons: Set<string>; hints: Set<string>; pairCount: number }
  >()
  for (const pair of pairs) {
    const root = dsu.find(pair.a)
    let group = byRoot.get(root)
    if (!group) {
      group = { members: new Set<number>(), reasons: new Set<string>(), hints: new Set<string>(), pairCount: 0 }
      byRoot.set(root, group)
    }
    group.members.add(pair.a)
    group.members.add(pair.b)
    group.pairCount++
    for (const reason of pair.reasons) group.reasons.add(reason)
    for (const hint of pair.hints) group.hints.add(hint)
  }

  const issues: DetectionIssue[] = []
  const components = [...byRoot.values()].sort((a, b) => {
    const aKey = [...a.members].map(index => candidates[index].original).sort().join('\u0000')
    const bKey = [...b.members].map(index => candidates[index].original).sort().join('\u0000')
    return aKey.localeCompare(bKey)
  })

  for (const group of components) {
    const originals = [...new Set([...group.members].map(index => candidates[index].original))].sort()
    const sourceIds = [...new Set([...group.members].map(index => candidates[index].sourceId))]
    const reasons = [...group.reasons].sort()
    const hints = [...group.hints].sort()
    issues.push(
      makeIssue({
        ruleCode: NEAR_IDENTIFIER_RULE,
        ruleVersion: RULE_VERSION,
        severity: 'advisory',
        message: `Identifier variants ${originals
          .map(value => `"${value}"`)
          .join(', ')} are similar (${reasons.join(', ')}) but not identical; these are suggestions only.`,
        sourceIds,
        metrics: {
          identifiers: originals.join(' | '),
          reasons: reasons.join(' | '),
          confusableHints: hints.length > 0 ? hints.join(' | ') : null,
          pairCount: group.pairCount,
          recordCount: sourceIds.length,
        },
        nextAction:
          'Review the suggested identifier variants, confirm the authoritative parcel number in the source register, then correct or re-allocate the identifier; records are left unchanged.',
        discriminator: `near\u0000${originals.join('\u0000')}`,
      }),
    )
  }

  return { ruleCode: NEAR_IDENTIFIER_RULE, ruleVersion: RULE_VERSION, issues, notEvaluated: [] }
}

interface PointEntry {
  order: number
  input: DuplicatePointInput
  x: number
  y: number
  pointId: string | null
  epoch: string | null
}

interface PointPair {
  a: number
  b: number
  distance: number
}

function coordinateLabel(entry: PointEntry): string {
  return `${entry.x},${entry.y}`
}

function uniquePointIds(entries: PointEntry[]): string[] {
  return [...new Set(entries.map(entry => entry.pointId).filter((id): id is string => id !== null))].sort()
}

function exactPointIssue(pointId: string, group: PointEntry[]): DetectionIssue {
  const sourceIds = group.map(entry => entry.input.sourceId)
  const coordinates = [...new Set(group.map(coordinateLabel))].sort()
  const epochs = [...new Set(group.map(entry => entry.epoch).filter((epoch): epoch is string => epoch !== null))].sort()
  return makeIssue({
    ruleCode: POINT_RULE,
    ruleVersion: RULE_VERSION,
    severity: 'blocking',
    message: `Point identity "${pointId}" appears on ${sourceIds.length} source records with the same epoch ${
      epochs.length > 0 ? `("${epochs.join(', ')}")` : '(epoch unspecified)'
    }; this is an exact point duplicate.`,
    sourceIds,
    metrics: {
      kind: 'exact_point_duplicate',
      pointId,
      coordinates: coordinates.join(' | '),
      epochs: epochs.length > 0 ? epochs.join(' | ') : null,
      recordCount: sourceIds.length,
    },
    nextAction:
      'Confirm which record is authoritative, then remove or re-identify the duplicate point in the source register; no record is deleted automatically.',
    discriminator: `exact\u0000${pointId}\u0000${epochs.join('|')}`,
  })
}

function acrossEpochPointIssue(members: PointEntry[], epochs: [string, string]): DetectionIssue {
  const sourceIds = members.map(entry => entry.input.sourceId)
  const coordinates = [...new Set(members.map(coordinateLabel))].sort()
  const pointIds = uniquePointIds(members)
  return makeIssue({
    ruleCode: POINT_RULE,
    ruleVersion: RULE_VERSION,
    severity: 'advisory',
    message: `Points at ${coordinates.join(' | ')} coincide but belong to different epochs ("${epochs[0]}" and "${
      epochs[1]
    }"); this is a coincident coordinate across epochs, not a duplicate record.`,
    sourceIds,
    metrics: {
      kind: 'coincident_across_epochs',
      pointIds: pointIds.length > 0 ? pointIds.join(' | ') : null,
      coordinates: coordinates.join(' | '),
      epochs: `${epochs[0]} | ${epochs[1]}`,
      recordCount: sourceIds.length,
    },
    nextAction:
      'Confirm the epoch of each observation and keep both epochs as separate observations; correct the epoch metadata only if it is wrong.',
    discriminator: `across\u0000${epochs.join('|')}\u0000${coordinates.join('|')}\u0000${pointIds.join('|')}`,
  })
}

function nearPointIssue(members: PointEntry[], pairs: PointPair[], toleranceM: number): DetectionIssue {
  const sourceIds = members.map(entry => entry.input.sourceId)
  const coordinates = [...new Set(members.map(coordinateLabel))].sort()
  const pointIds = uniquePointIds(members)
  const maxDistance = pairs.reduce((max, pair) => Math.max(max, pair.distance), 0)
  return makeIssue({
    ruleCode: POINT_RULE,
    ruleVersion: RULE_VERSION,
    severity: 'advisory',
    message: `Points at ${coordinates.join(' | ')} (point ids: ${
      pointIds.join(', ') || 'none'
    }) lie within ${toleranceM} m of each other across different point identities; review whether they represent the same physical point.`,
    sourceIds,
    metrics: {
      kind: 'near_duplicate_point',
      pointIds: pointIds.length > 0 ? pointIds.join(' | ') : null,
      coordinates: coordinates.join(' | '),
      maxDistanceM: maxDistance,
      proximityM: toleranceM,
      recordCount: sourceIds.length,
    },
    nextAction:
      'Confirm whether the points are the same physical point, then re-identify or adjust the coordinates in the source register; no records are combined automatically.',
    discriminator: `near\u0000${coordinates.join('|')}\u0000${pointIds.join('|')}`,
  })
}

/**
 * Duplicate point detection.
 *
 * Three distinct outcomes are kept apart:
 * - the same stable `pointId` on several records: exact record duplicate, blocking;
 * - different point identities within `vertexProximityM`: near duplicate, advisory;
 * - the same coordinates in two different epochs: coincident across epochs,
 *   advisory (never reported as a duplicate of each other).
 *
 * Non-finite coordinates are not judged. Candidate pairs are found through the
 * shared `SpatialRTree`, not by comparing every pair, so large inputs stay
 * sub-quadratic when points are spread out.
 */
export function findDuplicatePoints(
  points: DuplicatePointInput[],
  options: { tolerance?: Partial<ReconciliationTolerance> } = {},
): DetectionResult {
  const toleranceM = Math.max(0, mergeTolerance(options.tolerance).vertexProximityM)
  const entries: PointEntry[] = []
  const invalidSourceIds: string[] = []

  for (const input of points) {
    if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) {
      invalidSourceIds.push(input.sourceId)
      continue
    }
    entries.push({
      order: entries.length,
      input,
      x: input.x,
      y: input.y,
      pointId:
        typeof input.pointId === 'string' && input.pointId.trim().length > 0
          ? input.pointId.trim()
          : null,
      epoch:
        typeof input.epoch === 'string' && input.epoch.trim().length > 0
          ? input.epoch.trim()
          : null,
    })
  }

  const notEvaluated: NotEvaluatedInput[] =
    invalidSourceIds.length > 0
      ? [
          {
            reason:
              'Point coordinate is not finite (NaN or Infinity); the point cannot be compared with any other point.',
            sourceIds: [...new Set(invalidSourceIds)].sort(),
          },
        ]
      : []

  const issues: DetectionIssue[] = []

  // ── 1. Same stable pointId ────────────────────────────────────────────────
  const byPointId = new Map<string, PointEntry[]>()
  for (const entry of entries) {
    if (!entry.pointId) continue
    const group = byPointId.get(entry.pointId) ?? []
    group.push(entry)
    byPointId.set(entry.pointId, group)
  }

  for (const [pointId, group] of [...byPointId.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) continue
    const knownEpochs = [
      ...new Set(group.map(entry => entry.epoch).filter((epoch): epoch is string => epoch !== null)),
    ].sort()

    if (knownEpochs.length <= 1) {
      issues.push(exactPointIssue(pointId, group))
      continue
    }

    const byEpoch = new Map<string, PointEntry[]>()
    for (const entry of group) {
      const key = entry.epoch ?? ''
      const partition = byEpoch.get(key) ?? []
      partition.push(entry)
      byEpoch.set(key, partition)
    }
    for (const partition of [...byEpoch.values()].sort((a, b) =>
      (a[0].epoch ?? '').localeCompare(b[0].epoch ?? ''),
    )) {
      if (partition.length > 1) issues.push(exactPointIssue(pointId, partition))
    }
    for (let i = 0; i < knownEpochs.length; i++) {
      for (let j = i + 1; j < knownEpochs.length; j++) {
        const first = byEpoch.get(knownEpochs[i]) ?? []
        const second = byEpoch.get(knownEpochs[j]) ?? []
        if (first.length > 0 && second.length > 0) {
          issues.push(acrossEpochPointIssue([...first, ...second], [knownEpochs[i], knownEpochs[j]]))
        }
      }
    }
  }

  // ── 2/3. Coordinate proximity through the spatial index ───────────────────
  const tree = new SpatialRTree<PointEntry>()
  tree.load(
    entries.map(entry => ({
      minX: entry.x,
      minY: entry.y,
      maxX: entry.x,
      maxY: entry.y,
      data: entry,
    })),
  )

  const seenPairs = new Set<string>()
  const nearPairs: PointPair[] = []
  const acrossByEpoch = new Map<string, { epochs: [string, string]; pairs: PointPair[] }>()

  for (const entry of entries) {
    const hits = tree.search({
      minX: entry.x - toleranceM,
      minY: entry.y - toleranceM,
      maxX: entry.x + toleranceM,
      maxY: entry.y + toleranceM,
    })
    for (const hit of hits) {
      const other = hit.data
      if (other.order === entry.order) continue
      const a = Math.min(entry.order, other.order)
      const b = Math.max(entry.order, other.order)
      const pairKey = `${a}:${b}`
      if (seenPairs.has(pairKey)) continue
      seenPairs.add(pairKey)

      const dx = entry.x - other.x
      const dy = entry.y - other.y
      const distance = Math.hypot(dx, dy)
      if (distance > toleranceM) continue
      // Same stable identity is already reported as an exact duplicate.
      if (entry.pointId && other.pointId && entry.pointId === other.pointId) continue

      if (entry.epoch && other.epoch && entry.epoch !== other.epoch) {
        const epochs = [entry.epoch, other.epoch].sort() as [string, string]
        const epochKey = epochs.join('\u0000')
        let group = acrossByEpoch.get(epochKey)
        if (!group) {
          group = { epochs, pairs: [] }
          acrossByEpoch.set(epochKey, group)
        }
        group.pairs.push({ a, b, distance })
      } else {
        nearPairs.push({ a, b, distance })
      }
    }
  }

  if (nearPairs.length > 0) {
    const dsu = new DisjointSet(entries.length)
    for (const pair of nearPairs) dsu.union(pair.a, pair.b)
    const byRoot = new Map<number, { members: Set<number>; pairs: PointPair[] }>()
    for (const pair of nearPairs) {
      const root = dsu.find(pair.a)
      let group = byRoot.get(root)
      if (!group) {
        group = { members: new Set<number>(), pairs: [] }
        byRoot.set(root, group)
      }
      group.members.add(pair.a)
      group.members.add(pair.b)
      group.pairs.push(pair)
    }
    for (const group of [...byRoot.values()].sort(
      (a, b) =>
        [...a.members].map(index => coordinateLabel(entries[index])).sort().join('|').localeCompare(
          [...b.members].map(index => coordinateLabel(entries[index])).sort().join('|'),
        ),
    )) {
      issues.push(
        nearPointIssue(
          [...group.members].sort((a, b) => a - b).map(index => entries[index]),
          group.pairs,
          toleranceM,
        ),
      )
    }
  }

  for (const { epochs, pairs } of [...acrossByEpoch.values()].sort((a, b) =>
    a.epochs.join('|').localeCompare(b.epochs.join('|')),
  )) {
    const dsu = new DisjointSet(entries.length)
    for (const pair of pairs) dsu.union(pair.a, pair.b)
    const byRoot = new Map<number, Set<number>>()
    for (const pair of pairs) {
      const root = dsu.find(pair.a)
      let members = byRoot.get(root)
      if (!members) {
        members = new Set<number>()
        byRoot.set(root, members)
      }
      members.add(pair.a)
      members.add(pair.b)
    }
    for (const members of [...byRoot.values()].sort(
      (a, b) =>
        [...a].map(index => coordinateLabel(entries[index])).sort().join('|').localeCompare(
          [...b].map(index => coordinateLabel(entries[index])).sort().join('|'),
        ),
    )) {
      issues.push(
        acrossEpochPointIssue(
          [...members].sort((a, b) => a - b).map(index => entries[index]),
          epochs,
        ),
      )
    }
  }

  issues.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'blocking' ? -1 : 1
    return a.issueId.localeCompare(b.issueId)
  })

  return { ruleCode: POINT_RULE, ruleVersion: RULE_VERSION, issues, notEvaluated }
}
