import { applyIssueReviews, type IssueReviewDecision } from '../issueReview'
import { makeIssue, RULE_CODES } from '../types'

function issue(ruleCode: string, sourceId: string, severity: 'blocking' | 'advisory') {
  return makeIssue({
    ruleCode,
    ruleVersion: '1.0.0',
    severity,
    message: `${ruleCode} on ${sourceId}`,
    sourceIds: [sourceId],
    nextAction: 'Review',
  })
}

const blocking = issue(RULE_CODES.overlap, 'L10', 'blocking')
const advisory = issue(RULE_CODES.nearPolygon, 'D02', 'advisory')

const baseDecision: Omit<IssueReviewDecision, 'issueId' | 'action'> = {
  reviewer: 'R. Surveyor',
  reason: 'Checked against the source plan',
  decidedAt: '2026-12-20T09:00:00.000Z',
}

describe('applyIssueReviews', () => {
  it('marks an advisory issue reviewed with a reason and keeps it visible', () => {
    const result = applyIssueReviews([blocking, advisory], [
      { ...baseDecision, issueId: advisory.issueId, action: 'review' },
    ])
    const reviewed = result.issues.find(item => item.issueId === advisory.issueId)
    expect(reviewed?.status).toBe('reviewed')
    expect(reviewed?.decision).toMatchObject({
      action: 'review',
      reviewer: 'R. Surveyor',
      reason: 'Checked against the source plan',
    })
    expect(result.acceptedDecisions).toHaveLength(1)
    expect(result.rejectedDecisions).toEqual([])
    expect(result.blockingOpenIssueIds).toEqual([blocking.issueId])
    expect(result.draftDeliverablesUnblocked).toBe(false)
  })

  it('waives an advisory issue and then unblocks draft deliverables when no blocking issue remains', () => {
    const result = applyIssueReviews([advisory], [
      { ...baseDecision, issueId: advisory.issueId, action: 'waive' },
    ])
    expect(result.issues[0].status).toBe('waived')
    expect(result.draftDeliverablesUnblocked).toBe(true)
  })

  it('rejects acknowledging or waiving a blocking issue by default', () => {
    const reviewResult = applyIssueReviews([blocking], [
      { ...baseDecision, issueId: blocking.issueId, action: 'review' },
    ])
    const waiveResult = applyIssueReviews([blocking], [
      { ...baseDecision, issueId: blocking.issueId, action: 'waive' },
    ])
    expect(reviewResult.issues[0].status).toBe('open')
    expect(reviewResult.rejectedDecisions[0].rejectionReason).toMatch(/blocking/)
    expect(waiveResult.issues[0].status).toBe('open')
    expect(waiveResult.rejectedDecisions[0].rejectionReason).toMatch(/allowBlockingWaiver/)
    expect(waiveResult.draftDeliverablesUnblocked).toBe(false)
  })

  it('allows an explicit supervised blocking waiver only when requested', () => {
    const result = applyIssueReviews(
      [blocking],
      [{ ...baseDecision, issueId: blocking.issueId, action: 'waive' }],
      { allowBlockingWaiver: true },
    )
    expect(result.issues[0].status).toBe('waived')
    expect(result.blockingOpenIssueIds).toEqual([])
    expect(result.draftDeliverablesUnblocked).toBe(true)
  })

  it('requires a reviewer, timestamp and non-empty reason for resolutions', () => {
    const result = applyIssueReviews([advisory], [
      { ...baseDecision, reviewer: '  ', issueId: advisory.issueId, action: 'review' },
      { ...baseDecision, decidedAt: '', issueId: advisory.issueId, action: 'review' },
      { ...baseDecision, reason: ' ', issueId: advisory.issueId, action: 'review' },
      { ...baseDecision, issueId: 'missing-issue', action: 'review' },
    ])
    expect(result.acceptedDecisions).toEqual([])
    expect(result.rejectedDecisions.map(entry => entry.rejectionReason)).toEqual([
      'reviewer is required',
      'decidedAt is required',
      'review requires a non-empty reason',
      'issueId is not in the current scan result',
    ])
    expect(result.issues[0].status).toBe('open')
  })

  it('reopens a previously resolved issue and clears its decision', () => {
    const resolved = applyIssueReviews([advisory], [
      { ...baseDecision, issueId: advisory.issueId, action: 'waive' },
    ])
    const reopened = applyIssueReviews(resolved.issues, [
      { reviewer: 'R. Surveyor', decidedAt: '2026-12-20T10:00:00.000Z', issueId: advisory.issueId, action: 'reopen' },
    ])
    expect(reopened.issues[0].status).toBe('open')
    expect(reopened.issues[0].decision).toBeUndefined()
  })

  it('does not mutate the input issue list', () => {
    const issues = [advisory]
    const before = JSON.parse(JSON.stringify(issues)) as typeof issues
    applyIssueReviews(issues, [{ ...baseDecision, issueId: advisory.issueId, action: 'waive' }])
    expect(issues).toEqual(before)
  })
})
