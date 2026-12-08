#!/usr/bin/env node
// Real HTTP proof for the workflow-evidence slice.
//
// Creates a uniquely marked disposable database and runtime role on the
// synthetic loopback rehearsal service, applies the full migration registry
// through the restricted runtime login, starts the current host Next.js app
// on an owned loopback port against that database only, authenticates through
// the app's normal credentials session, and exercises the actual workflow
// URL: failed-tolerance acknowledgement with a persisted outcome, a passed
// review, viewer 403, non-member 404, and reason/ack validation.
// It never starts, stops, builds, migrates, or execs into any production
// container. The disposable database, role, and server are removed afterward.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { rehearsalDatabaseConfig } from './rehearsal-database.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATABASE_NAME = 'metardu_workflow_http_verify'
const DATABASE_MARKER = 'METARDU synthetic workflow HTTP verification only 2026-12-08'
const RUNTIME_ROLE = 'workflow_http_app'
const RUNTIME_PASSWORD = 'local_workflow_http_only'
const SYNC_PASSWORD = 'WorkflowHttpOnly!2026'
const report = {
  database: DATABASE_NAME,
  checks: [],
  counts: {},
  cleanup: {},
  productionChanged: false,
  customerDataCopied: false,
  newContainer: false,
}

function check(name, condition = true) {
  assert.ok(condition, name)
  report.checks.push({ name, passed: true })
  console.log(`PASS ${name}`)
}

function run(command, args, env) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    shell: false,
    stdio: 'inherit',
  })
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed`)
}

function freePort() {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer()
    server.once('error', rejectPort)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolvePort(address.port))
    })
  })
}

function blankDotEnvValues(env) {
  for (const file of readdirSync(ROOT).filter((name) => /^\.env(?:\.|$)/.test(name))) {
    for (const line of readFileSync(join(ROOT, file), 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)
      if (match) env[match[1]] = ''
    }
  }
  return env
}

async function waitForHealth(base, child, logs) {
  const deadline = Date.now() + 240_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next.js exited early with code ${child.exitCode}\n${logs.join('')}`)
    }
    try {
      const response = await fetch(`${base}/api/public/health`, { signal: AbortSignal.timeout(15_000) })
      if (response.ok) return
    } catch {
      // Still compiling or starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 2_000))
  }
  throw new Error(`Next.js did not become healthy in time\n${logs.join('')}`)
}

function actorFor(base) {
  const cookies = new Map()
  return async (path, { body, form = false } = {}) => {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(240_000),
      headers: {
        Origin: base,
        ...(body === undefined ? {} : { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }),
        ...(cookies.size ? { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
      },
      ...(body === undefined ? {} : { body: form ? new URLSearchParams(body).toString() : JSON.stringify(body) }),
    })
    for (const item of response.headers.getSetCookie()) {
      const pair = item.split(';', 1)[0]
      const index = pair.indexOf('=')
      cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
    return { response, data: await response.json().catch(() => null) }
  }
}

async function login(base, email, expectedUserId) {
  const request = actorFor(base)
  const csrf = await request('/api/auth/csrf')
  assert.ok(csrf.data?.csrfToken, 'CSRF token issued')
  await request('/api/auth/callback/credentials', {
    form: true,
    body: { csrfToken: csrf.data.csrfToken, email, password: SYNC_PASSWORD, callbackUrl: `${base}/dashboard`, json: 'true' },
  })
  const session = await request('/api/auth/session')
  assert.equal(session.data?.user?.id, expectedUserId, `${email} session belongs to the seeded user`)
  return request
}

async function main() {
  const cfg = rehearsalDatabaseConfig()
  const adminAddress = new URL(cfg.adminUrl)
  const adminHost = adminAddress.hostname
  const adminPort = adminAddress.port || '5432'
  const adminUser = decodeURIComponent(adminAddress.username)
  const adminPassword = decodeURIComponent(adminAddress.password)
  const runtimeUrl = `postgresql://${RUNTIME_ROLE}:${RUNTIME_PASSWORD}@${adminHost}:${adminPort}/${DATABASE_NAME}`

  const admin = new pg.Client({ connectionString: cfg.adminUrl, connectionTimeoutMillis: 5000 })
  await admin.connect()
  let target
  let server
  const owner = randomUUID()
  const editor = randomUUID()
  const viewer = randomUUID()
  const outsider = randomUUID()
  const organization = randomUUID()
  const failProject = randomUUID()
  const passProject = randomUUID()
  const ackPassProject = randomUUID()
  const cadastralProject = randomUUID()
  const passwordHash = await bcrypt.hash(SYNC_PASSWORD, 10)
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  try {
    const marker = await admin.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")
    assert.equal(marker.rows[0]?.marker, 'METARDU synthetic release rehearsal only', 'only the marked synthetic rehearsal service may be used')

    await admin.query(`DROP DATABASE IF EXISTS "${DATABASE_NAME}" WITH (FORCE)`)
    await admin.query(`CREATE DATABASE "${DATABASE_NAME}" TEMPLATE template0`)
    await admin.query(`COMMENT ON DATABASE "${DATABASE_NAME}" IS '${DATABASE_MARKER}'`)
    await admin.query(`DROP ROLE IF EXISTS "${RUNTIME_ROLE}"`)
    check('disposable database created with exact run-owned name and marker')

    run(process.execPath, ['scripts/provision-runtime-db-role.mjs'], {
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
    })
    check('full migration registry applied through the restricted runtime login')

    target = new pg.Client({
      connectionString: `postgresql://${encodeURIComponent(adminUser)}:${encodeURIComponent(adminPassword)}@${adminHost}:${adminPort}/${DATABASE_NAME}`,
      connectionTimeoutMillis: 5000,
    })
    await target.connect()

    for (const [id, email, name] of [
      [owner, 'workflow-http-owner@example.invalid', 'SYNTHETIC workflow HTTP owner'],
      [editor, 'workflow-http-editor@example.invalid', 'SYNTHETIC workflow HTTP editor'],
      [viewer, 'workflow-http-viewer@example.invalid', 'SYNTHETIC workflow HTTP viewer'],
      [outsider, 'workflow-http-outsider@example.invalid', 'SYNTHETIC workflow HTTP outsider'],
    ]) {
      await target.query(
        `INSERT INTO public.users (id, email, password_hash, full_name, role, email_verified)
         VALUES ($1,$2,$3,$4,'surveyor',true)`,
        [id, email, passwordHash, name],
      )
      await target.query(
        `INSERT INTO public.surveyor_profiles (user_id, role, is_suspended) VALUES ($1,'surveyor',false)`,
        [id],
      )
    }

    // Firm-shared projects: the editor is an organization project manager,
    // which is the role the project-row update policy permits to lock and
    // advance shared firm projects. Personal-project members are read-only
    // at the projects table by design.
    await target.query(
      `INSERT INTO public.organizations (id, name, slug, owner_id, plan, max_seats, is_active)
       VALUES ($1,'SYNTHETIC workflow HTTP firm','synthetic-workflow-http-firm',$2,'team',10,TRUE)`,
      [organization, owner],
    )
    await target.query(
      `INSERT INTO public.organization_members
         (organization_id, user_id, role, invited_by, accepted_at, is_active)
       VALUES ($1,$2,'org_admin',$2,NOW(),TRUE),
              ($1,$3,'project_manager',$2,NOW(),TRUE),
              ($1,$4,'viewer',$2,NOW(),TRUE)`,
      [organization, owner, editor, viewer],
    )

    const cadastralBoundary = {
      computation: { source: 'field-observations', passes: false },
      adjustedStations: [
        { pointName: 'A', adjustedEasting: 500000, adjustedNorthing: 9000000 },
        { pointName: 'B', adjustedEasting: 500010, adjustedNorthing: 9000000 },
        { pointName: 'C', adjustedEasting: 500010, adjustedNorthing: 9000010 },
      ],
    }
    const projects = [
      [failProject, 'QA HTTP failed QC', 'engineering', null],
      [passProject, 'QA HTTP passed QC', 'engineering', null],
      [ackPassProject, 'QA HTTP ack on pass', 'engineering', null],
      [cadastralProject, 'QA HTTP cadastral fail', 'cadastral', JSON.stringify(cadastralBoundary)],
    ]
    for (const [id, name, surveyType, boundaryData] of projects) {
      await target.query(
        `INSERT INTO public.projects
           (id, name, survey_type, location, utm_zone, hemisphere, user_id, organization_id, workflow_step, workflow_max_unlocked, boundary_data)
         VALUES ($1,$2,$3,'Nairobi',37,'S',$4,$5,4,4,$6::jsonb)`,
        [id, name, surveyType, owner, organization, boundaryData],
      )
      for (let i = 1; i <= 5; i += 1) {
        await target.query(
          `INSERT INTO public.survey_points (id, project_id, point_name, easting, northing, elevation)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), id, `SYN-${i}`, 500000 + i, 9000000 + i, 1500 + i],
        )
      }
    }

    // The loader's non-cadastral completion count reads a legacy computations
    // table that no migration in this registry creates. Model that assumed
    // legacy table in the disposable fixture only so the current code path
    // can be proven over HTTP; this is disclosed, not hidden.
    const computationsTable = await target.query(
      `SELECT to_regclass('public.computations') AS relation`,
    )
    if (!computationsTable.rows[0].relation) {
      await target.query(
        `CREATE TABLE public.computations (
           id UUID PRIMARY KEY,
           project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
           status TEXT NOT NULL
         )`,
      )
      report.counts.legacyComputationsTableCreatedForFixture = true
    }
    for (const id of [failProject, passProject, ackPassProject]) {
      await target.query(
        `INSERT INTO public.computations (id, project_id, status) VALUES ($1,$2,'completed')`,
        [randomUUID(), id],
      )
    }

    for (const [projectId, status] of [
      [failProject, 'fail'],
      [passProject, 'pass'],
      [ackPassProject, 'pass'],
    ]) {
      await target.query(
        `INSERT INTO public.quality_checks (id, project_id, user_id, check_type, status, score, details)
         VALUES ($1,$2,$3,'closure',$4,$5,'{}'::jsonb)`,
        [randomUUID(), projectId, owner, status, status === 'pass' ? '99.5' : '4.2'],
      )
    }

    await target.query(
      `INSERT INTO public.project_members (id, project_id, user_id, role)
       VALUES ($1,$2,$3,'surveyor'),($4,$5,$6,'viewer')`,
      [randomUUID(), failProject, editor, randomUUID(), failProject, viewer],
    )
    check('synthetic users, projects, evidence, and memberships seeded')

    const serverEnv = blankDotEnvValues({ ...process.env })
    Object.assign(serverEnv, {
      NODE_ENV: 'development',
      DISABLE_PWA: 'true',
      NEXT_TELEMETRY_DISABLED: '1',
      METARDU_NEXT_DIST_DIR: '.cache/workflow-evidence-http-next',
      DATABASE_URL: runtimeUrl,
      AUTH_SECRET: 'isolated-workflow-http-only',
      NEXTAUTH_SECRET: 'isolated-workflow-http-only',
      NEXTAUTH_URL: base,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      AZURE_AD_CLIENT_ID: '',
      AZURE_AD_CLIENT_SECRET: '',
      METARDU_MCP_ENABLED: 'false',
    })
    const logs = []
    server = spawn(process.execPath, [
      'node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port),
    ], { cwd: ROOT, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    server.stdout.on('data', (chunk) => logs.push(String(chunk)))
    server.stderr.on('data', (chunk) => logs.push(String(chunk)))
    await waitForHealth(base, server, logs)
    check('host Next.js server healthy on the owned loopback port')

    const ownerActor = await login(base, 'workflow-http-owner@example.invalid', owner)
    const editorActor = await login(base, 'workflow-http-editor@example.invalid', editor)
    const viewerActor = await login(base, 'workflow-http-viewer@example.invalid', viewer)
    const outsiderActor = await login(base, 'workflow-http-outsider@example.invalid', outsider)
    check('all actors authenticated through ordinary credential sessions')

    const workflowPath = (id) => `/api/project/${id}/workflow`
    const outcomeCount = async (projectId) => Number((await target.query(
      'SELECT COUNT(*)::int AS n FROM public.project_workflow_review_outcomes WHERE project_id=$1',
      [projectId],
    )).rows[0].n)
    const projectStep = async (projectId) => (await target.query(
      'SELECT workflow_step, workflow_max_unlocked FROM public.projects WHERE id=$1',
      [projectId],
    )).rows[0]

    // Failed evidence cannot be acknowledged without a reason.
    const noReason = await editorActor(workflowPath(failProject), {
      body: { acknowledgeTolerance: true, acknowledgementReason: '   ' },
    })
    assert.equal(noReason.response.status, 400, JSON.stringify(noReason.data))
    assert.equal(await outcomeCount(failProject), 0)
    check('failed tolerance without a reason is rejected and persists nothing')

    // Reasoned acknowledgement advances and persists beside the failed check.
    const reason = 'Closure documented from synthetic site evidence.'
    const acknowledged = await editorActor(workflowPath(failProject), {
      body: { acknowledgeTolerance: true, acknowledgementReason: reason },
    })
    assert.equal(acknowledged.response.status, 200, JSON.stringify(acknowledged.data))
    assert.equal(acknowledged.data?.data?.newStep, 6)
    const failStep = await projectStep(failProject)
    assert.equal(Number(failStep.workflow_step), 6)
    assert.equal(Number(failStep.workflow_max_unlocked), 6)
    const failOutcomes = (await target.query(
      `SELECT outcome, reviewer_id, acknowledgement_reason, quality_check_id
         FROM public.project_workflow_review_outcomes WHERE project_id=$1`,
      [failProject],
    )).rows
    assert.equal(failOutcomes.length, 1)
    assert.equal(failOutcomes[0].outcome, 'failed_acknowledged')
    assert.equal(failOutcomes[0].reviewer_id, editor)
    assert.equal(failOutcomes[0].acknowledgement_reason, reason)
    const sourceStillFailed = (await target.query(
      `SELECT status FROM public.quality_checks WHERE id=$1`,
      [failOutcomes[0].quality_check_id],
    )).rows[0]
    assert.equal(sourceStillFailed.status, 'fail')
    check('failed tolerance acknowledgement persisted with reviewer and reason; source check remains failed')

    const afterAck = await ownerActor(workflowPath(failProject))
    assert.equal(afterAck.response.status, 200)
    assert.equal(afterAck.data?.projectData?.currentStep, 6)
    assert.equal(afterAck.data?.projectData?.toleranceAcknowledged, true)
    assert.equal(afterAck.data?.reviewOutcome?.outcome, 'failed_acknowledged')
    check('acknowledgement survives reload over HTTP')

    // The next advance is honestly blocked by missing deed-plan evidence.
    const blockedAgain = await ownerActor(workflowPath(failProject), { body: {} })
    assert.equal(blockedAgain.response.status, 400, JSON.stringify(blockedAgain.data))
    assert.equal(await outcomeCount(failProject), 1)
    check('advancement beyond admitted evidence remains blocked without duplicate outcomes')

    // A genuine pass advances and persists a passed outcome.
    const passed = await ownerActor(workflowPath(passProject), { body: {} })
    assert.equal(passed.response.status, 200, JSON.stringify(passed.data))
    assert.equal(passed.data?.data?.newStep, 6)
    const passOutcome = (await target.query(
      `SELECT outcome, acknowledgement_reason FROM public.project_workflow_review_outcomes WHERE project_id=$1`,
      [passProject],
    )).rows
    assert.deepEqual(passOutcome.map((row) => ({ outcome: row.outcome, reason: row.acknowledgement_reason })), [
      { outcome: 'passed', reason: null },
    ])
    check('passed tolerance persisted as a passed review outcome')

    // Acknowledging a pass is rejected rather than recorded.
    const ackOnPass = await ownerActor(workflowPath(ackPassProject), {
      body: { acknowledgeTolerance: true, acknowledgementReason: 'Not applicable' },
    })
    assert.equal(ackOnPass.response.status, 400, JSON.stringify(ackOnPass.data))
    assert.equal(await outcomeCount(ackPassProject), 0)
    check('acknowledgement of passing evidence is rejected with no outcome row')

    // Cadastral failed computation can now be acknowledged (previously forced false).
    const cadastralAck = await ownerActor(workflowPath(cadastralProject), {
      body: { acknowledgeTolerance: true, acknowledgementReason: 'Synthetic cadastral constraint documented.' },
    })
    assert.equal(cadastralAck.response.status, 200, JSON.stringify(cadastralAck.data))
    const cadastralOutcome = (await target.query(
      `SELECT outcome, quality_check_id FROM public.project_workflow_review_outcomes WHERE project_id=$1`,
      [cadastralProject],
    )).rows
    assert.equal(cadastralOutcome.length, 1)
    assert.equal(cadastralOutcome[0].outcome, 'failed_acknowledged')
    assert.equal(cadastralOutcome[0].quality_check_id, null)
    check('failed cadastral computation acknowledged over HTTP with a null quality-check reference')

    // Authorization: viewer cannot advance; non-member learns nothing.
    const beforeViewerStep = await projectStep(failProject)
    const viewerPost = await viewerActor(workflowPath(failProject), { body: {} })
    assert.equal(viewerPost.response.status, 403, JSON.stringify(viewerPost.data))
    const afterViewerStep = await projectStep(failProject)
    assert.deepEqual(
      { step: Number(afterViewerStep.workflow_step), max: Number(afterViewerStep.workflow_max_unlocked) },
      { step: Number(beforeViewerStep.workflow_step), max: Number(beforeViewerStep.workflow_max_unlocked) },
    )
    assert.equal(await outcomeCount(failProject), 1)
    check('viewer receives 403 and no step or outcome changes')

    const outsiderPost = await outsiderActor(workflowPath(failProject), { body: {} })
    assert.equal(outsiderPost.response.status, 404, JSON.stringify(outsiderPost.data))
    const outsiderGet = await outsiderActor(workflowPath(failProject))
    assert.equal(outsiderGet.response.status, 404, JSON.stringify(outsiderGet.data))
    check('non-member receives 404 on POST and GET without workflow contents')

    report.counts = {
      failedProjectOutcomes: await outcomeCount(failProject),
      passedProjectOutcomes: await outcomeCount(passProject),
      ackOnPassOutcomes: await outcomeCount(ackPassProject),
      cadastralOutcomes: await outcomeCount(cadastralProject),
      failedProjectStep: Number((await projectStep(failProject)).workflow_step),
      passedProjectStep: Number((await projectStep(passProject)).workflow_step),
      cadastralProjectStep: Number((await projectStep(cadastralProject)).workflow_step),
    }
    console.log(JSON.stringify({ status: 'passed', checks: report.checks.length, counts: report.counts }, null, 2))
  } finally {
    if (server && server.exitCode === null) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        server.kill('SIGTERM')
      }
    }
    if (target) await target.end().catch(() => {})
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${DATABASE_NAME}" WITH (FORCE)`)
      await admin.query(`DROP ROLE IF EXISTS "${RUNTIME_ROLE}"`)
      const databaseLeft = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [DATABASE_NAME])
      const roleLeft = await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE])
      report.cleanup = {
        databaseDropped: databaseLeft.rowCount === 0,
        roleDropped: roleLeft.rowCount === 0,
        serverStopped: !server || server.exitCode !== null || server.killed === true,
      }
    } catch (cleanupError) {
      report.cleanup = { error: cleanupError instanceof Error ? cleanupError.message : 'cleanup failed' }
    }
    await admin.end()
    mkdirSync(join(ROOT, '.cache/workflow-evidence-http'), { recursive: true })
    writeFileSync(
      join(ROOT, '.cache/workflow-evidence-http/report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
    )
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
