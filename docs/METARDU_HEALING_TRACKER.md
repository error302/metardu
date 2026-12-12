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
- Status: **deployed** per the 2026-12-12 promotion receipt (release
  `8230ad85` live, migration 130). Field validation of the replay path with
  real devices is still outstanding.
- Promotion anchors: the release session re-pinned the working-tree registry
  for the 135-file set (`6fc136fa`, `fe796d76`, `6ae978e9`, ledger 119 applied
  in the security gate's view of the pinned set).

## Directive coverage audit and fix batch 1 (2026-12-12)

Seven read-only auditors mapped the master directive (§1–§16) against the
checkout. **No area was found complete end-to-end**; every section is partial,
with strong verified subsystems (project/tenant authorization with a
restricted runtime DB role, OAuth identity linking, payment webhooks, CSRF
origin checks, display/working CRS separation, fieldbook delivery receipts)
and many source-only or missing capabilities. The full per-requirement
evidence lives in the audit reports for this date; it is not reproduced here.

Fixed and verified in batch 1:

| Defect | Fix | Evidence |
|---|---|---|
| Field journal not account-scoped; non-strict durability; `Math.random` IDs | `getObservations` requires an owner and excludes unattributed rows; `saveObservation` uses strict-durability transactions with a documented fallback; CSPRNG IDs; owner included in the session key and callers wired (`useFieldSessionState`, `FieldDataCollector`) | 317 field/offline tests, 119 fieldbook/field UI tests |
| Unknown closure reported as PASS | Level book and survey traverse return `null`/`not_evaluated` instead of acceptable; Python level book reduces FS/BS/IS correctly and returns `passes: null` with a reason; QA model gains `NOT_EVALUATED` (persisted as `INFO` + `details.outcome`); print/LevelBook render it neutrally | 777 computation/survey/provenance/print tests, 6 Python tests |
| Invalid Shapefile writer; non-reimportable GSI export | Real SHP/SHX/DBF writer with closed oriented rings and field descriptors (fails closed on degenerate parcels); GSI-16 uses the word indices the importers read | 32 export tests |
| Unbounded KMZ decompression; XML entity expansion | Central-directory pre-check + streamed text cap (50 MB/200 entries); XML size cap and entity budget | 12 parser tests |
| Worker ignored the declared EPSG pair and mislabelled WGS84 UTM as Arc 1960 | Transform goes through the CRS authority; missing grid shifts and unsupported datum pairs are refused | 30 worker tests |
| Free point allowance never enforced | `/api/db` charges insert/upsert on point-bearing tables, inside the receipt transaction so a replay is not re-charged | 9 route tests, subscription tests |

Combined gates for the batch: `npm run typecheck` (app/tests/tools) clean,
scoped ESLint clean, `npm run verify:engine` 70/70, `npm run security:gate` OK.

Recorded limitations of batch 1 (not silently fixed):

- `syncObservations`/`getUnsyncedObservations` remain device-wide, so a sync
  pass can still deliver another account's queued rows on a shared device;
  `deleteObservation` is not owner-checked; legacy ownerless rows need an
  explicit recovery path.
- A point `upsert` that only edits an existing point is charged as a new point
  by the allowance check.
- `NOT_EVALUATED` is stored as `INFO` because `qa_results.result` has a
  four-value CHECK; the QA API still accepts only the legacy values.
- proj4js cannot apply NTv2 grid shifts, so grid-based datum transforms are
  refused rather than approximated.
- Shapefile output was validated structurally, not reopened in external GIS
  software.

Still open from the audit (later batches): campaign/work-package and
parent-lineage model, duplicate-detection suite, project-wide QC command
centre, access-road/network analysis, party/interest register, two-way
register reconciliation, semantic labels, benchmark fixtures, CAD modify/import
/ layers, map↔CAD integration, a manifest-bound deliverable package with raw
archive, reference-declaration generality (axis order, WKT2, feet, vertical
CRS, epoch) and Kenya-rule isolation, consolidation of duplicate computation
engines, collaboration posture cleanup, measured performance, and broader
accessibility coverage. Hardware/instrument, field and production validation
remain blocked rather than claimed.

## Multi-area completion batch (2026-12-12, not deployed)

Executed with parallel subagents, each on a disjoint file scope, with the main
agent reviewing every diff and running the combined gates. This is progress on
the directive, not completion of any area.

| Area | Delivered | Gate evidence | Still open |
|---|---|---|---|
| Cadastral reconciliation (§5.3/§5.9) | Shared issue contract, exact/near polygon detectors (fingerprint as filter only, R-tree candidates, area ratio + boundary distance), identifier/near-identifier/point detectors with blocking keys, deterministic 12-lot + scalable fixture with ground truth, scan orchestrator | Reconciliation 70/70 including the 5,000-lot benchmark; 5,000-lot scan measured ~5.5 s median | Campaign/work-package model, QC review UI/queue, access network, party/interest register, register↔geometry matrix, semantic labels, incremental scans |
| Reference/jurisdiction (§4) | Registry-aware declaration, axis-order + unit metadata, feet conversion, grid-shift refusal, neutral country fallbacks, jurisdiction capability contract | 247 targeted tests, 1,687 broader; typecheck clean | Additive migration for units check + jurisdiction columns; NTv2 grids; reviewed packs; downstream feet/non-UTM deliverables |
| Computation/QA (§9-10) | Area, inverse, level book and Bowditch consolidated behind canonical modules with parity tests; indeterminate coincident bearings; near-parallel distinction; Crandall fails instead of falling back; 30 m arc basis | `verify:engine` 77/77; 2,043 engine/computation/survey tests | Remaining duplicate LSA/TIN/volume families; external-software validation |
| Interchange/deliverables (§11) | Real GeoJSON + Shapefile import (bounded, previewed, attributes preserved), CSV formula-injection guard, portable package with raw archive + hashed manifest + trust state, honest GeoTIFF/GeoPackage refusal, IFC conversion report | 50 new tests; 325 focused tests | GeoTIFF, GeoPackage, KML/LandXML geometry import; external-application reopen; per-discipline package completeness |
| Field/offline (§7-8) | Owner-scoped delivery and deletes, persisted station setup, complete end-of-job package with manifest, strict durability, legacy unattributed review path | 350 offline/field tests (361 with API routes) | Native device durability proof; legacy sync-manager queue still lacks per-entry owner |
| Security/ops (§14-16) | Trusted-proxy gating for CF header, registration length/enumeration bounds, prototype-pollution guard, upsert-aware point allowance, measured reconciliation benchmark | 43 focused tests; `security:gate` OK | CSP `unsafe-inline` retained with documented reasons; four point-bearing routes still lack the guard; restore rehearsal |
| Mobile usability (§13) | Safe-area/z-index/overlay fixes across shell, toasts, dialogs, sheets, drawers; field workspace decluttering; fieldbook/CAD dvh caps, sticky closes, single status line; NavBar/feedback/onboarding/sidebar touch targets | Shell 11, field 90, fieldbook/CAD 96 focused tests; all changed files lint clean | Authenticated 360/390 px browser pass and real device/safe-area verification |

Combined gates at the end of the batch: `npm run typecheck` (app/tests/tools)
clean, ESLint clean on every changed file, `verify:engine` 77/77,
`security:gate` OK. No migration was created; nothing in this batch is
deployed. Physical instrument, field and production validation remain blocked.



## Program workstreams (evidence, not claims)

| Workstream | Status | Evidence / blocker |
|---|---|---|
| Mobile new-project flow | Deployed, device-validated | S22 QA 2026-12-10; fixed Create bar above nav |
| Google sign-in from container | Deployed | IPv4-first fix live (`[net]` startup log); owner re-try pending |
| Owner password path | Implemented + deployed | OAuth-only accounts can set a first password; Forgot password works |
| Billing entitlement honesty | Partially deployed | Catalog derives from tiers, white-label/points/member gates live; upgrade-target fix unreleased |
| Audit trail UI | Deployed | Live in release `8230ad85` |
| Offline convergence (SW-008) | Server idempotency deployed | Migration 130 live; offline shell fallback remains (native WebView) |
| Directive coverage audit | Baseline recorded | Seven read-only auditors mapped §1–§16; every area is partial, none complete end-to-end |
| Correctness fix batch 1 | Tested, not deployed | Field ownership/durability, unknown-as-pass, exports, parser bounds, worker CRS, point allowance |
| Instrument compatibility | Unvalidated | Needs physical instruments, models and firmware |
| Device field validation | Blocked | S22 is on a secure lock screen; needs the owner to unlock |
| Jurisdiction packs | Kenya only | Other packs need authoritative sources and review |
| Collaboration simplification | Not started | Preserve CRDT data before disabling anything |
| Security review | Continuous | Findings tracked in the directive's categories |

## Next actions

1. Review and promote fix batch 1 after the usual backup/rehearsal/preflight
   procedure, then field-validate the owner-scoped journal and sync replay.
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
