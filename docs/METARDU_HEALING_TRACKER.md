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
| Deployment parity | **Not at HEAD** by design: docs, one billing fix and the audit UI are unreleased |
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
- Still open: the server side of sync idempotency (`X-Sync-Entry-Id` is sent,
  but the endpoints' dedupe behaviour is unverified), and the hybrid shell's
  offline fallback (Capacitor 8 has no error-page option; it needs native
  WebView handling, and `android/` is machine-local).

## Program workstreams (evidence, not claims)

| Workstream | Status | Evidence / blocker |
|---|---|---|
| Mobile new-project flow | Deployed, device-validated | S22 QA 2026-12-10; fixed Create bar above nav |
| Google sign-in from container | Deployed | IPv4-first fix live (`[net]` startup log); owner re-try pending |
| Owner password path | Implemented + deployed | OAuth-only accounts can set a first password; Forgot password works |
| Billing entitlement honesty | Partially deployed | Catalog derives from tiers, white-label/points/member gates live; upgrade-target fix unreleased |
| Audit trail UI | Tested | This slice |
| Offline convergence (SW-008) | In progress | Queue retention fixed and tested; server idempotency + offline shell fallback remain open |
| Instrument compatibility | Unvalidated | Needs physical instruments, models and firmware |
| Device field validation | Blocked | S22 is on a secure lock screen; needs the owner to unlock |
| Jurisdiction packs | Kenya only | Other packs need authoritative sources and review |
| Collaboration simplification | Not started | Preserve CRDT data before disabling anything |
| Security review | Continuous | Findings tracked in the directive's categories |

## Next actions

1. Promote the current batch after review (backup pair, recovery rehearsal,
   preflight, promote, post-verify) so the audit UI and billing fix go live.
2. Unlock the S22 and finish station setup + point recording by touch.
3. Start the SW-008 offline convergence audit with the field collector.

## Rules

- Never edit applied migration hashes or bypass a rejected customer clone.
- Never claim a workflow is complete because it builds.
- Preserve raw observations and original files; corrections are attributed
  revisions, not silent replacements.
