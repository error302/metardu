export const dynamic = 'force-dynamic'

import { randomUUID } from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { NextResponse } from 'next/server'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { canAccessProject } from '@/lib/auth/rbac'
import { canAdvanceWorkflow } from '@/lib/security/projectPermissions'
import {
  advanceWorkflow,
  getWorkflowStatus,
  getWorkflowSteps,
  type ProjectWorkflowData,
} from '@/lib/workflows/projectWorkflowEngine'
import {
  loadProjectWorkflowEvidence,
  type QualityEvidence,
  type WorkflowQuery,
} from '@/lib/workflows/projectWorkflowEvidence'

interface WorkflowAdvanceBody {
  acknowledgeTolerance?: boolean
  acknowledgementReason?: string
}

type AdvanceOutcome =
  | { kind: 'ok'; newStep: number; status: ReturnType<typeof getWorkflowStatus> }
  | { kind: 'blocked'; blockers: string[] }
  | { kind: 'bad-request'; error: string }
  | { kind: 'forbidden' }
  | { kind: 'not-found' }

function qualityDecision(quality: QualityEvidence): 'passed' | 'failed' | 'unknown' {
  if (quality.kind === 'quality_check') {
    if (quality.status === 'pass') return 'passed'
    if (quality.status === 'fail') return 'failed'
    return 'unknown'
  }
  if (quality.kind === 'cadastral_computation') {
    if (quality.cadastralPasses === true) return 'passed'
    if (quality.cadastralPasses === false) return 'failed'
  }
  return 'unknown'
}

/**
 * GET /api/project/[id]/workflow
 * Returns the full workflow status for a project.
 */
export const GET = apiHandler({ auth: true, rateLimit: { max: 60, windowMs: 60000 } }, async (_req, ctx) => {
  const { id } = ctx.params

  if (!await canAccessProject(ctx.userId, id)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  }

  const loaded = await loadProjectWorkflowEvidence(id)
  if (!loaded) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  }

  const status = getWorkflowStatus(loaded.data)

  return NextResponse.json(
    { data: status, projectData: loaded.data, quality: loaded.quality, reviewOutcome: loaded.reviewOutcome },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
})

/**
 * POST /api/project/[id]/workflow
 * Advance to the next registered step when its evidence gate is met.
 *
 * At Quality Review the gate is met by current passed evidence, or by an
 * explicit reasoned acknowledgement of current failed evidence. The review
 * outcome and the step update are written in one transaction: if either
 * write fails, both roll back. A failed acknowledgement is recorded beside
 * the still-failed source check; it never rewrites that check to a pass.
 * Body: { acknowledgeTolerance?: boolean; acknowledgementReason?: string }
 */
export const POST = apiHandler({ auth: true, rateLimit: { max: 30, windowMs: 60000 } }, async (_req, ctx) => {
  const { id } = ctx.params
  const body = ctx.body as WorkflowAdvanceBody | undefined

  const role = await canAccessProject(ctx.userId, id)
  if (!role) return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  if (!canAdvanceWorkflow(role)) return NextResponse.json({ error: 'An editing project role is required.' }, { status: 403 })

  const outcome = await db.transaction(async (client): Promise<AdvanceOutcome> => {
    // Lock the project row first, then re-check authority inside the
    // transaction so a role change cannot slip between check and write.
    const lockRes = await client.query<{ id: string }>(
      'SELECT p.id FROM projects p WHERE p.id = $1 FOR UPDATE',
      [id],
    )
    if (lockRes.rows.length === 0) return { kind: 'not-found' }

    const roleAfterLock = await canAccessProject(ctx.userId, id)
    if (!roleAfterLock) return { kind: 'not-found' }
    if (!canAdvanceWorkflow(roleAfterLock)) return { kind: 'forbidden' }

    const txQuery: WorkflowQuery = <T extends QueryResultRow>(text: string, params?: unknown[]) => client.query<T>(text, params)
    const loaded = await loadProjectWorkflowEvidence(id, txQuery)
    if (!loaded) return { kind: 'not-found' }

    const currentStepDef = getWorkflowSteps(loaded.data.surveyType)
      .find((step) => step.index === loaded.data.currentStep)
    const isReviewStep = currentStepDef?.id === 'quality-review'
    const decision = qualityDecision(loaded.quality)
    const acknowledgementReason = typeof body?.acknowledgementReason === 'string'
      ? body.acknowledgementReason.trim()
      : ''
    const acknowledgeRequested = body?.acknowledgeTolerance === true

    let prospectiveData: ProjectWorkflowData = loaded.data
    if (acknowledgeRequested) {
      if (!isReviewStep) {
        return { kind: 'bad-request', error: 'Tolerance acknowledgement is only available at Quality Review.' }
      }
      if (decision === 'passed') {
        return { kind: 'bad-request', error: 'Tolerance check already passes; acknowledgement is not applicable.' }
      }
      if (decision !== 'failed') {
        return { kind: 'bad-request', error: 'Tolerance evidence is unavailable or unresolved and cannot be acknowledged.' }
      }
      if (!acknowledgementReason) {
        return { kind: 'bad-request', error: 'An acknowledgement reason is required.' }
      }
      if (loaded.reviewOutcome?.outcome === 'failed_acknowledged') {
        return { kind: 'bad-request', error: 'This failed tolerance evidence has already been acknowledged.' }
      }
      prospectiveData = { ...loaded.data, toleranceAcknowledged: true }
    }

    const newStep = advanceWorkflow(prospectiveData)
    if (newStep === null) {
      return { kind: 'blocked', blockers: getWorkflowStatus(prospectiveData).blockers }
    }

    // Persist the review decision exactly once for this evidence, before
    // moving the step. Failure here aborts the transaction.
    if (isReviewStep && decision === 'passed' && loaded.reviewOutcome?.outcome !== 'passed') {
      await client.query<never>(
        `INSERT INTO project_workflow_review_outcomes
           (id, project_id, quality_check_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
         VALUES ($1, $2, $3, 'passed', $4, $5, NULL)`,
        [
          randomUUID(),
          id,
          loaded.quality.kind === 'quality_check' ? loaded.quality.checkId : null,
          loaded.quality.fingerprint,
          ctx.userId,
        ],
      )
    } else if (isReviewStep && decision === 'failed' && loaded.reviewOutcome?.outcome !== 'failed_acknowledged') {
      // Only reachable with a validated acknowledgement above: advance would
      // otherwise have been blocked by the review completion criterion.
      await client.query<never>(
        `INSERT INTO project_workflow_review_outcomes
           (id, project_id, quality_check_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
         VALUES ($1, $2, $3, 'failed_acknowledged', $4, $5, $6)`,
        [
          randomUUID(),
          id,
          loaded.quality.kind === 'quality_check' ? loaded.quality.checkId : null,
          loaded.quality.fingerprint,
          ctx.userId,
          acknowledgementReason,
        ],
      )
    }

    await client.query<never>(
      `UPDATE projects
          SET workflow_step = $1,
              workflow_max_unlocked = GREATEST(workflow_max_unlocked, $1),
              updated_at = NOW()
        WHERE id = $2`,
      [newStep, id],
    )

    const updatedData: ProjectWorkflowData = {
      ...prospectiveData,
      currentStep: newStep,
      maxUnlocked: Math.max(loaded.data.maxUnlocked, newStep),
    }
    return { kind: 'ok', newStep, status: getWorkflowStatus(updatedData) }
  })

  switch (outcome.kind) {
    case 'ok':
      return NextResponse.json({ data: { newStep: outcome.newStep, status: outcome.status } })
    case 'blocked':
      return NextResponse.json({ error: 'Cannot advance workflow', blockers: outcome.blockers }, { status: 400 })
    case 'bad-request':
      return NextResponse.json({ error: outcome.error }, { status: 400 })
    case 'forbidden':
      return NextResponse.json({ error: 'An editing project role is required.' }, { status: 403 })
    case 'not-found':
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  }
})
