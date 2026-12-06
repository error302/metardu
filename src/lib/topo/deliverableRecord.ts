/**
 * Resolve what a saved surface deliverable can truthfully say about itself.
 *
 * Two facts decide whether a plan may be handed over: when the survey was
 * observed, and whether an office review applies to this exact source. Both
 * must come from retained records. Neither may be replaced by today's date, a
 * project default, or a review of a different revision.
 *
 * This module is pure and shared by the server export and the client preview so
 * the sheet and the document register cannot disagree.
 */
import { z } from 'zod'

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const surfaceReviewStateSchema = z.enum([
  'unreviewed_draft',
  'reviewed_for_draft',
  'changes_requested',
  'stale_review',
])

export const surfaceDeliverableRecordSchema = z
  .object({
    surveyDate: z
      .object({
        from: isoDay,
        to: isoDay,
        source: z.enum(['observations', 'project']),
      })
      .strict()
      .nullable(),
    review: z
      .object({
        state: surfaceReviewStateSchema,
        current: z.boolean(),
        id: z.string().nullable(),
        outcome: z.enum(['reviewed_for_draft', 'changes_requested']).nullable(),
        reviewerId: z.string().nullable(),
        reviewerName: z.string().nullable(),
        reviewerIsk: z.string().nullable(),
        reviewerIskVerified: z.boolean(),
        reviewedAt: z.string().nullable(),
        note: z.string().nullable(),
      })
      .strict(),
    project: z
      .object({
        name: z.string().nullable(),
        clientName: z.string().nullable(),
        surveyorName: z.string().nullable(),
        surveyorIsk: z.string().nullable(),
        surveyorIskVerified: z.boolean(),
      })
      .strict(),
  })
  .strict()

export type SurfaceDeliverableRecord = z.infer<typeof surfaceDeliverableRecordSchema>

export interface SurfaceDeliverableReviewInput {
  id: string
  sourceRevisionId: string
  sourceHash: string
  outcome: 'reviewed_for_draft' | 'changes_requested'
  createdAt: string | Date
  reviewerId?: string | null
  reviewerName?: string | null
  reviewerIsk?: string | null
  reviewerIskVerified?: boolean | null
  note?: string | null
}

export interface SurfaceDeliverableRecordInput {
  revisionId: string
  inputHash: string
  /** Retained snapshot observations; only their recorded field dates are read. */
  observations: ReadonlyArray<{ observationDate?: unknown }>
  project: {
    name?: string | null
    clientName?: string | null
    surveyDate?: string | Date | null
    surveyorName?: string | null
    surveyorIsk?: string | null
    surveyorIskVerified?: boolean | null
  }
  reviews: SurfaceDeliverableReviewInput[]
}

/** A calendar day from an ISO string or Date; invalid and absent values are null. */
export function normaliseSurveyDay(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  }
  if (typeof value !== 'string') return null
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(value.trim())
  if (!match) return null
  const parsed = new Date(`${match[1]}T00:00:00.000Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== match[1]) return null
  return match[1]
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function timestamp(value: string | Date): string | null {
  const parsed = value instanceof Date ? value : new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function sortableTime(value: string | Date): number {
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Latest review wins. A row whose source hash differs from this revision is
 * reported as stale instead of being attributed to the current source.
 */
function resolveReview(
  input: SurfaceDeliverableRecordInput,
): SurfaceDeliverableRecord['review'] {
  const base = {
    current: false,
    id: null,
    outcome: null,
    reviewerId: null,
    reviewerName: null,
    reviewerIsk: null,
    reviewerIskVerified: false,
    reviewedAt: null,
    note: null,
  }

  const reviews = input.reviews.filter((review) => review.sourceRevisionId === input.revisionId)
  const latest = [...reviews].sort((left, right) => {
    const byTime = sortableTime(right.createdAt) - sortableTime(left.createdAt)
    if (byTime !== 0) return byTime
    return left.id === right.id ? 0 : left.id < right.id ? 1 : -1
  })[0]

  if (!latest) return { ...base, state: 'unreviewed_draft' }

  if (latest.sourceHash !== input.inputHash) {
    return {
      ...base,
      state: 'stale_review',
      id: latest.id,
      outcome: latest.outcome,
      reviewedAt: timestamp(latest.createdAt),
    }
  }

  return {
    state: latest.outcome,
    current: true,
    id: latest.id,
    outcome: latest.outcome,
    reviewerId: text(latest.reviewerId),
    reviewerName: text(latest.reviewerName),
    reviewerIsk: text(latest.reviewerIsk),
    reviewerIskVerified: latest.reviewerIskVerified === true,
    reviewedAt: timestamp(latest.createdAt),
    note: text(latest.note),
  }
}

export function resolveSurfaceDeliverableRecord(
  input: SurfaceDeliverableRecordInput,
): SurfaceDeliverableRecord {
  const days = input.observations
    .map((observation) => normaliseSurveyDay(observation.observationDate))
    .filter((day): day is string => day !== null)
    .sort()
  const projectDay = normaliseSurveyDay(input.project.surveyDate)

  const surveyDate =
    days.length > 0
      ? { from: days[0], to: days[days.length - 1], source: 'observations' as const }
      : projectDay
        ? { from: projectDay, to: projectDay, source: 'project' as const }
        : null

  return surfaceDeliverableRecordSchema.parse({
    surveyDate,
    review: resolveReview(input),
    project: {
      name: text(input.project.name),
      clientName: text(input.project.clientName),
      surveyorName: text(input.project.surveyorName),
      surveyorIsk: text(input.project.surveyorIsk),
      surveyorIskVerified: input.project.surveyorIskVerified === true,
    },
  })
}
