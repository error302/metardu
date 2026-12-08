/** @jest-environment node */
// Executed only by verify-workflow-migration-129.mjs against its guarded
// temporary database. The ordinary suite never opens a connection here.
import { randomUUID } from 'node:crypto'
import { db, getPool, setCurrentUserId } from '@/lib/db'

const enabled = process.env.METARDU_WORKFLOW_MIGRATION === 'synthetic-only'
const integration = enabled ? test : test.skip
const required = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`Missing synthetic fixture setting: ${name}`)
  return value
}
const fingerprint = 'a'.repeat(64)

interface BackfillRow {
  survey_type: string | null
  workflow_step: number | null
  workflow_max_unlocked: number | null
}

integration('migration 129: review outcomes are append-only and the step repair is coherent', async () => {
  const address = new URL(required('DATABASE_URL'))
  expect(address.hostname).toBe('127.0.0.1')
  expect(address.port).toBe('55433')
  expect(address.pathname).toBe('/metardu_workflow_migration_verify')
  const owner = required('QA_OWNER')
  const editor = required('QA_EDITOR')
  const viewer = required('QA_VIEWER')
  const outsider = required('QA_OUTSIDER')
  const sentinelProject = required('QA_PROJECT_SENTINEL')
  const cadastralProject = required('QA_PROJECT_CADASTRAL')
  const topoProject = required('QA_PROJECT_TOPO')
  const unknownProject = required('QA_PROJECT_UNKNOWN')
  const clampProject = required('QA_PROJECT_CLAMP')
  const coherentProject = required('QA_PROJECT_COHERENT')
  const normalizedProject = required('QA_PROJECT_NORMALIZED')

  try {
    // Row-level security is exercised through the restricted runtime role:
    // every read and write below carries a request identity.
    setCurrentUserId(owner)
    // ── One-shot step repair ──────────────────────────────────────────────
    // The runner snapshot comparison already proved running the repair twice
    // changes nothing; assert the stored outcomes here.
    const sentinel = (await db.query<BackfillRow>('SELECT survey_type, workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [sentinelProject])).rows[0]
    expect(sentinel.survey_type).toBe('engineering')
    expect(sentinel.workflow_step).toBe(6)
    expect(Number(sentinel.workflow_max_unlocked)).toBeGreaterThanOrEqual(6)

    const cadastral = (await db.query<BackfillRow>('SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [cadastralProject])).rows[0]
    expect(cadastral.workflow_step).toBe(5)

    const topo = (await db.query<BackfillRow>('SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [topoProject])).rows[0]
    expect(topo.workflow_step).toBe(5)

    const unknown = (await db.query<BackfillRow>('SELECT survey_type, workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [unknownProject])).rows[0]
    expect(unknown.survey_type).toBe('soil_profile')
    expect(unknown.workflow_step).toBe(5)

    const clamp = (await db.query<BackfillRow>('SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [clampProject])).rows[0]
    expect(clamp.workflow_step).toBe(3)
    expect(Number(clamp.workflow_max_unlocked)).toBe(6)

    const coherent = (await db.query<BackfillRow>('SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [coherentProject])).rows[0]
    expect(coherent.workflow_step).toBe(3)
    expect(Number(coherent.workflow_max_unlocked)).toBe(3)

    const normalized = (await db.query<BackfillRow>('SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1', [normalizedProject])).rows[0]
    expect(normalized.workflow_step).toBe(6)
    expect(Number(normalized.workflow_max_unlocked)).toBe(6)

    // ── Append-only, attributed review outcomes through RLS ───────────────
    const projectId = sentinelProject
    const outcomeId = randomUUID()

    // Owner records a pass.
    setCurrentUserId(owner)
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, outcome, evidence_fingerprint, reviewer_id)
       VALUES ($1,$2,'passed',$3,$4)`,
      [outcomeId, projectId, fingerprint, owner],
    )).resolves.toMatchObject({ rowCount: 1 })

    // A pass must not carry a reason; a failed acknowledgement must.
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
       VALUES ($1,$2,'passed',$3,$4,'not allowed')`,
      [randomUUID(), projectId, fingerprint, owner],
    )).rejects.toMatchObject({ code: '23514' })
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, outcome, evidence_fingerprint, reviewer_id)
       VALUES ($1,$2,'failed_acknowledged',$3,$4)`,
      [randomUUID(), projectId, fingerprint, owner],
    )).rejects.toMatchObject({ code: '23514' })

    // The recorded reviewer is the request identity, not a spoofed one.
    setCurrentUserId(editor)
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
       VALUES ($1,$2,'failed_acknowledged',$3,$4,$5)`,
      [randomUUID(), projectId, fingerprint, owner, 'Spoofed reviewer'],
    )).rejects.toMatchObject({ code: '42501' })

    // A viewer can read the project but never record review decisions.
    setCurrentUserId(viewer)
    await expect(db.query(
      `SELECT id FROM public.project_workflow_review_outcomes WHERE project_id=$1`,
      [projectId],
    )).resolves.toMatchObject({ rowCount: 1 })
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
       VALUES ($1,$2,'failed_acknowledged',$3,$4,$5)`,
      [randomUUID(), projectId, fingerprint, viewer, 'Viewer write'],
    )).rejects.toMatchObject({ code: '42501' })

    // An editor with write access records the reasoned acknowledgement.
    setCurrentUserId(editor)
    const failedOutcomeId = randomUUID()
    await expect(db.query(
      `INSERT INTO public.project_workflow_review_outcomes
        (id, project_id, quality_check_id, outcome, evidence_fingerprint, reviewer_id, acknowledgement_reason)
       VALUES ($1,$2,NULL,'failed_acknowledged',$3,$4,$5)`,
      [failedOutcomeId, projectId, fingerprint, editor, 'Closure outside tolerance; site conditions documented'],
    )).resolves.toMatchObject({ rowCount: 1 })

    // An unrelated account cannot even read the history.
    setCurrentUserId(outsider)
    await expect(db.query(
      `SELECT id FROM public.project_workflow_review_outcomes WHERE project_id=$1`,
      [projectId],
    )).resolves.toMatchObject({ rowCount: 0 })

    // The evidence is append-only: edits and deletions are rejected outright.
    setCurrentUserId(owner)
    await expect(db.query(
      `UPDATE public.project_workflow_review_outcomes SET outcome='passed' WHERE id=$1`,
      [failedOutcomeId],
    )).rejects.toMatchObject({ code: '42501' })
    await expect(db.query(
      `DELETE FROM public.project_workflow_review_outcomes WHERE id=$1`,
      [failedOutcomeId],
    )).rejects.toMatchObject({ code: '42501' })
    await expect(db.query(
      `UPDATE public.project_workflow_review_outcomes SET acknowledgement_reason='rewritten' WHERE id=$1`,
      [outcomeId],
    )).rejects.toMatchObject({ code: '42501' })
  } finally {
    await getPool().end()
  }
}, 60000)
