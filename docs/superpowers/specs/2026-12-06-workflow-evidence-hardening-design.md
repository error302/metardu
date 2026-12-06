# Workflow evidence hardening — design

- Date: 2026-12-06; main-integration directive added 2026-12-07
- Repository: `error302/metardu`
- Integration branch: `integrate/production-main-2026-12-06`
- Release baseline: `d4f76fce9a29681aac0c4e277de2440dd10edb15`
- Mainline baselines: `origin/main` `8fcdb723302d090e560802c58a97e9e2b65f6d6a`; local `main` `7d6c9066aa1991e473d480b8b6cede1da7df24e1`
- Status: approved in chat on 2026-12-06; owner explicitly directed integration into `origin/main` on 2026-12-07

## Purpose

Remove the classic project workspace's Review dead-end and make workflow
navigation, submission admission, and survey-type interpretation depend on the
same persisted evidence. A surveyor must be able to continue after a genuine
quality pass or explicitly acknowledge a failed tolerance check. An
acknowledgement must remain attributable, persisted, and distinct from a pass.

This is a vertical correction to existing project flows, not a new workspace,
a rewrite of the workflow engine, or a claim that the wider surveyor workspace
program is complete.

## Source findings and scope corrections

1. The current release branch is 395 commits ahead of `origin/main`; the
   supplied master implementation document inspected the older mainline. The
   owner explicitly directed that main receive the production fixes before the
   workflow work. A normal merge, not a reset or history rewrite, integrates
   the release and both sets of main-only commits. No second worktree or
   application container is created.
2. `quality_checks` is created with `check_type`, `status`, `details`, and
   related fields, but the workflow route queries nonexistent `passed` and
   `acknowledged` columns. The resulting errors are swallowed. Cadastral
   acknowledgement is then forcibly cleared.
3. The workspace changes `projects.workflow_step` and
   `workflow_max_unlocked` through the client data API instead of the gated
   workflow POST route.
4. Engineering, construction, geodetic, drone, and deformation workflows have
   registered steps 1, 2, 3, 4, and 6. `nextStepIndex()` incorrectly returns
   nonexistent step 5 after step 4.
5. No shared `resolveSurveyType`, `SurveyTypeResolution` component, read-time
   legacy-step compatibility map, or legacy index table exists in the checked
   branches. These prerequisites are included in this design. "Legacy index
   table" means the temporary TypeScript compatibility mapping, not a physical
   database table.
6. The exact requested command `npx jest src/lib/workflows` passes at baseline
   with Jest 30.3.0 and ts-jest 29.4.9: one suite and one test. Dependency
   versions remain unchanged unless a new test demonstrates a concrete
   incompatibility.
7. `npm run docker:verify` passed before design work. Production is healthy;
   production mutation and promotion are outside this implementation slice.

## Non-goals

- No new project shell, visual redesign, or additional survey workflow type.
- No claim that this vertical slice completes the attached master implementation
  directive. Execute that directive incrementally in its prescribed Phase 0/1
  order, with `docs/SURVEYORS_WORKSPACE_PROGRESS.md` recording the remaining
  MAP/GLOB/CAD/TOP/ENG/OPS work and release gates.
- No assertion that a tolerance acknowledgement makes failed evidence pass,
  certifies a survey, or authorizes statutory submission.
- No edits to applied migration files or historical migration hashes.
- No production database writes, customer-data fixtures, container promotion,
  blanket Docker cleanup, or new preview/application containers.
- No Jest/ts-jest version churn without a reproduced failure.

## Phase 0 — required mainline integration

Before the workflow implementation, promote the complete production release
history into `origin/main` without discarding main-only work:

- Base a focused integration branch on local `main`, which contains five
  mainline commits plus nine additional unpushed deployment corrections.
- Merge `release/mpesa-checkout-2026-11-26` with a normal merge commit.
  Resolve the eleven conflicted files semantically, retaining the production
  RBAC role vocabulary and evidence schema, main's non-member 404 behavior,
  anonymous-TTFB optimization, API-only identity headers, deployment guards,
  and both PDFKit and Puppeteer runtime externalization.
- Keep exactly one guarded `beforeFiles` collaboration WebSocket rewrite and
  the release middleware exclusion.
- Do not resurrect seven retired one-off audit/session scripts that conflict
  with the release's credential and dead-code cleanup.
- Preserve the untracked user-owned `docs/ZAI_METARDU_COMPLETION_HANDOFF.md`;
  never add it to the integration.
- Correct the organization-member policy so a demoted original firm creator
  cannot manage members through the stale `projects.user_id` creator field.
- Verify the resulting tree against the release: only the reviewed main-side
  improvements should separate them.
- Run focused tests, type checks, lint, the full pre-push gate, and push the
  integration through GitHub to `main`. Main is not branch-protected at the
  time of inspection; use the repository's available PR/merge path where
  practical, never a force-push.

The workflow-evidence implementation then branches from the integrated
mainline and is promoted to main only after its own verification gates.

## Architecture

### A. One workflow evidence contract

Extract the duplicated GET/POST evidence assembly into a server-only workflow
loader. The API route and submission page will use the same
`ProjectWorkflowData` and pure workflow-engine predicates. The loader will:

- read the project and actual point, fieldbook, computation, plan, and package
  evidence;
- preserve unknown evidence as unknown rather than converting read failures to
  successful or empty evidence;
- derive cadastral tolerance from the retained field-observation computation;
- derive other tolerance outcomes only from explicit `quality_checks.status`
  values (`pass`/`fail`), with warnings and unrecognized states unresolved;
- retain the quality-check identity or a deterministic fingerprint of the
  project computation used for the decision; and
- return the active review outcome only when its evidence fingerprint still
  matches the current evidence.

Authorization stays outside the evidence loader and is checked before any
workflow contents are returned or changed. A non-member receives 404 from the
workflow POST, avoiding project-existence disclosure. A viewer receives 403 and
no write occurs.

### B. Durable review outcomes and gated step writes

Add one append-only `project_workflow_review_outcomes` migration with:

- stable UUID;
- project reference;
- optional source `quality_checks` reference for database-backed checks;
- `passed` or `failed_acknowledged` outcome;
- exact evidence fingerprint;
- reviewer identity;
- acknowledgement reason where applicable; and
- creation timestamp, with a project/history read index.

The table stores review decisions, not replacement quality measurements. A
failed acknowledgement never sets the source check to passed.

The workflow POST accepts the requested target step and, only when needed, an
acknowledgement flag and non-empty reason. Inside one transaction it will:

1. lock and reload the project;
2. re-check actor membership and editing permission;
3. reload current evidence;
4. reject forward skips and unmet entry/completion conditions;
5. at Review, require either current passed evidence or an acknowledgement of
   current failed evidence;
6. insert the corresponding review outcome; and
7. update `workflow_step` and `workflow_max_unlocked` without decreasing the
   normalized unlocked position.

Unknown quality evidence cannot be acknowledged into completion. A request to
acknowledge a passing, unchanged, or unrelated check is rejected rather than
creating a misleading record. Persistence or transaction failure returns an
error and leaves both the review outcome and step unchanged. Existing clients
that only ask to advance remain compatible.

The workspace Review UI will show the actual quality state and retain entered
text after failure. It will offer a normal continue action for a pass and an
explicit **Acknowledge failed tolerance and continue** action with a required
reason for a failure. Forward step writes use the workflow route. Backward
navigation cannot manufacture completion or a review outcome. Controls use
existing design tokens and Lucide icons, with no emojis.

### C. Ordered steps and one-shot backfill

Correct registry navigation to select the next ordered registered step instead
of adding one to its numeric index. Add focused tests for non-contiguous
workflows and final-step behavior.

Introduce a narrow read-time compatibility function for the historical invalid
step-5 sentinel only in workflows whose registered sequence jumps from 4 to 6.
Cadastral and topographic step 5 remain valid and unchanged.

Add an idempotent SQL backfill that applies the same explicit mapping to
`projects.workflow_step` and `workflow_max_unlocked`. It will normalize known
legacy values and enforce a coherent stored range/unlocked relationship without
inferring a survey type or unlocking submission against the evidence predicate.
Unknown or unsupported values will not be silently relabelled as topographic.
The SQL will be rehearsed against legacy and valid fixtures and run twice to
prove idempotence.

Once the backfill and its tests are present, remove the temporary TypeScript
legacy-index map. Stored step values then have one canonical interpretation.
The backfill does not weaken the server-side evidence gate: a historical high
number alone cannot admit submission.

### D. Shared survey-type resolution

Add a shared `resolveSurveyType` returning a discriminated resolved/unresolved
result. It will normalize harmless formatting differences and explicitly map
supported legacy identifiers. Unknown, empty, and ambiguous values remain
unresolved; there is no default survey type.

Use this resolver in:

- `src/app/project/[id]/layout.tsx`;
- `src/app/project/[id]/workspace/page.tsx`;
- `src/app/project/[id]/submission/page.tsx`; and
- `src/lib/validation/statutoryGateLoader.ts`.

Add one reusable `SurveyTypeResolution` presentation gate. Workspace and
submission use it for unresolved values; the layout does not independently
invent another interpretation. Project settings remain reachable to correct
project metadata.

Widen the statutory input so an unresolved type is representable. The statutory
gate will return an explicit blocking/unassessed violation before applying
survey-type-specific rules or selecting a default cadastral/topo interpretation.
Audit all callers and tests that assumed a guaranteed `SurveyType`.

`SubmissionClient` will receive only a resolved type. Redundant casts and any
submission-only bespoke survey-type blocking notice will be removed rather
than maintained in parallel.

### E. Submission admission

Before loading or rendering submission generation controls, the submission
page will evaluate the registered submission step using the shared workflow
evidence and entry predicate.

- Unresolved survey type: render the shared `SurveyTypeResolution` gate.
- Evidence does not reach submission: render the normal workflow-admission
  result with the actual blocker and a route back to the current workspace
  step.
- Evidence reaches submission: render `SubmissionClient` with resolved project
  metadata and retained documents.

This is server-side admission, not merely a disabled link. Existing export and
package API authorization and statutory gates remain independent requirements;
this change does not replace them.

## Migration compatibility and recovery

- Applied migrations remain immutable. New work uses the next available
  migration filenames.
- The review table is additive. The step backfill is deterministic, scoped to
  known legacy values, and idempotent.
- Migration tests will cover projects with each affected survey type, valid
  cadastral/topographic step 5, null/low/high values, already normalized rows,
  and repeated execution.
- No customer database clone is used for source testing. Synthetic fixtures
  contain no production coordinates, credentials, or personal data.
- Production promotion is a separate decision requiring the normal fresh
  backup pair, recovery rehearsal, migration compatibility review, candidate
  build, preflight, and post-promotion verification. A rollback image remains
  required; this design does not authorize promotion.

## Test and verification plan

### Unit and component tests

Write failing tests before implementation for:

- pass continuation and durable review recording;
- failed-check acknowledgement with reason and reviewer attribution;
- unknown evidence, stale acknowledgement, missing reason, and database failure
  remaining blocked;
- ordered navigation through steps 4 to 6 and no next step after submission;
- explicit survey-type aliases and unresolved unknown/empty values;
- statutory callers failing closed on unresolved types;
- submission admission before and after the required evidence; and
- viewer/non-member authorization with no mutation.

Reuse the existing `SurveyTypeResolution` gate everywhere once introduced; do
not add a second bespoke submission survey-type notice.

### Real disposable PostgreSQL + HTTP proof

Add a repeatable verification script that:

1. uses only the reviewed synthetic loopback rehearsal service configuration;
2. creates a uniquely named, explicitly marked disposable database and runtime
   role, with exact ownership and guaranteed cleanup;
3. applies the required migration registry and inserts synthetic owner, editor,
   viewer, non-member, project, and evidence fixtures;
4. starts the current host Next.js application on an owned loopback port with
   only the disposable database configuration;
5. creates authenticated sessions through the application's normal session
   contract and calls the actual workflow URL over HTTP;
6. proves forward gating, a successful persisted advance, viewer 403,
   non-member 404, and persisted failed-check acknowledgement; and
7. drops only run-owned database/role/process resources and verifies cleanup.

The verification must not start, stop, build, migrate, restart, or `docker exec`
into any running production or supporting container. Loopback SQL against the
separate synthetic rehearsal service is not production evidence.

### Final source checks

- `npx jest src/lib/workflows`
- focused workflow route, workspace, submission, statutory, and migration tests
- real disposable HTTP verification with exact response and persistence counts
- `npx tsc --noEmit`
- `npm run typecheck:tests`
- `npm run typecheck:tools`
- `npm run lint`
- `npm run docker:verify` as the read-only production health check

Record exact commands and counts in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` and
update `TASKS.md` with verified, implemented-unverified, and blocked items.
Browser/synthetic proof will not be described as field or production proof.

## Acceptance criteria

- A surveyor at Review can continue after an actual pass or record a reasoned
  acknowledgement of an actual failed tolerance check through the workflow
  route, and the outcome survives reload.
- Missing evidence, stale acknowledgement, viewers, and non-members cannot
  advance; non-members receive 404 and viewers receive 403 over real HTTP.
- Non-contiguous registered workflows reach Submission without a nonexistent
  step 5, and the one-shot backfill makes the temporary legacy map unnecessary.
- Layout, workspace, submission, and statutory loading share one survey-type
  resolver; unknown types no longer become topographic.
- Direct submission URLs obey the same evidence-based submission-entry rule as
  the workspace and workflow route.
- The submission page reuses the shared resolution gate and contains no
  redundant bespoke survey-type implementation.
- The requested Jest command runs. Dependency versions change only if a real
  incompatibility is demonstrated and fixed minimally.
- All evidence and remaining production/field limitations are documented.
