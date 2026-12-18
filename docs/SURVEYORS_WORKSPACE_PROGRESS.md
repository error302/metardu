# Surveyor's Workspace — progress

This is the resumable evidence log required by
`METARDU_GLOBAL_SURVEYORS_WORKSPACE_MASTER_IMPLEMENTATION.md`. It records the
current vertical slice, not completion of the master directive.

## Baseline and current revision

- Base / current commit:
  - production release baseline `d4f76fce9a29681aac0c4e277de2440dd10edb15`;
  - `origin/main` baseline `8fcdb723302d090e560802c58a97e9e2b65f6d6a`;
  - local `main` baseline `7d6c9066aa1991e473d480b8b6cede1da7df24e1`
    (origin/main plus nine unpushed deployment corrections);
  - integration merge `e53cde95714006edc750a7ae80e46548f31439cc`
    (parents `7d6c9066…` and `d4f76fce…`); broad-merge lint-gate correction
    `cf5bdfe736dce9bf96d08bd1130565d4e85010a8` on top.
- Branch / PR: `integrate/production-main-2026-12-06` is pushed to origin and
  has been fast-forward-promoted into `origin/main`
  (`8fcdb723302d090e560802c58a97e9e2b65f6d6a` → `cf5bdfe7…`, no force-push).
  The workflow-evidence implementation branch
  `feature/workflow-evidence-2026-12-07` is now also fast-forward-promoted into
  `origin/main` (`cf5bdfe7…` → `598de730…`) and live in production.
- Date: 2026-12-08.
- Active milestone and ticket IDs:
  - Phase 0 repository and evidence baseline;
  - mainline integration prerequisite requested by the owner;
  - Phase 1 workflow-evidence hardening for SW-001 and SW-003, plus the
    owner-requested Review outcome, durable backfill, real workflow HTTP proof,
    and submission admission slice;
  - approved design contract:
    `docs/superpowers/specs/2026-12-06-workflow-evidence-hardening-design.md`.
- Source working-tree safety: the untracked user-owned
  `docs/ZAI_METARDU_COMPLETION_HANDOFF.md` is preserved and not staged.

## Verified completed work

### Baseline

- `npm run docker:verify` passed on 2026-12-06: required production services
  healthy, one application container, migration service completed, backup
  archive/header check present, no dated verification images/builders. This is
  read-only runtime evidence, not recovery or field acceptance.
- `npx jest src/lib/workflows` passed before workflow changes: 1 suite, 1 test.
  Jest 30.3.0 and ts-jest 29.4.9 therefore remain unchanged unless a concrete
  incompatibility is demonstrated.
- `git merge-tree` inspection found real divergence, not a fast-forward:
  release 395 unique commits; origin/main 5; local main a further 9.

### Mainline integration, implemented and staged

- Merged the release into a focused branch based on local main without reset,
  force-push, another worktree, or another application container.
- Resolved all 11 conflict files. The staged integrated tree differs from the
  production release only by the reviewed main-side improvements and the
  design/progress documentation; the production fixes are not dropped.
- Preserved production RBAC/evidence behavior, main's non-member 404 behavior,
  anonymous-TTFB optimization, API-only identity headers, deployment guards,
  memory corrections, and PDFKit + Puppeteer externalization.
- Retained exactly one guarded `beforeFiles` collaboration WebSocket rewrite.
- Did not resurrect seven retired one-off audit/session scripts containing
  disabled or dead code.
- Corrected member management so a demoted original firm creator cannot retain
  authority solely through `projects.user_id`.
- Focused verification passed:
  - workflow route + project permission tests: 41/41 after the new demotion
    regression test;
  - subscription + middleware tests: 14/14;
  - broader component selection during integration: 427/427 (the literal
    bracketed workflow route was subsequently rerun separately as above);
  - collaboration release tests: 3/3;
  - `npx tsc --noEmit`: passed;
  - `npm run typecheck:tests`: passed;
  - `npm run typecheck:tools`: passed;
  - `node --check next.config.js`, `scripts/deploy-app.mjs`, and
    `scripts/smoke-production.mjs`: passed.

## Implemented but unverified

- (none for Phase 0 — integration is pushed and promoted; see the verified
  section.)

## Secret-scan remediation receipt (2026-12-08)

- GitGuardian reported one "Generic CLI Secret" incident attributed to commit
  `38c0091` (2026-10-15). Source investigation found the actual value: a UUID
  test fixture `e9d3d732-9925-4dc8-9343-58a871cf3296` used as an opaque MBTiles
  session key in `src/lib/field/__tests__/mbtiles.test.ts`, introduced in
  `daa272b0` (2026-10-12) and already replaced in current code by a labelled
  synthetic value. It is a random UUID with no provider context in a file whose
  comment forbids live keys; nothing real to revoke. The flagged commit itself
  is the cleanup commit that removed the vendored artifacts; `gitleaks git` on
  that commit's patch alone reports zero findings.
- Hardening delivered alongside: gitleaks v8.30.1 installed locally (user
  PATH), so the pre-push hook's secret scan is now active instead of skipped.
  The vendored `.gitleaks.toml` was migrated from the deprecated top-level
  `[allowlist]` to `[[allowlists]]` (required by gitleaks ≥8.30, still
  compatible with the CI-pinned v8.24.3), and the `metardu-obvious-placeholders`
  allowlist gained `regexTarget = "secret"` so its documented placeholder
  patterns actually compare against captured values.
- The fixture value was changed to `placeholder-key` (asserted nowhere; the
  focused suite passes 2/2). A full-range gitleaks scan of the promoted history
  (`8fcdb723..cf5bdfe7`, 405 commits) reports exactly one finding: the
  historical UUID above, already absent from HEAD. CI's documented rotation
  debt (a real Postgres password in history at `8c433880`, see
  `.github/workflows/gitleaks.yml`) remains an owner action.
- Owner action remaining: mark the GitGuardian incident resolved as a false
  positive (synthetic UUID fixture; reference `daa272b0` → replaced in current
  code). History rewriting was not performed: a force-push of main conflicts
  with the promotion rules, and a synthetic UUID does not warrant it.

## Workflow-evidence implementation — tasks 1–3 verified (2026-12-08)

Branch `feature/workflow-evidence-2026-12-07`; plan at
`docs/superpowers/plans/2026-12-07-workflow-evidence-implementation.md`.

- Task 1 — registry navigation follows the registered step order
  (`nextStepIndex`), so the five workflows registered 1,2,3,4,6 no longer
  produce a nonexistent step 5 and final steps return null. New registry
  integrity suite failed first, then passed. `npx jest src/lib/workflows`:
  3 suites, 15 tests green.
- Task 2 — the engine's `advanceWorkflow` and `canAdvance` resolve the next
  step through the survey type's registered order (canonical-ladder fallback
  only for types unknown to the registry), so the workflow POST stops storing
  the sentinel 5. Route-related suites: 7 suites, 40 tests green.
- Task 3 — migration `129_project_workflow_review_outcomes.sql`: append-only,
  RLS-guarded review outcomes (passed / failed_acknowledged with a required
  reason, sha-256 evidence fingerprint, attributed reviewer, no mutation
  trigger) plus the scoped one-shot repair mapping stored sentinel 5 → 6 for
  the five 4→6 workflows, clamping max unlocked into the coherent 1..6 range,
  and leaving cadastral/topographic step 5 and unknown types untouched.
  Verified by `scripts/verify-workflow-migration-129.mjs` on a fresh disposable
  loopback database: 134 migrations applied through the restricted runtime
  login (ledger verified), the repair replayed onto legacy fixtures with zero
  row changes, and the native suite
  `tests/workflow-review-outcomes.migration.native.test.ts` passed
  (append-only rejection, reviewer attribution, reason CHECK, viewer
  read-only, outsider denial). The disposable database and role were dropped.
  Repeatability was exercised by the earlier failed diagnostic runs of the
  same runner. eslint clean on both new files; app and tests type checks pass.

## Workflow-evidence implementation — tasks 4–11 (2026-12-08)

- Task 4 — shared `resolveSurveyType` returns resolved/unresolved without a
  default; established aliases still resolve, empty and unknown values stay
  unresolved.
- Task 5 — one reusable `SurveyTypeResolutionGate` component renders the
  unresolved notice and links to project settings.
- Task 6 — server-only `loadProjectWorkflowEvidence` assembles project data,
  explicit quality evidence, a deterministic sha-256 fingerprint, and the
  fingerprint-matching review outcome. Failed reads stay unknown.
- Task 7 — workflow GET/POST use the shared loader. POST locks the project,
  rechecks authority inside the transaction, and persists the review outcome
  and step update atomically. Passed evidence records `passed`; failed
  evidence requires a non-empty reason and records `failed_acknowledged`
  beside the still-failed source check; unknown/warning evidence cannot be
  acknowledged; ack-on-pass is rejected. Route suite: 15/15.
- Task 8 — workspace forward movement goes through the gated POST one
  registered step at a time; backward navigation writes nothing. The Review
  panel shows actual quality state, requires a reason for failed tolerance,
  retains entered text after a failed request, and offers no acknowledgement
  control for unresolved evidence. The direct client step write and the
  step-4 submission shortcut were removed.
- Task 9 — layout, workspace, submission, and the statutory loader share the
  resolver. The statutory gate accepts an unresolved resolution and returns
  one blocking unassessed violation before any survey-type rule runs. The
  submission page renders the shared gate for unresolved types and otherwise
  admits only when the registered submission entry evidence is complete,
  showing the actual blocker and a route back to the workspace.
- Task 10 — `scripts/verify-workflow-evidence-http.mjs` proved the slice over
  real HTTP on a disposable loopback database: 14 checks passed, including
  reason-less ack rejection (0 outcomes), reasoned failed ack persisted with
  reviewer/reason while the source check stays `fail`, reload persistence,
  blocked re-advance without duplicates, passed outcome persisted, ack-on-pass
  rejected (0 outcomes), cadastral failed-computation ack persisted, viewer
  403 with no changes, and non-member 404 on GET and POST. Cleanup verified:
  database dropped, role dropped, server stopped. The assumed legacy
  `computations` table was created only inside the disposable fixture and is
  disclosed in the script.
- Task 11 final source checks: `npx jest src/lib/workflows` 29/29; focused
  route/page/component/statutory suites 8 suites, 82/82; app, tests, and tools
  type checks pass; `npm run docker:verify` passes read-only with production
  unchanged. Full repository lint then passed cleanly: 3,605 files, 0 ESLint
  errors, 0 warnings, and 0 a11y findings.
## Mobile Collect flow fix (2026-12-08, branch `fix/field-collect-flow-2026-12-08`)

- Reproduced Map → Collect at 360 × 780 on the isolated loopback preview with a
  synthetic project before editing: the bar showed a red error-styled
  "Disconnected" chip before any attempt, Connect Instrument was reachable only
  after Confirm Setup, every crew was forced through the total-station setup
  form, and a failed attempt produced red "No fix"/"NOT USABLE"/"Error" states
  with no retry affordance.
- Fix (no redesign, existing navigation and visual language): the connection
  bar now keeps instrument state separate from internet/sync state with
  neutral "No instrument connected", "Connecting…", "Connected · device", and
  an actionable "Connection failed — Retry"; the measurement source (total
  station, GNSS rover, manual entry) is chosen before any form; Connect
  instrument is available on the first screens via the existing connection
  panel; GNSS mode shows receiver, pole height, fix quality and HDOP and
  records ANTENNA_HEIGHT with captures; import of controller files is stated
  as not available in this release instead of a dead button; the points card
  names the capture source and distinguishes "Saved on this device — sync
  pending" from "Synced to the office"; Change source avoids a one-way trap.
- Live re-verification at 360 × 780 on the owned 127.0.0.1 preview: connect
  before setup, failed connection with retry, GNSS and manual entry without an
  instrument, manual capture persisted with the new labels. IH/TH inputs fit
  side-by-side at 360 px. Synthetic data only; no real survey records touched.
- Verification: `npx tsc --noEmit` clean; focused Jest suites 23/23 (177
  tests) passing; eslint clean on the three changed files; pre-push hook with
  the now-active gitleaks scan.
- Still requiring real hardware/network: Web Serial/BLE connection to actual
  instruments, RTK fix behavior, offline (airplane-mode) save and later sync,
  and the real import-controller-file implementation (stated unavailable).
  Browser/synthetic proof is not field proof.

## Fail-closed export readiness — SW-006 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08` (from `origin/main` `569589c6…`).

### Measured before changing anything

- `checkExportReady` in `src/lib/workflows/workflowAutomation.ts` compared only
  the automation steps it was handed: an empty list, a running step or a
  skipped step all read as "ready", and only `failed`/`pending` blocked.
- Caller audit: the helper had **no server-side caller** — only
  `AutomationPanel.tsx` reads `getAutomationChains`/`getAutomationSummary`
  (SW-005 scope). The real exposure was that the reviewed/final export path
  carried **no gate at all**.
- Export callers that write a deliverable were read one by one:
  `client-package` and `full-package` already run `requireSubmissionAdmission`;
  the topo surface DXF/PDF exports are explicitly computed drafts and already
  carry in-file draft markings (`COMPUTED DRAFT`, `TOPOGRAPHIC SURVEY — DRAFT`);
  the deed plan and scheme exports register their own draft/retained
  artifacts. The project export, the IFC export and the topo contour
  shapefile were the final-export paths with no quality/review/statutory gate.

### Implemented

- `src/lib/workflows/exportReadiness.ts` — pure decision layer. A final export
  is blocked by an unresolved survey type, an undeclared CRS, quality evidence
  that is missing/unknown/running/skipped/warning/failed, a missing review
  outcome, a review outcome bound to an older evidence fingerprint, an
  acknowledged failure (a recorded decision, never a successful result), a
  statutory gate that has not passed, and a project that has not reached its
  registered submission step.
- `src/lib/workflows/exportReadinessLoader.ts` — server-side assembly of the
  measured evidence: the canonical workflow evidence (latest quality result,
  fingerprint, review outcome), the statutory admission gate run with the
  owner's resolved identity, and the registered submission step. Every failed
  read becomes an explicit unknown, never an empty-ok.
- `src/lib/export/draftWatermark.ts` — in-file draft notice per format
  (GeoJSON foreign member, LandXML XML comment, DXF `DRAFT_REFERENCE` text
  entity). A coordinate schedule has nowhere to carry an unambiguous notice
  without corrupting a machine-readable interchange file, so no CSV draft is
  offered.
- `src/app/api/project/[id]/export/route.ts` — fail-closed final export (409
  `EXPORT_NOT_READY` with typed blockers) and `?draft=1` working copies that
  are watermarked inside the artifact and **never** entered in the deliverable
  register.
- `src/app/api/project/[id]/export/ifc/route.ts` and
  `src/app/api/topo/export/shapefile/route.ts` — fail-closed final exports. A
  STEP file and a binary shapefile ZIP cannot carry an in-file draft notice,
  so neither offers a draft path. The shapefile route also gained the
  ownership check it never had: it now requires an owned project before it
  registers anything against it.
- `checkExportReady` now delegates to the fail-closed layer; the permissive
  step-list comparison is gone.
- `DeliverStagePanel` shows the blockers of a refused export and offers the
  watermarked draft working copy instead of a silent failure or a browser
  alert.

### Verified

- `npx jest src/lib/workflows src/lib/export src/components/workspace/stages
  src/lib/surveyMapEngine src/app/project/[id]/submission
  tests/project-export-declaration.test.ts tests/export-readiness-gates.test.ts`:
  37 suites, 399/399.
- New coverage: empty evidence list, stale fingerprint, running/skipped/
  unknown/warning/failed quality, duplicate and conflicting review revisions,
  draft-vs-final issuing, per-format watermarks, and the two additional gated
  routes (6/6 in `tests/export-readiness-gates.test.ts`).
- `npm run typecheck` (app, tests, tools) clean; `npm run lint` clean
  (3,612 files, 0 errors, 0 warnings, 0 a11y).
- Full-suite receipt: 882 suites passed, 1 suite failed —
  `tests/working-tree-release.test.mjs` cannot be transformed in a full
  parallel run (`.plugins[0] must be a string, object, function` from the
  Babel transform). The same failure reproduces **unchanged on the clean
  baseline** (`569589c6…`, work stashed: 878 passed / 1 failed, same suite) and
  the suite passes 66/66 when run alone. It is a pre-existing full-run
  transform defect, not caused by this slice, and it is recorded here rather
  than hidden.

### Not verified / still open

- No promotion: this slice adds no migration, but it still needs the normal
  fresh backup pair, recovery rehearsal, candidate build, migration
  compatibility review, preflight and post-promotion verification.
- The gate's effect is proven by unit tests only; there is no production HTTP
  proof against a disposable customer clone for this slice.
- A project whose quality check failed but was acknowledged can take a
  watermarked draft but cannot issue a final document until the check passes.
  That is the fail-closed contract, not an oversight; an explicit
  "issue with recorded exception" workflow would be a separate decision with
  its own audit trail.

## Declared project CRS threading — MAP-01 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-006 commit.

### Measured before changing anything

- `traverseLayer.ts` transformed every leg from hard-coded `SRID_21037`
  (4 sites) and its options argument was optional.
- `subdivisionLayer.ts` transformed lot/road/split geometry from the same
  remembered Kenyan grid via private helpers with the SRID baked in.
- `useSubdivision.ts` converted map picks with `toProjectCrs(x, y, SRID_21037)`
  (2 sites) and called the layer factories with no frame at all.
- `nativeProjectionView.ts` carried a private Kenya-only registry (Arc 1960
  zones 35/36/37S + WGS84 35/36S/36/37N) and silently centred omitted views
  near Nairobi (`[500000, 9840000]`).
- `surveyData.ts` and `apiSchemas.ts` both defaulted `srid` to literal
  `21037` (`z.literal(21037).prefault(21037)`) and range-checked coordinates
  against a Kenya bounding box; `CreateTraverseObservationSchema` reused the
  same Kenya bounds for opening/closing coordinates.
- `PushToTraverse.tsx` initialised its target-CRS state to `SRID_21037`,
  overriding the library's per-beacon zone detection.
- Caller audit: none of `createTraverseLayer`, the subdivision layer
  factories, `useSubdivision`/`SubdivisionPanel`, `nativeProjectionView`, or
  either coordinate schema has a production caller today (tests only), so
  making the frame a required argument breaks no live surface — but every
  future caller is now forced to state it. Already-explicit files
  (`annotations.ts`, `turfHelpers.ts`, `useVertexEditing.ts`,
  `MapReactContext.tsx`, `useMapInteractions.ts`, `SurveyMap.tsx`,
  `projection.ts`, `projectCrs.ts`) needed no change.

### Implemented

- Required frame, no defaults anywhere: `createTraverseLayer(legs, { epsg, … })`
  with the options argument now mandatory; `createSubdivisionLayer(result, epsg)`,
  `createSplitLineLayer(splitLine, epsg)`,
  `createRoadReservePreviewLayer(roadReserve, epsg)`;
  `useSubdivision({ epsg, … })` (threaded to both `toProjectCrs` picks and all
  three layer factories, and into the affected `useCallback` deps);
  `SubdivisionPanel` gained a required `epsg` prop passed straight to the hook.
- `nativeProjectionView.ts` rewritten around the CRS authority: metadata and
  proj4 definitions come from `describeCrs`/`getRegisteredCrsDefinition`, the
  private Kenya registry and invented extents are gone, `registerExtendedProjections`
  registers exactly one declared projection, `createNativeView` requires an
  explicit finite centre, `createArc1960View` no longer supplies a Nairobi
  centre, and `switchMapView` fails when the source view has no centre instead
  of inventing a location. EPSG:21035 is no longer silently available — the
  authority does not register it, so it reports undefined until registered
  explicitly with verified parameters.
- New shared `src/lib/validation/projectedCoordinate.ts`: numeric SRID is
  required (no prefault), `assertProjectedCrs` rejects unregistered,
  display-only (3857) and geographic (4326) frames, and
  `validateCoordinateRange` checks the coordinate in its declared CRS.
  Used by `surveyData.CoordinateSchema`, `apiSchemas.CoordinateSchema`,
  `ComputeTraverseSchema` (new required `srid`), and
  `CreateTraverseObservationSchema` (new required `srid`; opening validated
  always, closing validated when both halves are present, half a closing
  coordinate is an explicit error). The Kenya bounding boxes are deleted.
- `PushToTraverse.tsx`: target CRS state now defaults to the explicit
  "auto-detect zone from each beacon" choice; a fixed Arc 1960 zone is only
  used when the surveyor selects it.
- Tests: traverse tests pass a non-Kenya CRS (`EPSG:32736`) and assert every
  transform receives it; `nativeProjectionView` tests rewritten for the
  authority contract (non-Kenya zone 32610 resolves, 21035/99999/empty do
  not, missing/non-finite centre rejected, switch transforms from the actual
  source CRS); `surveyData`/`api-integration` tests now require the SRID,
  accept coordinates outside the old Kenya bbox inside their declared CRS,
  and reject unregistered/display-only/geographic SRIDs and out-of-domain
  coordinates; `projectionCrsDefaults.test.ts` gained MAP-01 source-contract
  guards for all of the above.
- Incidental repair (pre-existing on the clean SW-006 baseline, reproduced
  with this slice stashed): `npm run typecheck:tests` failed on
  `tests/export-readiness-gates.test.ts` (stale handler-context shape) and
  `tests/project-export-declaration.test.ts` (untyped spread). Fixed with the
  patterns sibling suites already use (`as never` context cast, typed mock
  args); runtime behaviour unchanged, both suites still pass.

### Verified

- `npx jest` focused MAP-01 sweep (traverseLayer, nativeProjectionView,
  projectionCrsDefaults, surveyData, api-integration): 5 suites, 107/107.
- `npx jest src/lib/validation src/lib/map src/lib/spatial
  tests/api-integration.test.ts tests/declared-utm-api.test.ts`:
  34 suites, 650/650.
- `npx jest src/lib/map/__tests__/projectionCrsDefaults.test.ts src/lib/field`
  (after the PushToTraverse change): 23 suites, 186/186.
- Repaired SW-006 suites (`tests/export-readiness-gates.test.ts`,
  `tests/project-export-declaration.test.ts`): 21/21.
- `npm run typecheck` (app, tests, tools) clean; `npm run lint` clean
  (3,613 files, 0 errors, 0 warnings, 0 a11y).

### Not verified / still open

- No production caller renders `SubdivisionPanel`, `createTraverseLayer` or
  `nativeProjectionView` today, so there is no browser proof for this slice;
  the threading is proven by unit tests (mocked transforms asserting the
  declared CRS argument) and source-contract guards.
- `annotations.ts` still names its input `stations21037`; the value is
  required-explicit alongside `epsg`, so this is a naming debt, not a silent
  default. Renaming is left for the MAP-02/03 editing-tools work to avoid
  churn across its callers in the same commit.
- No promotion: needs the normal fresh backup pair, recovery rehearsal,
  candidate build, migration compatibility review, preflight and
  post-promotion `docker:verify`. This slice adds no migration.

## Truthful offline queue outcomes — SW-008 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the MAP-01 commit.
Narrowed scope measured from the actual queue code; full offline-system
convergence remains open (below).

### Measured before changing anything

- `syncPendingOperations` reported only `{synced, failed, conflicts,
  unresolved}`. Three retained-on-device outcomes were counted as failures:
  legacy fieldbook operations kept for recovery review, writes rejected
  while retry budget remained, and exceptions that left the operation
  untouched for the next pass. The fieldbook page then added book-edit
  `deferred` into `failed` as well, so a surveyor whose work was safely
  retained saw the same "Sync needs attention" error banner as a real
  failure. The newer book-edit delivery path already distinguishes the
  three outcomes correctly; the legacy queue did not.
- `SyncOperation` carried no idempotency key and no base revision: a replay
  after power loss between server write and local delete had no stable
  identity to deduplicate against.
- `getOfflineFieldbooks(projectId, type?, ownerId?)` treated the owner as
  optional: omitting it returned every account's device-local books for the
  project. On a shared device that hands one surveyor's books to the next
  sign-in. (The one production caller already guards on `ownerId`.)

### Implemented

- `syncPendingOperations` now returns `SyncResults` with a `deferred`
  bucket: legacy fieldbooks retained for review and already-verified
  deliveries retained as evidence count as deferred; a rejected write
  counts as deferred while retry budget remains and only as failed once
  the budget is exhausted (exhausted operations are still reported failed
  and retained, never silently dropped); exceptions count as deferred
  because the operation is untouched in the queue. `failed` now means
  exactly "retry budget exhausted".
- `SyncOperation` gained `requestId` and `baseRevision`. `queueOperation`
  stamps a `requestId` when the caller supplies none (preserving
  caller-minted ids, e.g. book-edit delivery) and records
  `baseRevision: null` for "no known base"; both are optional on read so
  operations queued before this change remain valid.
- `getOfflineFieldbooks` requires `ownerId` and always filters by it;
  ownerless device books are returned to no account (the recovery
  inventory owns those explicitly).
- Fieldbook page: sync status state gained `deferred`; the book-edit
  aggregation no longer folds deferred into failed; a deferred-only result
  renders a non-error "Sync pending … retained on this device" status,
  while the error banner remains failed-only.

### Verified

- `npx jest src/lib/offline src/app/fieldbook/captureFlow.test.tsx`:
  15 suites, 152/152 — including updated legacy-retention expectations
  (`failed: 0, deferred: 1`), new write-rejection deferral and
  retry-exhaustion failure tests, `queueOperation` request-id stamping
  tests, and owner-scoping tests for `getOfflineFieldbooks`.
- `npm run typecheck:app` and `npm run typecheck:tests` clean.
- `npm run lint` clean (3,615 files, 0 errors, 0 warnings, 0 a11y).

### Not verified / still open

- Full SW-008 convergence is NOT claimed: `syncQueue` (canonical for the
  fieldbook page), `sync-manager.ts` (via `useOfflineSync`),
  `src/lib/api/offline-queue.ts` (server mutation queue), and the
  deprecated `sync.ts`/`storage.ts` wrappers still coexist with separate
  result shapes and policies. Consolidation decisions belong to a
  dedicated, separately measured slice.
- No real-device proof: power-loss replay, account switch on a shared
  device, and airplane-mode save/sync remain operator/field acceptances.
  Browser/synthetic proof is not field proof.
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## Survey-type resolution completeness — SW-001 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-008 commit.

### Measured before changing anything

- Most of SW-001 was already implemented by earlier work and verified in
  place: `resolveSurveyType` fails closed (unknown/empty → unresolved, never
  a topographic default), the workspace page enforces login + project role,
  loads real metadata columns, resolves the project reference system, and
  renders `SurveyTypeResolutionGate` for unresolved types.
- Gap 1: the resolver recognised only short canonical tokens and a few
  aliases, but not the long-form legacy/API values that the validation
  schemas themselves accept (`cadastral_subdivision`, `engineering_road`,
  `drone_uav`, `deformation_monitoring`, …). A project stored with one of
  those established values hit the resolution gate even though its type was
  never ambiguous.
- Gap 2: `validateSubmission` silently applied the cadastral precision
  standard to any unrecognised subtype (`SUBTYPE_TO_SURVEY_TYPE[x] ||
  'cadastral'`, twice), so an unknown submission type could pass or fail
  against a standard that was never its own.

### Implemented

- `surveyTypeResolution.ts` now explicitly maps the long-form values with
  unambiguous canonical homes (4 cadastral_*, 6 engineering_* road/bridge/
  dam/pipeline/railway/tunnel, engineering_building → construction,
  topographic_site/corridor, geodetic_control, drone_uav,
  deformation_monitoring). `mining` and `hydrographic` deliberately remain
  unresolved — no canonical workflow type exists for them, so the gate asks
  the owner to choose rather than inventing a mapping.
- `validateSubmission` blocks unknown subtypes with
  `UNKNOWN_SURVEY_SUBTYPE` and applies no precision verdict to them;
  `getSubmissionChecklist` omits the PRECISION item when no standard exists
  for the subtype. Recognised subtypes behave exactly as before.
- Tests: long-form mapping table + mining/hydrographic unresolved cases in
  `surveyTypeResolution.test.ts`; new `validateSubmission.test.ts` covering
  pass, unknown-subtype block (and absence of an invented precision
  failure), recognised-subtype precision failure, and checklist behaviour.

### Verified

- `npx jest src/lib/workflows/__tests__/surveyTypeResolution.test.ts
  src/lib/submission`: 4 suites, 32/32.
- `npx jest src/lib/workflows src/app/project
  tests/export-readiness-gates.test.ts
  tests/project-export-declaration.test.ts`: 23 suites, 143/143.
- `npm run typecheck:app` + `typecheck:tests` clean; full `npm run lint`
  clean (see commit receipt).

### Not verified / still open

- Projects stored as `mining`/`hydrographic` still require owner resolution
  in settings by design; extending the canonical type union is a separate
  product decision (workflow registry, labels, defaults).
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## No fabricated workflow evidence — SW-002 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-001 commit.

### Measured before changing anything

- The directive's named fabrications (`pointCount`/`fieldbookEntryCount`
  set to 3, `tolerancePassed: true` at 100% completion) no longer exist in
  the tree — earlier work replaced them with the server evidence loader,
  whose counts and tolerance verdicts come from real queries and recorded
  quality evidence.
- Remaining fabrication 1 (client): when the workflow fetch threw,
  `ProjectWorkspaceClient` constructed a full `ProjectWorkflowData` with
  null metadata and zero counts and presented it as the project's state.
  A non-OK response silently left `workflowData` null with no visible
  explanation, and the loading flag's value was discarded
  (`const [, setWorkflowLoading]`), so "not yet loaded" and "loaded as
  zero" were indistinguishable.
- Remaining fabrication 2 (server): in `loadProjectWorkflowEvidence`,
  failed reads for fieldbook-entry, computation, deed-plan and
  submission-package counts were caught and replaced with a confident
  `{cnt: 0}` — a guessed zero indistinguishable from a measured zero.

### Implemented

- Server: failed count reads are tracked by label and returned as
  `ProjectWorkflowData.countsUnavailable` (absent when every read
  succeeded); affected counts still read 0 by necessity, but callers can
  now tell "read failed" from "known zero" and progress derived from them
  stays fail-closed.
- Client: the fabricated catch-fallback is deleted. Load failures (throw,
  non-OK, unexpected shape) set an explicit `workflowError` rendered as an
  alert with a Retry action; previously loaded evidence stays visible.
  The loading flag is now consumed and renders "Loading workflow
  evidence…". A `countsUnavailable` notice lists which counts are reading
  as zero due to failed reads.
- Tests: loader cases for failed-count reporting (labelled unavailable,
  other counts unaffected) and for clean reads (field omitted).

### Verified

- `npx jest src/lib/workflows src/app/project`: 21 suites, 124/124.
- `npm run typecheck:app` + `typecheck:tests` clean; changed files lint
  clean; full `npm run lint` clean (3,616 files, 0/0).

### Not verified / still open

- No component/browser test renders `ProjectWorkspaceClient` (existing
  suites mock it wholesale), so the new notices are proven by typecheck
  and code inspection, not by a rendered-DOM assertion. A dedicated
  client test with mocked fetch would need the collaboration/QA panel
  surface mocked as well.
- `survey_points` count read failure still propagates as a whole-loader
  error (pre-existing behaviour; the client now surfaces it as an error
  state instead of fabricated zeros).
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## Ordered step navigation and supported-mode reconciliation — SW-003 (2026-12-09, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-002 commit.

### Measured before changing anything

- The registry and engine already navigate by registered step order
  (`nextStepIndex`, `advanceWorkflow`), with tests locking the historic
  cases: non-contiguous workflows (1,2,3,4,6) advance 4→6, a stored
  sentinel step 5 lands on 6, step 6 is terminal, and a full walk visits
  exactly the registered indexes. Submission keeps index 6 in every
  workflow because historical rows store step/maxUnlocked against that
  numbering — renumbering would orphan them, so navigation-by-order (not
  renumbering) is the correct compatibility strategy; no project is deleted
  or rewritten.
- One arithmetic site remained: the engine's fallback for survey types
  outside the registry used `index === currentStep + 1`.
- Docs overstated support: README advertised 9 survey types including
  Mining, Hydrographic and Mixed Discipline, none of which has a registered
  workflow; `types/project.ts` and the registry define 7. A pre-submit
  check message also claimed "9 survey types".

### Implemented

- Fallback navigation is now order-based (first registered step after the
  current position), removing the last `+1` step arithmetic; behaviour on
  the contiguous fallback ladder is unchanged.
- README reconciled: 7 supported survey types listed (Construction added,
  Mining/Hydrographic/Mixed removed with a note that legacy stored values
  must be resolved in settings), and the workflow section now describes the
  registered per-type sequences including the 4→6 Submission jump.
- Pre-submit survey-type message no longer claims a count.
- Test: fallback-ladder navigation for an unregistered type (`mining`:
  2→3, 5→6, 6→null, beyond-end→null) in `projectWorkflowEngine.test.ts`.

### Verified

- `npx jest src/lib/workflows src/app/project src/lib/submission`:
  24 suites, 150/150.
- `npm run typecheck:app` + `typecheck:tests` clean; full `npm run lint`
  clean (3,616 files, 0/0).

### Not verified / still open

- Engine completion criteria still use one canonical cadastral-flavoured
  ladder (`getWorkflowSteps` ignores survey type) while navigation follows
  each type's registered steps. Per-type completion criteria are a larger
  redesign, recorded here rather than silently absorbed into SW-003.
- Historical URL migration (`?step=5` on a five-step workflow) is handled
  by order-based navigation: the workspace shows no step-5 definition and
  Continue advances to Submission; no redirect rewrite was added.
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## Project-scoped workflow review pages — SW-004 (2026-12-10, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-003 commit.

### Measured before changing anything

- The topographic page was already converted by earlier work: signed-in
  gate, `ProjectPicker` project selection, saved-reference display, and
  device review notes scoped by account + project + reference hash, with
  explicit wording that notes do not establish computed results or
  approval. No `metardu_topo_pipeline` key remains in use.
- The engineering page still contradicted SW-004: it read/wrote the generic
  unscoped localStorage key `metardu_road_pipeline`, let anyone tick steps
  done with no account or project chosen, presented the tick count as
  pipeline completion (“X of 6 steps complete”, progress %), and stored a
  `projectId` it never selected or used. A tick on a shared device followed
  the browser, not a project.

### Implemented

- `engineering-workflow/page.tsx` rewritten on the topographic pattern:
  session gate with sign-in prompt (`next=/engineering-workflow`), project
  selection via `ProjectPicker`, saved project reference loaded from the
  project context endpoint (with retry on failure), and the workspace link /
  Change project affordance. The URL is preserved as the entry point.
- Checklist state is now device review notes under
  `metardu:road-review:v1:{userId}:{projectId}:{referenceHash}` (Zod-checked
  on read, invalid saved data reported and kept). Copy throughout now says
  notes checked on this device, with the explicit disclaimer that notes do
  not establish computed results, field verification or approval. Tool links
  are labelled standalone tools whose source data is reviewed inside the
  tool; no fake project parameter is attached.
- The old generic key is deliberately not migrated: it was unscoped manual
  ticks, and attributing them to a chosen project/account would fabricate
  provenance. Reset now clears only the scoped notes.
- New `page.test.tsx`: project required before notes, scoped-key recording
  (and absence of the legacy key), restoration of scoped notes, and the
  unauthenticated sign-in state.

### Verified

- `npx jest src/app/engineering-workflow src/app/topographic-workflow`:
  2 suites, 14/14.
- `npm run typecheck:app` + `typecheck:tests` clean; changed files lint
  clean after typing the session mock; full `npm run lint` clean
  (3,617 files, 0/0).

### Not verified / still open

- Road tool pages remain standalone tools: they do not yet consume the
  selected project automatically. The page now scopes review notes and
  labels that boundary honestly; wiring project context into every road
  tool is separate work.
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## Honest automation configuration and runner core — SW-005 (2026-12-10, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the SW-004 commit.

### Measured before changing anything

- No executor exists: `runWorkflowAutomation` appears only in the module
  docstring; no save endpoint calls it, and the claimed
  `automation_results` table does not exist in any migration. The chains
  were static configuration with every step permanently `pending`.
- `AutomationPanel` (rendered nowhere today) nonetheless claimed steps
  "run automatically", the summary claimed tools run when data is saved,
  and the export-readiness bar width was invented from the blocking-step
  count (`100 − n×20`%).
- Registry getters returned live references to module-level step objects,
  so any caller mutating a returned step's status would corrupt the
  configuration for every other caller.

### Implemented

- Truthful module contract: docstring now records that chains are
  configuration only, nothing executes them automatically, and export
  gating is decided by measured evidence (SW-006), not these statuses.
- `runAutomationChain` — the tested runner core: sequential execution over
  cloned steps, blocking failure stops the chain (later steps `skipped`,
  executors never called), non-blocking failure continues, executor throws
  become failed steps with the thrown message, every result stamped with
  `lastRun`. Executors must be idempotent per project+trigger+step+input;
  that contract is documented for the future persistence layer.
- Getters (`getAutomationChains`, `getAutomationChain`, hence
  `getBlockingSteps`) return copies; the registry cannot be corrupted by
  callers or executors.
- `getAutomationSummary` and `AutomationPanel` copy corrected: configured
  steps, no runner executes them yet; the invented readiness bar is
  replaced with text pointing at the evidence-based export gate.
- Tests (`workflowAutomation.test.ts`): summary honesty, copy isolation,
  sequential order, blocking stop + skip, non-blocking continue, throw
  handling, mutating-executor isolation, empty-chain no-call.

### Verified

- `npx jest src/lib/workflows`: 8 suites, 73/73.
- `npm run typecheck:app` + `typecheck:tests` clean; changed files lint
  clean; full `npm run lint` clean (3,618 files, 0/0).

### Not verified / still open

- Trigger + persistence wiring is NOT done and not claimed: wiring the
  runner to save endpoints via the background job registry, with an
  idempotent project-scoped run store (migration + worker handlers for the
  computation modules), is the exact remaining step. Until it exists, no
  UI may claim automatic execution.
- `AutomationPanel` remains unmounted; if mounted later it now renders
  configuration honestly, and must be switched to real run outcomes when
  persistence lands.
- No promotion: normal backup pair, recovery rehearsal, candidate build,
  migration compatibility review, preflight and post-promotion
  `docker:verify`. No migration in this slice.

## Verified SW-001–008 + MAP-01 promotion receipt (2026-12-10)

- Promoted commits (all on `feature/collect-merge-2026-12-08`, now also
  fast-forwarded into `origin/main` `569589c6… → 132b9233…` with the full
  pre-push hook: security/schema gates, type checks, api-row sweep,
  changed-file lint, gitleaks, 55 related Jest suites / 493 tests green):
  `a6029f02` SW-006, `89bb50c5` MAP-01, `2b52b527` SW-008 (narrowed),
  `3b8e04cb` SW-001, `372013fd` SW-002, `8e8c08e3` SW-003, `ef77f7f7`
  SW-004, `8797bb00` SW-005, `132b9233` release-toolchain generalization.
- Source: working-tree source hash
  `b6cf80e6d5991a5915705591469de154edaab8698524da41539ac77f9225c7e3`,
  release identity `149c2fd47ddc8785ac045cb0dc83926e8d4eac47`, candidate
  image `sha256:29bcf947827a1c51ac9fd28bdc7549630b726f058a463423204dab7e64e9c9aa`.
  Previous live image `sha256:4829d36b…` (release `db313383…`) retained as
  `metardu-metardu-app:rollback-current` (verified by image inspect).
- App-only promotion: no migration files differ from the live release
  (verified `git diff 598de730..HEAD -- src/lib/db/migrations` empty);
  ledger stays 134/134, 0 pending, historical checksums preserved.
- Fresh backup pair before rehearsal: `db_20261209_222610.sql.gz` +
  `uploads_20261209_222610.tar.gz`, pair id
  `ef0a9070b354f0c42fa4299ed61e4d39190dd0eb534d5e11ad92a59fea51d5d8`,
  taken after read-only `docker:verify` passed and the branch was pushed.
- Recovery rehearsal: the first attempt failed closed at target-binding
  because the isolated rehearsal container was exited (started it; pinned
  identity unchanged). The second failed at the restore phase on the
  toolchain's hard-coded 133-row/129-pending pin — an app-only candidate
  archives the already-migrated 134-row ledger. Root cause fixed properly
  in `132b9233`: pending sets are now derived as the contiguous registry
  tail missing from the relevant ledger (possibly empty), with
  applied-prefix, no-ghost and checksum-preservation invariants unchanged;
  pinned historical anchors accept the 133 baseline or the full registry.
  Toolchain suites after the fix: `working-tree-release` 66/66,
  `working-tree-recovery-proof` 143/143. Candidate rebuilt
  (`b6cf80e6…`) and the rehearsal then passed all checks
  (`source-registry-134`, freshness, archive integrity, restore,
  quiescence, restore fingerprints, uploads, archive-ledger,
  checksums-compatible, pending-applied, ledger-transitioned,
  migration-128 evidence, customer-tables-preserved, runtime-role, RLS,
  cleanup); proof digest `595b8fb1…`. Failed attempt evidence retained in
  the evidence directory; live database read-only throughout and proven
  quiescent.
- Promotion: preflight passed; `promote` took its checkpoint backup
  (completed 2026-12-09T22:49:51Z), ran the migration service from the
  candidate image (exit 0, nothing to apply), and recreated only the app
  container. Post-promotion `docker:verify` passed (all required services
  healthy, production HTTP/database/Redis health passed, exactly one
  application container, no dated verification images/builders).
- Still open: MAP-02/03/04 editing-tools known-answer work, SW-007 audit,
  offline-system convergence, automation trigger/persistence wiring, and
  the field/operator acceptances (real devices, NTRIP, serial/BLE, RTK,
  airplane-mode sync, controller-file import, plan-sheet paper check).

## Exact split/merge/reshape geometry — MAP-02/03 (2026-12-10, source implemented and verified, not promoted)

Branch `feature/collect-merge-2026-12-08`, on top of the promoted
`132b9233` (+ docs receipt `853bebe4`).

### Measured before changing anything

- Split already delegated to the genuine planar partitioner
  (`splitSimpleParcel`): no cutter strip, exact junction path, authority
  areas, integrity tests for bent/translated/rotated cuts. Remaining
  MAP-02 gaps: every unsupported configuration collapsed to the same
  untyped `null`, so callers could not distinguish "line does not cross"
  from "complex cut refused"; holes/multipart remain outside the
  single-ring contract (the digitizing caller already refuses
  interior-ring polygons explicitly with a user-facing reason).
- Merge silently discarded holes: a union enclosing an interior ring
  returned only the outer ring, inventing filled geometry. Disjoint
  (MultiPolygon) unions already refused via `null`.
- Reshape snapped junctions to the nearest original vertices and inserted
  the drawn line's exterior tails into the ring — coordinates off the true
  intersections, with geometry outside the parent.

### Implemented

- `splitSimpleParcel` now throws typed `ParcelSplitError` codes
  (`junction-count`, `multiple-junctions`, `invalid-cut`,
  `boundary-overlapping-cut`, `ill-conditioned-junction`,
  `non-simple-parent`, `cut-outside-parent`, `non-simple-result`,
  `area-not-conserved`, `invalid-geometry`, `invalid-parent`) and never
  returns partial output; `splitPolygonWithLine` logs the code and keeps
  its `null` UI contract.
- `mergePolygons` explicitly refuses (null + logged reason) a union that
  encloses an interior ring, instead of filling the hole.
- `reshapePolygon` splices at exact junctions: crossings located on ring
  edges and line legs, interior line vertices between junctions inserted
  in traversal order, exterior tails excluded; orientation and validity
  checks unchanged.
- MAP-QA-01/02 known-answer tests: exact 5,000/5,000 m² midpoint split at
  realistic UTM magnitudes with vertex-identical shared junctions;
  reshape straight and bent segments asserting exact junction coordinates,
  absence of exterior tails, and independently computed shoelace areas;
  typed-code assertions for the five refusal classes; merge hole refusal.

### Verified

- `npx jest` editing/split suites (editingTools,
  digitizingHandlerContract, parcelSplitIntegrity): 57/57.
- `npx jest src/lib/map src/lib/surveyMapEngine src/app/map`:
  53 suites, 620/620.
- `npm run typecheck:app` + `typecheck:tests` clean; full `npm run lint`
  clean (3,618 files, 0/0).

### Not verified / still open

- Holes/multipart geometry remains outside the split/merge/reshape APIs
  (single-ring contract, explicitly refused at the digitizing caller);
  representing holed results needs an API/caller redesign, recorded here.
- No browser proof in this slice; real-device touch editing remains a
  field acceptance. No promotion yet — next promotion needs the usual
  backup pair, rehearsal, candidate build, preflight and verify cycle.

## GeoJSON sidecar CRS correctness — SW-007 (2026-12-10, source implemented and verified, not promoted)

### Measured before changing anything

- `src/lib/engine/engineering.ts` contains no EPSG assumptions; the live
  shapefile exporter (`shapefile.ts`) writes binary shapefiles with a
  declared `.prj` and no GeoJSON — correct as-is.
- The defect lived in `generateShapefile.ts` (no current importers, but
  exported API surface): its GeoJSON sidecars wrote projected metres
  `[easting, northing]` as geometry coordinates. RFC 7946 consumers plot
  degrees, so those files land near (500000, 9840000)° — garbage.
- `types/subdivision.ts` still documented coordinates as EPSG:21037 while
  the engine is frame-agnostic planar math fed by callers.
- No GIS README exists in the tree (searched); sub-millimetre claims in
  internal audit docs describe synthetic closed-loop recovery, not
  user-facing accuracy promises, and were left untouched.

### Implemented

- Sidecars now transform through the CRS authority
  (`horizontalCrsFor(datum, zone, hemisphere)` + `transformPoint` to
  WGS84); unregistered grids refuse instead of mislabelling. Projected
  values remain in feature properties; `.prj` unchanged.
- Subdivision type docs state the caller-declared calculation frame.
- Test: known control (500000 E / 9840000 N, Arc 1960 37S → lon ≈39.00,
  lat ≈−1.45), projected values absent from geometry and present in
  properties; unregistered zone 35 Arc 1960 refuses.

### Verified

- `npx jest src/lib/export`: 49/49 (background-verified, plus rerun in the
  combined sweep). `typecheck:app` + `typecheck:tests` clean; full lint
  clean (3,623 files at final count).

### Not verified / still open

- Datum operations are validated by forward-known controls in tests, not
  by independent national control-point datasets per jurisdiction; that
  remains GLOB-03 fieldwork. No promotion for this slice yet.

## 19-principle motion system (2026-12-10, source implemented and verified, not promoted)

### Measured before changing anything

- The app already had framer-motion (`MotionComponents`), a Skeleton
  system, reduced-motion kill-switches in globals.css, and scattered
  transitions — but no shared motion contract: ad-hoc durations, no
  rolling-number/stagger/press primitives, numeric fields without
  consistent keyboards, and sub-44px targets on small screens.

### Implemented

- `src/lib/motion/principles.ts`: registry of all 19 principles with
  concrete METARDU applications; tokens (Doherty ≤400 ms budget, fast/
  medium/slow), easeOutExpo + rolling interpolation + budget clamping +
  stagger capping (all unit-tested).
- `src/components/ui/motion-primitives.tsx`: RollingNumber (mounts from 0,
  retargets mid-flight from the displayed value, ≤400 ms, instant under
  reduced motion, change-flash), StaggerGroup/Item, Pressable
  (anticipation hover + squash tap + spring release), OriginScale,
  MorphBadge, SkeletonRows, shared-element helpers
  (`sharedElementStyle`, `navigateWithViewTransition`).
- `globals.css`: motion tokens (--ease-spring exaggeration overshoot,
  --ease-anticipation), .motion-press, stagger rise, pop (peak-end),
  rubber-band, change-flash, origin, morph, scroll-snap-row utilities.
- Applied: ui Button gains press physics + `max-sm:min-h-11` (Fitts);
  WorkflowOverview percentages and engineering review progress roll;
  workspace evidence loading shows skeletons under its status line; mobile
  workflow stepper rail snaps (scroll-snap + fling).

### Verified

- `npx jest src/lib/motion src/components/ui/motion-primitives.test.tsx
  src/app/project/new src/components/fieldbook/TraverseBook.test.tsx
  src/components/fieldbook/FieldBookMobile.test.tsx
  src/app/fieldbook/captureFlow.test.tsx src/lib/export`:
  12 suites, 97/97 (includes registry completeness/budget tests and
  RollingNumber mid-flight/retarget/reduced-motion tests).
- `typecheck:app` + `typecheck:tests` clean (Pressable prop conflicts with
  framer-motion handlers fixed by excluding the conflicting DOM handler
  props); full lint clean (3,623 files, 0/0).

### Not verified / still open

- View-Transition shared-element navigation is implemented as a helper but
  not yet wired into route transitions (needs per-page name pairing);
  recorded here rather than claimed. No promotion for this slice yet.

## Mobile P0 blockers: new project + manual field entry (2026-12-10, code-verified, device confirmation pending)

### Measured before changing anything (code audit, owner-reported symptoms)

- New project (`/project/new`): submit errors render in a banner above the
  long form — on a phone the tapped Create button is at the bottom, so a
  failed submit appeared to do nothing. Submit/cancel/template/hemisphere
  targets were 36–40 px. UTM/parcel inputs lacked numeric keyboards. The
  actions bar scrolled away with the form (and under the keyboard).
- Manual entry: `MobileFieldbookShell` Setup & Coordinates (opening RL /
  start station+E+N / control station) starts collapsed even when nothing
  is entered, hiding where coordinates go. Desktop `TraverseBook` DMS
  inputs were `type=number` without `inputMode`, inconsistent keyboards.

### Implemented

- New project: error banner scrolls into view on change (`role=alert`);
  sticky safe-area action bar (Create always reachable), min-h-11 submit/
  cancel/templates/hemisphere toggles, numeric keyboards for UTM zone and
  planned parcels, sketch-map touch guidance.
- Field book: setup panel defaults open until required opening values
  exist (leveling/traverse/control aware); setup toggle min-h-12;
  TraverseBook DMS inputs gain `inputMode="decimal"`.

### Verified

- Combined sweep above: 12 suites, 97/97 including existing new-project,
  TraverseBook, FieldBookMobile and captureFlow suites.
- `typecheck:app` + `typecheck:tests` clean; full lint clean (3,623).

### Not verified / still open

- Real-device confirmation at 360/390/412 px with keyboard open is still
  owed by the owner (synthetic/jsdom proof is not field proof). If a
  specific tap still fails on the owner's phone, capture the screen/step
  and it becomes the next measured fix. No promotion for this slice yet.

## Verified MAP-02/03 + SW-007 + motion + mobile-P0 promotion receipt (2026-12-10)

- Promoted commits (branch, also fast-forwarded into `origin/main`
  `132b9233… → e1bb2dd7…` with full pre-push gates green):
  `aba7ea44` MAP-02/03, `4d821dfe` SW-007, `3efb82a7` motion system,
  `ffe556c3` mobile P0, `e1bb2dd7` receipts.
- Source `dee160cb1848550286b4cb5c49f4fea3886f67dba06c4352a161dbb67866e73d`,
  release `c1b2175f821af6bc0f29c7c96e1d5599a286fbd7`, candidate image
  `sha256:39268d1ede7be33e22d13a8f27fad718c2c3f5713cb3166f563a836d568733f0`.
  Previous live `sha256:29bcf947…` retained as
  `metardu-metardu-app:rollback-current` (verified by image inspect).
- App-only promotion (no migration diff; ledger 134/134). Recovery
  rehearsal against the still-fresh backup pair `20261209_222610`
  (pair id `ef0a9070…`) passed all checks including freshness, restore
  fingerprints, quiescence and cleanup; preflight passed; promote took
  its checkpoint backup (2026-12-10T00:08:15Z) and recreated only the app.
  Post-promotion `docker:verify` passed; exactly one app container,
  healthy on the candidate image.
- Still open: real-device confirmation of the mobile P0 fixes (owner
  phone at 360/390/412 px with keyboard open), MAP-04 browser-level
  known-answer runs, holed/multipart geometry APIs, automation
  trigger/persistence wiring, offline convergence, GLOB datum-control
  validation, and the Play Store Android release track (owner account
  verified 2026-12-10; `mobile:bundle` release process exists).

## Rotate failure honesty + hole-preserving merge — MAP-03 remainder (2026-12-10, source implemented and verified, not promoted)

### Measured before changing anything

- `rotatePolygon` returned the input coordinates unchanged on any error —
  a silent no-op indistinguishable from a successful rotation (the caller
  already passed an explicit origin and validated the angle, so the
  remaining defect was purely the failure contract).
- `mergePolygons` could only return one ring and refused hole-forming
  unions; inputs with interior rings were refused by the digitizing
  caller before merge even ran.

### Implemented

- `rotatePolygon` validates finite angle/coordinates/origin up front and
  returns `null` on any invalid input or failure (logged); the digitizing
  caller checks for null and reports instead of applying a fake rotation.
  Explicit-origin rotation was already the caller path; centroid fallback
  remains for API-only callers.
- New `mergePolygonRings(polygons-as-ring-sets)` returns every ring of the
  union (outer + holes preserved), refusing disjoint MultiPolygon results
  explicitly; `mergePolygons` delegates and keeps its single-ring contract
  (refuses hole-forming unions). Digitizing merge now transforms all rings
  of each selected polygon, merges with holes intact, and builds the OL
  Polygon from all rings — the interior-ring refusal is gone for merge.
- Tests: explicit-origin 90° known answer, centroid area preservation,
  invalid-input nulls, frame-union hole preserved at exact areas
  (outer 10000, hole 400), disjoint refusal, contract-test null guards.

### Verified

- `npx jest src/lib/map/__tests__/editingTools.test.ts
  src/lib/map/__tests__/digitizingHandlerContract.test.ts src/app/map`:
  20 suites, 116/116; rerun of the two suites after type fixes: 48/48.
- `npm run typecheck:app` + `typecheck:tests` clean; full `npm run lint`
  clean (3,623 files, 0/0).

### Not verified / still open

- Split/reshape/offset still refuse holed polygons at the caller (explicit
  user-facing reasons); hole-aware split remains future API work. Browser
  drag-level proof of merge/rotate remains for MAP-04 device QA. No
  promotion for this slice yet.

## Verified MAP-03 remainder promotion receipt (2026-12-10)

- Promoted `eb519175` (rotate honesty + hole-preserving merge) as
  candidate `sha256:78e7a95f…` (source `75beb207…`, release
  `ee103f68…`): fresh-pair rehearsal passed on pair `20261209_222610`,
  preflight passed, app-only promotion (ledger 134/134), previous live
  `39268d1e…` retained as rollback-current by the promote flow,
  post-promotion `docker:verify` passed, `origin/main` fast-forwarded
  `e1bb2dd7… → eb519175…` with full pre-push gates green.
- Still open: MAP-04 browser/device QA, hole-aware split,
  automation trigger/persistence wiring, offline convergence, GLOB
  datum-control validation, mobile-P0 real-device confirmation, and the
  Play Store Android release track.

## Hole-aware split — MAP-02 completion (2026-12-10, promoted live as `40299cad…`)

- Promotion: candidate `sha256:40299cad…` (source `0236280f…`, release
  `d010c39f…`) promoted app-only (ledger 134/134). The first rehearsal
  correctly failed the freshness gate (backup pair predated a live write
  at 02:56Z); a fresh pair `20261210_032848` (id `c18bf3c8…`) was taken
  and the rehearsal then passed all checks. Preflight passed, promote
  checkpoint 2026-12-10T03:42:44Z, post-promotion `docker:verify`
  passed, `origin/main` fast-forwarded to `38a08de0`.

### Measured before changing anything

- `splitSimpleParcel` partitions one hole-free ring; the digitizing caller
  skipped holed polygons entirely for split (“simple polygons only”), so
  drawing a cut across a parcel with an interior ring was impossible even
  when the cut never touched the hole.

### Implemented

- `splitParcelWithHoles` in the partitioner: validates every ring simple,
  holes strictly inside the outer ring (vertices inside, no edge contact
  with outer/other holes), cut must not cross any hole edge or pass
  through a hole (`hole-crosses-cut` typed refusal), then splits the outer
  ring with the exact existing path logic and assigns each hole to the
  child containing it. Net areas conserved (outer minus holes) within the
  partitioner's tolerance discipline; typed `ParcelSplitError` codes
  throughout (`hole-crosses-cut` added).
- `splitHoledPolygonWithLine` editing-tools wrapper (typed refusals logged
  with codes, null UI contract preserved).
- Digitizing caller: split now transforms and passes ALL rings of holed
  candidates and builds each child feature from its full ring set;
  reshape keeps its explicit interior-ring refusal with corrected wording.

### Verified

- `npx jest` parcelSplitIntegrity + editingTools +
  digitizingHandlerContract + src/app/map: 21 suites, 132/132 — including
  hole-in-right-child (4600 m² net), hole-in-left-child (7100 m² net),
  hole-crossing refusal code, wrapper agreement, and outside-parent
  invalid-parent refusal.
- `npm run typecheck:app` + `typecheck:tests` clean; full `npm run lint`
  clean (3,623 files, 0/0).

### Not verified / still open

- Hole-aware reshape/offset remain refused explicitly (single-ring
  contracts); multipart (MultiPolygon) features remain unsupported by
  these tools. Browser drag-level proof remains MAP-04 device QA.

## Hole-aware offset and reshape — MAP-03 completion (2026-12-10, source implemented and verified, not promoted)

### Measured before changing anything

- Offset accepted a single ring only; the digitizing caller refused holed
  polygons for offset and skipped them for reshape. Split (previous slice)
  and merge already preserved holes; offset/reshape were the remaining
  single-ring holdouts.

### Implemented

- `createOffsetRings`: outer ring offsets outward/inward with the existing
  exact single-ring logic (extracted as `offsetSinglePolygonRing`); holes
  move the opposite way (void shrinks as material expands) and every
  shifted hole must remain strictly inside the shifted outer and clear of
  other holes, or the whole offset refuses (null).
- `reshapeHoledPolygon`: outer reshaped by the exact-junction splice;
  holes survive only wholly inside the reshaped outer without touching the
  new segment, otherwise refuse (null).
- Digitizing caller: offset/reshape now carry all rings; reshape result
  handling accepts single-ring or multi-ring results; stale
  interior-ring refusals removed (failures still report clearly).
- Known-answer tests: frame offset (+5 m: outer 12100 m², hole 100 m²,
  exact bounds), collapsing offset refusal, holed reshape preserving the
  hole at exact net area, hole-crossing reshape refusal.

### Verified

- `npx jest` editingTools + digitizingHandlerContract + src/app/map:
  120/120 (first run), then 132/132 combined with split integrity in the
  MAP-02 completion sweep.
- `npm run typecheck:app` + `typecheck:tests` clean (Pressable-style
  union indexing and non-null-assertion lint fixed properly); full lint
  clean (3,623 files, 0/0).

### Not verified / still open

- Multipart (MultiPolygon) features remain unsupported by these tools;
  browser drag-level proof remains MAP-04 device QA. No promotion yet.

## Play Store Android track — signed AAB built and device-verified (2026-12-10)

- Hybrid mode: `capacitor.config.ts` now sets `server.url = https://metardu.space`.
  A full `output: 'export'` bundle is not viable for this server-driven app
  (338 API routes, DB-backed server pages; export collection fails on
  dynamic routes/pages). The native shell (BLE, USB serial, geolocation,
  splash) ships in the bundle and loads the deployed workspace; the
  17 routes that lacked a dynamic config now declare `force-dynamic`
  (their existing runtime behaviour; commit `f817c86a`).
- Signing: `android/app/build.gradle` (machine-local, `android/` is
  gitignored) reads `android/keystore.properties` when present. A new
  upload keystore was generated on this machine at
  `android/upload-keystore.jks` (alias `metardu-upload`, RSA-2048,
  10,000 days) with credentials in the gitignored
  `android/keystore.properties` (PKCS12: key password aligned to store
  password). **Back up both files** — losing them means resetting the
  upload key with Google support. Neither file is in git (verified with
  `git check-ignore`).
- Build: Temurin JDK 21 (portable, `.cache/jdk21`) + Android SDK
  build-tools 37.0.0; Gradle 8.14.3 needed the JitPack repository for
  `com.github.mik3y:usb-serial-for-android` (added to the machine-local
  root `build.gradle`). `bundleRelease assembleRelease` → BUILD
  SUCCESSFUL. Outputs:
  `android/app/build/outputs/bundle/release/app-release.aab` (3,660,822 B)
  and `.../apk/release/app-release.apk` (3,887,474 B).
- Signature verification: `apksigner verify --print-certs` on the APK
  passes (V2 signer `CN=METARDU Access, O=METARDU, C=KE`, cert SHA-256
  `52ac52172441e9bc9fc828c6dcc18dbe2b64c5358b162c23e95358e051b2b81b`).
  `apksigner` cannot read AAB containers directly; `jarsigner -verify`
  reports the bundle entries signed. Play verifies the AAB signature at
  upload.
- Device proof: release APK installed on the Galaxy S22 over wireless
  adb (`Success`) and launched — METARDU Access opens the production
  landing page in its WebView (separate session from Chrome, so a fresh
  in-app sign-in is expected). Owner account is Play-verified; next steps
  are the owner's: back up the keystore files, bump `versionCode` per
  upload, and upload the AAB (internal testing track first).

## Overall audit — sign-in/admin diagnosis, launcher logo, paid services (2026-12-10)

Owner-reported symptoms: email/password sign-in fails for the owner
account; the platform "does not recognise" the owner email as admin;
the installed Android app had no logo; paid services feel unorganised
for a premium survey app. Measured findings (production DB read-only,
container env presence checks, code inspection):

### Sign-in and admin recognition — root cause found, fixes committed

- The owner account (`mohameddosho20@gmail.com`, created 2026-11-19)
  is a **Google OAuth-only account**: `provider='google'`,
  `email_verified=true`, `users.role='super_admin'`, and
  `password_hash` is the `OAUTH_NO_PASSWORD` sentinel. Password login
  is refused by design (`src/lib/auth.ts`); production logs show four
  such attempts on 2026-12-10 10:44–10:46Z, each also counting toward
  the 5-failure / 30-minute login lockout (`loginLimiter`).
- Admin recognition itself is **not broken**: container env
  `PLATFORM_OWNER_EMAIL` matches the account and `ADMIN_EMAILS`
  includes it; the JWT callback re-resolves the effective role from
  the database + env on every session read (`resolveEffectiveRole`),
  and `/admin` admits `admin`/`super_admin`. The owner only appears
  unrecognised because sign-in never completes in the app: Google
  blocks OAuth completion inside embedded WebViews, and the account
  has no password — so in the Android app there was no working path.
- Remedy available today (already live): **Forgot password** on the
  login page sends a Resend-backed reset link; completing it replaces
  the sentinel with a real bcrypt hash (and sets `email_verified`),
  after which email/password sign-in works in Chrome and in the app,
  and Google sign-in in Chrome yields `super_admin` as before.
- Code fixes in `f1c9d87e`: (1) the authenticated
  `/api/auth/update-password` endpoint now lets a signed-in
  OAuth-only account set its first password without a "current
  password" (password accounts still must prove it); regression tests
  added both ways. (2) The login page now explains that
  Google-created accounts have no password yet, and inside the native
  app notes that Google sign-in cannot finish there so email/password
  is the method. Focused tests 8/8, `typecheck:app` clean.

### Launcher logo — fixed and verified in the rebuilt artifacts

- Cause: the Capacitor template's default robot adaptive-icon vector
  (`drawable-v24/ic_launcher_foreground.xml`) was never replaced; an
  earlier setup copied web icons only over legacy densities, so
  API 26+ launchers showed the generic robot/blank.
- Fix: tracked generator `scripts/generate-android-icons.mjs`
  (`npm run mobile:icons`) builds legacy + round + adaptive-foreground
  PNGs for all five densities from `public/icons/icon-512.png`
  (foreground at the 66% safe zone over brand `#121314`), plus brand
  splash screens. AAPT2 obfuscates APK resource names, so verification
  used the resource table: `color/ic_launcher_background = #ff121314`,
  `mipmap/ic_launcher{,_foreground,_round}` present per density;
  extracted foreground/legacy PNGs viewed and confirmed as the
  METARDU logo. The AAB (`app-release.aab`, 4,453,635 B, rebuilt
  2026-12-10) contains `base/res/mipmap-*-v4/ic_launcher*.png` and is
  signed with the upload key (jarsigner-verified). The icon-build APK
  was installed on the S22 earlier the same day; the owner was
  actively using the phone during this audit (TikTok foreground), so
  a drawer visual re-check was deliberately not forced — the
  installed package's resource table carries the logo.
- Remaining Android shell items (backlog, not blockers for upload):
  native Google sign-in or password-first onboarding messaging (done
  in-app via the login note), offline shell behaviour (hybrid
  `server.url` mode has no offline fallback — see SW-008), push
  notifications, App Links deep linking, `allowBackup` /
  Play Data-safety review, and Play listing graphics (owner).
  `versionCode` is still 1: if the previous AAB was already uploaded
  to any track, bump before uploading this logo build.

### Paid services — organisation audit

Measured state: exactly **1 user** (owner, `pro`/`trial`), **0**
completed `payment_intents`, `payment_history` = 5 failed / 7 pending.
Billing is pre-launch, not live-broken. Configured rails in the
production env: PayPal subscription plan IDs (per currency) + webhook
ID, M-Pesa (consumer key/secret, passkey, short code, till number,
STK callbacks + `reconcile-mpesa` cron), Resend mail. Stripe is not
configured — USD/EUR/GBP prices are served through PayPal. The legacy
manual-till claim endpoint is correctly retired; only historical
`pending_review` rows reach the admin till-claims queue.

Gaps that make it feel un-premium, in priority order:

1. **Entitlement drift (highest):** marketing features in
   `catalog.ts` are hand-written strings, while enforcement lives in
   `featureGates.ts` — and they disagree. Firm advertises API access,
   white-label, bulk export, advanced analytics and a dedicated
   account manager, but `TIERS.firm` (and `enterprise`) enforce
   **exactly the Team feature set**: higher tiers currently sell only
   seats. Either add `FeatureKey`s + server gates for the promised
   capabilities or trim the promises; derive catalog display features
   from `FEATURE_LABELS` so the two lists cannot drift again.
2. **Gate coverage:** `toolGates.ts` covers 8 client routes; the real
   enforcement is server-side `requirePlan` per API. Every paid API
   (exports, instrument, stakeout, collaboration, branded reports)
   needs a verified server gate — audit each, don't assume.
3. **Self-serve billing completeness:** plan/period visibility,
   upgrade/downgrade/cancel, payment-method update, invoice/receipt
   download (receipt generation exists), trial-end and failed-payment
   (dunning) mail sequence, and grace-period behaviour should read as
   one coherent premium billing page; today these are scattered.
4. **Reconciliation hygiene:** clear or age-out the 5 failed / 7
   pending legacy rows; keep the M-Pesa reconcile cron + PayPal
   webhook verification as the only two live rails; monthly
   admin-facing reconciliation summary (counts already exist in the
   admin dashboard metrics).
5. **Trial funnel:** verified-sign-in trial activation exists; add
   trial-end conversion prompts and measure trial→paid in admin.

### "Far behind" — honest position

Strong and done: survey computation engines (MAP-01–03 incl.
hole-aware split/offset/reshape), SW-006 export-readiness, motion
system, mobile P0 fixes verified on the S22, signing + Play AAB,
backup/recovery/promotion discipline, hardened auth. Still behind
(field/operator evidence, per TASKS): real instrument BLE/serial and
RTK/NTRIP live-correction acceptances, controller-file import,
airplane-mode offline save/sync (SW-008 full convergence), client
package email, plan-sheet PDF paper proof, station-setup+record by
touch on device, MAP-04 map-editing browser/device QA, multipart
features, SW-005 trigger/persistence wiring, GLOB-03 independent
datum controls, `/map` edge-cache + Early Hints (owner dashboard
actions), plus the billing and Android-shell items above. Nothing
here requires a rewrite; it is a sequencing problem, and the order in
TASKS.md remains the plan.

## OAuth outage root cause + IPv4-first fix, proportional login, billing entitlement slice (2026-12-10)

### Google sign-in rejection — container IPv6 egress (fixed in source, promotion follows)

- Symptom after the previous promotion: "Continue with Google" still
  rejected. Production logs: repeated NextAuth `SIGNIN_OAUTH_ERROR`
  with an `AggregateError` (providerId google) — NextAuth could not
  complete the discovery/token fetches.
- Account state verified healthy (not the cause): session_version 1,
  profile not suspended, Google subject linked, provider google.
- Measured in-container: DNS resolves; raw TCP and TLS to Google IPs
  succeed; Node `fetch` with default family aborts (`ENETUNREACH` on
  the AAAA result — the Docker bridge has no IPv6 route — then
  `ETIMEDOUT`), while forcing IPv4 (`family: 4`, or
  `net.setDefaultAutoSelectFamily(false)` + `ipv4first` DNS order)
  returns 200. Happy Eyeballs does not fall back here.
- Fix: `src/lib/net/networkDefaults.ts` (`configureIpv4FirstOutbound`)
  wired into `instrumentation.ts` register() for the Node runtime,
  with a startup log line as deployment evidence. Unit-tested.
  The worker container shares the same bridge trait; apply the same
  defaults when it is next rebuilt (recorded in TASKS).

### Login page proportional sizing

- Fluid card width (`21rem → sm → md → 26rem`), clamp-scaled heading,
  breakpoint spacing, short-screen compaction
  (`@media (max-height: 720px)`), and `text-base` inputs (no iOS
  zoom-on-focus). Layout-only; auth behaviour unchanged.

### Billing entitlement slice (audit P0 items 1–2 + hygiene note)

- `white_label` FeatureKey added (Firm/Enterprise); `/api/white-label`
  PUT and logo/favicon POST now enforce it (reads remain open).
- `PLAN_CATALOG.features` is now **derived** from `TIERS` +
  `FEATURE_LABELS` — pricing copy cannot promise ungated capabilities.
  Firm/Enterprise lists shrank to the enforced set (their extra
  marketed items — API access, bulk export, advanced analytics,
  account manager, contract terms — had no enforcement; white-label
  is now real). Dead drifting pricing copies removed from
  `lib/enterprise/index.ts` ($49/$199 plans) and
  `reports/surveyReport/subscription.ts` (KES 4,999/12,999/29,999);
  neither had any importer.
- `checkPointsLimit` implemented (Free 50/project, batch-aware,
  admin bypass) and wired into `POST /api/survey-points` (covers
  field sync + imports) and `POST /api/project/[id]/points` (inside
  the registration transaction).
- `checkMemberLimit` wired into project member invites, charged to
  the project owner's plan; `getUsage().memberCount` corrected to
  invited-members-across-owned-projects + owner (it previously
  counted memberships where the user was the invitee), and
  `pointsUsage` now returns real per-project counts.
- `GET /api/survey-plan/export/dxf` (DB-backed cadastral DXF) now
  enforces `dxf_export` with trial-export reservation, matching
  `surfaceExport`/civil-surface. Stateless posted-coordinate DXF
  generators remain free quick tools by design (toolGates policy).
- Legacy `payment_history`: 12 rows, all owner test attempts
  2026-11-25…30 (KES 2,500 / USD 19 Pro tests, 5 failed / 7 stale
  pending, 0 `pending_review`). No customers exist yet; rows left as
  history (no mutation) — owner may clear via admin payments UI.
- Tests: catalog derivation + white-label tiers, engine
  points/seat limits (9), members seat denial, white-label gate
  (3), network defaults, login page — all passing; `typecheck:app`
  clean; scoped ESLint clean.

## Incident — transient Cloudflare 502 in app, tunnel connection flap (2026-12-10, resolved)

- Owner reported "app is down". The Android app showed a cached
  Cloudflare 502 page timestamped 13:08:45Z ("metardu.space Host
  Error", Bucharest PoP) in its already-running WebView task.
- Origin was healthy throughout (`docker:verify` green, public
  health 200 on release `9b517a7b…`). Tunnel log
  (`tunnel-service.log`) shows all edge connections dropped
  simultaneously at 13:08:27Z (host network blip) and re-registered
  by 13:08:47Z; the app's request landed in the ~19s gap. One
  connection then stuck retrying against a stale edge session
  ("already connected to this server"), leaving 3/4 connections.
- Resolution: elevated restart of the `cloudflared` Windows service
  (owner-approved UAC); connections re-registered to full 4/4
  (`1xjnb01, 3xjnb06`) by 13:19Z. Verified after restart: public
  root/login/health 200 with sub-second latency, fresh app launch
  on the S22 renders the landing page and the new login layout,
  zero error-level app log lines since 13:15Z.
- Note: host IPv6 egress is unreliable (edge v6 attempts time out,
  falling back to v4) — same trait as the container bridge fixed in
  `375e54b1`. A future hardening step is pinning cloudflared to
  IPv4 edge endpoints or accepting the fallback latency during
  re-registration only.
- Follow-up outage the next day (2026-12-11): origin healthy inside
  the container (uptime ~7.5h) but Docker Desktop port publishing
  for `metardu-app` was empty at runtime (`3000/tcp: []` despite the
  configured `127.0.0.1:3000` binding), so host `:3000` refused
  connections and the tunnel returned 502 (`Unable to reach the
  origin service ... actively refused`). `docker restart
  metardu-app` reallocated the endpoint (`3000/tcp ->
  127.0.0.1:3000`); public root/login/health returned 200 on
  release `9b517a7b…` and `docker:verify` passed. Recurrence →
  same one-command recovery; check after host sleep/reboot.

## Promotion receipt — OAuth IPv4 fix + login sizing + billing entitlements (2026-12-10, LIVE)

- Batch promoted from branch HEAD `3bd6a6c2` (source
  `29802dc64ed1afda895eb937add8f1bc8bd506ce883834488eb6cff5b881a32b`,
  release identity `9b517a7b4478c6da655607c0ea5920ff3e05901e`):
  `375e54b1` IPv4-first outbound fix + proportional login,
  `4d397eb8` billing entitlement slice, `3bd6a6c2` points-limit
  ordering fix.
- Fresh backup pair `20261210_123536` (pairId `3c70c5e6…`) bound in a
  new source-scoped authorization record; candidate
  `sha256:c28a525db4bac80de64ea721347e2b859f4fd3be21184b2232be2bbb3f433061`;
  recovery proof **passed**; preflight passed (live was `91df2408…`);
  promoted, 134/134 ledger, required services preserved.
- Post-promotion `npm run docker:verify`: all healthy, one app
  container on the candidate image. Live startup log confirms the
  fix is active: `[net] IPv4-first outbound DNS configured` at
  12:47:55Z. Final end-to-end proof is the owner's next
  Continue-with-Google sign-in in Chrome (mechanism verified
  in-container pre-promotion: default-family fetch ETIMEDOUT,
  IPv4-first fetch 200).
- `main` fast-forwarded `da3350f3..3bd6a6c2` (pre-push gates passed).

## Promotion receipt — MAP-03 hole-aware offset/reshape + Play track + auth fixes (2026-12-10, LIVE)

- Batch promoted from branch HEAD `da3350f3` (source
  `766a385c4ed6f1bdbacba9171ab1890eac0bf0a9ece479f576b4535c254adee9`,
  release identity `27709e1bc93c98c6fdb01e9f50c921417c760a68`):
  `951df836` hole-aware offset/reshape, `f817c86a` Play hybrid config +
  platform package + `force-dynamic` routes, `f1c9d87e` OAuth-only
  first-password fix + login guidance + Android icon generator, and
  the audit docs.
- Fresh backup pair `20261210_110311` (pairId `d8fcf026…`) created via
  `docker exec metardu-backup /app/scripts/backup.sh` and bound in a
  new source-scoped authorization record.
- `node scripts/build-production-candidate.mjs`: candidate
  `sha256:91df240857ce62401c797d00de7194eac188260615388d4b7b4f4b49fbb4dc90`
  built, no container created.
- `node scripts/verify-working-tree-recovery.mjs --source-sha256 766a385c… --execute`:
  recovery proof **passed** (disposable clone restore, freshness vs
  newest live write, ledger transition).
- `node scripts/promote-production-candidate.mjs preflight 766a385c…`:
  passed (live was `40979b9b…`, migration count 134).
- `promote 766a385c…`: promoted, 134/134 ledger, required services
  preserved. Post-promotion `npm run docker:verify`: all services
  healthy, one application container running the candidate image.
- `main` fast-forwarded `1ce2d816..da3350f3` (pre-push gates passed).
  Previous live image retained as rollback per the promote flow.

## Verified Phase 0 promotion receipt (2026-12-07)

- The broad-merge lint-gate correction was committed as `cf5bdfe7`. For more
  than 500 changed product files the gate now runs the complete proven
  repository lint gate; focused pushes retain bounded changed-file batches.
  This covers more files, not fewer. No gate was bypassed.
- `git push -u origin integrate/production-main-2026-12-06` passed the full
  pre-push hook (security + schema gates, app/tests type checks, api-row
  sweep over 254 changed routes, full repository lint 3,591 files 0 errors
  0 warnings, related Jest batches all green, e.g. the 180-suite batch with
  1,645 tests) and the branch landed on origin.
- `git push origin HEAD:main` fast-forwarded `origin/main`
  `8fcdb723302d090e560802c58a97e9e2b65f6d6a` → `cf5bdfe736dce9bf96d08bd1130565d4e85010a8`
  with the same full hook receipt (`pre-push: all local gates passed ✓`).
  The first main-push attempt hit a three-hour tool ceiling without landing
  while a development preview compiled routes concurrently; it was rerun
  with streaming logs and no concurrent dev server and completed cleanly.
  Nothing was skipped, forced, or bypassed.
- `origin/main` now contains the complete production release history plus the
  reviewed main-side improvements. Phase 0 is complete on the mainline.
- Full Jest completed with 8,226 passed, 2 failed, and 11 skipped tests across
  876 suites. Both failures were members API contracts that contradicted the
  merged 404/non-member and current-role rules. The fixtures/assertions were
  corrected and that focused suite now passes 6/6; the final full-suite gate is
  still required before promotion.
- Repository lint completed cleanly: 3,591 files, 0 ESLint errors, 0 warnings,
  and 0 a11y findings.
- All 11 conditionally skipped native/integration tests were then executed
  individually against newly provisioned synthetic loopback fixtures: field
  sync 1/1, runtime migration login 13/13 for its file including the formerly
  skipped test, M-Pesa RLS 1/1, road native 1/1, observation upgrade 1/1, and
  ChatGPT/PostgreSQL 6/6. The two disposable databases were dropped after the
  checks. No skip guard or authorization assertion was removed.
- The ChatGPT fixture was corrected to create its required `uuid-ossp`
  extension instead of depending on retained database state.
- The workflow-evidence implementation itself has not started. No durable
  review-outcome table, workflow backfill, shared survey-type resolver, or
  submission-admission change has yet been written.

## Verified workflow-evidence promotion receipt (2026-12-08)

- Source: working-tree source hash
  `794aaf9d33249525eb33ff9968527f6c919abbbe6310023b79765a1e50439482`,
  release identity `db3133837c81e56091d84826353ac8f7de6e9bce`, candidate image
  `sha256:4829d36b463b71af577620a962ff1303ed00b87cfa34f253471b3036de59fc96`.
  The live image before this promotion was
  `sha256:823f94d345d6a6e98bd09b7bfe624fe77e796e21eb4f76e9b29cb780e834ee00`
  (release `f821d0005cb9869ded2d672a0b6989c1310ce1e7`), retained as
  `metardu-metardu-app:rollback-current` for rollback.
- The promotion was the first migration-bearing release in this project: the
  candidate carries pending migration
  `129_project_workflow_review_outcomes.sql`, so the release rehearsal had to
  apply it to a disposable clone instead of proving an app-only image. The
  release toolchain was migrated from the app-only 133 path to the 133→134
  migration-bearing path in `db9e39b5` (release contracts, proof builder,
  producer orchestration, strict migration-128 checksum derivation) and
  `598de730` (the preservation comparison now excludes only the migration
  ledger, which the candidate migration necessarily rewrites; its transition is
  proven by the dedicated assertion instead).
- Fresh backup pair before promotion: `db_20261208_183947.sql.gz` and
  `uploads_20261208_183947.tar.gz`, pair id
  `6552dfc40edf0355f969f81cb20ef5faee86481f7382004a22f251296b12ebfb`, taken
  after `npm run docker:verify` passed read-only. The pair was restored into a
  disposable clone inside the isolated rehearsal service; the live production
  database was read-only throughout.
- Recovery rehearsal: 13/13 mandatory checks passed
  (`source-registry-134`, `archive-ledger-133`, `pending-migration-applied`,
  `migration-checksums-compatible`, `ledger-transitioned`,
  `backup-archive-integrity`, `database-archive-restored`,
  `uploads-archive-restored`, `customer-tables-preserved`,
  `migration-128-schema-evidence`, `runtime-role-restricted`,
  `rls-organization-project-verified`, `cleanup-complete`), plus the freshness,
  quiescence and restore-fingerprint gates. Proof digest
  `68575d49eb95c4f0b0dbf0cef31e728a1a2b66cca49fbb5faafb55bff00cd720`.
- The first rehearsal attempt failed closed in the preservation phase and was
  not retried until the real cause was fixed: applying migration 129 changes
  `public.schema_migrations`, and the comparison still treated the ledger as a
  customer table. The fix excludes exactly that one table from the comparison
  and keeps the ledger proven by the transition assertion. Nothing was weakened
  to pass, and the failed attempt evidence remains in the evidence directory.
- Promotion: preflight passed, then `promote` stopped only the existing
  application container, streamed the previous application logs privately into
  the backup volume, took a fresh promotion checkpoint
  (`db_20261208_185349.sql.gz` / `uploads_20261208_185349.tar.gz`), ran the
  migration service from the candidate image (exit 0), and recreated the app.
  Post-promotion migration state: 134 applied, 134 target, 0 pending, 0
  mutated, 0 ghost, historical checksums preserved. The retired route answers
  404, `docker:verify` passed afterwards, and one application container remains.
- Production after promotion: ledger 134 rows ending at
  `129_project_workflow_review_outcomes` with checksum
  `c01608bf8b19408e891541ed3b87865cd4a6e8d85215517594dfc5048b215f38`;
  migration 128 keeps its stored checksum
  `bc59ae55b5b505cc560cd73edaac83f790b41329236c0fa4b7f78b1b10ccef0e`
  (the derived final-newline-CRLF equivalent of the reviewed SQL, still
  strictly verified, not an exception path). The new
  `public.project_workflow_review_outcomes` table exists, is RLS-enabled, and
  holds 0 rows. The single production project is `topographic` at step 1 and
  was untouched by the one-shot repair, as the contract requires.
- `origin/main` was fast-forwarded `cf5bdfe7…` → `598de730…` with the full
  pre-push hook (security and schema gates, app+tests type checks, api-row
  sweep over the changed workflow route, changed-file lint, gitleaks, 26
  related Jest suites / 213 tests green). No force-push, no skipped gate.
- One operational note: the Windows Docker port forward for the production
  PostgreSQL container stopped forwarding (the host accepted the TCP connection
  and closed it without protocol bytes, while the app port and the rehearsal
  port still worked and the container itself was healthy in-network). The
  container was restarted, which re-registered the published port and
  restored host access; `docker:verify` passed again before the preflight ran.
  This was a short, planned interruption of the database container only; no
  data was touched and no other container was stopped.
- Still open after this promotion: the field/operator acceptance items (device
  map draw, fullscreen, checkout, manual point entry, real NTRIP correction,
  real client-package email, plan-sheet PDF paper check, real serial/BLE
  instrument connection, RTK fix behaviour, airplane-mode offline save/sync,
  real controller-file import), the GitGuardian false-positive marking, and the
  documented Postgres password rotation debt.

## Baseline / remaining failures

- The first integrated lint run found two errors in main-side scripts and ten
  unreachable-code warnings from retired helpers. The useful deployment script
  was corrected and the seven obsolete helpers were not carried forward; the
  clean full-lint receipt has since been obtained (0 errors, 0 warnings).
- The literal workflow route test initially failed 403 vs the intentionally
  merged 404 for non-members. Its contract and a POST 404 regression test were
  updated; the focused suite then passed. This was an intentional authorization
  contract change, not a swallowed failure.
- Review acknowledgement currently relies on nonexistent
  `quality_checks.passed/acknowledged` columns, swallowed errors, and an
  in-memory fallback. Cadastral acknowledgement is forcibly cleared. The
  workspace bypasses the workflow POST for step writes.
- Non-contiguous workflow navigation can return nonexistent step 5.
- No shared survey-type resolver or resolution gate exists; several screens
  still default unknown values to topographic.
- Submission is not yet gated by the shared workflow evidence rule.

## Blocked

- No external credential, hardware, paid API, or customer-data blocker is
  currently claimed for this slice.
- Real-device, instrument, statutory-authority, and production/field acceptance
  remain outside synthetic source proof and must not be marked complete by this
  work.

## Migrations / data compatibility / rollback

- The workflow-evidence promotion applied exactly one new migration,
  `129_project_workflow_review_outcomes.sql`, on top of the reviewed 133-row
  production ledger. No applied migration hash was modified: migration 128's
  stored checksum is still verified through the derived final-newline-CRLF
  equivalent, and the rehearsal proved the historical rows were untouched
  (`mutatedCount` 0, `ghostCount` 0).
- The migration is additive plus the reviewed one-shot workflow-step repair. It
  creates one append-only, RLS-guarded table and two functions, and writes only
  `workflow_step`, `workflow_max_unlocked` and `updated_at` on the project rows
  matching the two reviewed predicates. Cadastral/topographic step 5 and
  unknown survey types are untouched by design.
- The pre-promotion rollback image is retained as
  `metardu-metardu-app:rollback-current`
  (`sha256:823f94d3…`, release `f821d000…`) with the older rollback aliases
  still present.
- A fresh backup pair and a completed restore rehearsal preceded the
  promotion; the promotion itself took a second checkpoint before swapping the
  application container.

## UI and output samples

- No new UI or generated survey output has been produced in this slice.
- Existing user CAD/training drawings and production data have not been used as
  fixtures.

## Commands executed and exact outcomes

- `npm run docker:verify`: passed, read-only — before the promotion, after the
  PostgreSQL port-forward repair, and after the promotion.
- `node scripts/build-production-candidate.mjs`: candidate built
  (`sha256:4829d36b…`, source `794aaf9d…`), no container created.
- `docker exec metardu-backup /app/scripts/backup.sh`: fresh verified pair
  `20261208_183947`.
- `node scripts/verify-working-tree-recovery.mjs --source-sha256 794aaf9d… --execute`:
  13/13 mandatory recovery checks passed; proof written and hashed.
- `node scripts/promote-production-candidate.mjs preflight 794aaf9d…`: passed.
- `node scripts/promote-production-candidate.mjs promote 794aaf9d…`: promoted,
  134/134 ledger, required services preserved.
- `node --test tests/working-tree-recovery-proof.test.mjs`: 143/143.
- `npx jest tests/working-tree-release.test.mjs`: 66/66.
- `npx jest src/lib/workflows`: 29/29; focused workflow suites 82/82.
- `npm run lint`: completed with 0 errors, 0 warnings, and 0 a11y findings.
- `npm test -- --runInBand`: 8,226 passed, 2 failed, 11 skipped; the two
  contradictory members fixtures were corrected and `members/route.test.ts`
  then passed 6/6. Final pre-push full gate remains pending.
- Native/integration reruns: all 11 formerly skipped tests passed individually;
  no skipped coverage was left unexecuted. Synthetic fixture cleanup passed.

## Next highest-priority unfinished ticket

The workflow-evidence slice is implemented, verified, promoted to `origin/main`
and live in production (release `db313383…`). Resume the master directive's
Phase 1 MAP-01–04 and the remaining SW-001–008 audit order; do not execute
every phase simultaneously and do not claim the core program complete.

## Exact first action for next agent

1. Inspect `git status`, current branch, and the task receipts above;
   preserve `docs/ZAI_METARDU_COMPLETION_HANDOFF.md` and do not stage
   generated `next-env.d.ts`/`tsconfig.json` churn from dev servers.
2. Read the master directive's MAP-01–04 and remaining SW-001–008 sections and
   continue the Phase 1 audit order from `origin/main` (`598de730…`).
3. Keep the promotion evidence above intact; a later release must repeat the
   fresh backup pair, recovery rehearsal, candidate build, preflight and
   post-promotion checks.

## Hosting migration receipt — 2026-12-18

Production `metardu.space` moved from the owner's laptop to an Azure Linux VM
(`metardu-vm`, Ubuntu 24.04, `Standard_B2als_v2`, southafricanorth) running
the same seven-container compose stack from the exact shipped images. Data
restore was verified byte-for-byte against the live database before cutover
(row-count digest `8D64DFDFCFF49F5C0E6C70A6B10FE4868308AB884DC8702AFC8A2387D2737316`,
ledger `135:130_sync_receipts`). Traffic switched by Cloudflare tunnel
connector swap with no DNS change; the public health endpoint returned 200
from the VM (`releaseId` `6a3c6d0517e42f943ca7ec11247bfc0b2f37496d`). Details
and rollback are in `docs/AZURE_MIGRATION.md`. Laptop stack intentionally left
running as rollback until owner confirms in-app sign-in, project open,
collaboration, upload and sync.
