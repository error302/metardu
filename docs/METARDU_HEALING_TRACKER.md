# METARDU healing tracker

Working record for the master rehabilitation directive (received 2026-12-12).
It records what was measured, what changed and what is still unproven. A status
here is never a substitute for the evidence column.

Evidence levels used below: **implemented** (code exists) → **tested**
(automated/focused verification on the host) → **deployed** (promoted release)
→ **field-validated** (real device/instrument/operator) → **professionally
reviewed** (qualified human sign-off).

## Baseline (measured 2026-12-12)

| Item | Value |
|---|---|
| Repository | `C:\Users\user\Desktop\METARDU`, branch `feature/collect-merge-2026-12-08` |
| Branch HEAD | `c00d4206` (billing upgrade-target fix) |
| Production release | `9b517a7b…`, source `29802dc6…` = commit `3bd6a6c2` |
| Production image | `sha256:c28a525d…` (`metardu-metardu-app:candidate`), healthy |
| Deployment parity | At `6ae978e9` after the 2026-12-12 promotion (see receipt below) |
| Stack | `metardu-app/worker/postgres/redis/collaboration/ntrip/backup` healthy (last `npm run docker:verify`) |
| Migrations | Ledger 134/134 at the last promotion |
| Tunnel | Cloudflare `metardu.space` → `127.0.0.1:3000`; connection flaps observed 2026-12-10/11, recovered by restart |

Notes: the host Docker bridge has no IPv6 route (fixed in-app by IPv4-first
defaults). Docker Desktop has twice dropped host port publishing for the app
(one-command recovery: `docker restart metardu-app`).

## Current slice

### Admin audit trail UI (2026-12-12)

- Defect measured: `/audit-logs` showed only the caller's last 100 rows as raw
  `JSON.stringify(details)` in a five-column table, with no filters, paging,
  user context or action labels.
- Change: server-rendered trail with human action labels (tone badges),
  readable resource names, UTC timestamps plus age, action/resource/date
  filters, 50-row pagination, flattened detail rows (collapsed by default),
  admin-wide visibility (RLS still scopes ordinary users to their own rows),
  and explicit empty/error states. Pure presentation helpers in
  `src/lib/audit/presentation.ts`.
- Files: `src/app/audit-logs/page.tsx`, `src/lib/audit/presentation.ts`,
  `src/lib/audit/__tests__/presentation.test.ts`.
- Verification: 34/34 focused tests, `typecheck:app` clean, scoped ESLint clean.
- Status: **tested**, not yet deployed or field-validated.

### SW-008 offline convergence audit (2026-12-12)

- Already converged (measured, not claimed): the modern queue
  (`src/lib/offline/syncQueue.ts`) reports truthful `synced/failed/deferred/
  conflicts` buckets, keeps exhausted operations in the queue, verifies the
  upsert acknowledgement id, and supports three-way merge with an explicit
  conflict callback. Field sessions persist to IndexedDB before success and
  verify a server receipt for the exact raw observation.
- Defect found and fixed: the legacy `SyncManager` (drives
  `SyncStatusIndicator`) **deleted** a queued operation once its retry budget
  was exhausted, without a server acknowledgement. Exhausted entries are now
  retained with `blocked: true` (the entity is also flagged), skipped by
  automatic passes, and retried only when the surveyor taps Sync
  (`retryBlockedEntries()` resets the budget). Covered by
  `sync-manager.retention.test.ts`; the full offline suite is 130/130.
- Still open: the hybrid shell's offline fallback (Capacitor 8 has no
  error-page option; it needs native WebView handling, and `android/` is
  machine-local).

### SW-008 server-side sync idempotency (2026-12-12)

- Measured baseline: the active field path (`syncQueue` → `/api/db`) minted a
  stable `requestId` per queued operation but never sent it, and `/api/db`
  executed every replay. The legacy `X-Sync-Entry-Id` sender
  (`sync-manager.ts`) is not mounted and targets `/api/sync/{observations,
  stations,media}`, which do not exist in this checkout. The real duplicate
  risk was therefore the active path, not the header's old sender.
- Change: queued mutations now send `X-Sync-Entry-Id` with the operation's
  stable `requestId`. `/api/db` hashes the request identity
  (`table, operation, payload, filters, onConflict`), takes a transaction-scoped
  advisory lock per `(user, entry id)`, and consults `sync_receipts` in the same
  transaction as the write: an identical replay returns the original committed
  result (`X-Sync-Replay: true`), the same identity with different content is
  refused with 409 `SYNC_ENTRY_CONFLICT`, and a failed attempt records no
  receipt so it stays retryable. A partial deployment without the receipt table
  still performs the write rather than losing it.
- Files: `src/lib/sync/idempotency.ts`,
  `src/lib/db/migrations/130_sync_receipts.sql`, `src/app/api/db/route.ts`,
  `src/lib/db/queryBuilder.ts` (`withExecutor`),
  `src/lib/api-client/client.ts`, `src/lib/offline/syncQueue.ts`,
  and the three new focused test files.
- Independent review findings (all addressed before recording): resolution
  writes reused the original entry identity and could be discarded while
  reported resolved; the browser client flattened structured server errors;
  the fingerprint omitted `orFilters`/paging/shape fields; a rejected
  engineering write could be pinned as a receipt; a malformed header was
  ignored silently; the hash cycle guard missed arrays. Resolution writes are
  now replay-safe UPDATEs without the stale identity, their errors stay
  queued, and the fingerprint is taken before server-side payload mutation.
- Verification: 19 suites / 154 tests across the route, idempotency, client
  and offline suites; fieldbook 24/24; `typecheck:app` and `typecheck:tests`
  clean; scoped ESLint clean.
- Status: **tested**, not deployed. Migration 130 is not applied to any
  environment yet; the production path keeps working (see the missing-table
  guard) but gains no dedupe until it is promoted.
- Promotion note: the registry is now 135 files. `scripts/working-tree-release.mjs`
  still pins the 129 promotion anchors (baseline 133 / target 134), and
  `tests/release-plan.test.mjs` already asserted 133 against a 134-file HEAD
  before this change. Both fail closed on purpose; re-anchor them together with
  the actual live ledger (tracker baseline: 134 applied) before the next
  candidate promotion. Do not bump the numbers without that review.

## Program workstreams (evidence, not claims)

| Workstream | Status | Evidence / blocker |
|---|---|---|
| Mobile new-project flow | Deployed, device-validated | S22 QA 2026-12-10; fixed Create bar above nav |
| Google sign-in from container | Deployed | IPv4-first fix live (`[net]` startup log); owner re-try pending |
| Owner password path | Implemented + deployed | OAuth-only accounts can set a first password; Forgot password works |
| Billing entitlement honesty | Partially deployed | Catalog derives from tiers, white-label/points/member gates live; upgrade-target fix unreleased |
| Audit trail UI | Tested | This slice |
| Offline convergence (SW-008) | In progress | Queue retention + server-side write idempotency tested; offline shell fallback remains (native WebView) |
| Instrument compatibility | Unvalidated | Needs physical instruments, models and firmware |
| Device field validation | Blocked | S22 is on a secure lock screen; needs the owner to unlock |
| Jurisdiction packs | Kenya only | Other packs need authoritative sources and review |
| Collaboration simplification | Not started | Preserve CRDT data before disabling anything |
| Security review | Continuous | Findings tracked in the directive's categories |

## Next actions

1. Promote the current batch after review (backup pair, recovery rehearsal,
   preflight, promote, post-verify) so the audit UI and billing fix go live.
2. Unlock the S22 and finish station setup + point recording by touch.
3. Finish the SW-008 offline shell fallback with native WebView handling on a
   machine with the `android/` project, then field-validate the queue end to
   end with the field collector.

## Promotion receipt (2026-12-12, LIVE)

- Promoted `c00d4206`..`6ae978e9` (source
  `c62def4b98252ec620dd1df760ed81980d812b87286626c9cf2c081cf00c2803`,
  release `8230ad8548d12b5d1b4783f1fcd188e472277a69`, image
  `sha256:27130510…`): audit trail UI, billing upgrade-target fix, sync
  retention fix, and SW-008 server-side idempotency (migration
  `130_sync_receipts`).
- Backup pair `20261211_224730` (pairId `2c4f5971…`); recovery rehearsal passed
  with baseline 134 → target 135; preflight passed; promotion applied
  migration 130 (ledger 135 rows, max version `130_sync_receipts`,
  `sync_receipts` present) and preserved required services.
- Post-verify: `npm run docker:verify` healthy; public health 200; live
  container runs the promoted image/source. `main` fast-forwarded
  `3bd6a6c2..6ae978e9`.
- Release-contract re-anchoring was reviewed against measured state (live
  ledger 134, registry 135) and covered by 66/66 + 143/143 release tests.

## Rules

- Never edit applied migration hashes or bypass a rejected customer clone.
- Never claim a workflow is complete because it builds.
- Preserve raw observations and original files; corrections are attributed
  revisions, not silent replacements.
