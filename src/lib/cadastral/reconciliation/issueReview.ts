/**
 * Append-only reviewer decisions for reconciliation exceptions.
 *
 * The reconciliation scan only reports. This module applies a reviewer's
 * explicit decisions to the reported issues without mutating the issues or
 * source records. Decisions are recorded verbatim (reviewer, reason,
 * timestamp) so the audit trail shows who acknowledged or waived what.
 *
 * Blocking exceptions cannot be waived by default: the expected resolution is
 * a corrected source and a fresh scan, which changes the issue list. An
 * explicit `allowBlockingWaiver` override exists for supervised cases where
 * the remaining risk is accepted; it must never be the default path.
 */

import type { DetectionIssue, IssueStatus } from './types'

export type IssueReviewAction = 'review' | 'waive' | 'reopen'

export interface IssueReviewDecision {
  issueId: string
  action: IssueReviewAction
  reviewer: string
  /** Required for `review` and `waive`; optional for `reopen`. */
  reason?: string
  /** Caller-supplied ISO timestamp retained verbatim. */
  decidedAt: string
}

export interface IssueDecisionRecord {
  action: 'review' | 'waive'
  reviewer: string
  reason: string
  decidedAt: string
}

export interface ReviewedIssue extends DetectionIssue {
  status: IssueStatus
  decision?: IssueDecisionRecord
}

export interface RejectedReviewDecision {
  decision: IssueReviewDecision
  rejectionReason: string
}

export interface IssueReviewResult {
  issues: ReviewedIssue[]
  acceptedDecisions: IssueReviewDecision[]
  rejectedDecisions: RejectedReviewDecision[]
  blockingOpenIssueIds: string[]
  /** Draft-deliverable completeness gate only; never approval or legal acceptance. */
  draftDeliverablesUnblocked: boolean
}

export interface IssueReviewOptions {
  allowBlockingWaiver?: boolean
}

function nonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function applyIssueReviews(
  issues: DetectionIssue[],
  decisions: IssueReviewDecision[],
  options: IssueReviewOptions = {},
): IssueReviewResult {
  const working: ReviewedIssue[] = issues.map(issue => ({
    ...issue,
    sourceIds: [...issue.sourceIds],
    ...(issue.metrics ? { metrics: { ...issue.metrics } } : {}),
  }))
  const indexById = new Map<string, number>()
  working.forEach((issue, index) => {
    if (!indexById.has(issue.issueId)) indexById.set(issue.issueId, index)
  })

  const acceptedDecisions: IssueReviewDecision[] = []
  const rejectedDecisions: RejectedReviewDecision[] = []

  for (const decision of decisions ?? []) {
    const reject = (rejectionReason: string) => {
      rejectedDecisions.push({ decision: { ...decision }, rejectionReason })
    }

    if (!decision || typeof decision.issueId !== 'string') {
      reject('decision is missing an issueId')
      continue
    }
    const index = indexById.get(decision.issueId)
    if (index === undefined) {
      reject('issueId is not in the current scan result')
      continue
    }
    if (!nonEmpty(decision.reviewer)) {
      reject('reviewer is required')
      continue
    }
    if (!nonEmpty(decision.decidedAt)) {
      reject('decidedAt is required')
      continue
    }
    if (decision.action !== 'review' && decision.action !== 'waive' && decision.action !== 'reopen') {
      reject('unknown review action')
      continue
    }

    const issue = working[index]

    if (decision.action === 'reopen') {
      issue.status = 'open'
      delete issue.decision
      acceptedDecisions.push({ ...decision })
      continue
    }

    if (!nonEmpty(decision.reason)) {
      reject(`${decision.action} requires a non-empty reason`)
      continue
    }

    if (decision.action === 'review' && issue.severity === 'blocking') {
      reject(
        'blocking exceptions cannot be acknowledged away; correct the source geometry and rerun the scan',
      )
      continue
    }
    if (decision.action === 'waive' && issue.severity === 'blocking' && !options.allowBlockingWaiver) {
      reject(
        'blocking exceptions cannot be waived without allowBlockingWaiver; correct the source and rerun the scan',
      )
      continue
    }

    issue.status = decision.action === 'waive' ? 'waived' : 'reviewed'
    issue.decision = {
      action: decision.action,
      reviewer: decision.reviewer.trim(),
      reason: decision.reason.trim(),
      decidedAt: decision.decidedAt,
    }
    acceptedDecisions.push({ ...decision })
  }

  const blockingOpenIssueIds = working
    .filter(issue => issue.severity === 'blocking' && issue.status === 'open')
    .map(issue => issue.issueId)

  return {
    issues: working,
    acceptedDecisions,
    rejectedDecisions,
    blockingOpenIssueIds,
    draftDeliverablesUnblocked: blockingOpenIssueIds.length === 0,
  }
}
