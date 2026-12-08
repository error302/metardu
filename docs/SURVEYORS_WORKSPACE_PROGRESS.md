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
- Date: 2026-12-07.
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

Phase 0 is complete on `origin/main`. Implement the approved Phase 1
workflow-evidence slice from the integrated mainline (branch
`feature/workflow-evidence-2026-12-07`), then resume the master directive's
Phase 1 MAP-01–04 and remaining SW-001–008 audit order; do not execute every
phase simultaneously or claim the core program complete.

## Exact first action for next agent

1. Inspect `git status`, current branch, and the promotion receipt above;
   preserve `docs/ZAI_METARDU_COMPLETION_HANDOFF.md`.
2. Branch `feature/workflow-evidence-2026-12-07` from integrated main
   (`cf5bdfe7…`), write the failing tests first per
   `docs/superpowers/plans/2026-12-07-workflow-evidence-implementation.md`,
   and continue from the design contract.
