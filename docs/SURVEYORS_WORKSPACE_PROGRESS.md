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
  The workflow-evidence implementation is on
  `feature/workflow-evidence-2026-12-07`, not yet promoted.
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

- Integration has introduced no migration and changed no applied migration
  hash.
- The workflow design proposes a new additive review-outcome table and a
  separate idempotent legacy-step backfill; neither exists yet.
- No production database or container mutation has occurred during integration.
- Production promotion remains a separate release decision requiring fresh
  backup/recovery evidence, candidate build, migration compatibility review,
  and a retained rollback image.

## UI and output samples

- No new UI or generated survey output has been produced in this slice.
- Existing user CAD/training drawings and production data have not been used as
  fixtures.

## Commands executed and exact outcomes

- `npm run docker:verify`: passed, read-only.
- `npx jest src/lib/workflows`: baseline passed, 1/1.
- Focused integration Jest and Node tests: counts listed above; all passed.
- Type checks listed above: passed.
- `npm run lint`: completed with 0 errors, 0 warnings, and 0 a11y findings.
- `npm test -- --runInBand`: 8,226 passed, 2 failed, 11 skipped; the two
  contradictory members fixtures were corrected and `members/route.test.ts`
  then passed 6/6. Final pre-push full gate remains pending.
- Native/integration reruns: all 11 formerly skipped tests passed individually;
  no skipped coverage was left unexecuted. Synthetic fixture cleanup passed.

## Next highest-priority unfinished ticket

The approved workflow-evidence slice is implemented and verified on
`feature/workflow-evidence-2026-12-07`. Promotion of this slice to `main` and
production is a separate decision requiring the normal fresh backup pair,
recovery rehearsal, candidate build, preflight, and post-promotion checks.
After that decision, resume the master directive's Phase 1 MAP-01–04 and
remaining SW-001–008 audit order; do not execute every phase simultaneously
or claim the core program complete.

## Exact first action for next agent

1. Inspect `git status`, current branch, and the task receipts above;
   preserve `docs/ZAI_METARDU_COMPLETION_HANDOFF.md` and do not stage
   generated `next-env.d.ts`/`tsconfig.json` churn from dev servers.
2. Review the workflow-evidence branch diff from integrated main
   (`cf5bdfe7…`) and decide the separate mainline/production promotion.
