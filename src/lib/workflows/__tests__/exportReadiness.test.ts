// SW-006 — fail-closed export readiness.
//
// The decision layer is the only place that decides whether a final export
// may be issued. These tests pin the fail-closed contract: a missing,
// stale, running, skipped, warning, failed or unknown result never unblocks
// a final export, and a draft never becomes a register entry.

import {
  decideExportRequest,
  evaluateExportReadiness,
  type ExportReadinessInput,
} from '../exportReadiness'

const readyInput = (): ExportReadinessInput => ({
  surveyType: 'cadastral',
  workflowStep: 6,
  submissionStepIndex: 6,
  quality: { state: 'passed' },
  qualityFingerprint: 'fingerprint-current',
  reviewOutcome: { outcome: 'passed', evidenceFingerprint: 'fingerprint-current' },
  statutory: { passed: true, violations: [] },
  crsDeclared: true,
})

const blockerIds = (input: ExportReadinessInput) =>
  evaluateExportReadiness(input).blockers.map(blocker => blocker.id)

test('a fully evidenced project is ready for a final export', () => {
  const readiness = evaluateExportReadiness(readyInput())
  expect(readiness.ready).toBe(true)
  expect(readiness.blockers).toEqual([])
})

test('an empty evidence list blocks: nothing counts as a pass', () => {
  const blockers = blockerIds({
    ...readyInput(),
    quality: { state: 'unknown' },
    qualityFingerprint: null,
    reviewOutcome: null,
  })
  expect(blockers).toContain('quality_not_passed')
  expect(blockers).toContain('review_outcome_missing')
})

test.each(['failed', 'warn', 'unknown', 'running', 'skipped'] as const)(
  'quality evidence in state %s blocks the final export',
  state => {
    expect(blockerIds({ ...readyInput(), quality: { state } })).toContain('quality_not_passed')
  },
)

test('a recorded detail is preferred over the generic quality message', () => {
  const readiness = evaluateExportReadiness({
    ...readyInput(),
    quality: { state: 'failed', detail: 'Traverse closure is 0.42 m.' },
  })
  expect(readiness.blockers.find(blocker => blocker.id === 'quality_not_passed')?.message).toBe(
    'Traverse closure is 0.42 m.',
  )
})

test('a review outcome recorded against older evidence is stale and blocks', () => {
  const blockers = blockerIds({
    ...readyInput(),
    reviewOutcome: { outcome: 'passed', evidenceFingerprint: 'fingerprint-older' },
  })
  expect(blockers).toContain('review_outcome_stale')
  expect(blockers).not.toContain('review_outcome_missing')
})

test('an acknowledged failure is a recorded decision, never a successful result', () => {
  const blockers = blockerIds({
    ...readyInput(),
    reviewOutcome: { outcome: 'failed_acknowledged', evidenceFingerprint: 'fingerprint-current' },
  })
  expect(blockers).toContain('review_outcome_failed')
})

test('a review outcome without a current fingerprint cannot match', () => {
  const blockers = blockerIds({
    ...readyInput(),
    qualityFingerprint: null,
    reviewOutcome: { outcome: 'passed', evidenceFingerprint: 'fingerprint-current' },
  })
  expect(blockers).toContain('review_outcome_stale')
})

test('an unresolved survey type blocks', () => {
  expect(blockerIds({ ...readyInput(), surveyType: null })).toContain('survey_type_unresolved')
  expect(blockerIds({ ...readyInput(), surveyType: '   ' })).toContain('survey_type_unresolved')
})

test('an undeclared coordinate reference system blocks', () => {
  expect(blockerIds({ ...readyInput(), crsDeclared: false })).toContain('crs_undeclared')
})

test('a failed statutory gate blocks and names the first blocking violation', () => {
  const readiness = evaluateExportReadiness({
    ...readyInput(),
    statutory: { passed: false, violations: ['Traverse does not close.', 'Licence missing.'] },
  })
  const blocker = readiness.blockers.find(candidate => candidate.id === 'statutory_not_passed')
  expect(blocker?.message).toContain('Traverse does not close.')
  expect(blocker?.message).toContain('2 blocking issue(s)')
})

test('a statutory gate that did not pass without a message still blocks', () => {
  const readiness = evaluateExportReadiness({
    ...readyInput(),
    statutory: { passed: false, violations: [] },
  })
  expect(readiness.blockers.find(blocker => blocker.id === 'statutory_not_passed')?.message).toBe(
    'The statutory validation gate has not passed.',
  )
})

test('a project that has not reached its registered submission step blocks', () => {
  expect(blockerIds({ ...readyInput(), workflowStep: 4 })).toContain('workflow_incomplete')
})

test('an unknown workflow position blocks', () => {
  expect(blockerIds({ ...readyInput(), workflowStep: null })).toContain('workflow_state_unknown')
  expect(blockerIds({ ...readyInput(), submissionStepIndex: null })).toContain('workflow_state_unknown')
})

test('a final export is refused while any gate is unresolved', () => {
  const readiness = evaluateExportReadiness({ ...readyInput(), quality: { state: 'running' } })
  const decision = decideExportRequest({ mode: 'final', readiness })
  expect(decision.allowed).toBe(false)
  expect(decision.registerAsDeliverable).toBe(false)
  expect(decision.watermarkAsDraft).toBe(false)
  expect(decision.blockers.length).toBeGreaterThan(0)
})

test('a ready final export is issued and registered as a deliverable', () => {
  const readiness = evaluateExportReadiness(readyInput())
  const decision = decideExportRequest({ mode: 'final', readiness })
  expect(decision).toMatchObject({
    allowed: true,
    registerAsDeliverable: true,
    watermarkAsDraft: false,
    blockers: [],
  })
})

test('a draft is always allowed, always watermarked and never a deliverable', () => {
  const readiness = evaluateExportReadiness({ ...readyInput(), quality: { state: 'failed' } })
  const decision = decideExportRequest({ mode: 'draft', readiness })
  expect(decision).toMatchObject({
    allowed: true,
    registerAsDeliverable: false,
    watermarkAsDraft: true,
  })
  expect(decision.blockers).toHaveLength(readiness.blockers.length)
})
