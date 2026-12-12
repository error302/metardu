import {
  buildScalableCadastralFixture,
  buildSmallCadastralFixture,
  FIXTURE_RULE_CODES,
} from '../fixtures/cadastralBenchmark'
import { runCadastralReconciliation } from '../scan'
import { RULE_CODES } from '../types'

/** Rules with a detector in this slice. Anything else is explicitly pending. */
const COVERED_RULES: ReadonlySet<string> = new Set([
  RULE_CODES.exactPolygon,
  RULE_CODES.nearPolygon,
  RULE_CODES.parcelNumber,
  RULE_CODES.nearIdentifier,
])

describe('cadastral reconciliation benchmark', () => {
  it('finds every seeded defect in the small fixture for the implemented rules', () => {
    const fixture = buildSmallCadastralFixture()
    const scan = runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })

    for (const expected of fixture.groundTruth.expected) {
      if (expected.ruleCode === FIXTURE_RULE_CODES.degenerateRing) {
        // A degenerate ring is an input a rule cannot judge, never a silent pass.
        expect(scan.notEvaluated.some(entry => expected.sourceIds.every(id => entry.sourceIds.includes(id)))).toBe(true)
        continue
      }
      if (!COVERED_RULES.has(expected.ruleCode)) continue
      const found = scan.issues.some(
        issue => issue.ruleCode === expected.ruleCode && expected.sourceIds.every(id => issue.sourceIds.includes(id)),
      )
      expect({ rule: expected.ruleCode, sourceIds: expected.sourceIds, found }).toEqual({
        rule: expected.ruleCode,
        sourceIds: expected.sourceIds,
        found: true,
      })
    }
  })

  it('does not report the fixture\'s legitimate groups', () => {
    const fixture = buildSmallCadastralFixture()
    const scan = runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })

    for (const legitimate of fixture.groundTruth.legitimate) {
      const falselyFlagged = scan.issues.filter(issue =>
        legitimate.sourceIds.every(id => issue.sourceIds.includes(id)),
      )
      expect({ note: legitimate.note, falselyFlagged }).toEqual({ note: legitimate.note, falselyFlagged: [] })
    }
  })

  it('is deterministic: repeated scans produce the same issue ids', () => {
    const fixture = buildSmallCadastralFixture()
    const first = runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })
    const second = runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })

    expect(second.issues.map(issue => issue.issueId)).toEqual(first.issues.map(issue => issue.issueId))
  })

  it('does not mutate the source records', () => {
    const fixture = buildSmallCadastralFixture()
    const before = JSON.stringify(fixture.records)
    runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })
    expect(JSON.stringify(fixture.records)).toBe(before)
  })

  it.each([500, 5000])('completes a %i-lot scan without quadratic blow-up', size => {
    const fixture = buildScalableCadastralFixture(size)
    const started = Date.now()
    const scan = runCadastralReconciliation({ records: fixture.records, scopeByBlock: true })
    const elapsed = Date.now() - started

    // Generous bound: an all-pairs implementation at 5000 records is tens of
    // millions of pair evaluations and blows past this by orders of magnitude.
    expect(elapsed).toBeLessThan(15_000)
    expect(scan.issues.length).toBeGreaterThan(0)
  })
})
