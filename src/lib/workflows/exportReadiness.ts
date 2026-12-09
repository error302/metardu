// Pre-export readiness (SW-006).
//
// A professional export is only issued when every applicable gate has an
// explicit, current, successful result. This module is the pure decision
// layer: it never reads the database and never decides what "pass" means —
// the callers assemble the measured evidence and this module decides whether
// the evidence is sufficient to issue a final document.
//
// Fail-closed rules (all of them block the FINAL export):
//   - an unresolved survey type blocks;
//   - an undeclared project CRS blocks;
//   - quality evidence that is missing, unknown, running, skipped, warning
//     or failed blocks;
//   - a recorded review outcome must match the CURRENT quality fingerprint —
//     an outcome recorded against older evidence is stale and blocks;
//   - an acknowledged failure is a recorded decision, never a successful
//     result, so it blocks the final export as well;
//   - the statutory gate must pass with zero blocking violations;
//   - the project must have reached its registered submission step.
//
// A draft export is a separate, explicitly requested artifact. The decision
// layer never issues a draft on its own: the caller must ask for it, must
// watermark the result (see lib/export/draftWatermark.ts), and must never
// enter it in the deliverable register — a draft is not a deliverable.

/** The measured state of one quality gate. Only `passed` unblocks a final export. */
export type ExportEvidenceState = 'passed' | 'failed' | 'warn' | 'unknown' | 'running' | 'skipped'

export interface ExportQualityEvidence {
  /** The measured state of the current quality evidence. */
  state: ExportEvidenceState
  /** Optional detail shown to the surveyor (never customer data). */
  detail?: string | null
}

export interface ExportReviewOutcome {
  outcome: 'passed' | 'failed_acknowledged'
  /** The fingerprint of the evidence the decision was recorded against. */
  evidenceFingerprint: string
}

export interface ExportStatutoryEvidence {
  passed: boolean
  /** Blocking violation messages from the statutory gate. */
  violations: string[]
}

export interface ExportReadinessInput {
  /** The resolved survey type, or null when it is unresolved. */
  surveyType: string | null
  /** The stored workflow step index, or null when it is unknown. */
  workflowStep: number | null
  /** The registered submission step index for the survey type, or null. */
  submissionStepIndex: number | null
  quality: ExportQualityEvidence
  /** The fingerprint of the current quality evidence. */
  qualityFingerprint: string | null
  /** The active review outcome for the current fingerprint, if any. */
  reviewOutcome: ExportReviewOutcome | null
  statutory: ExportStatutoryEvidence
  /** Whether the project declares its coordinate reference system. */
  crsDeclared: boolean
}

export interface ExportReadinessBlocker {
  /** Stable machine-readable reason. */
  id: string
  /** Human-readable, actionable message. */
  message: string
}

export interface ExportReadiness {
  /** True only when nothing blocks a final export. */
  ready: boolean
  blockers: ExportReadinessBlocker[]
}

const QUALITY_MESSAGES: Record<Exclude<ExportEvidenceState, 'passed'>, string> = {
  failed: 'The current quality evidence failed. Resolve the failing check before exporting.',
  warn: 'The current quality evidence reports warnings. Resolve them before exporting a final document.',
  unknown: 'The current quality evidence could not be established. Run the quality check before exporting.',
  running: 'The quality check is still running. Wait for a current result before exporting.',
  skipped: 'The quality check was skipped. A final export needs an explicit, current result.',
}

export function evaluateExportReadiness(input: ExportReadinessInput): ExportReadiness {
  const blockers: ExportReadinessBlocker[] = []

  if (!input.surveyType || input.surveyType.trim() === '') {
    blockers.push({
      id: 'survey_type_unresolved',
      message: 'The project survey type is unresolved. Choose a supported survey type before exporting.',
    })
  }

  if (!input.crsDeclared) {
    blockers.push({
      id: 'crs_undeclared',
      message: 'The project coordinate reference system is not declared. Declare it before exporting.',
    })
  }

  if (input.quality.state !== 'passed') {
    blockers.push({
      id: 'quality_not_passed',
      message: input.quality.detail?.trim() || QUALITY_MESSAGES[input.quality.state],
    })
  }

  if (!input.reviewOutcome) {
    blockers.push({
      id: 'review_outcome_missing',
      message: 'No review decision is recorded against the current evidence. Review and record the decision before exporting.',
    })
  } else if (!input.qualityFingerprint || input.reviewOutcome.evidenceFingerprint !== input.qualityFingerprint) {
    blockers.push({
      id: 'review_outcome_stale',
      message: 'The recorded review decision belongs to earlier evidence. Review the current evidence again before exporting.',
    })
  } else if (input.reviewOutcome.outcome !== 'passed') {
    blockers.push({
      id: 'review_outcome_failed',
      message: 'The recorded review decision acknowledges a failed check. A final export needs a successful, current result.',
    })
  }

  if (!input.statutory.passed) {
    const detail = input.statutory.violations.filter(violation => violation.trim() !== '')
    blockers.push({
      id: 'statutory_not_passed',
      message: detail.length > 0
        ? `The statutory validation gate has ${detail.length} blocking issue(s): ${detail[0]}`
        : 'The statutory validation gate has not passed.',
    })
  }

  if (input.submissionStepIndex == null || input.workflowStep == null) {
    blockers.push({
      id: 'workflow_state_unknown',
      message: 'The project workflow position is unknown. Complete the workflow before exporting.',
    })
  } else if (input.workflowStep < input.submissionStepIndex) {
    blockers.push({
      id: 'workflow_incomplete',
      message: `The project is on workflow step ${input.workflowStep} and has not reached its registered submission step (${input.submissionStepIndex}).`,
    })
  }

  return { ready: blockers.length === 0, blockers }
}

/** The kind of artifact the caller asked for. */
export type ExportMode = 'final' | 'draft'

export interface ExportRequestDecision {
  /** True when the artifact may be produced at all. */
  allowed: boolean
  /** True only for a final artifact that may enter the deliverable register. */
  registerAsDeliverable: boolean
  /** True when the artifact must carry the draft watermark. */
  watermarkAsDraft: boolean
  /** The blockers that stopped a final export (empty for an allowed draft). */
  blockers: ExportReadinessBlocker[]
}

/**
 * Turn measured readiness into an issuing decision.
 *
 * A final export is issued only when every gate has a current successful
 * result. A draft is a working document for the surveyor's own review: it is
 * always watermarked and never becomes a register entry, because a draft is
 * not a deliverable.
 */
export function decideExportRequest(input: {
  mode: ExportMode
  readiness: ExportReadiness
}): ExportRequestDecision {
  if (input.mode === 'draft') {
    return {
      allowed: true,
      registerAsDeliverable: false,
      watermarkAsDraft: true,
      blockers: input.readiness.blockers,
    }
  }
  const ready = input.readiness.ready
  return {
    allowed: ready,
    registerAsDeliverable: ready,
    watermarkAsDraft: false,
    blockers: input.readiness.blockers,
  }
}
