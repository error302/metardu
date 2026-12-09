// server-only: this module reads the database and must stay server-side.
//
// Export readiness assembly (SW-006).
//
// This is the seam between the measured evidence and the pure decision layer
// in `exportReadiness.ts`. It never decides what "pass" means — it reads the
// canonical evidence the product already records:
//   - the workflow evidence (latest quality result, its fingerprint, and the
//     review decision recorded against that exact fingerprint);
//   - the statutory admission gate, run with the project owner's resolved
//     identity, exactly as the submission package path runs it;
//   - the registered submission step for the project's survey type.
//
// Every read that fails becomes an explicit "unknown" state, never an empty
// result that reads as a pass.

import { evaluateSubmissionAdmission } from '@/lib/submission/submissionAdmission'
import type { StatutoryGateResult } from '@/lib/validation/statutoryGate'
import {
  evaluateExportReadiness,
  type ExportEvidenceState,
  type ExportReadiness,
  type ExportReviewOutcome,
  type ExportStatutoryEvidence,
} from './exportReadiness'
import {
  loadProjectWorkflowEvidence,
  type ProjectWorkflowEvidence,
  type QualityEvidence,
} from './projectWorkflowEvidence'
import { getWorkflowSteps } from './projectWorkflowEngine'
import { resolveSurveyType } from './surveyTypeResolution'

export interface ExportEvidenceSummary {
  /** The resolved survey type, or null when it is unresolved. */
  surveyType: string | null
  /** The raw stored workflow position, or null when it is unknown. */
  workflowStep: number | null
  /** The registered submission step index for the survey type. */
  submissionStepIndex: number | null
  qualityState: ExportEvidenceState
  qualityFingerprint: string | null
  reviewOutcome: 'passed' | 'failed_acknowledged' | null
  statutoryPassed: boolean
  statutoryBlockingViolations: number
  crsDeclared: boolean
}

export interface ExportReadinessResult {
  readiness: ExportReadiness
  evidence: ExportEvidenceSummary
}

export interface ExportReadinessDependencies {
  loadWorkflowEvidence: (projectId: string) => Promise<ProjectWorkflowEvidence | null>
  evaluateStatutory: (projectId: string) => Promise<{ gate: StatutoryGateResult }>
}

const defaultDependencies: ExportReadinessDependencies = {
  loadWorkflowEvidence: projectId => loadProjectWorkflowEvidence(projectId),
  evaluateStatutory: projectId => evaluateSubmissionAdmission(projectId),
}

/**
 * Map the canonical quality evidence onto the decision layer's states.
 * Only an explicit successful result may unblock a final export: a warning,
 * an unrecognized status or an unassessed computation is not a pass.
 */
export function qualityEvidenceState(quality: QualityEvidence): {
  state: ExportEvidenceState
  detail: string | null
} {
  if (quality.kind === 'quality_check') {
    if (quality.status === 'pass') return { state: 'passed', detail: null }
    if (quality.status === 'fail') {
      return {
        state: 'failed',
        detail: 'The latest quality check failed. Resolve the failing check before exporting.',
      }
    }
    if (quality.status === 'warn') {
      return {
        state: 'warn',
        detail: 'The latest quality check reports warnings. Resolve them before exporting a final document.',
      }
    }
    return {
      state: 'unknown',
      detail: 'The latest quality check has an unrecognized status. Run the quality check again before exporting.',
    }
  }

  if (quality.kind === 'cadastral_computation') {
    if (quality.cadastralPasses === true) return { state: 'passed', detail: null }
    if (quality.cadastralPasses === false) {
      return {
        state: 'failed',
        detail: 'The retained cadastral computation does not pass. Resolve the failing computation before exporting.',
      }
    }
    return {
      state: 'unknown',
      detail: 'The retained cadastral computation has no assessed pass state. Recompute before exporting.',
    }
  }

  return {
    state: 'unknown',
    detail: 'No quality evidence could be established for this project. Run the quality check before exporting.',
  }
}

/** The registered submission step index for a survey type, or null. */
export function submissionStepIndex(surveyType: string | null): number | null {
  if (!surveyType) return null
  return getWorkflowSteps(surveyType).find(step => step.id === 'submission')?.index ?? null
}

/**
 * Load the measured evidence for one project and decide whether a final
 * export may be issued.
 *
 * `crsDeclared` is supplied by the caller because the export route resolves
 * the project reference system from the same CRS authority it exports with;
 * the decision layer only needs to know whether that declaration exists.
 */
export async function loadExportReadiness(
  projectId: string,
  options: { crsDeclared: boolean },
  dependencies: Partial<ExportReadinessDependencies> = {},
): Promise<ExportReadinessResult> {
  const deps: ExportReadinessDependencies = { ...defaultDependencies, ...dependencies }

  let evidence: ProjectWorkflowEvidence | null = null
  try {
    evidence = await deps.loadWorkflowEvidence(projectId)
  } catch {
    // A failed evidence read is unknown evidence, not an empty-ok verdict.
    evidence = null
  }

  const resolution = resolveSurveyType(evidence?.data.surveyType ?? null)
  const surveyType = resolution.status === 'resolved' ? resolution.surveyType : null
  const stepIndex = submissionStepIndex(surveyType)

  const quality = evidence
    ? qualityEvidenceState(evidence.quality)
    : {
        state: 'unknown' as const,
        detail: 'The workflow evidence could not be read. Restore the project evidence and retry.',
      }

  const reviewOutcome: ExportReviewOutcome | null = evidence?.reviewOutcome
    ? {
        outcome: evidence.reviewOutcome.outcome,
        evidenceFingerprint: evidence.reviewOutcome.evidence_fingerprint,
      }
    : null

  let statutory: ExportStatutoryEvidence = {
    passed: false,
    violations: ['The statutory validation evidence could not be read. Restore the project evidence and retry.'],
  }
  try {
    const admission = await deps.evaluateStatutory(projectId)
    const blocking = admission.gate.violations.filter(violation => violation.severity === 'block')
    statutory = {
      passed: admission.gate.passed && blocking.length === 0,
      violations: blocking.map(violation => violation.message),
    }
  } catch {
    // The gate could not be evaluated: the export stays blocked.
  }

  const readiness = evaluateExportReadiness({
    surveyType,
    workflowStep: evidence ? evidence.workflowStep : null,
    submissionStepIndex: stepIndex,
    quality,
    qualityFingerprint: evidence?.quality.fingerprint ?? null,
    reviewOutcome,
    statutory,
    crsDeclared: options.crsDeclared,
  })

  return {
    readiness,
    evidence: {
      surveyType,
      workflowStep: evidence ? evidence.workflowStep : null,
      submissionStepIndex: stepIndex,
      qualityState: quality.state,
      qualityFingerprint: evidence?.quality.fingerprint ?? null,
      reviewOutcome: reviewOutcome?.outcome ?? null,
      statutoryPassed: statutory.passed,
      statutoryBlockingViolations: statutory.violations.length,
      crsDeclared: options.crsDeclared,
    },
  }
}
