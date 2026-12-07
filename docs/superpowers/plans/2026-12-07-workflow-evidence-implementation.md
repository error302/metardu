# Workflow-evidence hardening — implementation plan

- Date: 2026-12-07
- Branch: `feature/workflow-evidence-2026-12-07` (from integrated main `cf5bdfe7…`)
- Design contract: `docs/superpowers/specs/2026-12-06-workflow-evidence-hardening-design.md`
  (approved 2026-12-06; mainline-first amendment directed 2026-12-07)
- Rule: every task is test-first. Failing tests are committed in the same
  commit as their fix, or immediately before it. No assertion is weakened to
  pass. No applied migration file is edited.

## Ground truth established by source inspection (2026-12-07)

- `quality_checks` real columns (migration `035_consolidated_missing_tables.sql`
  line 343): `id, project_id, user_id, check_type, status('pass'|'fail'|'warn'),
  score, details, created_at`. There is no `passed` and no `acknowledged`
  column; `src/app/api/project/[id]/workflow/route.ts` queries them inside
  `try/catch` and swallows the error, then forcibly clears cadastral
  acknowledgement (route lines 77–93 and 170–188).
- `advanceWorkflow()` (`src/lib/workflows/projectWorkflowEngine.ts` line 436)
  returns `project.currentStep + 1`; `getWorkflowStatus()` computes
  `canAdvance` against `index === currentStep + 1` (line 324). For workflows
  registered 1,2,3,4,6 (engineering, construction, geodetic, drone,
  deformation) both produce nonexistent step 5.
- `nextStepIndex()` (`src/lib/workflows/workflowRegistry.ts` line 116) returns
  `currentIndex + 1` — same phantom-step-5 defect.
- Four identical `normalizeSurveyType` helpers default unknown/empty to
  `topographic`: `src/app/project/[id]/layout.tsx` line 13,
  `src/app/project/[id]/workspace/page.tsx` line 14,
  `src/app/project/[id]/submission/page.tsx` line 12,
  `src/lib/validation/statutoryGateLoader.ts` line 65.
- `db.transaction(fn)` exists (`src/lib/db.ts` line 319) with RLS context and
  rollback on throw. `apiHandler({ auth: true })` provides `ctx.userId`,
  `ctx.body`, `ctx.params`.
- Next free migration number: 129 (registry ends at `128_verified_trial_grants.sql`).
- Existing workflow test: `src/lib/workflows/__tests__/workflowEngine.test.ts`
  (the `npx jest src/lib/workflows` 1/1 suite).

## Design deviation (recorded, not silent)

The design introduces a temporary TypeScript legacy-index map and removes it
after the backfill. Ordered registry navigation (`nextStepIndex` returning the
next *registered* index greater than the current one) already interprets a
stored sentinel 5 correctly for the 4→6 workflows at read time, and the
backfill normalizes storage. A separate TS map would be dead code on arrival,
so this plan implements ordered navigation + backfill and skips the
never-shipped map. This satisfies the design's acceptance criterion ("the
one-shot backfill makes the temporary legacy map unnecessary") with one less
intermediate state. Recorded in the progress doc at delivery.

---

## Task 1 — Registry: ordered navigation (no phantom step 5)

Files:
- `src/lib/workflows/workflowRegistry.ts`
- `src/lib/workflows/__tests__/workflowRegistry.test.ts` (new)

Tests first (`workflowRegistry.test.ts`):
- `nextStepIndex('engineering', 4)` → `6`; `('engineering', 6)` → `null`;
  `('engineering', 5)` (stored sentinel) → `6`.
- `nextStepIndex('cadastral', 5)` → `6`; `('cadastral', 6)` → `null`.
- `nextStepIndex('topographic', 4)` → `5` (topo step 5 stays valid).
- `getStep('engineering', 5)` → `undefined` (never invent a step).
- Every registered workflow: steps strictly ascending; ids unique; last step
  is `submission`; every `routeSuffix` either null or starts without `/`.

Implementation:
```ts
export function nextStepIndex(surveyType: SurveyType, currentIndex: number): number | null {
  const steps = WORKFLOWS[surveyType]?.steps ?? [];
  const next = steps
    .filter((s) => s.index > currentIndex)
    .sort((a, b) => a.index - b.index)[0];
  return next?.index ?? null;
}
```

Commit 1: failing test → fix → `npx jest src/lib/workflows` green.

## Task 2 — Engine: advance through registered steps

Files:
- `src/lib/workflows/projectWorkflowEngine.ts`
- `src/lib/workflows/__tests__/workflowEngine.test.ts` (extend)

Tests first:
- Engineering fixture (non-contiguous): complete step 4 → `advanceWorkflow`
  returns 6; `canAdvance` true at step 4; at step 6 → `canAdvance` false,
  `advanceWorkflow` returns null.
- Cadastral fixture: step 5 → 6.
- `getWorkflowStatus` never emits a status row for an unregistered index.

Implementation: replace both `currentStep + 1` computations with the ordered
next step from the same step list (local helper on `steps`, so the pure engine
stays dependency-free):
```ts
function nextRegisteredIndex(steps: WorkflowStepDef[], current: number): number | null {
  const next = steps.filter((s) => s.index > current).sort((a, b) => a.index - b.index)[0];
  return next?.index ?? null;
}
```
`canAdvance` uses `nextRegisteredIndex(steps, currentStep) !== null` plus
current-step completion; `advanceWorkflow` returns that next index or null.

Commit 2.

## Task 3 — Migration 129: review outcomes table + idempotent step backfill

Files:
- `src/lib/db/migrations/129_project_workflow_review_outcomes.sql` (new)
- `tests/workflow-review-outcomes.migration.native.test.ts` (new, env-gated
  like `tests/observation-upgrade.native.test.ts`)

SQL content (single migration, UP only):
1. Table:
```sql
CREATE TABLE public.project_workflow_review_outcomes (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  quality_check_id UUID REFERENCES public.quality_checks(id) ON DELETE SET NULL,
  outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('passed','failed_acknowledged')),
  evidence_fingerprint TEXT NOT NULL CHECK (evidence_fingerprint ~ '^[a-f0-9]{64}$'),
  reviewer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  acknowledgement_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
   Append-only enforcement (deny UPDATE/DELETE) with the same trigger style as
   migration 125; index `(project_id, created_at DESC)`.
2. RLS: enable + policies using the established project-access helper pattern
   (read = project member via the existing access function used by migration
   125's `surface_review_project_access`; write = same helper with
   `require_write = TRUE`). Follow migration 125's function/grant layout
   exactly.
3. Backfill (idempotent, deterministic, scoped):
```sql
UPDATE public.projects
   SET workflow_step = 6,
       workflow_max_unlocked = GREATEST(COALESCE(workflow_max_unlocked, 0), 6),
       updated_at = NOW()
 WHERE survey_type IN ('engineering','construction','geodetic','drone','deformation')
   AND workflow_step = 5;
UPDATE public.projects
   SET workflow_max_unlocked = LEAST(GREATEST(COALESCE(workflow_max_unlocked, workflow_step, 1), COALESCE(workflow_step, 1)), 6)
 WHERE COALESCE(workflow_max_unlocked, -1) > 6
    OR COALESCE(workflow_max_unlocked, -1) < COALESCE(workflow_step, 1);
```
   Cadastral and topographic step 5 are untouched. Unknown survey types are
   not relabelled. `workflow_max_unlocked` is only clamped into the valid
   1–6 range and never decreased below the stored step. High unlocked values
   alone cannot admit submission (admission is evidence-based, Task 9).

Migration native test (disposable loopback DB, synthetic fixtures only):
- fixtures: five-type project with step 5; cadastral project with step 5
  (must stay 5); topographic step 5 (stays 5); null step; step 3 with
  max_unlocked 9 (clamped to 6, ≥ step); already-normalized rows;
- run the migration runner twice against the same DB → identical checksums
  and row states (idempotence);
- assert no `UPDATE` triggers on the review table mutate rows (append-only).

Commit 3: migration + test. Register the migration only through the normal
runner; never touch `verify-migrations` baselines by hand.

## Task 4 — Shared survey-type resolver

Files:
- `src/lib/workflows/surveyTypeResolution.ts` (new, pure)
- `src/lib/workflows/__tests__/surveyTypeResolution.test.ts` (new)

Contract:
```ts
export type SurveyTypeResolution =
  | { status: 'resolved'; surveyType: SurveyType; raw: string }
  | { status: 'unresolved'; raw: string; reason: 'empty' | 'unknown' };

export function resolveSurveyType(raw: string | null | undefined): SurveyTypeResolution
```
- trim/lowercase; explicit aliases preserved from the four current helpers:
  boundary→cadastral, building/pile→construction, road→engineering,
  control→geodetic, uav→drone, monitor→deformation;
- exact canonical names resolve; substring matching kept ONLY for the existing
  alias tokens (no new fuzzy behavior);
- empty → unresolved('empty'); anything else unknown → unresolved('unknown');
  no default type, ever.

Tests: every canonical type; every alias; 'TOPOGRAPHIC ' case/space; '',
null, undefined → 'empty'; 'soil', 'unknown-thing' → 'unknown'.

Commit 4.

## Task 5 — SurveyTypeResolution presentation gate (one component)

Files:
- `src/components/projects/SurveyTypeResolution.tsx` (new)
- `src/components/projects/__tests__/SurveyTypeResolution.test.tsx` (new)

Props: `projectId`, `raw` (string). Renders design-token notice, lucide
`Compass` icon (no emoji), text explaining the survey type could not be
interpreted, and a link "Open project settings" to
`/project/{id}/settings`. Accessible: role="status", no color-only meaning.

Reuse in Task 7/9; layout does not render it (per design, layout must not
invent an interpretation or independently gate).

Commit 5.

## Task 6 — Server-only workflow evidence loader

Files:
- `src/lib/workflows/projectWorkflowEvidence.ts` (new, server-only)
- `src/lib/workflows/__tests__/projectWorkflowEvidence.test.ts` (new)

Exports:
- `loadProjectWorkflowData(projectId): Promise<ProjectWorkflowEvidence>`
  where `ProjectWorkflowEvidence = { data: ProjectWorkflowData; quality: QualityEvidence; }`
- `QualityEvidence`:
  - `kind: 'quality_check' | 'cadastral_computation' | 'unknown'`
  - `checkId?: string`, `status?: 'pass' | 'fail' | 'warn'`, `score?: string`
  - `cadastralPasses?: boolean | null` (from `boundary_data.computation.passes`)
  - `fingerprint: string` (deterministic sha-256 hex over the decision inputs:
    kind, checkId, status, score, cadastralPasses, computation source,
    adjustedStations length — JSON, stable ordering)
- `latestReviewOutcome(projectId, fingerprint)` → active outcome row or null
  (only when `evidence_fingerprint` still matches).

Behavior:
- same evidence assembly as the current GET (counts, computation, deed plan,
  package) — extracted once and reused by GET and POST;
- each optional read keeps its failure explicit: catch marks that slice
  `unknown` instead of silently 0 for quality; counts stay 0 on absence as
  today (table-missing case remains tolerated);
- pure helpers (`deriveQualityEvidence`, `computeEvidenceFingerprint`) are
  exported for unit tests without a DB.

Tests (mocked `@/lib/db`, following existing route-test patterns):
- quality_check pass → fingerprint stable across loads with same inputs;
- status 'warn' or unrecognized → unresolved (not pass, not acknowledged);
- cadastral: source 'field-observations' + ≥3 stations → passes from
  `boundary_data.computation.passes`; absent/null → unknown;
- stale outcome (fingerprint mismatch) → null;
- db failure on quality read → `kind: 'unknown'`, never silently passed.

Commit 6.

## Task 7 — Workflow route: shared loader + transactional POST

Files:
- `src/app/api/project/[id]/workflow/route.ts` (rewrite)
- `tests/workflow-route-admission.test.ts` or extend the existing focused
  workflow route test file (locate by `grep -l "workflow" tests/` at
  implementation time; the 41/41 route+permissions suite is the anchor)

GET: use `loadProjectWorkflowData` + `getWorkflowStatus`; response shape
unchanged (`{ data, projectData }`) plus `quality` and `reviewOutcome` fields.

POST contract:
- body: `{ acknowledgeTolerance?: boolean; acknowledgementReason?: string }`
  (targetStep is implicit: the next registered step; forward skips are
  rejected by construction).
- inside `db.transaction`:
  1. `SELECT ... FOR UPDATE` the project row;
  2. re-check `canAccessProject(ctx.userId, id)` and
     `canAdvanceWorkflow(role)` inside the transaction;
  3. load evidence (pure parts recomputed from the locked row + counts);
  4. compute next registered step; blocked → 400 with blockers (unchanged
     shape);
  5. at Review step completion:
     - `quality.kind === 'cadastral_computation'`:
       `cadastralPasses === true` → outcome 'passed';
       `cadastralPasses === false` → requires
       `acknowledgeTolerance === true` and non-empty
       `acknowledgementReason` (trimmed) → outcome 'failed_acknowledged';
       `null` → unknown evidence: cannot be acknowledged, blocked;
     - `quality.kind === 'quality_check'`:
       `status === 'pass'` → 'passed'; `status === 'fail'` → acknowledgement
       as above; `warn`/unknown → blocked, not acknowledgeable;
     - `kind === 'unknown'` → blocked with explicit message;
     - acknowledge requested while evidence passes, or absent when required,
       or with empty/whitespace reason → 400 with field-specific error;
  6. insert `project_workflow_review_outcomes` row (reviewer = ctx.userId,
     quality_check_id where applicable, fingerprint, reason);
  7. `UPDATE projects SET workflow_step = $next,
     workflow_max_unlocked = GREATEST(existing, $next), updated_at = NOW()`.
- cadastral forced `toleranceAcknowledged = false` line is deleted; failed
  cadastral computations are acknowledgeable like any other failure.
- persistence failure → 500 after rollback; step and outcome unchanged.

Tests first:
- pass → 200, outcome row 'passed' persisted, step advanced;
- fail + reason → 200, 'failed_acknowledged' with reason + reviewer, step
  advanced; source `quality_checks` row untouched (still 'fail');
- fail without reason → 400; whitespace-only reason → 400;
- acknowledge on pass → 400 (no misleading record);
- unknown evidence + acknowledge → 400;
- stale path: pre-existing outcome with old fingerprint does not satisfy the
  new failed evidence;
- viewer role → 403, no rows written; non-member → 404, no existence leak;
- forced db failure at insert → 500 and project step unchanged (rollback).
- cadastral failed computation can now be acknowledged (previously force-cleared).

Commit 7 (tests + rewrite together once green).

## Task 8 — Workspace Review UI through the gated route

Files:
- `src/components/workspace/WorkflowStepPanel.tsx`
- `src/components/workspace/ProjectWorkspaceClient.tsx`
- focused component tests (extend the existing workspace test files located
  by grep for `WorkflowStepPanel` in tests/)

Changes:
- remove direct writes of `workflow_step` / `workflow_max_unlocked` through
  the client data API; all forward navigation calls
  `POST /api/project/{id}/workflow`;
- Review step renders actual quality state from the GET `quality` field:
  pass → "Continue" (normal POST); fail → reason textarea (required, retains
  text across a failed submit) + explicit button
  "Acknowledge failed tolerance and continue" (POST with
  acknowledgeTolerance + acknowledgementReason); unknown/warn → explicit
  blocked state, no acknowledge control;
- no emojis, lucide icons only, existing tokens, 360 px safe (no horizontal
  overflow; controls stack).

Tests: pass path posts without ack fields; fail path posts with reason and
retains text after 400; unknown renders no ack control; no client data-API
step write remains (static assertion in test via fetch mock expectations).

Commit 8.

## Task 9 — Shared survey-type resolution in the four call sites + submission admission

Files:
- `src/app/project/[id]/layout.tsx` — replace local helper with
  `resolveSurveyType`; unresolved passes `undefined` downstream (no invented
  type);
- `src/app/project/[id]/workspace/page.tsx` — resolve; unresolved → render
  `SurveyTypeResolution` gate (settings remain reachable);
- `src/app/project/[id]/submission/page.tsx` — server-side admission:
  1. unresolved → `SurveyTypeResolution` gate;
  2. `loadProjectWorkflowData` + registered submission-step entry predicate
     unmet → workflow-admission result naming the actual blocker with a route
     back to the workspace;
  3. met → render `SubmissionClient` with the resolved type; delete the
     bespoke submission survey-type notice and redundant casts;
- `src/lib/validation/statutoryGateLoader.ts` — widen input to
  `SurveyTypeResolution`; unresolved → explicit blocking/unassessed violation
  BEFORE any survey-type-specific rule or profile selection; no cadastral/topo
  default. Audit callers + tests that assumed a guaranteed `SurveyType`
  (`tests/statutory-loader-integrity.test.ts`,
  `tests/statutory-gate-fail-closed.test.ts` are the known anchors).

Tests first:
- loader integrity test asserts the unresolved violation precedes tolerance
  rules;
- submission page test: unresolved type renders the shared gate; evidence
  short of submission renders the admission blocker with the workspace route;
  evidence reaching submission renders SubmissionClient;
- workspace page test: unresolved renders gate.

Commit 9.

## Task 10 — Real disposable PostgreSQL + HTTP proof

File: `scripts/verify-workflow-evidence-http.mjs` (new), modeled on
`scripts/verify-field-sync-http.mjs` + `scripts/rehearsal-database.mjs` +
`.cache/release-verify/cad-io-preview.mjs` env discipline:

1. Uses only the synthetic loopback rehearsal service (127.0.0.1:55433,
   marker-checked comment) — never production containers; no docker exec into
   running services.
2. Creates uniquely named disposable DB + runtime role, exact ownership,
   guaranteed finally-cleanup (drop DB, drop role, kill own child process).
3. Applies the 133+1 migration registry through the restricted runtime login
   (existing migrate-unified pattern).
4. Starts host Next.js on an owned loopback port with ONLY the disposable
   database configuration (dotenv-value blanking like cad-io-preview.mjs).
5. Seeds synthetic owner/editor/viewer/non-member users + project + evidence
   (quality check fail row; cadastral variant with failed computation).
6. Creates authenticated sessions through the app's own login contract
   (`POST /api/auth/callback/credentials`), then:
   - owner advance with failed check + reason → 200; GET shows advanced step;
     outcome row present with reason + reviewer;
   - advance again without new evidence → 400 blockers;
   - viewer POST → 403; non-member POST → 404 (and GET 404);
   - reason-less ack → 400; ack-on-pass → 400;
   - cadastral failed computation ack → persisted;
   - re-run idempotence: script is repeatable.
7. Prints exact counts + exits non-zero on any failure; drops only its own
   resources and verifies cleanup.

Run it; record exact numbers in the progress doc. This is synthetic proof,
never field/production proof.

Commit 10.

## Task 11 — Full verification + docs

- `npx jest src/lib/workflows`
- focused: workflow route, workspace, submission, statutory, migration tests
- `npx tsc --noEmit`, `npm run typecheck:tests`, `npm run typecheck:tools`
- `npm run lint` (full gate)
- `npm run docker:verify` (read-only production health)
- Update `docs/SURVEYORS_WORKSPACE_PROGRESS.md` (exact commands/counts) and
  `TASKS.md` (verified / implemented-unverified / blocked).
- Push `feature/workflow-evidence-2026-12-07` through the full pre-push hook.

Commit 11. Promotion of THIS slice to main is a separate, later decision with
its own receipt.

## Acceptance reminders

- Review dead-end gone: pass continues; failed tolerance acknowledged with
  reason; outcome survives reload; unknown evidence never acknowledged.
- Viewer 403 / non-member 404 over real HTTP; no existence disclosure.
- No phantom step 5; backfill removes reliance on any TS legacy map.
- One resolver, one resolution gate; unknown types never become topographic.
- Submission obeys the same evidence rule server-side.
- No emojis; lucide icons; 360–412 px usable.
