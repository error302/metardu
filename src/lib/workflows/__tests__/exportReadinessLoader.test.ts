// SW-006 — export readiness assembly.
//
// The loader turns the product's own recorded evidence into the decision
// layer's input. Every read that fails must become an explicit unknown
// state, and a conflicting or stale review revision must never be read as a
// successful result.

import {
  loadExportReadiness,
  qualityEvidenceState,
  submissionStepIndex,
} from '../exportReadinessLoader'
import {
  computeEvidenceFingerprint,
  type ProjectWorkflowEvidence,
  type QualityEvidence,
} from '../projectWorkflowEvidence'
import type { ProjectWorkflowData } from '../projectWorkflowEngine'
import type { StatutoryGateResult } from '@/lib/validation/statutoryGate'

const projectId = '33333333-3333-4333-8333-333333333333'
const passFingerprint = computeEvidenceFingerprint({
  kind: 'quality_check',
  checkId: '44444444-4444-4444-8444-444444444444',
  status: 'pass',
  score: null,
})

const workflowData = (overrides: Partial<ProjectWorkflowData> = {}): ProjectWorkflowData => ({
  id: projectId,
  name: 'Synthetic survey',
  surveyType: 'engineering',
  location: 'Nairobi',
  utmZone: 37,
  hemisphere: 'S',
  currentStep: 6,
  maxUnlocked: 6,
  pointCount: 12,
  fieldbookEntryCount: 4,
  hasComputationResults: true,
  toleranceCheckPassed: true,
  toleranceAcknowledged: false,
  hasDeedPlan: true,
  hasSubmissionPackage: true,
  ...overrides,
})

const passedGate = (): StatutoryGateResult => ({
  passed: true,
  violations: [],
  profile: 'cadastral',
  evaluatedAt: '2026-12-08T00:00:00.000Z',
  ruleVersion: 'test',
  summary: { block: 0, warn: 0, info: 0, total: 0 },
})

const blockedGate = (): StatutoryGateResult => ({
  ...passedGate(),
  passed: false,
  violations: [
    {
      rule: 'survey_regs_1994.traverse_linear_closure',
      source: 'survey_regs_1994',
      severity: 'block',
      assessment: 'FAIL',
      message: 'Traverse does not close.',
    },
  ],
  summary: { block: 1, warn: 0, info: 0, total: 1 },
})

const evidence = (overrides: Partial<ProjectWorkflowEvidence> = {}): ProjectWorkflowEvidence => ({
  data: workflowData(),
  quality: { kind: 'quality_check', checkId: 'check-1', status: 'pass', score: null, fingerprint: passFingerprint },
  reviewOutcome: {
    id: 'outcome-1',
    project_id: projectId,
    quality_check_id: 'check-1',
    outcome: 'passed',
    evidence_fingerprint: passFingerprint,
    reviewer_id: 'reviewer-1',
    acknowledgement_reason: null,
    created_at: '2026-12-08T00:00:00.000Z',
  },
  workflowStep: 6,
  ...overrides,
})

test('a project with current passing evidence is ready', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => evidence(),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.ready).toBe(true)
  expect(result.evidence).toMatchObject({
    surveyType: 'engineering',
    qualityState: 'passed',
    reviewOutcome: 'passed',
    statutoryPassed: true,
    crsDeclared: true,
  })
})

test('a failed workflow-evidence read blocks instead of reading as empty-ok', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => {
        throw new Error('database unavailable')
      },
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.ready).toBe(false)
  const ids = result.readiness.blockers.map(blocker => blocker.id)
  expect(ids).toContain('quality_not_passed')
  expect(ids).toContain('review_outcome_missing')
  expect(ids).toContain('workflow_state_unknown')
})

test('an unreadable statutory gate blocks instead of passing silently', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => evidence(),
      evaluateStatutory: async () => {
        throw new Error('gate unavailable')
      },
    },
  )
  expect(result.readiness.ready).toBe(false)
  expect(result.readiness.blockers.map(blocker => blocker.id)).toContain('statutory_not_passed')
})

test('a blocking statutory violation is reported with its message', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => evidence(),
      evaluateStatutory: async () => ({ gate: blockedGate() }),
    },
  )
  const blocker = result.readiness.blockers.find(candidate => candidate.id === 'statutory_not_passed')
  expect(blocker?.message).toContain('Traverse does not close.')
})

test('a stale review revision does not unlock the export', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () =>
        evidence({
          reviewOutcome: {
            id: 'outcome-old',
            project_id: projectId,
            quality_check_id: 'check-1',
            outcome: 'passed',
            evidence_fingerprint: 'a-fingerprint-from-earlier-evidence',
            reviewer_id: 'reviewer-1',
            acknowledgement_reason: null,
            created_at: '2026-12-01T00:00:00.000Z',
          },
        }),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.ready).toBe(false)
  expect(result.readiness.blockers.map(blocker => blocker.id)).toContain('review_outcome_stale')
})

test('a conflicting acknowledgement recorded against a passing result still blocks', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () =>
        evidence({
          reviewOutcome: {
            id: 'outcome-newer',
            project_id: projectId,
            quality_check_id: 'check-1',
            outcome: 'failed_acknowledged',
            evidence_fingerprint: passFingerprint,
            reviewer_id: 'reviewer-2',
            acknowledgement_reason: 'Documented site constraint.',
            created_at: '2026-12-09T00:00:00.000Z',
          },
        }),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.ready).toBe(false)
  expect(result.readiness.blockers.map(blocker => blocker.id)).toContain('review_outcome_failed')
})

test('an unresolved survey type blocks and keeps the submission step unknown', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => evidence({ data: workflowData({ surveyType: 'mystery' }) }),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  const ids = result.readiness.blockers.map(blocker => blocker.id)
  expect(ids).toContain('survey_type_unresolved')
  expect(result.evidence.submissionStepIndex).toBeNull()
})

test('an undeclared coordinate reference system blocks', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: false },
    {
      loadWorkflowEvidence: async () => evidence(),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.blockers.map(blocker => blocker.id)).toContain('crs_undeclared')
})

test('a project that has not reached its submission step blocks', async () => {
  const result = await loadExportReadiness(
    projectId,
    { crsDeclared: true },
    {
      loadWorkflowEvidence: async () => evidence({ workflowStep: 4, data: workflowData({ currentStep: 4 }) }),
      evaluateStatutory: async () => ({ gate: passedGate() }),
    },
  )
  expect(result.readiness.blockers.map(blocker => blocker.id)).toContain('workflow_incomplete')
})

test('quality states map to the decision states without inventing a pass', () => {
  const cases: Array<[QualityEvidence, string]> = [
    [{ kind: 'quality_check', checkId: 'c', status: 'pass', score: null, fingerprint: 'f' }, 'passed'],
    [{ kind: 'quality_check', checkId: 'c', status: 'fail', score: null, fingerprint: 'f' }, 'failed'],
    [{ kind: 'quality_check', checkId: 'c', status: 'warn', score: null, fingerprint: 'f' }, 'warn'],
    [{ kind: 'quality_check', checkId: 'c', status: 'unrecognized', score: null, fingerprint: 'f' }, 'unknown'],
    [{ kind: 'cadastral_computation', cadastralPasses: true, source: 'field-observations', adjustedStationsCount: 3, fingerprint: 'f' }, 'passed'],
    [{ kind: 'cadastral_computation', cadastralPasses: false, source: 'field-observations', adjustedStationsCount: 3, fingerprint: 'f' }, 'failed'],
    [{ kind: 'cadastral_computation', cadastralPasses: null, source: 'field-observations', adjustedStationsCount: 3, fingerprint: 'f' }, 'unknown'],
    [{ kind: 'unknown', fingerprint: 'f' }, 'unknown'],
  ]
  for (const [quality, expected] of cases) {
    expect(qualityEvidenceState(quality).state).toBe(expected)
  }
})

test('every registered survey type has a submission step', () => {
  expect(submissionStepIndex('engineering')).toBe(6)
  expect(submissionStepIndex('cadastral')).toBe(6)
  expect(submissionStepIndex('topographic')).toBe(6)
  expect(submissionStepIndex(null)).toBeNull()
})
