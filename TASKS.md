# METARDU task board

Working task list. Evidence first: each item records what was measured before
changing anything, and what remains open.

## P0 — Mobile blockers reported by owner (2026-12-10, in progress)

- [x] **Cannot open/create a new project on mobile.** Fixed in code
      (`ffe556c3`): failed-submit errors scroll into view (they rendered
      off-screen above the long form), sticky safe-area action bar keeps
      Create reachable, 44px targets, numeric keyboards, sketch hint.
- [x] **Manual field-data entry not properly set up on mobile.** Fixed in
      code (`ffe556c3`): Setup & Coordinates now opens by default until
      required opening values exist; TraverseBook DMS inputs gained
      numeric keyboards.
- [x] Verified on the owner's Galaxy S22 (360dp, Android 15) via wireless
      adb on 2026-12-10: new-project form opens, name entry works with
      keyboard open (no zoom), fixed Create bar sits above the bottom nav
      (sticky variant found hidden under the nav on-device and replaced
      with the fixed bar, `8ead5b6e`), test project created and then
      deleted (register back to the single original project), and manual
      entry now shows the station-setup prerequisite instead of silently
      refusing (`1ce2d816`, live `40979b9b…`). Remaining device gap:
      completing station setup + recording a point by touch was not driven
      over adb taps (wireless tap latency); owner tap-through still
      welcome, but the setup gate and its message are proven live.

## P1 — Page performance on /map (score 58 → target: fast on normal connections)

Status: diagnosed 2026-11-18. App-side is NOT the bottleneck; the fix is edge
caching + client connection quality. Items below are ordered by impact.

### Evidence (measured 2026-11-18)

| Measurement | Result | Meaning |
|---|---|---|
| `http://127.0.0.1:3000/map` TTFB (5 runs) | **8–10 ms** | The app renders the /map shell in ~10 ms. Server compute is not the problem. |
| `https://metardu.space/api/public/health` TTFB (3 runs) | 0.6–2.0 s | The Cloudflare edge → cloudflared tunnel → app round trip adds ~0.6–2 s per request on the current connection. |
| Browser timing breakdown (/map) | TLS 719 ms + other-before-request 665 ms + first-byte 1,196 ms | Matches the tunnel overhead plus a slow client connection (this machine measured 6.6 s TLS to google.com the previous day). |
| Static JS asset through Cloudflare | 1st fetch `cf-cache-status: MISS` → next fetches `HIT` (Age increments) | Edge caching of immutable `/_next/static/*` works. First visit per region still pulls through the tunnel. |
| HTML responses (`/login` sampled) | `Cache-Control: private, no-store`, `cf-cache-status: DYNAMIC` | No HTML is edge-cached — including public marketing pages. Middleware's per-request CSP nonce marks every response dynamic. |
| Query diagnostics | `slowQueries: []` | Database indexes are not the current bottleneck. Most "recommended" indexes already exist (verified in pg_indexes: projects, survey_points, field_photos, project_submissions). No index migration is justified by evidence. |
| Container memory | metardu-app 543 MiB / 2 GiB | Healthy headroom; not memory-thrashing. |
| `Uncaught TypeError: Cannot redefine property: ethereum` | Browser console | Caused by a crypto-wallet browser extension injecting `window.ethereum`, not by METARDU code. Re-test in an incognito profile with extensions off. |

### Actions

- [x] Verify app TTFB on localhost (done — 8–10 ms).
- [x] Verify static-asset edge caching (done — MISS → HIT).
- [x] Verify DB index recommendations against `pg_indexes` (done — no slow queries, indexes exist; no migration).
- [x] Rule out container memory pressure (done — 543 MiB / 2 GiB).
- [ ] **Owner, 2 minutes in the Cloudflare dashboard (Free plan supports this):** add a Cache Rule so public marketing HTML is served from the edge.
      Zone `metardu.space` → Caching → Cache Rules → Create rule:
      - Rule name: `public-marketing-html-edge-cache`
      - When: Hostname equals `metardu.space` AND URI Path in
        `{"/", "/login", "/register", "/demo", "/pricing"}` OR URI Path starts with `/docs/`
        AND Cookie `next-auth.session-token` does not exist
      - Then: Eligible for cache, Edge TTL → Ignore cache-control and use this TTL → 1 day,
        Browser TTL → 5 minutes.
      - Signed-in surveyors (session cookie present) bypass the rule, so
        personalised pages are never cached.
- [ ] **Owner, 1 minute:** Cloudflare dashboard → Speed → Optimization → enable **Early Hints**.
      The HTML already contains `preload` links for the JS entry chunks; Early Hints
      pushes them before the HTML arrives and directly improves FCP/LCP.
- [ ] Re-run the browser performance sample after the two dashboard changes and
      record before/after FCP/LCP here.
- [ ] Optional app-side (only if numbers still miss budget): split the OpenLayers
      map client chunk further and preload the route chunk for `/map` from the
      dashboard.

### Honest expectation

100/100 is not a reachable target for a GIS SPA on the current connection:
TLS 719 ms and the tunnel round trip are charged to the score before the app
answers (the app itself answers in 10 ms). After the two dashboard changes,
repeat visits should see edge-served HTML + JS and a materially higher score;
first-visit-per-region and the connection quality set the floor.

## P2 — NTRIP correction provenance per point (implemented 2026-12-01)

- [x] Correction-session store: `src/lib/gnss/correctionSession.ts` publishes
      caster, mountpoint and the throttled newest-RTCM timestamp; the NTRIP
      client starts/records/stops it on connect, message and disconnect, and
      `getCorrectionSnapshot()` computes the age at the moment of reading.
- [x] Capture tokens: every point now carries `CORR=<mountpoint>` (or
      `CORR=NONE`) and `CORR_AGE=<seconds>` next to the existing `QC=` token —
      both live capture and instrument imports, stamped at the moment of
      capture, not from the rendered badge.
- [x] Verdict honesty (design refinement, conservative): an RTK Fixed verdict
      is downgraded to RTK Float only when the app *manages* the correction
      stream and it is stale (age > 10 s, matching the field GNSS report
      thresholds) or has delivered nothing. When no app-managed session
      exists, the point records `CORR=NONE` with an advisory reason —
      corrections from a radio base are real but invisible to the app, so
      their absence is recorded, never punished. Downgrading that case would
      have mislabelled legitimate radio-RTK work.
- [x] Tests: fix-verdict downgrade/advisory cases, session store lifecycle and
      age computation, CORR token round-trips, NTRIP publish/unpublish; the
      full field/gnss/deliverables/workspace sweep passes (341 tests),
      typechecks and lint clean. Real-device acceptance of the downgrade
      behaviour remains with the operator.
- [x] Deployed in the 2026-12-01 promotion (release `27dd6fc9…`); live.

## P3 — Client delivery action (implemented 2026-12-01)

- [x] `POST /api/project/[id]/client-package`: assembles the QA-gated
      submission package, stores the exact ZIP, registers it as a
      `submission_package` deliverable revision, and returns an HMAC-signed
      download link valid for 7 days. A QA-blocked package is refused with
      its blockers — nothing is issued to a client.
- [x] `GET /api/public/client-package/[token]`: verifies the signature and
      expiry, streams the stored bytes only when the SHA-256 still matches
      the issued record; wrong, tampered or expired tokens are
      indistinguishable from a missing package.
- [x] `POST /api/project/[id]/client-package/email`: verifies the token
      server-side, then sends the link with honest copy (expiry date, no
      account needed, "computed draft — internal review is not professional
      approval"). An unconfigured mail service returns a 502 that keeps the
      link usable rather than losing it.
- [x] Deliver stage: a "Send to client" card — prepare, copy link, WhatsApp
      share (wa.me with the prefilled link and expiry), and email send to a
      typed address; blockers and mail failures are surfaced as alerts.
- [x] Tests: token sign/verify/tamper/expiry/shape cases (5), Deliver stage
      flow tests (share, copy, email, QA-blocked refusal, mail-service
      failure), all green in the 341-test sweep; typechecks and lint clean.
      Real-email and client-side acceptance remain with the operator.
- [x] Deployed in the 2026-12-01 promotion (release `27dd6fc9…`); live.

## P4 — Guided demo presentation

- [x] Remove the retired `/community` item from public navigation; keep the
      `/community` redirect for existing links. Source preview verified on
      desktop and 390 px mobile.
- [x] Replace the demo A4 export with a jurisdiction-neutral A3 practice
      boundary plan: title block, coordinate grid, adjusted leg schedule,
      coordinate schedule, closure summary, scale bar, legend, and explicit
      synthetic/uncertified notices. Focused Jest, lint, app/tests typecheck,
      and rendered-PDF inspection passed.
- [ ] Obtain an operator acceptance of the new PDF download from a normal
      browser before the next production promotion.

## P5 — Palette system investigation

- [x] Audit the existing CSS variables, Tailwind theme, light/dark usage, and
      high-traffic surfaces before proposing tokens.
- [x] Propose 2–3 accessible palette directions with semantic roles, not ad-hoc
      page colors. Preserve sufficient contrast and a restrained accent system.
- [x] Apply Graphite Copper Survey through semantic surface/ink/brand/survey
      tokens, preserve the shadcn aliases, and verify demo, landing,
      marketplace, mobile, and field mode. Demo WCAG A/AA browser audit: zero
      violations.

## P6 — Preserve field observations through supersession

- [x] Replace the collector's silent delete with an operator/reason
      supersession flow and an inline explanation that the original remains in
      the field record.
- [x] Exclude superseded observations from active work while retaining their
      raw content and original delivery hash. Pending totals include
      unacknowledged supersessions.
- [x] Record supersession idempotently in `observation_batches.quality_metadata`
      and return it in the delivery receipt without rewriting
      `survey_observations`.
- [x] Verify 60 focused field tests plus app/tests typechecks. Actual device,
      authenticated browser, and production-server acceptance remain open.

## P7 — Regulatory and CORS claim accuracy

- [x] Present `1:5000` as a configurable screening/practice target, not a
      universal Survey Regulations minimum. Regulation 97 is limited to plan
      certificate context in current code and guidance.
- [x] Describe CORS as corrections/reference services that require provider,
      datum, correction-age, coverage, fix and independent-control verification;
      removed blanket accuracy, approval and centimetre-level guarantees.
- [x] Traverse/onboarding tests and app/tests typechecks pass. Current authority
      requirements still need a reviewed, versioned jurisdiction pack.

## P8 — Topographic survey confidence (active)

Goal: a surveyor can take a topographic job from declared reference to a
handed-over plan whose record is true, and can see what still needs field or
professional acceptance.

Verified in code 2026-11-30 (already present):

- Declared project reference, control imports, total-station/CSV point imports,
  feature codes, and a project-scoped topographic workspace.
- Immutable surface revisions from a locked snapshot, with input hash, output
  integrity hashes, breakline TIN, terrain domain/exclusions, and TIN contours.
- Contour-interval accuracy guidance in `/tools/contour-generator`.
- Attributed office review (`surface_source_reviews`) bound to a revision and
  source hash; outcomes are "reviewed for draft" or "changes requested", never
  professional approval.
- PDF/DXF export registered as an append-only deliverable revision with a
  content hash.

Confirmed gaps (as audited 2026-11-30, now fixed — see increment below):

- `src/lib/topo/surfaceDrawing.ts` hardcoded
  `Survey date: not recorded in this surface | Review: pending` on every plan,
  even when retained observations carry `observationDate` or a matching office
  review exists.
- `src/lib/topo/surfaceExport.ts` wrote `survey_date: null, reviewer: null`
  into the manifest, and `registerDeliverable` always wrote `reviewed_by = NULL`
  with status `IN_REVIEW`.
- Nothing distinguished an absent review from a review of an older revision at
  export time.
- The plan sheet did not identify the project, client or surveyor.

Implemented increment (approved by the operator; no migration):

- [x] `src/lib/topo/deliverableRecord.ts` — pure resolver: survey-date window
      from retained `observationDate` (project `survey_date` fallback, else
      "not recorded"; never today's date), review state from the exact
      `source_revision_id` + `source_hash` (reviewed-for-draft,
      changes-requested, unreviewed draft, stale review), reviewer name and
      verified ISK, project/client/surveyor identity. Zod schema shared by
      export and preview.
- [x] `src/lib/topo/surfaceDeliverableRecord.ts` — server loader joining the
      project + owner identity and this revision's reviews; re-checks the
      source hash so a moved row can never print as current.
- [x] `src/lib/topo/surfaceDrawing.ts` — title block now prints project,
      client, surveyor (ISK only when verified), true survey-date window and
      the exact office review; the hardcoded pending line is removed.
      "COMPUTED DRAFT | Independent survey review and field acceptance
      required." stays; the 42-point reference site still fits A3 at 1:500.
- [x] `src/lib/topo/surfaceExport.ts` — manifest now carries `survey_date`,
      `survey_date_source`, project/client identity, the full review record,
      and `reviewer`; `registerDeliverable` receives `reviewedBy` only for a
      matching current review.
- [x] `src/lib/deliverables/deliverableRegister.ts` — optional `reviewedBy`
      persisted into `deliverables.reviewed_by`; status stays `IN_REVIEW`,
      `approved_at` stays NULL.
- [x] `/api/project/[id]/surfaces?contourRevision=` returns the same
      `deliverableRecord`, and `/project/[id]/topo` feeds it into the preview
      drawing, so screen and export cannot disagree; recording a review
      refreshes the record in place.
- [x] Focused Jest (new `deliverableRecord.test.ts` + extended drawing and
      recovery tests): 236/236 pass across topo, deliverables, auth;
      `typecheck:app`, `typecheck:tests`, and lint clean.

Later (not this increment): declared source RMSE and interval guidance in the
project surface flow; project-bound cut/fill volumes with review and deliverable;
a reviewed jurisdiction pack for topographic acceptance criteria.

## P9 — Auth session role refresh (fix ready, not deployed)

- [x] Diagnosed the admin-email regression as a stale JWT role; the database
      already records `super_admin` for the address, and `ADMIN_EMAILS` is set
      in the running container.
- [x] `src/lib/auth.ts` now re-resolves the authoritative role from the users
      row on every session read, so grants and revocations take effect without
      waiting for the 7-day token expiry. Six focused tests pass; app typecheck
      is clean.
- [x] Sign out and sign in to receive a fresh token with the admin role
      (immediate unblock; also closed by the promotion below, which re-resolves
      the role on every session read).
- [x] Committed together with the P8 deliverable-record change as one coherent
      change.
- [x] Included in the 2026-11-30 promotion (release `ecd42528…`); live.

## Promotion record — 2026-12-02 (fieldbook upgrade + collector fixes)

Promoted with the source-bound working-tree path; no worktree, no duplicate
application container, no blanket Docker cleanup.

- Source: `f37f56f4ba3c68c796bd20181ff3aca7841a92b64d7feaf9e6ecf61a464380ff`
  (commits `3cdbc810` fieldbook workspace/control-notes upgrade [Codex],
  `02543323` saved-surface fixture repair caught by the pre-push gate,
  `35df9a4c` collector manual entry + mobile session restore; release identity
  `f821d0005cb9869ded2d672a0b6989c1310ce1e7`). Pushed to
  `origin/release/mpesa-checkout-2026-11-26` at `35df9a4c`.
- Image: `sha256:823f94d345d6a6e98bd09b7bfe624fe77e796e21eb4f76e9b29cb780e834ee00`
  (`metardu-metardu-app:candidate` = `:latest`, now the running application).
- Rollback: `metardu-metardu-app:rollback-current` =
  `sha256:aa331b9328bcf0fc039c7a61c1466d44b51ede40a0f39c48377ea8f18a83d453`
  (the release that was live before this promotion, `27dd6fc9…`).
- Pre-promotion checkpoint: `db_20261201_234142.sql.gz` and
  `uploads_20261201_234142.tar.gz` in the existing backup volume; digests
  recorded in the recovery authorization (`pairId ffd93484…`).
- Recovery gate: the named pair restored into the disposable rehearsal clone;
  13/13 mandatory checks passed, complete cleanup; the live database was never
  written.
- Migration: one-shot exited 0; 133/133 ledger, no pending entries. App-only
  promotion — no schema change.
- Verification: `docker:verify` passed (all required services healthy, exactly
  one application container); public `/api/public/health` reports release
  `f821d000…`; `/`, `/field/collect`, `/fieldbook` return 200.
- Operator follow-ups on the S22: the collector no longer dead-ends when no
  instrument connects (manual point entry + explicit options banner), and the
  last project + workflow are offered back on the next visit.

## Promotion record — 2026-12-08 (workflow evidence: durable review outcomes, registered workflow steps)

Promoted with the source-bound working-tree path; no worktree, no duplicate
application container, no blanket Docker cleanup. This is the first
migration-bearing promotion in this project.

- Source: working-tree source hash
  `794aaf9d33249525eb33ff9968527f6c919abbbe6310023b79765a1e50439482`
  (commits `5caf4669` workflow-evidence completion receipts, `db9e39b5`
  migration-bearing 133→134 release path, `598de730` ledger-excluding
  preservation comparison), release identity
  `db3133837c81e56091d84826353ac8f7de6e9bce`. Fast-forwarded into
  `origin/main` (`cf5bdfe7…` → `598de730…`) with the full pre-push hook.
- Image: `sha256:4829d36b463b71af577620a962ff1303ed00b87cfa34f253471b3036de59fc96`
  (`metardu-metardu-app:candidate` = `:latest`, now the running application).
- Rollback: `metardu-metardu-app:rollback-current` =
  `sha256:823f94d345d6a6e98bd09b7bfe624fe77e796e21eb4f76e9b29cb780e834ee00`
  (the release that was live before this promotion, `f821d000…`).
- Pre-promotion checkpoint: `db_20261208_183947.sql.gz` and
  `uploads_20261208_183947.tar.gz` in the existing backup volume; digests
  recorded in the recovery authorization (`pairId 6552dfc4…`). The promotion
  itself took a second checkpoint (`db_20261208_185349.sql.gz`,
  `uploads_20261208_185349.tar.gz`) before swapping the container.
- Recovery gate: the named pair restored into the disposable rehearsal clone
  inside the isolated rehearsal service; 13/13 mandatory checks passed
  (133-row archived ledger → exactly one applied pending migration → 134-row
  ledger, historical checksums preserved, every customer table preserved
  outside the reviewed workflow repair, restricted runtime role, organization
  and project RLS verified, cleanup complete); the live database was never
  written.
- Migration: `129_project_workflow_review_outcomes.sql` applied by the
  candidate's migration service (exit 0); 134/134 ledger, 0 pending, 0 mutated,
  0 ghost. The new append-only, RLS-guarded review-outcome table holds 0 rows;
  the one-shot workflow-step repair left the single production project
  (`topographic`, step 1) untouched, as the contract requires.
- Verification: `docker:verify` passed before the promotion, after the
  PostgreSQL port-forward repair, and after the promotion (all required
  services healthy, exactly one application container); public health reports
  release `db313383…`; the retired route answers 404.
- Operational note: the Windows Docker port forward for the production
  PostgreSQL container stopped forwarding while the container itself stayed
  healthy in-network. The container was restarted to re-register the published
  port; `docker:verify` passed again before the preflight ran. No data was
  touched and no other container was stopped.
- Still open: the field/operator acceptance items (device map draw,
  fullscreen, checkout, manual point entry, real NTRIP correction, real
  client-package email, plan-sheet PDF paper check, real serial/BLE instrument
  connection, RTK fix behaviour, airplane-mode offline save/sync, real
  controller-file import), the GitGuardian false-positive marking, and the
  documented Postgres password rotation debt.

## P10 — One honest path from project to points to deliverables (audit done, design pending approval)

Goal: a surveyor creates a project and sees exactly one way to get points in —
connect an instrument or import the file already collected on their machine —
and that path feeds the same retained record the deliverables use.

Audit evidence (verified in code 2026-11-30):

- Two capture pages exist and overlap:
  - `/field/collect` (`src/app/field/collect/page.tsx` → `FieldDataCollector`):
    instrument connection (Bluetooth/serial/Web), station setup, one-tap
    measurement, live QC, offline-first capture. Linked from the dashboard
    ("Collect points"), the project overview stage ("Collect field points"),
    NavBar, MobileNav, MapToolDock, onboarding, schedule, and the road field
    plan.
  - `/mobile/field` (`src/app/mobile/field/page.tsx`):
    `UniversalMobileObservationForm` + `GNSSConnectionPanel` + beacon photo
    capture + offline sync, scoped to leveling/traverse/control entry. Linked
    only from the legacy classic workspace (`/project/[id]/workspace` step 4
    "Field Collection") and the docs page. This is the duplicate the operator
    noticed.
- Two workspace shells exist: the stage flow (`/project/[id]/overview`,
  `.../observe`, `.../deliver`) and the legacy classic workflow
  (`/project/[id]/workspace?step=`, still reachable and routing to
  `/mobile/field`).
- `/project/[id]/observe` manages observation-batch metadata and the field
  book but offers no way to add points.
- Point import already exists but is stranded:
  `/api/project/[id]/point-imports` + `src/lib/import/pointImportServer.ts`
  give a hash-receipted, replayable import with retained source text and
  history, and the topo workspace links `/import` (`src/app/import/page.tsx`)
  — but the import page is outside the project path and is not offered from
  the observe stage or the dashboard.
- `src/components/CSVUploadModal.tsx` is orphaned (no importer references it);
  its "import points" wording adds to the confusion.
- Capture and import both write the same immutable `survey_points` /
  `observation_batches` record, so unifying the entry points does not change
  the evidence model.

Confirmed gaps:

- No single place answers "how do points get into this project?"; instrument
  connection is presented two different ways with different capabilities.
- The file-import route (what the operator asked for: import points already
  collected on the machine) is not discoverable from the project flow.
- `/mobile/field` capture parity with `/field/collect` is unmeasured (leveling
  and traverse entry exist only there today).

Planned increment (pending approval; brainstorming gate before implementation):

- [x] Fold complete (2026-12-01): `MobileObservationEntry`
      (`src/components/fieldbook/MobileObservationEntry.tsx`) carries the
      leveling/traverse/control reading entry, photo capture, offline queue,
      auto-sync, GNSS pull and legacy-device recovery into the standard
      collector. `/field/collect` offers six workflows; leveling and traverse
      mount the reading entry, the rest the instrument collector; `?projectId=`
      deep links now open directly instead of preselecting the picker.
      `/mobile/field` is a redirect preserving `?project=`/`?survey=` deep
      links; the legacy workspace "Field Collection" button and the docs page
      now target the standard collector; orphaned `CSVUploadModal` removed.
      Its 15 behavior tests were retargeted at the extracted component
      unchanged in assertions, plus 4 collector tests and 3 observe-stage
      tests; focused suites (354 tests across field/mobile/workspace), app and
      tests typechecks, and lint all pass.
- [x] Deployed in the 2026-12-01 promotion (release `31b5adc3…`); live.
- [x] Parity audit complete (code-grounded, 2026-11-30). Both pages submit to
      the same `POST /api/fieldbook/sync` (`survey_observations` +
      `observation_batches`) with shared `ProjectPicker`, offline-first
      IndexedDB, 30s auto-sync and NMEA GNSS over Web Bluetooth. Capabilities
      that exist only on `/mobile/field` and must be folded into
      `/field/collect` before it is retired:
      - leveling staff entry (BS/IS/FS) and traverse entry
        (`UniversalMobileObservationForm`);
      - beacon/site photo capture with EXIF GPS (`field_photos`);
      - `survey_points` queue writes from the mobile sync service;
      - legacy-device recovery UI for unknown-author records.
      Only on `/field/collect` already: cadastral/topographic/engineering road
      workflows, station setup (IH/TH/backsight), Web Serial total-station
      import, stakeout, supersession, fix-verdict QC, deliverable link.
      Neither page offers NTRIP today (it lives on `/fieldbook`).
- [x] Approved by the operator ("one collector + import in project") and
      implemented — see the fold record above.
- [x] "Import points from file" is a standard action on the project observe
      stage (deep link into the existing `/import` flow), next to
      "Connect instrument & collect"; machine-collected points enter the same
      hash-receipted pipeline without leaving the project.
- [x] Orphaned `CSVUploadModal` removed; the observe stage carries exactly one
      collect action and one import action.
- [x] Focused tests, typechecks and lint pass. Remaining: on-device operator
      acceptance of the unified collector on the S22 (browser synthetic proof
      is not device proof), and the import entry on the overview stage keeps
      pointing at `/import` until the checkout of that page moves in-project.

## Promotion record — 2026-11-30

Deployed with the source-bound working-tree release path; no worktree or
duplicate application container was created.

- Source: `de3630abe2b3396a5a7e3f6105a3f5132d9ad5a07de49217bceec5b5e59d8c6a`
  (release identity `99b53bcab0828676d10306862b7d4578f629aae5`);
  commit `6a424447` plus the later `ed03e5c4` print fix already in the tree.
- Image: `sha256:d5ae8cb3960f99db726680625d4236f4bd3f3c809cbd71395fe24040fee13be3`
  (`metardu-metardu-app:latest` and `:candidate`).
- Rollback: `metardu-metardu-app:rollback-current` =
  `sha256:d1315434fae86303000be5364241a355d0d119f40d2220ab99f9058dde1ff05f`
  (the image that was live before promotion; the prior alias
  `rollback-a522d8324010a5f9` is retained).
- Pre-migration checkpoint: `db_20261130_145452.sql.gz` and
  `uploads_20261130_145452.tar.gz`, stored only in the existing backup volume.
  The prior application log stream was archived privately as
  `app-before-working-tree-de3630ab…-attempt-1.log`; no payload was printed.
- Recovery gate: the `20261130_020001` backup pair restored into the isolated
  rehearsal clone; all 16 checks passed, including archive integrity, restored
  fingerprints, unchanged live-database quiescence, and complete cleanup.
- Verification: one-shot migration exited 0 with a 133/133 ledger and no
  pending, mutated, ghost or missing entries; runtime role is non-owner,
  non-superuser, no-bypass-RLS and DDL-free; public health reports release
  `99b53bca…`; the retired `/till` route returns 404 for GET and POST;
  `docker:verify` passed after promotion with one application container.

Open after this promotion (not closed by it):

- Operator acceptance of the new A3 practice-plan PDF from a normal browser.
- Real device, authenticated browser and production-server acceptance of the
  supersession flow; browser/synthetic proof is not field proof.
- P2 NTRIP provenance, P3 client delivery, and a reviewed jurisdiction pack.
- This record is documentation written after deployment; the deployed artifact
  remains bound to the source hash above, not to the post-deployment tree.

## P11 — Mobile field experience: layout, map UX, checkout, icon quality (reported 2026-12-01, design pending approval)

Operator report on a Samsung S22 (360–412 px viewports):

- App pages in mobile mode bleed off-screen; the experience does not work as a
  field book. Content must fit the viewport with one-hand-reachable controls.
- The map page on mobile is not comfortable. Target: Google Maps-class mobile
  map UX — smooth one-finger pan/zoom that never traps a gesture, controls
  (locate, layers, search) within thumb reach, safe-area insets, no accidental
  double-zoom while scrolling past, and a comfortable baseline map style.
- Icon quality: use the best icon set consistently (lucide-react is already a
  dependency) so the product does not look cheap.
- Upgrade the checkout page look, benchmarked against leading checkout designs
  (Stripe Checkout / Shopify / Linear-style restrained, focused, trust-first
  layout: single column, clear price summary, wallet buttons, no clutter).
- No emojis anywhere in the UI. Scan result 2026-12-01: no emoji codepoints in
  `src/`; only typographic ✓/✗/✕ status glyphs (standard, not emoji). Add a
  guard so it stays that way.

Scoping evidence (2026-12-01):

- Mobile-relevant map surfaces: `/map` (public/dash map + `MapToolDock`),
  `/field/map`, `/project/[id]/map` (+ review), `/project/[id]/scheme/map`,
  `/survey/[id]/map`. The OpenLayers client lives in
  `src/components/map/` / `src/app/map/components/`.
- Checkout: `src/app/checkout/page.tsx` (+ `src/app/account/billing/page.tsx`
  for the account view). PayPal is the live provider.
- Emojis: `grep` over `src/` for emoji blocks returns 33 lines, all
  typographic marks (✓ ✗ ✕ × · —) used as status glyphs; no pictographic
  emoji found.

Planned (audit first, then one design approval before implementation):

- [x] Mobile layout audit complete (source-level, 2026-12-01). Biggest
      offenders, ranked:
      1. Map tool bar: 6-column grid holding 7 buttons forces horizontal
         scroll at 360 px (`map-workspace.css:251`, `MapToolDock.tsx:1062`).
      2. Zero `env(safe-area-inset-*)` in `map-workspace.css` while every map
         control is absolutely anchored to bottom/right edges.
      3. Double-tap-to-finish drawing guidance while OpenLayers
         DoubleClickZoom stays armed (`useMapInit.ts:444` never overrides
         interactions; `useMapInteractions.ts:317` Draw without conditions;
         `MapToolDock.tsx:998` instructs the double-tap) — a zoom trap
         mid-draw. Gesture lock (`MapInteractionToggle.tsx:18`) only disables
         DragPan.
      4. Sub-44 px map controls: 38 px pan-lock/GPS/print, 36 px stakeout,
         28 px export/close buttons, 4 px basemap opacity slider; the ≤767 px
         44 px override covers only the navigation dock.
      5. `EnhancedSplitLayout` hides the computation log entirely below 768 px
         and its nowrap status bar scrolls horizontally at 360 px.
      Also recorded: checkout plan rows do not wrap (`checkout/page.tsx:439`)
      and the seat stepper is 36 px; the map attribution and scale line
      overlap at 360 px; `--map-bottom-offset` is set but consumed by no rule.
- [ ] Mobile map design proposal: gesture handling (one-finger pan, pinch
      zoom, no scroll-trap), thumb-reach control placement, safe areas,
      fullscreen mode, and the OpenLayers interaction changes needed; get
      operator approval before implementation. Proposal presented 2026-12-01
      (see below) — awaiting approval.
- [ ] Checkout redesign: benchmark 2–3 leading checkouts, propose a
      trust-first single-column layout with the existing PayPal flow
      unchanged functionally; get operator approval before implementation.
      Proposal presented 2026-12-01 (see below) — awaiting approval.
- [ ] Icon pass: replace any ad-hoc/inline SVG glyph usage with consistent
      lucide icons at matched sizes; keep status glyphs (✓/✗) typographic.
- [ ] Emoji guard: lint rule or test asserting no emoji codepoints in
      user-facing strings; keep the typographic status glyphs allowed.
- [ ] Verify on a 360 px viewport and a real S22-class device; browser
      synthetic proof is not device proof — record what still needs the
      operator's device check.

Implemented (approved 2026-12-01, same day):

- [x] Map gestures: DoubleClickZoom stands down whenever a draw or measure
      interaction is live and is restored on removal, so the UI's
      "double-tap to close the area" instruction can never zoom instead
      (`useMapInteractions.ts`); the mobile gesture lock now covers panning,
      wheel zoom and double-click zoom (`MapInteractionToggle.tsx`).
- [x] Map safe areas: `env(safe-area-inset-bottom/right)` applied on mobile
      to the status strip, tool bar, tool panel, navigation dock and offline
      download; attribution repositioned full-width below the scale line so
      the two cannot overlap at 360 px.
- [x] Map tool bar: 7 columns fit a 360 px viewport with no horizontal
      scroll (7 x 44 px + padding = 316 px).
- [x] Touch targets: 44 px minimum on mobile for the pan/GPS/print cluster,
      stakeout HUD controls and the gesture/fullscreen locks; dock export
      buttons, measure Clear and the basemap opacity slider raised to
      touchable sizes.
- [x] Fullscreen field mode: `MapFullscreenToggle` (mobile) expands the
      workspace to the physical screen with safe-area-aware controls and
      honest `fullscreenchange` state; silent, usable fallback where the
      browser refuses fullscreen.
- [x] CRS confirmation replaced the native `window.confirm` with an in-app
      dialog (accessible, works in embedded field browsers).
- [x] Checkout redesign (identical payment logic and endpoints): centered
      header with a secure-payment line, numbered step indicator, order
      summary rail (sticky on desktop, card on mobile) showing plan, seats,
      billing and the server-supplied charge, payment methods as large
      radio cards with icons and per-method server charges, wrapping plan
      rows, 44 px seat stepper, and a mobile sticky footer carrying the
      monthly total and the step's primary action.
- [x] No-emoji guard: `uiGlyphGuard.test.ts` fails on any pictographic
      emoji codepoint in shipped `src/**/*.{ts,tsx}` while allowing the
      typographic status glyphs; currently green.
- [x] Verification: checkout + map suites 92/92, stage/collector suites pass,
      app and tests typechecks clean, lint clean.
- [x] Deployed in the 2026-12-01 promotion (release `31b5adc3…`); live.

Remaining for P11:

- [ ] Operator device acceptance on the S22 (360-412 px): map gestures under
      drawing, fullscreen, checkout on a real phone. Browser synthetic proof
      is not device proof.
- [ ] Later (not yet approved as scope): EnhancedSplitLayout computation log
      is unreachable below 768 px; stage pages' mobile audit.

Design proposals (approved 2026-12-01; record kept for reference):

- Mobile map (target: Google Maps-class comfort):
  1. Gestures: disable DoubleClickZoom while a draw interaction is active and
     restore it on finish/cancel (fixes the double-tap zoom trap the UI
     itself instructs); keep pinch zoom; gesture lock extended to wheel and
     double-click, not DragPan only.
  2. Safe areas: `env(safe-area-inset-bottom/right)` padding on every
     bottom/right-anchored map control; remove the dead
     `--map-bottom-offset` or wire it.
  3. Tool bar: 7 buttons fit 360 px without horizontal scroll (auto-fit
     columns or collapse "Hide" into overflow).
  4. Touch targets: extend the ≤767 px 44 px minimum to ALL map controls
     (pan-lock, GPS, print, stakeout, dock panel buttons); raise the
     basemap opacity slider track to a touchable height.
  5. Fullscreen: a map fullscreen action (requestFullscreen +
     fullscreenchange handling) for one-hand field use.
  6. Overlaps: attribution/scale-line placement that cannot overlap at 360 px;
     replace the `window.confirm` CRS dialog with an in-app dialog.
- Checkout (Stripe/Shopify-class, functionally identical):
  1. Single centered column (max ~440 px) with a compact trust header.
  2. Order summary card: plan, billing period, seats, price — wrapping rows,
     no squeeze; clear total.
  3. Payment method as large radio cards (M-Pesa, PayPal) with ≥44 px rows
     and their native logos/icons; wallet-style primary pay button; the
     M-Pesa STK-push and PayPal redirect flows keep their exact current
     logic and endpoints.
  4. Mobile: sticky footer with total + pay button; 44 px seat stepper.
  5. Reassurance row (secure payment, no auto-charge wording as applicable)
     — no emojis, lucide icons only.
- Icons: consistent lucide sizing/stroke pass on the audited surfaces; keep
  typographic status glyphs; add the no-emoji lint guard.

## Promotion record — 2026-11-30 (second promotion, P8 + P9)

Promoted with the source-bound working-tree path; no worktree, no duplicate
application container, no blanket Docker cleanup.

- Source: c21347e21f1653f6bd2d53f9922699266b643a86facc2a29007d7eaa9c0e2db4
  (commit 1e937344 — P8 deliverable record + P9 session role refresh;
  release identity ecd425282762a375d86897cbf2f1a3616865fa22).
- Image: sha256:cb5aaa90cf46aebfbb5b681ef163b59175d64e199a68ef82b0ad22f3a8912f1d
  (metardu-metardu-app:candidate, now the running application).
- Rollback: metardu-metardu-app:rollback-current =
  sha256:d5ae8cb3960f99db726680625d4236f4bd3f3c809cbd71395fe24040fee13be3
  (the image that was live before this promotion; prior rollback alias retained).
- Pre-migration checkpoint: db_20261130_201220.sql.gz and
  uploads_20261130_201220.tar.gz, produced by the existing backup service and
  stored only in the existing backup volume; archive digests recorded in the
  recovery authorization (pairId 278b8563…).
- Recovery gate: the named pair restored into the disposable rehearsal clone;
  13/13 mandatory checks passed (133-file registry, archive integrity, database
  and uploads restore, customer tables unchanged, migration-128 schema
  evidence, restricted runtime role, org/project RLS, complete cleanup). The
  live database was never written; the rehearsal container was found exited and
  restarted before the successful attempt (attempt 1 failed safely at
  target-binding with full cleanup).
- Migration: one-shot exited 0; 133/133 ledger, no pending entries. App-only
  promotion — no schema change.
- Verification: docker:verify passed after promotion (all required services
  healthy, exactly one application container, no dated verification images or
  extra builders); public /api/public/health reports release ecd42528…;
  /, /login, /demo return 200.
- Rollback path: re-tag ollback-current (d5ae8cb…) onto the application
  service with the same compose file; the rehearsal clone and its roles were
  removed after the proof.

## Promotion record — 2026-12-01 (P10 + P11)

Promoted with the source-bound working-tree path; no worktree, no duplicate
application container, no blanket Docker cleanup.

- Source: `971490af9b174aed12271a4d62ddb6864e6380c5edf4351cd64efe390d23b500`
  (commits `918ffd4b` unified collector + import entry, `531951a4` mobile map,
  checkout redesign, emoji guard; release identity
  `31b5adc3b096c0f9665be421128ac8cf6f1e3fa7`).
- Image: `sha256:e7a2e67a4deb57ac10f57c525edfce305d6542ce27844e95012a61a733f83cdd`
  (`metardu-metardu-app:candidate`, now the running application).
- Rollback: `metardu-metardu-app:rollback-current` =
  `sha256:cb5aaa90cf46aebfbb5b681ef163b59175d64e199a68ef82b0ad22f3a8912f1d`
  (the release that was live before this promotion, `ecd42528…`).
- Pre-promotion checkpoint: `db_20261201_001031.sql.gz` and
  `uploads_20261201_001031.tar.gz`, produced by the existing backup service in
  the existing backup volume; digests recorded in the recovery authorization
  (`pairId 0cde120a…`).
- Recovery gate: the named pair restored into the disposable rehearsal clone;
  13/13 mandatory checks passed (133-file registry, archive integrity, restore,
  customer tables unchanged, migration-128 schema evidence, restricted runtime
  role, org/project RLS, complete cleanup). The live database was never
  written.
- Migration: one-shot exited 0; 133/133 ledger, no pending entries. App-only
  promotion — no schema change.
- Verification: `docker:verify` passed (all required services healthy, exactly
  one application container); public `/api/public/health` reports release
  `31b5adc3…`; `/`, `/login`, `/checkout`, `/field/collect`, `/map` return 200.
- Open after this promotion: operator device acceptance of the mobile map,
  fullscreen, drawing gestures and checkout on the S22; P2 NTRIP provenance
  (scoped 2026-12-01); P3 client delivery; jurisdiction pack.

## Promotion record — 2026-12-01 (P2 + P3)

Promoted with the source-bound working-tree path; no worktree, no duplicate
application container, no blanket Docker cleanup.

- Source: `5d9dd49c0572dd2a14a5e3823676555fcf3988714852876f8c747f9fa66e75b0`
  (commit `69f5fb1a` — P2 correction provenance, P3 client delivery; release
  identity `27dd6fc92bd75cde4a6bd4fbe274e7aa128fb4e1`).
- Image: `sha256:aa331b9328bcf0fc039c7a61c1466d44b51ede40a0f39c48377ea8f18a83d453`
  (`metardu-metardu-app:candidate`, now the running application).
- Rollback: `metardu-metardu-app:rollback-current` =
  `sha256:e7a2e67a4deb57ac10f57c525edfce305d6542ce27844e95012a61a733f83cdd`
  (the release that was live before this promotion, `31b5adc3…`).
- Pre-promotion checkpoint: `db_20261201_183301.sql.gz` and
  `uploads_20261201_183301.tar.gz` in the existing backup volume; digests
  recorded in the recovery authorization (`pairId ac48f760…`).
- Recovery gate: the named pair restored into the disposable rehearsal clone;
  13/13 mandatory checks passed, complete cleanup; the live database was never
  written.
- Migration: one-shot exited 0; 133/133 ledger, no pending entries. App-only
  promotion — no schema change.
- Verification: `docker:verify` passed (all required services healthy, exactly
  one application container); public `/api/public/health` reports release
  `27dd6fc9…`; `/`, `/login`, `/field/collect`, `/checkout` return 200.
- Open after this promotion: field acceptance of the CORR tokens and verdict
  downgrade on a real rover/NTRIP session; a real client-package email
  delivery end to end; P2/P3 device acceptance on the S22.

## Workflow-evidence hardening — 2026-12-08 (implemented and verified, not promoted)

Branch `feature/workflow-evidence-2026-12-07`, from integrated main
`cf5bdfe7…`; plan
`docs/superpowers/plans/2026-12-07-workflow-evidence-implementation.md`.

### Verified

- [x] Registry and engine navigation follow registered step order; the
  non-contiguous 1,2,3,4,6 workflows no longer manufacture step 5.
  `npx jest src/lib/workflows`: 29/29.
- [x] Migration 129 adds append-only, RLS-guarded
  `project_workflow_review_outcomes` and the idempotent legacy-step repair.
  Disposable loopback proof: 134 migrations applied through the restricted
  runtime login, repair replay produced zero row changes, native assertions
  passed, database and role dropped.
- [x] Shared `resolveSurveyType` with no topographic default, one shared
  `SurveyTypeResolutionGate`, and statutory fail-closed handling for
  unresolved types.
- [x] Workflow POST is transactional: project lock, in-transaction authority
  recheck, passed outcomes, reasoned failed acknowledgements, and step update
  commit or roll back together. Route suite: 15/15.
- [x] Workspace Review uses the gated POST; backward navigation writes
  nothing and the direct client step write was removed.
- [x] Submission page admission is server-side and evidence-based, with the
  shared gate for unresolved types and a blocker plus workspace route when
  evidence does not reach submission.
- [x] Real HTTP proof on a disposable loopback database (14 checks): reasoned
  failed acknowledgement persisted with reviewer/reason while the source
  check stayed failed; reload persistence; passed outcome persisted;
  ack-on-pass rejected; cadastral failed computation acknowledged; viewer
  403; non-member 404 on GET and POST; cleanup verified.
- [x] Final checks: focused suites 8 suites, 82/82; app/tests/tools type
  checks pass; full lint clean (3,605 files, 0 errors, 0 warnings, 0 a11y);
  `npm run docker:verify` passes read-only with production unchanged.

### Implemented but unverified / blocked

- [ ] Promotion of this branch to `main` and production: separate decision
  requiring the normal fresh backup pair, recovery rehearsal, candidate
  build, migration compatibility review, preflight, and post-promotion
  verification. Nothing in this section authorizes that promotion.
- [ ] Field/production acceptance remains outside synthetic proof: real
  instruments, real network conditions, statutory authority review, and
  customer-data migration rehearsal on a clone.
- [ ] Owner action from the secret-scan remediation: mark the GitGuardian
  synthetic-UUID incident false-positive; the documented Postgres-password
  rotation debt in `.github/workflows/gitleaks.yml` remains an owner action.

## Fail-closed export readiness (SW-006) — 2026-12-09 (implemented and verified in source, not promoted)

Branch `feature/collect-merge-2026-12-08` (from `origin/main` `569589c6…`).

### Measured before changing anything

- [x] `checkExportReady` in `src/lib/workflows/workflowAutomation.ts` compared
      only the automation steps it was handed: an empty list, a running step
      or a skipped step all read as "ready", and only `failed`/`pending` were
      treated as blocking.
- [x] Caller audit: `checkExportReady` had **no server-side caller** (only
      `AutomationPanel.tsx` reads `getAutomationChains`/`getAutomationSummary`,
      which are SW-005 scope). The real exposure was that the reviewed/final
      export path had **no gate at all**.
- [x] Export callers that write a deliverable: project export
      (`dxf|geojson|csv|landxml`), IFC export, topo contour shapefile, deed
      plan, topo surface export, scheme exports, client package, full
      package. `client-package` and `full-package` already run
      `requireSubmissionAdmission`; the topo surface/DXF/PDF exports are
      explicitly computed drafts and already carry in-file draft markings
      (`COMPUTED DRAFT`, `TOPOGRAPHIC SURVEY — DRAFT`).

### Implemented

- [x] `src/lib/workflows/exportReadiness.ts` — pure decision layer. Blocks a
      final export on: unresolved survey type, undeclared CRS, quality
      evidence that is missing/unknown/running/skipped/warning/failed, a
      missing review outcome, a review outcome bound to an older evidence
      fingerprint, an acknowledged failure (a recorded decision, never a
      successful result), a statutory gate that has not passed, and a project
      that has not reached its registered submission step.
- [x] `src/lib/workflows/exportReadinessLoader.ts` — server-side assembly of
      the measured evidence: the canonical workflow evidence (latest quality
      result, fingerprint, review outcome), the statutory admission gate run
      with the owner's resolved identity, and the registered submission step.
      Every failed read becomes an explicit unknown, never an empty-ok.
- [x] `src/lib/export/draftWatermark.ts` — in-file draft notice per format
      (GeoJSON foreign member, LandXML XML comment, DXF `DRAFT_REFERENCE`
      text entity). A coordinate schedule has nowhere to carry an unambiguous
      notice, so no CSV draft is offered.
- [x] `src/app/api/project/[id]/export/route.ts` — fail-closed final export
      (409 `EXPORT_NOT_READY` with typed blockers), `?draft=1` working copy
      that is watermarked and **never** entered in the deliverable register.
- [x] `src/app/api/project/[id]/export/ifc/route.ts` — fail-closed final
      export (a STEP file cannot carry an in-file draft notice, so there is
      no draft path).
- [x] `src/app/api/topo/export/shapefile/route.ts` — fail-closed final
      export, **and** the missing ownership check is closed: the route now
      requires an owned project before it registers anything.
- [x] `checkExportReady` now delegates to the fail-closed layer; the
      permissive step-list comparison is gone.
- [x] `DeliverStagePanel` shows the blockers of a refused export and offers
      the watermarked draft working copy instead of a silent failure.

### Verified

- [x] `npx jest src/lib/workflows src/lib/export src/components/workspace/stages
      src/lib/surveyMapEngine src/app/project/[id]/submission
      tests/project-export-declaration.test.ts tests/export-readiness-gates.test.ts`:
      37 suites, 399/399.
- [x] New coverage: empty evidence list, stale fingerprint, running/skipped/
      unknown/warning/failed quality, duplicate and conflicting review
      revisions, draft-vs-final issuing, per-format watermarks, and the two
      additional gated routes (6/6 in `tests/export-readiness-gates.test.ts`).
- [x] `npm run typecheck` (app, tests, tools) clean; `npm run lint` clean
      (3,612 files, 0 errors, 0 warnings, 0 a11y).
- [x] Full-suite receipt: 882 suites passed and one suite failed —
      `tests/working-tree-release.test.mjs` cannot be transformed in a full
      parallel run (Babel `.plugins[0] must be a string, object, function`).
      The identical failure reproduces on the clean baseline with this slice
      stashed (878 passed / 1 failed, same suite) and the suite passes 66/66
      standalone, so it is a pre-existing full-run transform defect and is
      recorded, not hidden.

### Implemented but unverified / blocked

- [ ] Promotion of this slice to `main` and production: separate decision
      requiring the normal fresh backup pair, recovery rehearsal, candidate
      build, migration compatibility review, preflight, and post-promotion
      verification. This slice adds no migration.
- [ ] The gate's real-world effect is unproven against live customer data:
      the evidence assembly is covered by unit tests, not by a production
      HTTP proof on a disposable clone.
- [ ] Still open for the surveyor: a project whose quality check failed but
      was acknowledged can now reach the Deliver stage and take a watermarked
      draft, but cannot issue a final document until the check passes. This
      is the fail-closed contract, not an oversight; the product may later
      need a recorded, explicit "issue with exception" workflow, which would
      be a new decision with its own audit trail.

## Declared project CRS threading (MAP-01) — 2026-12-09 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of the SW-006 commit. Full
narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Declared project CRS
threading — MAP-01").

### Measured before changing anything

- [x] `traverseLayer.ts`: every leg transformed from hard-coded `SRID_21037`
      (4 sites); options argument optional.
- [x] `subdivisionLayer.ts`: lot/road/split geometry transformed from the same
      remembered Kenyan grid via private helpers with the SRID baked in.
- [x] `useSubdivision.ts`: map picks converted with
      `toProjectCrs(x, y, SRID_21037)` (2 sites); layer factories called with
      no frame.
- [x] `nativeProjectionView.ts`: private Kenya-only registry, invented
      extents, silent Nairobi `[500000, 9840000]` fallback centre.
- [x] `surveyData.ts` + `apiSchemas.ts`: `srid` defaulted to literal `21037`,
      coordinates range-checked against a Kenya bounding box (also in
      `CreateTraverseObservationSchema`).
- [x] `PushToTraverse.tsx`: target-CRS state initialised to `SRID_21037`.
- [x] Caller audit: none of the changed APIs has a production caller today
      (tests only), so a required frame breaks no live surface.

### Implemented

- [x] Required `epsg` with no default: `createTraverseLayer(legs, { epsg, … })`
      (options now mandatory), the three subdivision layer factories,
      `useSubdivision({ epsg, … })` (threaded to both pick conversions, all
      three factories, and callback deps), and a required `SubdivisionPanel`
      `epsg` prop.
- [x] `nativeProjectionView.ts` rewritten on the CRS authority
      (`describeCrs`/`getRegisteredCrsDefinition`): no private registry, no
      invented extents, explicit finite centre required, `switchMapView`
      fails without a source centre. EPSG:21035 now reports unregistered
      until explicitly registered with verified parameters.
- [x] New `src/lib/validation/projectedCoordinate.ts` shared by
      `surveyData`, `apiSchemas` (`CoordinateSchema`, `ComputeTraverseSchema`,
      `CreateTraverseObservationSchema`): SRID required, projected-CRS gate
      (rejects unregistered/3857/4326), declared-CRS range validation.
      Kenya bounding boxes deleted.
- [x] `PushToTraverse.tsx` defaults to explicit per-beacon zone detection;
      a fixed zone applies only when selected.
- [x] Tests rewritten/added: non-Kenya CRS threading asserted in traverse
      tests, authority contract in nativeProjectionView tests, declared-CRS
      accept/reject cases in surveyData + api-integration, MAP-01
      source-contract guards in `projectionCrsDefaults.test.ts`.
- [x] Incidental repair of pre-existing `typecheck:tests` failures in the
      SW-006 route tests (reproduced on the clean baseline): established
      `as never` context cast + typed mock args; suites pass unchanged.

### Verified

- [x] Focused MAP-01 sweep: 5 suites, 107/107.
- [x] `src/lib/validation src/lib/map src/lib/spatial` + api-integration +
      declared-utm-api: 34 suites, 650/650.
- [x] `projectionCrsDefaults` + `src/lib/field`: 23 suites, 186/186.
- [x] Repaired SW-006 suites: 21/21.
- [x] `npm run typecheck` (app + tests + tools) clean; `npm run lint` clean
      (3,613 files, 0 errors, 0 warnings, 0 a11y).

### Implemented but unverified / blocked

- [ ] No production caller renders the changed components today, so browser
      proof is not claimed; threading is proven by unit tests and
      source-contract guards.
- [ ] `annotations.ts` input name `stations21037` is a naming debt (the
      `epsg` beside it is required); rename belongs with MAP-02/03.
- [ ] Promotion requires the normal fresh backup pair, recovery rehearsal,
      candidate build, migration compatibility review, preflight and
      post-promotion `docker:verify`. No migration in this slice.

## Truthful offline queue outcomes (SW-008) — 2026-12-09 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of MAP-01. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Truthful offline queue outcomes —
SW-008"). Narrowed scope; full offline convergence is recorded open there.

### Measured before changing anything

- [x] `syncPendingOperations` counted retained-for-review legacy fieldbooks,
      retryable write rejections and untouched-on-exception operations as
      `failed`; the fieldbook page also folded book-edit `deferred` into
      `failed`, showing the error banner for safely retained work.
- [x] `SyncOperation` had no `requestId`/`baseRevision` — no stable
      idempotency identity across power-loss replay.
- [x] `getOfflineFieldbooks` owner filter was optional — omitting it
      returned every account's device-local books for the project.

### Implemented

- [x] `SyncResults.deferred` bucket: retained-for-review, already-verified
      deliveries, retryable rejections (while budget remains) and
      exceptions are deferred; `failed` means retry budget exhausted only.
- [x] `requestId`/`baseRevision` on `SyncOperation`; `queueOperation`
      stamps a request id when absent (caller ids preserved) and records
      `baseRevision: null` when unknown. Optional on read for legacy rows.
- [x] `getOfflineFieldbooks` requires `ownerId` and always scopes by it;
      ownerless books are returned to no account.
- [x] Fieldbook page aggregates deferred separately and renders a
      non-error "Sync pending" status; error banner stays failed-only.

### Verified

- [x] `npx jest src/lib/offline src/app/fieldbook/captureFlow.test.tsx`:
      15 suites, 152/152 (updated retention expectations; new deferral vs
      exhaustion, request-id stamping, and owner-scoping tests).
- [x] `typecheck:app` + `typecheck:tests` clean; `npm run lint` clean
      (3,615 files, 0 errors, 0 warnings, 0 a11y).

### Implemented but unverified / blocked

- [ ] Full offline convergence open: `sync-manager.ts`,
      `src/lib/api/offline-queue.ts` and deprecated wrappers keep separate
      shapes/policies; consolidation is a separate measured slice.
- [ ] Real-device power-loss replay, shared-device account switch and
      airplane-mode save/sync remain field acceptances.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## Survey-type resolution completeness (SW-001) — 2026-12-09 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of SW-008. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Survey-type resolution
completeness — SW-001").

### Measured before changing anything

- [x] Already in place: fail-closed `resolveSurveyType`, workspace page
      membership/role gate, real metadata + reference-system loading,
      resolution gate UI. No topographic-by-default remains there.
- [x] Gap: resolver did not map the long-form legacy/API values the
      validation schemas accept (`cadastral_subdivision`, `engineering_road`,
      `drone_uav`, …), so established projects hit the gate needlessly.
- [x] Gap: `validateSubmission` defaulted unknown subtypes to the cadastral
      precision standard (`|| 'cadastral'`, two sites).

### Implemented

- [x] Explicit long-form mappings in `resolveSurveyType` (15 values with
      unambiguous canonical homes). `mining`/`hydrographic` stay unresolved
      by design — no canonical workflow type exists; the gate asks the owner.
- [x] `validateSubmission` blocks unknown subtypes
      (`UNKNOWN_SURVEY_SUBTYPE`, no invented precision verdict);
      `getSubmissionChecklist` omits PRECISION when no standard exists.
- [x] Tests: mapping table + unresolved cases; new `validateSubmission`
      suite (pass / unknown block / recognised precision failure /
      checklist).

### Verified

- [x] `surveyTypeResolution` + `src/lib/submission`: 4 suites, 32/32.
- [x] `src/lib/workflows src/app/project` + SW-006 route suites:
      23 suites, 143/143.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean (see commit).

### Implemented but unverified / blocked

- [ ] `mining`/`hydrographic` projects still need owner resolution;
      extending the canonical union is a separate product decision.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## No fabricated workflow evidence (SW-002) — 2026-12-09 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of SW-001. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("No fabricated workflow evidence —
SW-002").

### Measured before changing anything

- [x] The directive's named `= 3` counts / forced tolerance pass are already
      gone; server evidence loader uses real queries.
- [x] Client catch fallback fabricated a zeroed `ProjectWorkflowData`;
      non-OK loads were silent; loading state value was discarded.
- [x] Server swallowed failed count reads into confident `{cnt: 0}`.

### Implemented

- [x] `countsUnavailable` labels on `ProjectWorkflowData` for failed count
      reads (absent on clean reads); counts stay fail-closed at 0.
- [x] Client: fabricated fallback deleted; explicit loading, error-with-
      retry, and unavailable-count notices; prior evidence retained on
      refetch failure.
- [x] Loader tests for unavailable reporting and clean-read omission.

### Verified

- [x] `npx jest src/lib/workflows src/app/project`: 21 suites, 124/124.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean
      (3,616 files, 0/0).

### Implemented but unverified / blocked

- [ ] No DOM-level test renders `ProjectWorkspaceClient` (suites mock it);
      notices proven by typecheck/inspection, not rendered assertions.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## Ordered step navigation and supported-mode reconciliation (SW-003) — 2026-12-09 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of SW-002. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Ordered step navigation and
supported-mode reconciliation — SW-003").

### Measured before changing anything

- [x] Registry/engine already navigate by registered order with tests for
      4→6, sentinel 5→6, terminal 6, and full walks. Submission index 6 is
      kept for historical-row compatibility; navigation-by-order is the
      strategy, no renumbering, no project deletion.
- [x] One `currentStep + 1` arithmetic site remained (engine fallback).
- [x] README advertised 9 types (incl. Mining/Hydrographic/Mixed with no
      registered workflow); canonical count is 7. One pre-submit message
      also claimed 9.

### Implemented

- [x] Fallback navigation order-based; last step arithmetic removed.
- [x] README reconciled to 7 supported types and registered per-type step
      sequences (incl. the 4→6 Submission jump); pre-submit message fixed.
- [x] Fallback navigation test for unregistered types.

### Verified

- [x] `src/lib/workflows src/app/project src/lib/submission`:
      24 suites, 150/150.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean
      (3,616 files, 0/0).

### Implemented but unverified / blocked

- [ ] Per-type engine completion criteria remain one canonical ladder
      (recorded debt, separate redesign); navigation already per-type.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## Project-scoped workflow review pages (SW-004) — 2026-12-10 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of SW-003. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Project-scoped workflow review
pages — SW-004").

### Measured before changing anything

- [x] Topographic page already follows the required pattern (auth, project
      picker, account+project+reference-scoped notes labelled as notes).
- [x] Engineering page still used generic `metardu_road_pipeline`, manual
      done-ticks with no account/project, and presented ticks as pipeline
      completion %.

### Implemented

- [x] Engineering page rebuilt on the topographic pattern: sign-in gate,
      `ProjectPicker`, saved-reference loading with retry, workspace link.
- [x] Notes scoped by `userId + projectId + referenceHash`, Zod-validated on
      read; copy states notes never establish computed results/approval.
- [x] Legacy generic key intentionally not migrated (unscoped ticks have no
      trustworthy provenance); tools labelled standalone, links unchanged.
- [x] New page tests: project-required, scoped-key recording, restoration,
      unauthenticated state.

### Verified

- [x] `src/app/engineering-workflow src/app/topographic-workflow`:
      2 suites, 14/14.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean
      (3,617 files, 0/0).

### Implemented but unverified / blocked

- [ ] Road tools remain standalone (no automatic project context); page now
      scopes notes and labels the boundary instead of implying integration.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## Honest automation configuration and runner core (SW-005) — 2026-12-10 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of SW-004. Full narrative in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Honest automation configuration and
runner core — SW-005").

### Measured before changing anything

- [x] No executor exists: `runWorkflowAutomation` only in a docstring; no
      save caller; no `automation_results` table in migrations.
- [x] Panel/summary claimed automatic execution; readiness bar width was
      invented from blocking-step count.
- [x] Registry getters returned live shared step objects (caller mutation
      would corrupt configuration for everyone).

### Implemented

- [x] Truthful module contract (configuration only; export gating is the
      SW-006 evidence layer, not these statuses).
- [x] `runAutomationChain` runner core: sequential, cloned steps, blocking
      failure stops + skips rest, non-blocking continues, throws recorded,
      `lastRun` stamped; idempotency contract documented for persistence.
- [x] Getters return copies; summary/panel copy corrected; fabricated
      readiness bar replaced with evidence-gate explanation.
- [x] Tests: summary honesty, copy isolation, runner semantics (order,
      blocking stop, non-blocking continue, throw, empty chain).

### Verified

- [x] `npx jest src/lib/workflows`: 8 suites, 73/73.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean
      (3,618 files, 0/0).

### Implemented but unverified / blocked

- [ ] Trigger/persistence wiring NOT done: save-endpoint triggers + job
      registry handlers + idempotent project-scoped run store (migration)
      remain; until then no automatic-execution claims anywhere.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, migration review, preflight and `docker:verify`. No migration.

## Promotion receipt — SW-001–SW-006 + SW-008 slice + MAP-01 (2026-12-10, LIVE)

- [x] Pushed branch (8 slice commits, full pre-push gates green), built
      candidate `29bcf947…` (source `b6cf80e6…`, release `149c2fd4…`),
      fresh backup pair `20261209_222610`, recovery rehearsal passed after
      generalizing the release toolchain's pinned 129-pending derivation
      (`132b9233`; suites 66/66 + 143/143), preflight passed, promoted.
- [x] App-only promotion (no migration diff vs live; ledger 134/134).
      Previous live image retained as `:rollback-current` (`4829d36b…`).
      Post-promotion `docker:verify` passed; `origin/main` fast-forwarded
      to `132b9233`. Full narrative: progress doc promotion receipt.

## Exact split/merge/reshape geometry (MAP-02/03) — 2026-12-10 (implemented and verified in source, not promoted)

On `feature/collect-merge-2026-12-08`, on top of promoted `132b9233`.
Full narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Exact
split/merge/reshape geometry — MAP-02/03").

### Measured before changing anything

- [x] Split core already a genuine planar partitioner (no sliver strip);
      gaps were untyped null refusals and missing known-answer coverage.
- [x] Merge silently dropped union holes (filled geometry invented).
- [x] Reshape snapped to nearest vertices and inserted exterior tails.

### Implemented

- [x] Typed `ParcelSplitError` codes for every refusal class; wrapper logs
      the code and keeps the null UI contract; never partial output.
- [x] Merge refuses hole-forming unions explicitly instead of filling.
- [x] Reshape splices at exact junctions (located on ring edges and line
      legs), interior vertices only, exterior tails excluded.
- [x] MAP-QA-01/02 tests: exact halves + shared-junction identity, exact
      reshape junctions/areas (independent shoelace), typed refusals,
      merge hole refusal.

### Verified

- [x] Editing/split suites: 57/57. `src/lib/map src/lib/surveyMapEngine
      src/app/map`: 53 suites, 620/620.
- [x] `typecheck:app` + `typecheck:tests` clean; full lint clean
      (3,618 files, 0/0).

### Implemented but unverified / blocked

- [ ] Holed/multipart results stay outside these single-ring APIs
      (explicitly refused upstream); needs API/caller redesign.
- [ ] Promotion requires the normal backup pair, rehearsal, candidate
      build, preflight and `docker:verify`. No migration.

## GeoJSON sidecar CRS correctness (SW-007) + 19-principle motion system — 2026-12-10 (implemented and verified in source, not promoted)

Commits `4d821dfe` (SW-007) and `3efb82a7` (motion). Full narratives in
`docs/SURVEYORS_WORKSPACE_PROGRESS.md` (SW-007 and motion-system sections).

- [x] SW-007: shapefile-package GeoJSON sidecars now emit WGS84 lon/lat via
      the CRS authority (projected values retained in properties, `.prj`
      unchanged, unregistered grids refuse); subdivision docs no longer
      name EPSG:21037. Known-control test included.
- [x] Motion: principles registry (19, Doherty budgets enforced by tests),
      RollingNumber/Stagger/Pressable/OriginScale/MorphBadge/SkeletonRows/
      view-transition helpers, CSS motion tokens (spring overshoot,
      anticipation, pop, rubber, change-flash, scroll-snap), applied to
      buttons (press physics + 44px mobile), workflow percentages,
      workspace skeletons, mobile stepper snap rail.
- [x] Verified: combined 12-suite sweep 97/97; typecheck app+tests clean;
      full lint clean (3,623 files, 0/0).
- [ ] Still open: view-transition helper not yet wired per-route; datum
      validation against independent national controls remains GLOB-03
      fieldwork; promotion batch pending (SW-007 + motion + MAP-02/03 +
      mobile P0).

## Promotion receipt — MAP-02/03 + SW-007 + motion + mobile P0 (2026-12-10, LIVE)

- [x] Promoted `aba7ea44`…`e1bb2dd7` as candidate `39268d1e…`
      (source `dee160cb…`, release `c1b2175f…`): rehearsal passed on the
      fresh pair `20261209_222610`, preflight passed, app-only promotion
      (ledger 134/134), previous live retained as `:rollback-current`
      (`29bcf947…`, verified), post-promotion `docker:verify` passed,
      `origin/main` fast-forwarded to `e1bb2dd7`. Full narrative in the
      progress doc promotion receipt.

## Rotate honesty + hole-preserving merge (MAP-03 remainder) — 2026-12-10 (implemented and verified in source, not promoted)

Full narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Rotate failure
honesty + hole-preserving merge — MAP-03 remainder").

- [x] `rotatePolygon` fails loud: null on invalid input/failure (never
      echoes input); digitizing caller handles null with a user message.
- [x] `mergePolygonRings` preserves holes (all rings returned); digitizing
      merge carries outer+interior rings end-to-end. `mergePolygons`
      single-ring contract unchanged (refuses hole-forming unions).
- [x] Known answers: explicit-origin 90° rotation, frame hole areas
      (10000 outer / 400 hole), disjoint refusal, invalid-input nulls.
- [x] Verified: editing suites 116/116 (rerun 48/48); typecheck app+tests
      clean; full lint clean (3,623 files, 0/0).
- [x] Promoted live as candidate `78e7a95f…` (app-only, ledger 134/134,
      rehearsal + preflight + post-verify passed; see progress receipt).
- [ ] Still open: hole-aware split/reshape/offset, MAP-04 browser QA.

## Hole-aware split (MAP-02 completion) — 2026-12-10 (implemented and verified in source, not promoted)

Full narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Hole-aware split
— MAP-02 completion").

- [x] `splitParcelWithHoles`: strict hole validation, typed
      `hole-crosses-cut` refusal, holes assigned to containing child, net
      areas conserved; wrapper + digitizing caller carry all rings.
- [x] Verified: 21 suites / 132 tests (editing + split integrity + app/map);
      typecheck app+tests clean; full lint clean (3,623 files, 0/0).
- [ ] Still open: hole-aware reshape/offset, multipart features, MAP-04
      browser/device QA, promotion batch.

## Hole-aware offset and reshape (MAP-03 completion) — 2026-12-10 (implemented and verified in source, not promoted)

Full narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Hole-aware
offset and reshape — MAP-03 completion").

- [x] `createOffsetRings` (outer expands, holes shrink, containment
      validated, collapse refuses) and `reshapeHoledPolygon` (holes
      preserved inside kept region, segment crossings refuse); digitizing
      caller carries all rings for offset/reshape.
- [x] Known answers: frame offset areas/bounds, collapse refusal, holed
      reshape net area, crossing refusal. Suites 120/120 + 132/132 combined;
      typecheck clean; full lint clean (3,623 files, 0/0).
- [ ] Still open: multipart features, MAP-04 browser QA, promotion batch.

## Play Store Android track (2026-12-10, signed AAB ready for owner upload)

Full narrative in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Play Store
Android track").

- [x] Hybrid Capacitor config (`server.url` = production; native BLE/USB/
      geolocation plugins in bundle), `@capacitor/android` added, 17
      routes given `force-dynamic` for export collection safety.
- [x] Upload keystore generated machine-local (`android/upload-keystore.jks`
      + gitignored `keystore.properties`, alias `metardu-upload`); Gradle
      signing wired to those properties (unsigned fallback preserved).
- [x] Signed AAB + APK built (JDK 21 portable + SDK 37); APK signature
      verified (cert SHA-256 `52ac5217…`); release APK installed and
      launched on the Galaxy S22 over wireless adb.
- [ ] **Owner:** back up `upload-keystore.jks` + `keystore.properties`
      somewhere safe; bump `versionCode` per upload; upload
      `app-release.aab` via Play Console (internal testing first), with
      listing copy foregrounding the native instrument features.
      (AAB rebuilt 2026-12-10 with the launcher logo — see audit below;
      if the earlier AAB was already uploaded anywhere, bump to 2.)

## Overall audit — auth, logo, paid services (2026-12-10)

Full evidence in `docs/SURVEYORS_WORKSPACE_PROGRESS.md` ("Overall
audit").

- [x] **Sign-in diagnosis:** owner account is Google OAuth-only
      (`OAUTH_NO_PASSWORD` sentinel) — email/password can never work
      until a password is set; admin role itself is correct in DB +
      env and re-resolved per session. Google sign-in cannot complete
      inside the app WebView, which is why the app showed no admin.
- [x] **Owner remedy (works today, no deploy):** Forgot password →
      reset link (Resend) sets a real password; then email/password
      works in the app and Chrome.
- [x] Code (`f1c9d87e`, **promoted 2026-12-10** in candidate
      `91df2408…`, source `766a385c…`): signed-in OAuth-only accounts
      can set a first password via update-password; login page explains
      the Google-account path (+ native-app note). Focused tests 8/8.
- [x] **Launcher logo fixed:** tracked generator
      `scripts/generate-android-icons.mjs` (`npm run mobile:icons`);
      verified in APK resource table + extracted PNGs; signed AAB
      rebuilt with logo in all densities (4,453,635 B).
- [x] **Premium billing — entitlement honesty (2026-12-10):** catalog
      features now derive from `TIERS`/`FEATURE_LABELS`; `white_label`
      enforced server-side (Firm+); dead drifting pricing copies in
      `enterprise/index` and `surveyReport/subscription` removed.
      Firm/Enterprise marketed-but-unbuilt items (API access, bulk
      export, advanced analytics) were trimmed from pricing copy.
- [x] **Premium billing — core gate audit (2026-12-10):**
      `checkPointsLimit` (Free 50/project) wired into survey-points
      POST + project points POST; `checkMemberLimit` wired into
      member invites with corrected seat counting; survey-plan DXF
      gated (`dxf_export` + trial reserve). Stateless quick-tool DXF
      generators stay free by design.
- [ ] **Premium billing — remaining export gates:** classify and gate
      the remaining DB-backed export routes (survey-report PDF,
      profile/setout/NLIMS/shapefile variants) the same way; routed
      helpers (`surfaceExport`, `exportCommands`, SW-006 readiness)
      already gate their paths.
- [ ] **Premium billing — self-serve page:** `/account/billing`
      exists (plan, history, provider-guarded mutations); remaining
      polish is upgrade/cancel coherence, receipt downloads, and
      trial-end + dunning mail verification.
- [x] **Billing hygiene (2026-12-10, documented):** 12 legacy
      `payment_history` rows are owner test attempts (Nov 25–30),
      0 pending_review; left as history, owner may clear via admin UI.
      PayPal + M-Pesa remain the two rails (Stripe intentionally absent).
- [x] **Google sign-in outage (2026-12-10):** root cause was container
      IPv6 egress (Happy Eyeballs abort on ENETUNREACH), not the
      account. Fixed via IPv4-first outbound defaults in
      `instrumentation.ts`; promotion follows this batch. Apply the
      same defaults to the worker entrypoint when next rebuilt.
- [x] **Login page proportional sizing (2026-12-10):** fluid card
      width, clamp heading, breakpoint + short-screen spacing,
      16px inputs.
- [ ] **Android shell polish:** offline behaviour for hybrid mode
      (with SW-008), push notifications, App Links, allowBackup/Data
      safety review, Play listing graphics (owner).
- [ ] **Owner, 1 minute:** look at the app drawer icon on the S22 and
      confirm the METARDU logo shows (install was `adb install -r` of
      the icon build; package resource table verified).

## Master rehabilitation directive (received 2026-12-12)

Baseline and evidence live in `docs/METARDU_HEALING_TRACKER.md`. The directive
is the overarching program; do not claim it complete from any single slice.

- [x] **Admin audit trail UI (2026-12-12, source-verified, not promoted):**
      `/audit-logs` rebuilt from a raw-JSON 5-column table into a readable
      trail: human action labels with tone badges, resource names, UTC
      timestamps with age, admin-wide visibility (RLS still scopes
      ordinary users to their own rows), action/resource/date filters,
      pagination, detail flattening and empty/error states. Pure helpers in
      `src/lib/audit/presentation.ts`; 34 focused tests pass, typecheck and
      lint clean.
- [ ] **Deployment parity:** production runs release `9b517a7b` (source
      `29802dc6` = `3bd6a6c2`). HEAD `c00d4206` has docs, the billing
      upgrade-target fix and the audit trail UI not yet promoted.
- [ ] **Offline convergence (SW-008):** durable offline queue, restart
      recovery, idempotent sync, honest pending states. Audit 2026-12-12:
      modern queue already truthful and retaining; legacy `SyncManager`
      deleted exhausted entries without an ack — fixed to retain them as
      `blocked` with manual retry (130/130 offline tests). Open: server-side
      idempotency dedupe, native offline shell fallback.
- [ ] **Device validation:** field station setup + point recording, map
      editing, Play screenshots (needs the S22 unlocked).
- [ ] **Instrument compatibility matrix:** hardware remains unvalidated.
- [ ] **Jurisdiction packs:** Kenya exists; others are unreviewed.

### Remaining program order

Resume the master directive after the promotion decision: MAP-01–04 and the
remaining SW-001–008 audit order. Do not claim the wider surveyor workspace
program complete from this slice.
