# Current State Audit

Audit date: 2026-12-20

## Repository and runtime baseline

- Working directory: `C:\Users\user\Desktop\METARDU`
- Branch: `feature/collect-merge-2026-12-08`
- HEAD: `07f90ac368c18b5bb329b7a6ce9b4695292f613f`
  (`fix(ui): keep filter labels inside their pills and hide absent Google hint`)
- Live production site check this session: `https://metardu.space/` returned `HTTP 200`.
- Production runtime verification command `npm run docker:verify` was attempted and failed at
  the Docker access step with `Docker ps failed. Check Docker access`. This means Docker access
  was not available from this shell; it does not establish that production containers are
  stopped or unhealthy. No containers were started, stopped, rebuilt or pruned.
- The checkout contains substantial pre-existing uncommitted work (about 58 modified tracked
  files plus many untracked files and tests) unrelated to or predating this task. It was left
  intact. This task did not commit, stage or discard unrelated changes.

## Source surface (context only, not a completion metric)

- 243 `page.tsx` files under `src/app`
- 101 tool directories under `src/app/tools`
- 345 route handlers (`route.ts`) under `src/app`
- Existing OpenLayers mapping, project/dashboard, field capture, engineering, cadastral,
  export and document components remain in place.

## Work completed in this task

### Existing reconciliation contract extensions

- `src/lib/cadastral/reconciliation/types.ts`: added `sliverGapMaxWidthM` tolerance (default
  `0.05`) and retained existing rule codes.
- `geometryDuplicates.ts`: exported shared validation helpers for other detectors.
- `boundaryDistance.ts`: segment intersection, ring boundary distance and proximity helpers.
- `topologyDetectors.ts`: degenerate rings, missing parcel numbers, interior overlaps and
  sliver gaps, computed in planar working-CRS metres.
- `accessConnectivity.ts`: deterministic parcel contact graph, connected components, direct
  access contact and stranded parcels.
- `issueReview.ts`: append-only reviewer decisions (`review`, `waive`, `reopen`) with
  immutable input handling, stable rejection reasons and blocking-waiver guard.
- `scan.ts`: wired the new detectors into `runCadastralReconciliation`, excluding duplicate
  pairs from overlap/sliver-gap reporting.
- Benchmark test legitimate-group assertion refined so seeded defects are not counted as
  false positives while any other report on legitimate geometry still fails.

### First milestone: cadastral subdivision job slice

- `src/lib/cadastral/subdivisionWorkflow.ts`:
  - requires a declared projected CRS in metres and validates boundary coordinate ranges;
  - imports ordered boundary CSV (`name,easting,northing` or `easting,northing`);
  - imports projected GeoJSON parcels with source properties retained and errors reported;
  - constructs equal-area plots and an optional road reserve using the existing `parcelReview`
    engine (synthetic 60 m x 40 m boundary gives 4 x 450 m2 lots plus 600 m2 reserve = 2400 m2);
  - assigns caller-supplied parcel numbers, owner text and block ids, rejecting normalized
    duplicate identifiers;
  - runs reconciliation on imported comparison records and constructed lots;
  - applies reviewer decisions with blocking guard;
  - resolves and validates annotations against project, boundary, plot or vertex targets;
  - applies a declared output template (`cadastral-review-draft` or
    `subdivision-scheme-draft`);
  - builds boundary and lot register schedules and a structured QA/QC report with limitations;
  - exports A3 draft PDF, boundary schedule CSV, lot register CSV, DXF, LandXML, QA/QC JSON and
    a deliverables manifest with byte lengths.
- `src/components/cadastral/SubdivisionReviewDemo.tsx`: browser-local interactive demonstration
  wired into `src/app/cadastral-workflow/page.tsx` without removing the existing 6-step
  checklist. It shows QA checks, lots and areas, geometric access contact, reconciliation
  issues, append-only advisory waivers/reopen, annotations, template selection, injected
  comparison defects and draft download buttons. Clearly labelled synthetic demonstration.
- Tests added/updated:
  - `src/lib/cadastral/__tests__/subdivisionWorkflow.test.ts`
  - `src/components/cadastral/SubdivisionReviewDemo.test.tsx`
  - topology, access connectivity and issue-review tests.

## Verification evidence this session

- `npx jest src/components/cadastral/SubdivisionReviewDemo.test.tsx src/lib/cadastral`:
  12 suites passed, 135 tests passed.
- `npx tsc --noEmit`: passed.
- `npm run typecheck:tests`: passed.
- `npm run typecheck:tools`: passed.
- `npx eslint` on the new/changed cadastral, workflow and demo files: passed with no errors.
- Repository-wide `npm run lint`: completed with 3,764 files linted, 0 ESLint errors, 0 warnings
  and all ratchet baselines held.
- UI-fit adjustments applied after review: boundary schedule preview table (with column headers
  and sticky header), anchor link and explanatory sentence on the checklist header, `aria-busy`
  on the export button group, road/frontage applicability hint, and a persistent underline for
  landing photo-credit links (Lighthouse `link-in-text-block` fix, pending deploy re-measure).

## Performance audit outcome (2026-12-20)

A Lighthouse/Core Web Vitals subagent audited the live production site (production does not
include this uncommitted milestone). Summary of mobile lab results: Performance `/` 71,
`/tools/area` 67, `/tools/topology-check` 44, `/map` 42, anonymous `/cadastral-workflow`
redirect target (login) 57; Accessibility 96 on `/` and 100 on other measured pages; Best
Practices 77 on every URL (Cloudflare-injected script); SEO 100 except `/map` 66. TBT was
1.1-3.2 s on measured mobile pages, LCP up to 8.2 s on `/map`, and topology-check showed a
single-run CLS of 0.302. No CrUX field data was available. These are documented in
`KNOWN_ISSUES.md` (KI-23 to KI-31) and must not be read as speed or production-readiness
approval. No repository performance refactor was performed as part of this milestone.

## Explicitly not yet verified

- No deployment of these changes to `https://metardu.space`.
- No browser walkthrough of `/cadastral-workflow` in this task yet. A host source preview
  (`npx next dev -p 3100`) compiled and became ready, and `/cadastral-workflow` responded with
  `307` redirect to `/login?next=%2Fcadastral-workflow`; no approved synthetic credentials were
  used and the preview server was stopped. The middleware reminder runner logged
  `REMINDER_DATABASE_UNAVAILABLE` in that preview, consistent with no production database.
- A partial every-page website audit ran on the host dev server (244 route
  patterns; 90 returned 200, 66 redirected to login, 3 returned 404,
  4 returned 500, and 81 timed out). Findings are recorded in
  `KNOWN_ISSUES.md` ("Every-page website audit"); full reachability, link
  crawl completeness, claim verification and layout checks are still open.
- The surveyor-style review subagent also terminated with `Free usage limit reached`; no
  independent surveyor findings exist yet.
- The Lighthouse/Core Web Vitals subagent completed for live production (production does not
  include this uncommitted milestone). Findings are recorded in `KNOWN_ISSUES.md` (KI-23 to
  KI-31); no CrUX field data was available and no authenticated route was measured.
- A Lighthouse re-run on live production (2026-12-21, Lighthouse 13.9.1, desktop and mobile
  lab runs on `/`, `/tools/area`, `/tools/topology-check`, `/map`, `/login`) is recorded in
  `KNOWN_ISSUES.md` ("Live production performance re-run"). Scores are unchanged; the KI-28
  and KI-31 source fixes are still not visible in production.
- No second-application round-trip check of the exported PDF/DXF/LandXML yet.
- No field-accuracy, regulatory or registry acceptance evidence.

## Integrity notes

The fixtures and calculations are synthetic grid measurements. The 0.0001 area tolerance is a
numeric consistency check, not a survey accuracy standard. Parcel numbers and owner text are
caller-supplied review data, not legal title. Access connectivity is geometric contact only.


## RTL and loading consistency fixes (2026-12-20)

- Removed the incorrect `[dir="rtl"]` CSS overrides from `src/app/globals.css`: they forced
  `text-align: right` globally, flipped `.text-left`/`.text-right`, flipped `pl-*`/`pr-*`/
  `ml-*`/`mr-*` and forced `rotate-180` icons to no rotation. Standard CSS `dir=rtl` behavior
  is used instead. The loading brand lockup still mirrors under RTL via `flex-row-reverse` in
  `LoadingState`.
- Added `src/lib/i18n/loadingText.ts` with `loadingText()`, which returns the translated
  `common.loading` string for the active language.
- Replaced remaining hardcoded `Loading...` / `Loading…` status labels with the translated
  value in: `src/app/account/billing/page.tsx`, `src/app/beacons/monuments/page.tsx`,
  `src/app/community/directory/page.tsx`, `src/app/cpd/page.tsx`, `src/app/fieldguard/page.tsx`,
  `src/app/project/[id]/profiles/page.tsx`, `src/app/project/[id]/settings/page.tsx`,
  `src/app/tools/regulatory-checklist/page.tsx`, `src/components/schedule/SurveySchedulePage.tsx`,
  `src/components/TraverseFieldBook.tsx`, `src/components/shared/LoadingScreen.tsx`,
  `src/components/ui/interactions/SkeletonHandoff.tsx` and `src/components/ui/motion-primitives.tsx`.
- Updated `src/components/ui/interactions/SkeletonHandoff.test.tsx` default-label expectation
  to `Loading...`.
- Added a top-level `ui` object with the 60 remaining JSX text strings to
  `messages/en.json`, `messages/ar.json`, `messages/de.json` and `messages/fr.json`
  (same keys in all four). Affected `.tsx` files now call `tr('ui.<key>')` from
  `src/lib/i18n/runtime.ts`; `setCurrentLanguage`/`tr` live in `src/lib/i18n/runtime.ts`,
  and `LanguageContext` seeds the override. The loading screen shows the METADU logo only
  (`showWordmark={false}`). A follow-up pass added 9 more `ui` keys
  (auditTrailPages, baseElevation, meanElevation, crestElevation, designElevation,
  scanForGnssReceivers, everythingInPro, sharedProjectWorkspace, roleBasedAccess) and
  wired the remaining clear-cut `.tsx` labels, table headers, aria-labels and metadata
  titles.
- Data labels, metadata titles and aria-labels still contain hardcoded English. The remaining
  fragments are listed in `KNOWN_ISSUES.md`.
- Checks: `npx tsc --noEmit -p tsconfig.json --incremental false` exit 0; jest
  `SkeletonHandoff.test.tsx` and `motion-primitives.test.tsx` 12 tests passed.

## Integrated checkout audit — 2026-12-22

- Source now contains the seven previously separate commits for reactive language/loading, field-to-finish (including KML, GPX and GeoPackage), professional subdivision deliverables and bounded assistant tools. Existing project and runtime configuration were retained.
- Reviewed the safety-critical import and assistant paths. Invalid/incomplete coordinate rows block preview; spatial imports reject invalid vertices or unsupported inner rings, preserve line versus polygon shape, and require review before DXF export. Assistant execution uses authenticated approval attribution, deterministic summaries and retry-safe draft identifiers. Cloud planning is opt-in.
- Added a separately styled, browser-local survey markup tool, with a read-only GeoJSON reference and account-scoped annotations. It is accessible from the tool catalog and map capture panel.
- The live `/api/health` endpoint responded `ok` with connected database (6 ms) and Redis (10 ms). The source preview verified English/Arabic switching and upload-step layout, but had no synthetic database available for authenticated acceptance. Local Docker inventory failed with `Docker ps failed` and was not interpreted as downtime.

### Verification receipt

- `npm run typecheck`: exit 0 for application, tests and tools.
- 45 focused CAD/cadastral/field import/CRS/assistant/offline/loading/navigation suites: 506 passing tests.
- Follow-up localization and import regression: 6 suites, 16 passing tests. Existing terrain, contours, profiles, road sections and as-built checks plus repeated offline/import tests: 11 suites, 113 passing tests. These runs overlap and should not be added as a unique test total.
- `node scripts/i18n-sync.mjs --check`: 743 keys in each locale; zero missing, unused or parse errors. This checks catalog parity, not translation coverage of all visible text.
- No migration files changed. The current production deployment remains independent of the feature-branch integration; production promotion requires the backup/recovery and authenticated workflow gates in `docs/DOCKER_RUNTIME_WORKFLOW.md`.
