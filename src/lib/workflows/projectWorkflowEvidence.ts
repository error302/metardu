// server-only: this module reads the database and must stay server-side.
//
// Shared workflow evidence assembly. The workflow API route and the
// submission page load exactly the same evidence through this module:
//
// - the project row and counts (points, fieldbook, computations, plans,
//   packages);
// - quality evidence derived only from explicit sources:
//     · cadastral tolerance from the retained field-observation computation
//     · otherwise the latest quality_checks.status ('pass' / 'fail' only;
//       warnings and unrecognized states stay unresolved)
//   A failed or missing read stays unknown — never a pass, never empty-ok.
// - a deterministic fingerprint of the inputs behind that quality decision,
//   plus the reviewer outcome recorded against that fingerprint (if any).

import { createHash } from 'node:crypto'
import type { QueryResult, QueryResultRow } from 'pg'
import { db } from '@/lib/db'
import type { ProjectWorkflowData } from './projectWorkflowEngine'

export type WorkflowQuery = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
) => Promise<QueryResult<T>>

interface ProjectRow {
  id: string
  name: string | null
  survey_type: string | null
  location: string | null
  utm_zone: number | null
  hemisphere: string | null
  workflow_step: number | null
  workflow_max_unlocked: number | null
  boundary_data: BoundaryData | null
}

export interface BoundaryComputation {
  source?: string
  passes?: boolean
}

export interface BoundaryData {
  computation?: BoundaryComputation
  adjustedStations?: unknown[]
}

interface CountRow {
  cnt: number
}

interface QualityCheckRow {
  id: string
  status: string | null
  score: string | number | null
}

export type QualityStatus = 'pass' | 'fail' | 'warn' | 'unrecognized'

export type QualityEvidence =
  | {
      kind: 'quality_check'
      checkId: string
      status: QualityStatus
      score: string | null
      fingerprint: string
    }
  | {
      kind: 'cadastral_computation'
      cadastralPasses: boolean | null
      source: string
      adjustedStationsCount: number
      fingerprint: string
    }
  | {
      kind: 'unknown'
      fingerprint: string
    }

export interface WorkflowReviewOutcome {
  id: string
  project_id: string
  quality_check_id: string | null
  outcome: 'passed' | 'failed_acknowledged'
  evidence_fingerprint: string
  reviewer_id: string
  acknowledgement_reason: string | null
  created_at: string | Date
}

export interface ProjectWorkflowEvidence {
  data: ProjectWorkflowData
  quality: QualityEvidence
  reviewOutcome: WorkflowReviewOutcome | null
  /**
   * The raw stored workflow position. `data.currentStep` defaults a missing
   * position to step 1; this keeps "no position recorded" distinguishable
   * from "the project is on step 1".
   */
  workflowStep: number | null
}

export type EvidenceFingerprintInput =
  | { kind: 'quality_check'; checkId: string | null; status: QualityStatus; score: string | null }
  | { kind: 'cadastral_computation'; cadastralPasses: boolean | null; source: string | null; adjustedStationsCount: number }
  | { kind: 'unknown' }

/**
 * Deterministic sha-256 fingerprint over the inputs behind a quality
 * decision. The same evidence always fingerprints identically so a recorded
 * review outcome can be matched against current evidence; any change to the
 * underlying check, status, score, computation source, or pass state yields
 * a different fingerprint and the old outcome stops applying.
 */
export function computeEvidenceFingerprint(input: EvidenceFingerprintInput): string {
  let canonical: Record<string, unknown>
  if (input.kind === 'quality_check') {
    canonical = {
      kind: input.kind,
      checkId: input.checkId,
      status: input.status,
      score: input.score,
    }
  } else if (input.kind === 'cadastral_computation') {
    canonical = {
      kind: input.kind,
      cadastralPasses: input.cadastralPasses,
      source: input.source,
      adjustedStationsCount: input.adjustedStationsCount,
    }
  } else {
    canonical = { kind: input.kind }
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

function normalizeQualityStatus(status: string | null): QualityStatus {
  const normalized = (status ?? '').trim().toLowerCase()
  if (normalized === 'pass' || normalized === 'fail' || normalized === 'warn') return normalized
  return 'unrecognized'
}

/** Derive quality evidence from already-read rows, without any I/O. */
export function deriveQualityEvidence(input: {
  surveyType: string | null
  boundaryData?: BoundaryData | null
  qualityCheck?: { id: string; status: string | null; score: string | number | null } | null
  qualityReadFailed?: boolean
}): QualityEvidence {
  if (input.surveyType === 'cadastral') {
    const computation = input.boundaryData?.computation
    const source = computation?.source ?? null
    // Only the retained field-observation computation is cadastral tolerance
    // evidence. Any other source leaves the state unknown rather than
    // guessing from a stale payload.
    if (source !== 'field-observations') {
      return { kind: 'unknown', fingerprint: computeEvidenceFingerprint({ kind: 'unknown' }) }
    }
    const adjustedStationsCount = Array.isArray(input.boundaryData?.adjustedStations)
      ? input.boundaryData.adjustedStations.length
      : 0
    const cadastralPasses = typeof computation?.passes === 'boolean' ? computation.passes : null
    return {
      kind: 'cadastral_computation',
      cadastralPasses,
      source,
      adjustedStationsCount,
      fingerprint: computeEvidenceFingerprint({
        kind: 'cadastral_computation',
        cadastralPasses,
        source,
        adjustedStationsCount,
      }),
    }
  }

  if (input.qualityReadFailed || !input.qualityCheck) {
    return { kind: 'unknown', fingerprint: computeEvidenceFingerprint({ kind: 'unknown' }) }
  }

  const status = normalizeQualityStatus(input.qualityCheck.status)
  const score = input.qualityCheck.score == null ? null : String(input.qualityCheck.score)
  return {
    kind: 'quality_check',
    checkId: input.qualityCheck.id,
    status,
    score,
    fingerprint: computeEvidenceFingerprint({
      kind: 'quality_check',
      checkId: input.qualityCheck.id,
      status,
      score,
    }),
  }
}

/** The active review outcome for one exact evidence fingerprint, if any. */
export async function latestReviewOutcome(
  projectId: string,
  fingerprint: string,
  query: WorkflowQuery = db.query,
): Promise<WorkflowReviewOutcome | null> {
  const { rows } = await query<WorkflowReviewOutcome>(
    `SELECT id, project_id, quality_check_id, outcome, evidence_fingerprint,
            reviewer_id, acknowledgement_reason, created_at
       FROM project_workflow_review_outcomes
      WHERE project_id = $1 AND evidence_fingerprint = $2
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [projectId, fingerprint],
  )
  return rows[0] ?? null
}

function tolerancePassed(quality: QualityEvidence): boolean | null {
  if (quality.kind === 'quality_check') {
    if (quality.status === 'pass') return true
    if (quality.status === 'fail') return false
    return null
  }
  if (quality.kind === 'cadastral_computation') return quality.cadastralPasses
  return null
}

/**
 * Load one project's workflow evidence. Returns null only when no project row
 * exists; authorization is the caller's responsibility and must happen before
 * this loader's contents are returned or changed.
 */
export async function loadProjectWorkflowEvidence(
  projectId: string,
  query: WorkflowQuery = db.query,
): Promise<ProjectWorkflowEvidence | null> {
  const { rows } = await query<ProjectRow>(
    `SELECT p.id, p.name, p.survey_type, p.location, p.utm_zone, p.hemisphere,
            p.workflow_step, p.workflow_max_unlocked, p.boundary_data
       FROM projects p
      WHERE p.id = $1`,
    [projectId],
  )
  const project = rows[0]
  if (!project) return null

  // A failed count read is reported in `countsUnavailable` (SW-002): the
  // count then reads 0 by necessity, but callers must be able to tell
  // "read failed" apart from "known to be zero" instead of being shown a
  // guessed count as fact.
  const countsUnavailable: string[] = []
  const countOrUnavailable = async (label: string, promise: Promise<{ rows: CountRow[] }>): Promise<number> => {
    try {
      const res = await promise
      return res.rows[0]?.cnt ?? 0
    } catch {
      countsUnavailable.push(label)
      return 0
    }
  }

  const [pointCount, fieldbookEntryCount, computationCount, deedPlanCount, submissionCount] = await Promise.all([
    query<CountRow>('SELECT COUNT(*)::int AS cnt FROM survey_points WHERE project_id = $1', [projectId])
      .then(res => res.rows[0]?.cnt ?? 0),
    countOrUnavailable('fieldbook entries', query<CountRow>(
      'SELECT COUNT(*)::int AS cnt FROM project_fieldbook_entries WHERE project_id = $1 AND deleted_at IS NULL',
      [projectId],
    )),
    countOrUnavailable('computations', query<CountRow>("SELECT COUNT(*)::int AS cnt FROM computations WHERE project_id = $1 AND status = 'completed'", [projectId])),
    countOrUnavailable('deed plans', query<CountRow>(
      "SELECT COUNT(*)::int AS cnt FROM submission_documents WHERE project_id = $1 AND document_id = 'deed-plan' AND status = 'ready' AND file_url IS NOT NULL",
      [projectId],
    )),
    countOrUnavailable('submission packages', query<CountRow>(
      "SELECT COUNT(*)::int AS cnt FROM submission_documents WHERE project_id = $1 AND document_id = 'full-package' AND status = 'ready' AND file_url IS NOT NULL",
      [projectId],
    )),
  ])
  const adjustedStationsCount = Array.isArray(project.boundary_data?.adjustedStations)
    ? project.boundary_data.adjustedStations.length
    : 0
  const hasComputationResults = project.survey_type === 'cadastral'
    ? project.boundary_data?.computation?.source === 'field-observations' && adjustedStationsCount >= 3
    : computationCount > 0
  const hasDeedPlan = deedPlanCount > 0
  const hasSubmissionPackage = submissionCount > 0

  let qualityCheck: QualityCheckRow | null = null
  let qualityReadFailed = false
  if (project.survey_type !== 'cadastral') {
    try {
      const qcRes = await query<QualityCheckRow>(
        `SELECT id, status, score
           FROM quality_checks
          WHERE project_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT 1`,
        [projectId],
      )
      qualityCheck = qcRes.rows[0] ?? null
    } catch {
      // A failed read is unknown evidence, not an empty-ok verdict.
      qualityReadFailed = true
    }
  }

  const quality = deriveQualityEvidence({
    surveyType: project.survey_type,
    boundaryData: project.boundary_data,
    qualityCheck,
    qualityReadFailed,
  })

  let reviewOutcome: WorkflowReviewOutcome | null = null
  try {
    reviewOutcome = await latestReviewOutcome(projectId, quality.fingerprint, query)
  } catch {
    // Without the outcome table there is no active acknowledgement; the
    // evidence gate then simply cannot complete the review step.
    reviewOutcome = null
  }

  const data: ProjectWorkflowData = {
    id: project.id,
    name: project.name,
    surveyType: project.survey_type,
    location: project.location,
    utmZone: project.utm_zone,
    hemisphere: project.hemisphere,
    currentStep: project.workflow_step ?? 1,
    maxUnlocked: project.workflow_max_unlocked ?? 1,
    pointCount,
    fieldbookEntryCount,
    hasComputationResults,
    toleranceCheckPassed: tolerancePassed(quality),
    toleranceAcknowledged: reviewOutcome?.outcome === 'failed_acknowledged',
    hasDeedPlan,
    hasSubmissionPackage,
    ...(countsUnavailable.length > 0 ? { countsUnavailable } : {}),
  }

  return { data, quality, reviewOutcome, workflowStep: project.workflow_step }
}
