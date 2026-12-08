#!/usr/bin/env node
// One-shot verification for migration 129 (workflow review outcomes + legacy
// step repair). Uses ONLY the synthetic loopback rehearsal service: it creates
// a uniquely named, explicitly marked disposable database, applies the full
// migration registry through the restricted runtime login, replays migration
// 129 a second time to prove idempotence, runs the jest native assertions,
// then drops only the resources this run owns.
// It never touches production containers or customer data.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { rehearsalDatabaseConfig } from './rehearsal-database.mjs'

const DATABASE_NAME = 'metardu_workflow_migration_verify'
const MARKER = 'METARDU synthetic workflow-migration verification only 2026-12-08'
const RUNTIME_ROLE = 'workflow_migration_app'
const RUNTIME_PASSWORD = 'local_workflow_migration_only'
const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

function run(command, args, env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: false, cwd: ROOT })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`)
  }
}

async function main() {
  const cfg = rehearsalDatabaseConfig()
  // The rehearsal config exposes loopback URLs only; parse the restricted
  // admin login for the provisioning environment.
  const adminAddress = new URL(cfg.adminUrl)
  const adminHost = adminAddress.hostname
  const adminPort = adminAddress.port || '5432'
  const adminUser = decodeURIComponent(adminAddress.username)
  const adminPassword = decodeURIComponent(adminAddress.password)
  const admin = new pg.Client({ connectionString: cfg.adminUrl, connectionTimeoutMillis: 5000 })
  await admin.connect()
  let jestStatus = 0
  try {
    const marker = await admin.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")
    if (marker.rows[0]?.marker !== 'METARDU synthetic release rehearsal only') {
      throw new Error('Unexpected rehearsal service — refusing to run.')
    }

    // ── Disposable database, exact ownership ─────────────────────────────
    await admin.query(`DROP DATABASE IF EXISTS "${DATABASE_NAME}" WITH (FORCE)`)
    await admin.query(`CREATE DATABASE "${DATABASE_NAME}" TEMPLATE template0`)
    await admin.query(`COMMENT ON DATABASE "${DATABASE_NAME}" IS '${MARKER}'`)
    await admin.query(`DROP ROLE IF EXISTS "${RUNTIME_ROLE}"`)

    // ── Full registry through the restricted migration login ────────────
    const migrationEnv = {
      MIGRATION_DB_HOST: adminHost,
      MIGRATION_DB_PORT: adminPort,
      MIGRATION_DB_NAME: DATABASE_NAME,
      MIGRATION_DB_USER: adminUser,
      MIGRATION_DB_PASSWORD: adminPassword,
      APP_DB_HOST: adminHost,
      APP_DB_PORT: adminPort,
      APP_DB_NAME: DATABASE_NAME,
      APP_DB_USER: RUNTIME_ROLE,
      APP_DB_PASSWORD: RUNTIME_PASSWORD,
      NODE_ENV: 'production',
    }
    run('node', ['scripts/provision-runtime-db-role.mjs'], migrationEnv)

    // ── Synthetic fixtures (no production coordinates or personal data) ──
    // A dedicated admin connection to the disposable database: the bootstrap
    // client above stays attached to the rehearsal service database.
    const target = new pg.Client({
      connectionString: `postgresql://${encodeURIComponent(adminUser)}:${encodeURIComponent(adminPassword)}@${adminHost}:${adminPort}/${DATABASE_NAME}`,
      connectionTimeoutMillis: 5000,
    })
    await target.connect()
    const owner = randomUUID()
    const editor = randomUUID()
    const viewer = randomUUID()
    const outsider = randomUUID()
    const projectId = () => randomUUID()
    const sentinelProject = projectId()
    const cadastralProject = projectId()
    const topoProject = projectId()
    const unknownProject = projectId()
    const clampProject = projectId()
    const coherentProject = projectId()
    const normalizedProject = projectId()
    const projectRows = [
      [sentinelProject, 'QA sentinel engineering 5', 'engineering', 5, 5],
      [cadastralProject, 'QA cadastral valid 5', 'cadastral', 5, 6],
      [topoProject, 'QA topographic valid 5', 'topographic', 5, 6],
      [unknownProject, 'QA unknown type 5', 'soil_profile', 5, 5],
      [clampProject, 'QA clamp high unlocked', 'engineering', 3, 9],
      [coherentProject, 'QA coherent raise below step', 'engineering', 3, 2],
      [normalizedProject, 'QA already normalized', 'engineering', 6, 6],
    ]
    for (const [id, email, name] of [
      [owner, 'workflow-owner@example.invalid', 'SYNTHETIC workflow owner'],
      [editor, 'workflow-editor@example.invalid', 'SYNTHETIC workflow editor'],
      [viewer, 'workflow-viewer@example.invalid', 'SYNTHETIC workflow viewer'],
      [outsider, 'workflow-outsider@example.invalid', 'SYNTHETIC workflow outsider'],
    ]) {
      await target.query(
        `INSERT INTO public.users (id, email, password_hash, full_name, role, email_verified)
         VALUES ($1,$2,'SYNTHETIC-NOT-A-LOGIN-HASH',$3,'surveyor',true)
         ON CONFLICT (id) DO NOTHING`,
        [id, email, name],
      )
    }
    for (const [id, name, surveyType, step, maxUnlocked] of projectRows) {
      await target.query(
        `INSERT INTO public.projects (id, name, survey_type, user_id, workflow_step, workflow_max_unlocked)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, name, surveyType, owner, step, maxUnlocked],
      )
    }
    // Editor holds a write role; viewer holds read-only membership.
    await target.query(
      `INSERT INTO public.project_members (id, project_id, user_id, role)
       VALUES ($1,$2,$3,'surveyor'),($4,$5,$6,'viewer')`,
      [randomUUID(), sentinelProject, editor, randomUUID(), sentinelProject, viewer],
    )

    // ── Reconstruct the pre-129 state so the migration under test applies
    // to the legacy fixtures: drop only migration 129's objects and remove
    // its ledger row. The registry runner then re-applies it for real.
    await target.query('DROP TRIGGER IF EXISTS workflow_review_outcome_immutable ON public.project_workflow_review_outcomes')
    await target.query('DROP TABLE IF EXISTS public.project_workflow_review_outcomes')
    await target.query('DROP FUNCTION IF EXISTS public.reject_workflow_review_outcome_mutation()')
    await target.query('DROP FUNCTION IF EXISTS public.workflow_review_project_access(UUID,BOOLEAN)')
    await target.query("DELETE FROM public.schema_migrations WHERE version LIKE '129_%'")
    await target.end()

    // The registry runner now applies migration 129 to the legacy fixtures.
    run('node', ['scripts/migrate-unified.mjs'], {
      DATABASE_URL: `postgresql://${encodeURIComponent(adminUser)}:${encodeURIComponent(adminPassword)}@${adminHost}:${adminPort}/${DATABASE_NAME}`,
    })

    const targetAgain = new pg.Client({
      connectionString: `postgresql://${encodeURIComponent(adminUser)}:${encodeURIComponent(adminPassword)}@${adminHost}:${adminPort}/${DATABASE_NAME}`,
      connectionTimeoutMillis: 5000,
    })
    await targetAgain.connect()

    const snapshot = async () =>
      (await targetAgain.query(
        `SELECT name, survey_type, workflow_step, workflow_max_unlocked
           FROM public.projects WHERE id = ANY($1::uuid[]) ORDER BY name`,
        [projectRows.map(row => row[0])],
      )).rows

    // ── Idempotence: replay the repair statements against the
    // already-migrated database. The full file is applied once by the
    // registry; the repair UPDATEs are the part whose safe re-execution
    // matters, so they are replayed verbatim from the migration source.
    const beforeReplay = await snapshot()
    const migrationSql = readFileSync(new URL('../src/lib/db/migrations/129_project_workflow_review_outcomes.sql', import.meta.url), 'utf8')
    const repairStart = migrationSql.indexOf('-- One-shot legacy step repair')
    const repairEnd = migrationSql.indexOf('-- DOWN:')
    if (repairStart < 0 || repairEnd < 0 || repairEnd <= repairStart) {
      throw new Error('Could not locate the repair section inside migration 129.')
    }
    await targetAgain.query(migrationSql.slice(repairStart, repairEnd))
    const afterReplay = await snapshot()
    if (JSON.stringify(beforeReplay) !== JSON.stringify(afterReplay)) {
      console.error('Migration 129 replay changed project rows — not idempotent.')
      console.error('before:', JSON.stringify(beforeReplay, null, 2))
      console.error('after: ', JSON.stringify(afterReplay, null, 2))
      throw new Error('Migration 129 is not idempotent.')
    }
    console.log('Migration 129 replay is idempotent: project rows unchanged.')
    await targetAgain.end()

    // ── Native assertions through the restricted runtime role ────────────
    const jestEnv = {
      METARDU_WORKFLOW_MIGRATION: 'synthetic-only',
      DATABASE_URL: `postgresql://${RUNTIME_ROLE}:${RUNTIME_PASSWORD}@${adminHost}:${adminPort}/${DATABASE_NAME}`,
      QA_OWNER: owner,
      QA_EDITOR: editor,
      QA_VIEWER: viewer,
      QA_OUTSIDER: outsider,
      QA_PROJECT_SENTINEL: sentinelProject,
      QA_PROJECT_CADASTRAL: cadastralProject,
      QA_PROJECT_TOPO: topoProject,
      QA_PROJECT_UNKNOWN: unknownProject,
      QA_PROJECT_CLAMP: clampProject,
      QA_PROJECT_COHERENT: coherentProject,
      QA_PROJECT_NORMALIZED: normalizedProject,
    }
    // Spawn the jest CLI entry directly: Windows cannot spawn npx.cmd with
    // shell:false, and a shell would loosen argument handling.
    const jestResult = spawnSync(process.execPath, [
      'node_modules/jest/bin/jest.js',
      'tests/workflow-review-outcomes.migration.native.test.ts', '--runInBand',
    ], { stdio: 'inherit', env: { ...process.env, ...jestEnv }, shell: false, cwd: ROOT })
    jestStatus = jestResult.status ?? 1
    if (jestStatus !== 0) throw new Error('Native migration assertions failed.')
  } finally {
    // ── Guaranteed cleanup: only run-owned resources ──────────────────────
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${DATABASE_NAME}" WITH (FORCE)`)
      await admin.query(`DROP ROLE IF EXISTS "${RUNTIME_ROLE}"`)
      console.log('Cleanup complete: disposable database and role removed.')
    } catch (cleanupError) {
      console.error('Cleanup failed:', cleanupError)
    }
    await admin.end()
  }
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error)
    process.exit(1)
  },
)
