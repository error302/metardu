/**
 * Load the project identity and exact office review for one saved surface.
 * Server-only: the pure resolver in ./deliverableRecord stays importable by the
 * client preview without pulling the database driver into the browser bundle.
 */
import { db } from '@/lib/db'
import {
  resolveSurfaceDeliverableRecord,
  type SurfaceDeliverableRecord,
  type SurfaceDeliverableReviewInput,
} from './deliverableRecord'

interface ProjectRow {
  name: string | null
  client_name: string | null
  survey_date: Date | string | null
  owner_name: string | null
  owner_isk: string | null
  owner_isk_verified: boolean | null
}

interface ReviewRow {
  id: string
  source_revision_id: string
  source_hash: string
  outcome: 'reviewed_for_draft' | 'changes_requested'
  created_at: Date | string
  note: string | null
  actor_id: string
  reviewer_name: string | null
  reviewer_isk: string | null
  reviewer_isk_verified: boolean | null
}

export interface RetainedSurfaceForRecord {
  revisionId: string
  inputHash: string
  /** The retained snapshot; only each observation's recorded field date is read. */
  snapshot: { observations: ReadonlyArray<Record<string, unknown>> }
}

/**
 * The review is read for this exact revision; the resolver still re-checks its
 * source hash so a corrupted or moved row can never be printed as current.
 */
export async function loadSurfaceDeliverableRecord(
  projectId: string,
  surface: RetainedSurfaceForRecord,
  client: Pick<typeof db, 'query'> = db,
): Promise<SurfaceDeliverableRecord> {
  const project = await client.query<ProjectRow>(
    `SELECT p.name, p.client_name, p.survey_date,
            u.full_name AS owner_name, u.isk_number AS owner_isk, u.verified_isk AS owner_isk_verified
       FROM projects p JOIN users u ON u.id = p.user_id
      WHERE p.id = $1 LIMIT 1`,
    [projectId],
  )
  if (project.rows.length !== 1) {
    throw new Error('The project record required for the plan identity was not found.')
  }

  const reviews = await client.query<ReviewRow>(
    `SELECT r.id, r.source_revision_id, r.source_hash, r.outcome, r.created_at, r.note, r.actor_id,
            u.full_name AS reviewer_name, u.isk_number AS reviewer_isk, u.verified_isk AS reviewer_isk_verified
       FROM surface_source_reviews r JOIN users u ON u.id = r.actor_id
      WHERE r.project_id = $1 AND r.source_revision_id = $2
      ORDER BY r.created_at DESC, r.id DESC LIMIT 50`,
    [projectId, surface.revisionId],
  )

  const row = project.rows[0]
  return resolveSurfaceDeliverableRecord({
    revisionId: surface.revisionId,
    inputHash: surface.inputHash,
    observations: surface.snapshot.observations,
    project: {
      name: row.name,
      clientName: row.client_name,
      surveyDate: row.survey_date,
      surveyorName: row.owner_name,
      surveyorIsk: row.owner_isk,
      surveyorIskVerified: row.owner_isk_verified === true,
    },
    reviews: reviews.rows.map(
      (review): SurfaceDeliverableReviewInput => ({
        id: review.id,
        sourceRevisionId: review.source_revision_id,
        sourceHash: review.source_hash,
        outcome: review.outcome,
        createdAt: review.created_at,
        reviewerId: review.actor_id,
        reviewerName: review.reviewer_name,
        reviewerIsk: review.reviewer_isk,
        reviewerIskVerified: review.reviewer_isk_verified === true,
        note: review.note,
      }),
    ),
  })
}
