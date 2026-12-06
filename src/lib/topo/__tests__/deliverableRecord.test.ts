import {
  normaliseSurveyDay,
  resolveSurfaceDeliverableRecord,
  type SurfaceDeliverableReviewInput,
} from '../deliverableRecord'

const revisionId = '11111111-1111-4111-8111-111111111111'
const inputHash = 'a'.repeat(64)
const otherHash = 'b'.repeat(64)

const project = {
  name: '  Example Farm  ',
  clientName: 'Example Client',
  surveyorName: 'Jane Doe',
  surveyorIsk: '1234',
  surveyorIskVerified: true,
}

function review(overrides: Partial<SurfaceDeliverableReviewInput> = {}): SurfaceDeliverableReviewInput {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    sourceRevisionId: revisionId,
    sourceHash: inputHash,
    outcome: 'reviewed_for_draft',
    createdAt: '2026-11-30T09:15:00.000Z',
    reviewerId: '33333333-3333-4333-8333-333333333333',
    reviewerName: 'Office Reviewer',
    reviewerIsk: '5678',
    reviewerIskVerified: true,
    note: 'Checked the breaklines and the boundary.',
    ...overrides,
  }
}

function resolve(reviews: SurfaceDeliverableReviewInput[], observations: Array<{ observationDate?: unknown }> = []) {
  return resolveSurfaceDeliverableRecord({ revisionId, inputHash, observations, project, reviews })
}

describe('normaliseSurveyDay', () => {
  it('keeps a real calendar day from a date or ISO timestamp', () => {
    expect(normaliseSurveyDay('2026-11-10')).toBe('2026-11-10')
    expect(normaliseSurveyDay('2026-11-10T00:00:00.000Z')).toBe('2026-11-10')
    expect(normaliseSurveyDay(new Date('2026-11-10T12:00:00.000Z'))).toBe('2026-11-10')
  })

  it('rejects absent, malformed and impossible dates instead of repairing them', () => {
    expect(normaliseSurveyDay(null)).toBeNull()
    expect(normaliseSurveyDay('')).toBeNull()
    expect(normaliseSurveyDay('not a date')).toBeNull()
    expect(normaliseSurveyDay('2026-02-31')).toBeNull()
    expect(normaliseSurveyDay('2026-13-01')).toBeNull()
  })
})

describe('surface deliverable record', () => {
  it('reports an unreviewed draft when no office review exists', () => {
    const record = resolve([])
    expect(record.review).toMatchObject({
      state: 'unreviewed_draft',
      current: false,
      id: null,
      reviewerName: null,
      reviewedAt: null,
    })
  })

  it('uses the retained observation window, not the project date or today', () => {
    const record = resolve([], [
      { observationDate: '2026-11-12T00:00:00.000Z' },
      { observationDate: '2026-11-10' },
      { observationDate: null },
      { observationDate: 'unknown' },
    ])
    expect(record.surveyDate).toEqual({ from: '2026-11-10', to: '2026-11-12', source: 'observations' })
  })

  it('falls back to the project survey date and then to no date', () => {
    const projectRecord = resolveSurfaceDeliverableRecord({
      revisionId,
      inputHash,
      observations: [{ observationDate: null }],
      project: { ...project, surveyDate: '2026-11-09T00:00:00.000Z' },
      reviews: [],
    })
    expect(projectRecord.surveyDate).toEqual({ from: '2026-11-09', to: '2026-11-09', source: 'project' })

    const absent = resolveSurfaceDeliverableRecord({
      revisionId,
      inputHash,
      observations: [],
      project: { ...project, surveyDate: null },
      reviews: [],
    })
    expect(absent.surveyDate).toBeNull()
  })

  it('attributes a matching review with reviewer identity and verification', () => {
    const record = resolve([review()])
    expect(record.review).toEqual({
      state: 'reviewed_for_draft',
      current: true,
      id: '22222222-2222-4222-8222-222222222222',
      outcome: 'reviewed_for_draft',
      reviewerId: '33333333-3333-4333-8333-333333333333',
      reviewerName: 'Office Reviewer',
      reviewerIsk: '5678',
      reviewerIskVerified: true,
      reviewedAt: '2026-11-30T09:15:00.000Z',
      note: 'Checked the breaklines and the boundary.',
    })
  })

  it('lets the latest review govern, including a later changes request', () => {
    const record = resolve([
      review({ id: 'older', createdAt: '2026-11-29T09:00:00.000Z' }),
      review({ id: 'newer', outcome: 'changes_requested', createdAt: '2026-11-30T10:00:00.000Z', note: 'Boundary needs review.' }),
    ])
    expect(record.review.state).toBe('changes_requested')
    expect(record.review.id).toBe('newer')
    expect(record.review.note).toBe('Boundary needs review.')
  })

  it('never attributes a review whose source hash does not match this revision', () => {
    const record = resolve([review({ sourceHash: otherHash })])
    expect(record.review).toMatchObject({
      state: 'stale_review',
      current: false,
      id: '22222222-2222-4222-8222-222222222222',
      reviewerId: null,
      reviewerName: null,
      reviewedAt: '2026-11-30T09:15:00.000Z',
    })
    expect(record.review.note).toBeNull()
  })

  it('ignores reviews recorded against a different revision', () => {
    const record = resolve([review({ sourceRevisionId: '44444444-4444-4444-8444-444444444444' })])
    expect(record.review.state).toBe('unreviewed_draft')
  })

  it('trims project identity and records an unverified ISK number honestly', () => {
    const record = resolveSurfaceDeliverableRecord({
      revisionId,
      inputHash,
      observations: [],
      project: { ...project, surveyorIskVerified: false, clientName: '   ' },
      reviews: [],
    })
    expect(record.project).toEqual({
      name: 'Example Farm',
      clientName: null,
      surveyorName: 'Jane Doe',
      surveyorIsk: '1234',
      surveyorIskVerified: false,
    })
  })
})
