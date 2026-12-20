/**
 * Cadastral reconciliation scan (directive §5.3, §5.9).
 *
 * Composes the independent detectors into one project-wide pass. It reports
 * exceptions only: nothing is renumbered, merged or rewritten, and a rule that
 * could not evaluate its input is surfaced separately from a rule that passed.
 */

import { findExactDuplicatePolygons, findNearDuplicatePolygons } from './geometryDuplicates'
import { findDuplicateParcelNumbers, findNearDuplicateIdentifiers } from './identifierDuplicates'
import {
  findDegenerateRings,
  findInteriorOverlaps,
  findMissingParcelNumbers,
  findSliverGaps,
} from './topologyDetectors'
import type {
  DetectionIssue,
  DetectionResult,
  NotEvaluatedInput,
  ParcelSourceRecord,
  ReconciliationTolerance,
} from './types'

export interface CadastralScanInput {
  records: ParcelSourceRecord[]
  tolerance?: Partial<ReconciliationTolerance>
  /** Enforce parcel-number uniqueness per block when a block id is present. */
  scopeByBlock?: boolean
}

export interface CadastralScanResult {
  results: DetectionResult[]
  /** All issues, deduplicated by stable id and deterministically ordered. */
  issues: DetectionIssue[]
  /** Inputs a rule could not judge, tagged with their rule. */
  notEvaluated: Array<NotEvaluatedInput & { ruleCode: string }>
  byRule: Record<string, { issues: number; notEvaluated: number }>
}

/**
 * Run every detector and merge the results. Pure: the input records are not mutated.
 *
 * Duplicate pairs are passed to the topology detectors so a single
 * representation conflict (for example a shifted copy of the same parcel) is
 * not reported a second time as an overlap or sliver gap.
 */
export function runCadastralReconciliation(input: CadastralScanInput): CadastralScanResult {
  const exactDuplicates = findExactDuplicatePolygons(input.records)
  const nearDuplicates = findNearDuplicatePolygons(input.records, { tolerance: input.tolerance })

  const ignoredPairs: Array<[string, string]> = []
  for (const issue of [...exactDuplicates.issues, ...nearDuplicates.issues]) {
    for (let i = 0; i < issue.sourceIds.length; i++) {
      for (let j = i + 1; j < issue.sourceIds.length; j++) {
        ignoredPairs.push([issue.sourceIds[i], issue.sourceIds[j]])
      }
    }
  }

  const results: DetectionResult[] = [
    exactDuplicates,
    nearDuplicates,
    findDuplicateParcelNumbers(input.records, { scopeByBlock: input.scopeByBlock }),
    findNearDuplicateIdentifiers(input.records, { tolerance: input.tolerance }),
    findDegenerateRings(input.records),
    findMissingParcelNumbers(input.records),
    findInteriorOverlaps(input.records, { tolerance: input.tolerance, ignoredPairs }),
    findSliverGaps(input.records, { tolerance: input.tolerance, ignoredPairs }),
  ]

  const byId = new Map<string, DetectionIssue>()
  for (const issue of results.flatMap(result => result.issues)) {
    if (!byId.has(issue.issueId)) byId.set(issue.issueId, issue)
  }
  const issues = [...byId.values()].sort(
    (a, b) =>
      a.ruleCode.localeCompare(b.ruleCode) ||
      a.sourceIds.join('\u0000').localeCompare(b.sourceIds.join('\u0000')) ||
      a.issueId.localeCompare(b.issueId),
  )

  const notEvaluated = results.flatMap(result =>
    result.notEvaluated.map(entry => ({ ...entry, ruleCode: result.ruleCode })),
  )

  const byRule: CadastralScanResult['byRule'] = {}
  for (const result of results) {
    byRule[result.ruleCode] = {
      issues: issues.filter(issue => issue.ruleCode === result.ruleCode).length,
      notEvaluated: notEvaluated.filter(entry => entry.ruleCode === result.ruleCode).length,
    }
  }

  return { results, issues, notEvaluated, byRule }
}
