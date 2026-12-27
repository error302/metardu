# Known Issues and Limitations

Last updated: 2026-12-21

This file records verified issues and explicit limits. Items are not disguised as completed
work. Severity reflects impact on using METARDU for a real surveying job.

## Environment and release

| ID | Severity | Issue | Status / next step |
| --- | --- | --- | --- |
| KI-01 | high | `npm run docker:verify` failed with `Docker ps failed. Check Docker access` from this shell | Docker access must be checked by the operator; container health was not asserted one way or the other. No containers were started, stopped or pruned |
| KI-02 | medium | Checkout has extensive pre-existing uncommitted work (~58 modified tracked files plus untracked files) | Task changes remain uncommitted alongside it; stage only task files for any commit. No unrelated work discarded |
| KI-03 | high | First milestone is not deployed to `https://metardu.space` | Production promotion gate pending browser QA, every-page audit, Lighthouse/CWV and backup/recovery checks |
| KI-04 | resolved | Repository-wide `npm run lint` completed this cycle: 3,764 files linted, 0 ESLint errors, 0 warnings, all ratchet baselines held | Focused ESLint on all new/changed task files also passed |

## Verification gaps

| ID | Severity | Issue | Status / next step |
| --- | --- | --- | --- |
| KI-05 | high | No real-browser walkthrough of `/cadastral-workflow` demo yet. In a host source preview (`next dev` on port 3100), `/cadastral-workflow` redirects `307` to `/login?next=%2Fcadastral-workflow`; no approved synthetic account credentials were used | Component tests use jsdom with mocked downloads. Run desktop/mobile browser QA with an approved synthetic account or authorized preview session, and inspect downloaded files |
| KI-06 | high | No Lighthouse or Core Web Vitals measurement yet | Do not claim speed, accessibility or production performance until measured |
| KI-07 | high | No full website page-by-page audit yet. A dedicated subagent was launched for this but terminated with `Free usage limit reached`, so no every-page evidence exists | A partial audit ran on the host dev server (see "Every-page website audit" below); ~81 of 244 route patterns timed out during the run, so reachability for those routes is unconfirmed |
| KI-08 | high | Exported PDF, DXF, LandXML and CSV have not been opened in second applications | Automated tests check serialization signatures/strings only. Round-trip and print-size check required |
| KI-09 | high | No independent surveyor-style review of the new demo wording yet. The launched subagent also terminated with `Free usage limit reached` before producing findings (retried 2026-12-27: both page/i18n and surveyor subagents hit the provider free daily rate limit again) | Re-run the surveyor review when provider capacity is available; page/i18n checks were done directly in the meantime |

## Functional limits of the first milestone

| ID | Severity | Limit | Impact |
| --- | --- | --- | --- |
| KI-10 | high | Demo state is browser-local component state; projects, imports, annotations and review decisions are not persisted to project storage | Reloading loses demonstration edits; no multi-user or audit persistence |
| KI-11 | medium | Demo UI exposes boundary CSV, lot register and preset comparison-defect toggles, but not arbitrary GeoJSON/source file import | Projected GeoJSON import exists and is tested at module level only |
| KI-12 | medium | Equal-area subdivision supports straight cuts across a convex single-ring boundary; road reserve/frontage checks require an axis-aligned rectangle with four corners | Irregular boundaries, recesses, holes, multi-parcel schemes and non-parallel cuts need manual review or later implementation |
| KI-13 | medium | Lot register parsing in demo is line-based CSV without quoted-comma support; backend module accepts structured entries | Owner names containing commas must be simplified in the demo textarea |
| KI-14 | medium | Parcel numbers and owner text are caller-supplied and not checked against registry records | Cannot be treated as legal ownership or official numbering |
| KI-15 | medium | Annotation support validates targets (project, boundary, plot, vertex) but does not place annotation symbols on the PDF/DXF plan | Notes appear in QA/QC data only; plan composition is not annotation-rendering complete |
| KI-16 | medium | Road reserve is represented as one declared access region (`PROPOSED_ROAD_RESERVE`); external access regions are supported by module input but not demo UI | Multi-access or irregular access layouts are not interactively demonstrated |
| KI-17 | medium | Access connectivity is geometric contact only | Never establishes legal right of way, easement, road status or planning compliance |

## Accuracy and output caveats

| ID | Severity | Limit | Impact |
| --- | --- | --- | --- |
| KI-18 | high | All fixtures and calculations are synthetic grid measurements | No field accuracy, equipment accuracy or regulatory compliance is proven. The 0.0001 m2 tolerance is numeric reconciliation only |
| KI-19 | medium | Reconciliation detectors operate on planar projected coordinates with configurable comparison tolerances | Near-duplicate/sliver thresholds are review aids, not statutory definitions; inputs that cannot be judged are reported as not evaluated |
| KI-20 | medium | PDF/DXF/LandXML exports are marked drafts; no official Kenyan filing form or format certification is implied | Job text in PDF generation is limited by the existing Latin-1-based renderer; unusual characters should be verified |
| KI-21 | low | Demo download test mocks `URL.createObjectURL` and export generation | Real browser download behavior and large-job performance are unverified |
| KI-22 | low | The demo's geometry preview is a simple schematic SVG, not a surveying plot with scale/coordinates | It is illustrative only; the generated PDF is the draft printable plan |

## Live production performance and audit findings (Lighthouse, 2026-12-20)

Measured live `https://metardu.space` only; production does **not** include the uncommitted first
milestone. Lighthouse 13.9.1 lab runs (mobile simulated Slow 4G/4x CPU and desktop), one run per
URL/profile, no CrUX field data (PageSpeed Insights API returned 429 quota exceeded).

| ID | Severity | Finding |
| --- | --- | --- |
| KI-23 | high | Best Practices stuck at 77 on every measured page due to Cloudflare-injected `cdn-cgi/challenge-platform/scripts/jsd/main.js` and deprecated inspector APIs; same script adds ~1.0-1.5 s mobile JS bootup. Fix belongs in Cloudflare configuration (disable JS Detections/Bot Fight for document navigations or scope a skip rule) |
| KI-24 | high | Mobile lab TBT 1.1-3.2 s on every measured page. Main contributors include OpenLayers bundles on tool/map pages, large page chunks and Cloudflare Rocket Loader (955-1478 ms script on mobile). Consider removing Rocket Loader and lazy-loading OpenLayers / code-splitting tool bodies |
| KI-25 | high | `/tools/topology-check` mobile single-run CLS 0.302 (poor) attributed to late content shift; repeat measurement needed to confirm variance. Reserve space for result/notice content |
| KI-26 | high | Mobile lab LCP: `/` 2.1 s, `/tools/area` 2.8 s, `/tools/topology-check` 3.9 s, `/map` 8.2 s, login 4.7 s. `/map` LCP comes from a late notification toast; render above-the-fold heading/intro statically |
| KI-27 | medium | `/tools/area` and `/tools/topology-check` ship 71-78 requests / ~600-730 KB script on mobile; unused CSS ~40-41 KB with render-blocking 44 KB stylesheet; legacy JS ~29 KB. Split global CSS and reduce unused JS/polyfills |
| KI-28 | medium | `/` accessibility 96: photo-credit inline links rely on color alone (`link-in-text-block`) | Fix applied in source (`src/app/landing.module.css` adds `text-decoration: underline`); needs deploy and Lighthouse re-measure |
| KI-29 | medium | `/cadastral-workflow` and `/fieldbook` are auth-gated (307 to `/login?next=...`) and add a redirect hop; anonymous login mobile Performance 57 / LCP 4.7 s. Decide public overview vs auth redirect and optimize login hydration |
| KI-30 | low | `/map` SEO 66 (`robots.txt` disallows `/map`, no H1/canonical); `/` has no canonical; `no-store` on `/map` and `/login` blocks bfcache. Decide indexing/caching intent explicitly |
| KI-31 | low | `/tools/area` coordinate table `td-has-header` finding came from the deployed revision; the working tree already includes `<th>` headers (Pt / Northing / Easting) in uncommitted changes. Re-measure after deploy. OSM tile cache lifetimes flagged |

## UI consistency, i18n and loading-screen pass (2026-12-27)

| ID | Severity | Finding | Status / next step |
| --- | --- | --- | --- |
| KI-32 | resolved | Skip link rendered the raw key `common.skipToContent` on every page because `SkipToContent` mounts outside `LanguageProvider`; map status bar, workspace header, basemap bar, right dock and layers panel rendered English under Arabic; map/engineering loading overlays passed hardcoded English messages | Fixed: `useTr()` on SkipToContent, `map.*`/`toolUI` keys in en/ar/de/fr, translated map + layers chrome, loading overlays use the shared translated `LoadingState`. Verified live at `127.0.0.1:3100` in Arabic (`/`, `/login`, `/map`, `/tools/area`, `/pricing`, `/demo`) at 390px: no RTL clipping, no horizontal overflow |
| KI-33 | medium | Many tool and workflow pages (`/tools/topology-check`, `/tools/subdivision-generator`, `/pricing`, `/demo`, project workspaces, …) still render page-body copy in English when Arabic is active. Global chrome (nav, footer, loading, map, skip link) is translated | Wire remaining page bodies to `t()` keys per page (T-406); do not claim full-site Arabic coverage until every public route is checked |
| KI-34 | low | ~60 inline `Loading …` text labels remain in feature components (lists, panels) outside the shared loading screen | Sweep onto `common.loading`/skeletons per component family (T-407); no user-visible inconsistency inside the shared loading path itself |
| KI-35 | low | `src/components/map/LayerControl.tsx` still uses hardcoded gray/white Tailwind palette (`bg-white`, `text-gray-900`, `#1B3A5C`) instead of theme tokens | Migrate to `--surface-*`/`--ink*` tokens in a focused UI pass; functionality unaffected |

Full lab tables and evidence were produced by the performance subagent in temporary files only;
this summary records the verified findings and the caveat that no field/CrUX data or
authenticated-route performance measurement exists yet.

## Live production performance re-run (Lighthouse, 2026-12-21)

Re-run on live `https://metardu.space` with Lighthouse 13.9.1 (CLI), one run per URL/profile:
desktop (`--preset=desktop`) and mobile (`--form-factor=mobile`, default mobile emulation:
Slow 4G network and 4x CPU throttling). No CrUX field data; no authenticated route was measured.

| URL | Desktop (perf / a11y / bp / seo) | Mobile (perf / a11y / bp / seo) | Mobile LCP | Mobile TBT | Mobile CLS |
| --- | --- | --- | --- | --- | --- |
| `/` | 1.0 / 0.96 / 0.77 / 1.0 | 0.86 / 0.96 / 0.77 / 1.0 | 2.5 s | 440 ms | 0 |
| `/tools/area` | 0.93 / 1.0 / 0.77 / 1.0 | 0.39 / 1.0 / 0.77 / 1.0 | 6.0 s | 1,160 ms | 0.309 |
| `/tools/topology-check` | 0.94 / 1.0 / 0.77 / 1.0 | 0.49 / 1.0 / 0.77 / 1.0 | 4.2 s | 890 ms | 0.323 |
| `/map` | 0.89 / 1.0 / 0.77 / 0.66 | 0.51 / 1.0 / 0.77 / 0.66 | 6.3 s | 1,160 ms | 0.015 |
| `/login` | 0.81 / 1.0 / 0.77 / 1.0 | 0.67 / 1.0 / 0.77 / 1.0 | 4.1 s | 560 ms | 0.074 |

Score-0 audits, same as the 2026-12-20 run:

- `deprecations` and `inspector-issues` on every measured page (deprecated APIs / Issues panel noise).
- `unused-css-rules` on every measured page.
- `link-in-text-block` on `/` (photo-credit inline links rely on color alone); the KI-28 fix in `src/app/landing.module.css` is not visible in production.
- `td-has-header` on `/tools/area` (coordinate table lacks `<th>` headers); the KI-31 fix in the working tree is not deployed.
- `layout-shifts` on `/tools/area` and `/tools/topology-check`; `is-crawlable` on `/map`; `bf-cache` on `/map` and `/login`.

Best Practices stays at 0.77 on every page. Mobile TBT is 440-1,160 ms; mobile CLS is poor (0.309-0.323) on `/tools/area` and `/tools/topology-check`. `/map` SEO stays 0.66.

## RTL and loading consistency (fixed this cycle, 2026-12-20)

- The `[dir="rtl"]` CSS overrides in `src/app/globals.css` were removed. They incorrectly
  forced `text-align: right` globally, flipped `.text-left`/`.text-right`, flipped
  `pl-*`/`pr-*`/`ml-*`/`mr-*` and forced `rotate-180` icons to no rotation. Standard CSS
  `dir=rtl` behavior is used instead.
- All remaining exact `Loading...` / `Loading…` status labels now use the translated
  `common.loading` string via the new `src/lib/i18n/loadingText.ts` helper.

## Hardcoded English UI fragments outside the ui.* wiring

The 60 JSX text strings are wired, and a follow-up pass wired the remaining clear-cut
`.tsx` labels, table headers, aria-labels and metadata titles. Each message file has a
top-level `ui` object (69 keys now); affected files call `tr('ui.<key>')` from
`src/lib/i18n/runtime.ts`. The loading screen shows the METADU logo only (no wordmark).

The follow-up pass wired, for example:

- `aria-label="Audit trail pages"` in the audit-logs page (`ui.auditTrailPages`)
- metadata titles: `'CSV Import Guide'` (`ui.csvImportGuide`), `'Field tools | METARDU'`
  (`ui.fieldTools` + the suffix), `'Help & Support — METARDU'` (`ui.helpAndSupport` + the
  suffix)
- `Base Elevation (m)`, `Mean Elevation (m)`, `Crest Elevation (m)` (label and aria-label)
  and `Design Elevation (m)` in the volume, deed-plan, dam and tunnel panels
- `Scan for GNSS Receivers` in the GNSS connection panel
- the PricingSection feature strings `'Everything in Pro'`, `'Shared project workspace'`
  and `'Role-based access'`
- `'Project Name is required'` as `ui.projectName` + `' is required'`
- the `'Connection unavailable.'` prefix of the ColumnPlumbCollector message and the
  `'Invalid reset link.'` prefix of the reset-password message

A small set of data labels, metadata titles, aria-labels and comment text still contain
hardcoded English, for example: comment lines in `src/app/audit-logs/page.tsx`,
`src/app/map/MapErrorBoundary.tsx` and `src/components/shared/AppErrorBoundary.tsx`,
the remaining validation messages in `src/components/engineering/RoadCompletionCertificatePanel.tsx`,
long mixed sentences such as the dashboard "Welcome back, {firstName}. ..." text, the guide
bullet lines, and `.ts` data files. These are not part of the wired keys.

## Every-page website audit (2026-12-21)

Run against the host dev server (`next dev` on 127.0.0.1:3000) with the Arabic
language preference set (`localStorage metardu_language = ar`). Routes came from
the source tree (244 route patterns).

Route reachability (244 patterns):

- 90 patterns returned 200.
- 66 patterns returned 307 to `/login?next=...` (auth-protected; expected).
- 3 patterns returned 404: `(dashboard)/dashboard`, `(dashboard)/dashboard/working-diagram`, `(dashboard)/survey/[id]`. These are route-group and dynamic patterns, not real URLs.
- 4 patterns returned 500: `(dashboard)/survey/[id]/compute`, `(dashboard)/survey/[id]/documents`, `(dashboard)/survey/[id]/map`, `(dashboard)/survey/[id]/observations`. Same reason as above.
- 81 patterns timed out during the audit (dev server compile time exceeded the 20 s probe). Reachability for those routes is unconfirmed.

Broken links (from the link crawl of the public 200 pages; the crawl was
partial because the dev server went down midway):

- `/auth`, `/connect`, `/email` were linked from public pages but return 404. No route exists for them in the source.

Layout errors:

- With `dir=rtl`, no horizontal cut-off was found on `/`, `/login`, `/docs`, `/help`, `/pricing`, `/map`, `/notifications`: `scrollWidth` equalled `clientWidth`.
- On `/tools`, a few hidden nav items sit fully off-viewport (`left < 0`) but do not widen the page.

Wrong claims:

- Not verified. Claim checks (for example "Built in Kenya", "Survey Act Cap 299") need a manual review pass.

Missing translations (still hardcoded English in .tsx UI text):

- Done in the latest pass (keys added to the ui object in messages/en.json, ar.json, de.json, fr.json and used with tr()/t()):
  login page: "Sign in to your METARDU account", "Continue with Google", "or sign in with email", "Remember me", "Forgot password?", "Sign In" (reuses nav.login).
  docs page items: "Supported Formats", "Sample Files", "Troubleshooting".
  dashboard: "Welcome back, {firstName}. ..." (ui.dashboardWelcome with firstName interpolation).
  notifications page: "Notifications" (reuses nav.notifications), "All caught up" (ui.allCaughtUp), "All" (ui.allFilter), "Unread" (ui.unreadFilter).
  RoadCompletionCertificatePanel validation messages: all of them, including "Project Name is required" (ui.projectNameRequired) and the other validation messages (ui.roadNameRequired, ui.countyRequired, ui.roadClassRequired, ui.designStandardRequired, ui.contractorRequired, ui.clientRequired, ui.completionDateRequired, ui.surveyorRequired, ui.surveyMethodRequired, ui.chainageIntervalInvalid, ui.designParamsInvalid, ui.asBuiltInvalid, ui.defectInvalid).
  ColumnPlumbCollector fallback message (ui.columnPlumbMessage).
  reset-password tail "Request a new one from login." (ui.resetLinkRequest).
- Still open (updated 2026-12-23): notifications page relative time/dismiss strings, other map panels
  (`CogoToolsPanel`, `IdentifyPanel`, layer/instrument panels), tool/article body copy, admin page
  bodies and static metadata titles. Help FAQ, dashboard body, docs index/FAQ and the main map dock
  are now wired; see the 2026-12-23 section below. Comments and `.ts` data files remain out of scope
  by the earlier wiring decision.

## Open decisions

- Where persistent cadastral workflows belong in the existing project model (Phase 3).
- How to represent reviewer decisions relationally without breaking append-only audit and
  migration compatibility.
- Which authoritative reference datasets and field tests are acceptable for accuracy evidence.

## Reactive i18n + loading consistency pass (2026-12-21)

Done in source:

- `useTr()` (`src/lib/i18n/client.ts`) subscribes to language changes with `useSyncExternalStore`; `setCurrentLanguage()` notifies every subscriber. 94 client files now call `useTr()` instead of non-reactive `tr()`.
- `LanguageProvider` persists the selected language to localStorage and cookie, updates `<html lang/dir>`, and calls `router.refresh()` so server components re-render with the new cookie.
- Server pages use `getServerTranslator()` (cookie-based). Class error boundaries and module-level loading fallbacks use `TranslatedText` so they update reactively.
- `LoadingState` shows one brand lockup (logo + METARDU wordmark) with translated default text; all 7 route `loading.tsx` files use `FullPageLoading`; login, reset-password, checkout and email-verify Suspense fallbacks use `LoadingState`.
- `messages/*.json` has 695 keys in each locale (en/ar/de/fr) and no used key is missing.

Remaining limits (not fixed in this pass):

- Help page FAQ and category body, map labels, dashboard body text, docs article body and admin page bodies still contain hardcoded English (help FAQ, dashboard body, docs index/FAQ and the main map dock were wired on 2026-12-23; see below). Only shell, landing, footer, nav, login, notifications and docs shell were wired in this pass.
- Page metadata titles remain English (static metadata).
- Before the lazy locale chunk loads, client components start in English (server pages use the cookie). After the chunk loads, `useTr()` and `useLanguage()` switch the page together.
- No browser visual check of Arabic RTL layout was done after this pass. Check `/`, `/login`, `/dashboard`, `/notifications` and one tool page in Arabic on desktop and mobile.
- `next build` completed with exit 0 on retry (compile, type check and route table passed). The first attempt hit a worker exit 0xC0000142 in this environment. `tsc --noEmit` passes.

## Field-to-finish pass (2026-12-21)

Done in source:

- Added `/tools/field-to-finish` page wiring `FieldCodeLibraryManager` and `ColumnMappingImport`, with a `Field Layout` registry entry (`BETA`) in `src/lib/tools/registry.ts`. Also registered the existing `/tools/cadastral-reconciliation` route in the registry, fixing `registry.test.ts`.
- Fixed `FieldCodeLibraryManager`: saved libraries are loaded before seeding the default, callbacks use refs, New Code opens the add form and Add Code adds the code, inline edit no longer opens the add form, and import/export JSON is typed and validated.
- `ColumnMappingImport` derives its preview with `useMemo`, handles quoted CSV fields, uses the supplied code table/library name, and downloads real DXF via `fieldToFinishDXF`.
- KML and GPX files now load from the `/tools/field-to-finish` upload flow. `src/lib/import/kmlGpxFieldImport.ts` converts parsed geometry features into coded field points, using `DatumTransformer` to project WGS 84 longitude/latitude to Arc 1960 / UTM Zone 37S (EPSG:21037). Features without a library code use `BDY` for lines/polygons and `CP` for points; the UI reports these fallbacks and adapter warnings/errors.
- GeoPackage feature import now uses a lazy browser SQLite reader (`src/lib/import/geopackageImport.ts`). It reads `gpkg_contents` feature tables, `gpkg_geometry_columns`, non-geometry attributes and GeoPackage/WKB geometry (Point, LineString, Polygon, Multi* / collection forms) with the shared byte, feature and vertex limits. Supported SRS values are EPSG:4326 and EPSG:21037; other SRS tables are skipped with explicit errors. The upload flow accepts `.gpkg` files and reports feature counts, coordinate notes and errors.
- Added tests: `FieldCodeLibraryManager.test.tsx` (4), `ColumnMappingImport.test.tsx` (7, including KML/GPX/GeoPackage uploads and invalid KML), `field-to-finish/page.test.tsx` (1), `geopackageImport.test.ts` (8), `kmlGpxFieldImport.test.ts` (4); fixed KML/GPX test type narrowing and `ReconciliationDashboard.test.tsx` jest-dom typings.

Remaining limits (not fixed in this pass):

- GeoPackage reader limits: feature tables only (tile tables are ignored); only EPSG:4326 and EPSG:21037 are supported, and mixed-SRS files skip conflicting tables with errors; Z/M ordinates are parsed but reduced to 2D XY; Multi* geometries are flattened into separate features; polygon inner rings stay in the geometry report but field-to-finish point conversion uses the outer ring only. A headless Chromium upload check on `http://127.0.0.1:3117/tools/field-to-finish` loaded `/wasm/sql-wasm-browser.wasm` and showed a synthetic point feature with no console errors. Visual layout, DXF download and transfer time were not measured.
- KML/GPX coordinates are always projected to UTM Zone 37S; files outside that zone are not re-zoned. The adapters drop KML polygon inner rings and keep only the first geometry of a `MultiGeometry`. KML/GPX linework runs through the same 50 m gap check as field observations, so long segments show uncertain-connection warnings. No browser visual check of the KML/GPX flow was run.
- Field-code libraries persist in browser `localStorage` only (`metardu_field_code_libraries`, `metardu_active_field_code_library`), not in project or account storage.
- The new page and components were checked with jsdom component tests, typecheck, the headless Chromium GeoPackage upload check and `next build`; no full browser visual review, real DXF download check or Arabic locale check was run for this route. Full `tsconfig.tests.json` still reports 20 pre-existing errors in unrelated CAD/report fixtures; changed files are clean.

## Phase 4 professional deliverables limits (2026-12-21)

- The composed plan set is a vector A3 PDF built in the browser with jsPDF; it combines the existing plan sheet, cover, parcel and boundary schedules, annotation register, QA/QC checks and reviewer decisions. It covers the synthetic single-boundary straight-cut subdivision only; multi-sheet detail plans for irregular sites still depend on the existing A3 fit limits.
- Automatic annotations are deterministic presentation labels and drawing anchors (lot labels, road reserve label, boundary point names); they are not legal descriptions, registry labels or field-verified beacon identities. Manual notes are caller-supplied.
- Company templates are presentation-only and persist in browser `localStorage` under `metardu_company_deliverable_template`; they are not shared company accounts, do not change geometry, areas or draft status, and cannot remove the draft disclaimer. The template controls are not yet translated (Phase 7).
- The PDF plan set and DXF text encoder require Latin-1-printable text (common typographic dashes and quotes are folded to ASCII); non-Latin text such as Arabic is rejected with a clear error rather than silently corrupted. GeoJSON and CSV remain UTF-8.
- GeoJSON exports coordinates as `[easting, northing]` in the declared projected CRS with a legacy `crs` member and metadata; it does not transform to WGS 84 and is not an RFC 7946 web map layer without reprojection. DXF uses simple polylines, points and single-line text (no blocks, hatches, xrefs or true Unicode layer names).
- No second-application round trip (AutoCAD/QGIS/GIS viewer), print-size check or full browser visual review was run for the new plan set, DXF, GeoJSON or company-template UI; automated tests check PDF page counts, DXF parser round trip, GeoJSON structure and jsdom UI behaviour only.

## Phase 5 intelligent assistant limits (2026-12-21)

- Plan state is stateless between API requests. The browser holds the plan and sends it back for execution; the server rebuilds every step from the trusted tool registry, ignores submitted risk flags, approvals, results and project objects, reloads the owned project from the database, and accepts only fresh approvals submitted with the authenticated execute request. The approver name is a typed record, not an independently verified identity; the signed-in account is also recorded in the local trail and in `audit_logs`.
- Audit events are returned in the plan trail and written one by one to `audit_logs` using the plan UUID as `record_id`. There is no separate assistant plan table. If audit persistence fails before execution, the request stops. For an approved report draft, the draft insert happens inside the write tool before the final execution audit events are written; an audit failure at that point can leave a saved draft without all final audit rows (the draft still has `input_data.assistantPlanId`). No database transaction wraps the draft insert and the audit inserts.
- The write tool set is limited to saving an unreviewed report draft (`project.reportDraft`). It stores escaped plain text as one `ASSISTANT_DRAFT` section; there is no assistant edit/delete tool, approval-revocation flow, or full report-builder editing in this workspace. Report drafts are verified only against mocked database queries in focused tests, not against a live PostgreSQL instance.
- Provider adapters: the deterministic planner and NVIDIA NIM adapter are wired to the server route; the offline WebGPU/LLM adapter exists and is unit-tested with an injected chat function but is not wired to server plan execution (the existing chat tab still uses `localLlmService`). NVIDIA calls were tested with fake chat functions only, not against the live NVIDIA API. Provider plan output is validated against tool IDs and Zod input schemas; any invalid proposal falls back to deterministic planning with a recorded reason. If NVIDIA is requested without `NVIDIA_API_KEY`, the route records the fallback and uses deterministic planning.
- Project-aware reads are limited to owned project fields and resolved CRS labels (`project.summary`). No observations, traverses, levels, documents or reports are loaded into project context yet; the assistant cannot read arbitrary project tables or run arbitrary SQL.
- Tool registry and computations are limited to grid inverse distance/bearing, coordinate area, grid setting-out bearings/distances from one setup station, deed extraction and project summary. There is no traverse, level-book, backsight orientation, CRS transformation, grid convergence or datum shift tool in the assistant registry; existing standalone tools remain in their own pages.
- Deed interpretation is deterministic text extraction only. It recognises common quadrant (`N 45°12'30" E`) and whole-circle DMS bearing patterns, distances with `m`/`metres`/`ft`/`feet`, simple parcel references and area mentions. It does not parse decimal/compact bearing shorthand, bearings without degree symbols, links, arcs, road reserves, beacon references, adjoining parcels, signatures or registry stamps; feet are converted at 0.3048 m per foot and flagged. Candidate geometry starts at (0, 0), uses no adjustment and is not georeferenced; a non-closure warning does not prove a deed error. The extractor never gives legal conclusions, ownership findings or title opinions.
- UI verification: jsdom component tests cover the approval checkbox, approver input, blocked write run, deed result display and audit trail text; route tests use a mocked `apiHandler` and mocked database/audit functions. No authenticated browser walkthrough was run against a live server/database, no live NVIDIA provider check was run, and the new Operations desk is not translated (Phase 7). Export audit JSON uses a browser Blob download and was not clicked in a real browser.
- Focused Jest tests (30/30 across `assistant.test.ts`, `route.test.ts`, `AssistantWorkspace.test.tsx`), `tsc --noEmit` and focused ESLint passed; the production `next build` was run in this cycle. No full browser visual review, screenshot check, live Postgres report insert or live cloud provider call was done.

### GeoPackage reader dependency choice (2026-12-21)

- Chosen: `sql.js` 1.17.0 (MIT) with `@types/sql.js` as a dev dependency. It is a browser-safe SQLite WebAssembly build that reads an in-memory `.gpkg` file without native modules or a server round trip. `sql.js` has no runtime dependencies; `@types/sql.js` only adds build-time types.
- Size and loading: the lazy browser wrapper chunk is 56.6 KB raw / 19.4 KB gzip, and the WASM binary is 672 KiB raw / 330 KiB gzip (`public/wasm/sql-wasm-browser.wasm`). Neither is in the `/tools/field-to-finish` initial route chunks (checked in `.next/app-build-manifest.json` after `next build`); the route serves them only after a user selects a `.gpkg` file via dynamic `import('sql.js')` and the `locateFile` hook (`/wasm/sql-wasm-browser.wasm`). `scripts/copy-sql-wasm.mjs` copies the binary from `node_modules/sql.js` on `postinstall`; the committed copy keeps builds reproducible when CI runs `npx next build` without install scripts. `scripts/prepare-standalone.mjs` copies `public/` into the standalone output.
- Rejected alternatives: `better-sqlite3` is a native Node addon and stays dev-only; `@sqlite.org/sqlite-wasm` and `wa-sqlite` need worker/OPFS setup that adds complexity for read-only in-memory bytes; `@ngageoint/geopackage` brings a much larger dependency tree. A hand-written SQLite B-tree parser was rejected as too risky for survey data.

## 2026-12-22 remaining integration limits

- The integrated phases are source milestones. Complete persisted cadastral/topographic/engineering jobs, plan versioning, authenticated project QA, field equipment, international CRS/jurisdiction validation and production acceptance still require work.
- Field-to-finish is a local preview/export route; no authoritative project import is committed. KML/GPX WGS 84 conversion is limited to the supported UTM 37S geographic bounds and uses the 35 m EPSG:1122 operation. Imported polygon holes cannot be flattened into a single coded string. Uncoded geometry receives explicitly reported fallback codes for review. Curve/offset/breakline conventions require more substantive independent tests.
- Markup is an account-scoped device prototype over a separate, imported WGS 84 reference, with no server persistence or team collaboration. The local reference must be selected again on reopen. Authenticated browser acceptance is pending.
- PROJ 9.9.1 and measured survey-control comparison remain pending; local PROJ 9.5.1 numeric oracle and the 1,000-reading simulated offline benchmark passed. Real device + isolated backend replay and interruption validation remain pending.
- Arabic/English visual checks verified field-to-finish primary controls and its shell; many technical labels, validation messages and other routes remain English. All-route mobile/desktop review remains open. Production health is operational; the local Docker runtime inventory and recovery rehearsal are still unavailable.

## Arabic/RTL page consistency pass (2026-12-23)

Done in source:

- Added nested `ui.help` (15 FAQ Q/A, 8 category filters, search/no-results/support copy), `ui.dash` (dashboard metrics, quick actions, mobile field workspace, notices, empty-state steps, ARIA), `ui.mapDock` (Recon/Capture/Compute/Set Out/Layers/Export panels, project picker/badge, hints, ARIA), `ui.docsIndex` (documentation index labels + bottom CTA) and `ui.docsFaq` (16 FAQ Q/A, 4 category labels + CTA) to `messages/{en,ar,de,fr}.json`. Flattened key parity verified: 1096 keys per locale, 0 missing/extra.
- `src/app/help/page.tsx` builds its FAQ list on every render instead of memoizing on the stable `tr` identity, so live language switches update questions as well as headings/categories.
- `MapToolDock` stores translation keys and resolves them at render via reactive `useTr()`/`tr()`. Help/map-dock search and action rows use logical Tailwind utilities (`text-start`, `start-3`, `ps-10`, `pe-4`) for RTL.
- Dashboard body (server component), docs FAQ page and docs index CTA use `getServerTranslator()`/`t()` keys.

Verified on the host dev server (`127.0.0.1:3100`, synthetic, owned origin):

- Arabic RTL (`<html lang="ar" dir="rtl">`) with `scrollWidth === clientWidth` on `/help`, `/docs/faq`, `/docs` and `/map`; map dock categories render in Arabic (استطلاع/التقاط/حساب/التوقيع/تصدير).
- Switching EN→AR→EN through the real language menu updated `/help` (client component) and `/docs/faq` (server refresh) without reload: headings, FAQ questions/answers, direction and layout all changed with no horizontal cut-off.
- `npx tsc --noEmit` exit 0; focused ESLint clean; Jest: help-navigation/loading-state/dashboard suites 12/12, focused map component suites 7 suites / 18 tests, i18n/loading/map suites 5 suites / 27 tests. Root `tests/` batch still has pre-existing failures in `appRecovery.test.tsx` (2 tests) and `standalone-cad-workflow.test.tsx` (4 tests) that reproduce identically at clean HEAD (verified by stashing changes), plus a parallel-run `working-tree-release.test.mjs` flake that passes standalone (66/66).
- `npx next build` exit 0. (The 2 `appRecovery.test.tsx` failures recorded in the first pass were a branch regression from commit `9cb48486`, and the 4 `standalone-cad-workflow.test.tsx` failures came from CAD layer/snap changes; both are fixed in the 2026-12-24 cleanup below. `working-tree-release.test.mjs` still flakes only under parallel runs and passes standalone, 66/66.)

- Other map panels (`CogoToolsPanel`, `IdentifyPanel`, other layer/instrument panels), notifications relative times and dismiss strings, tool/article body copy, admin page bodies and static page metadata titles remain hardcoded English.
- Loading screens are covered by jsdom tests and source review; no browser loading-frame screenshot was captured in this pass.
- Browser checks are synthetic localhost checks only; no production or field acceptance, and promotion remains gated (KI-03, T-1108).

## CAD round-trip, error-boundary i18n and pre-push lint cleanup (2026-12-24)

- CAD draft persistence: `src/lib/cad/cadDocumentValidation.ts` now accepts optional `layers`/`activeLayerId` and per-feature `layerId` fields using a layer schema aligned with `CADLayer`; older drafts without layers remain valid. `src/components/cad-editor/CADEditor.tsx` removed `'coordinate'` from the default snap set (still opt-in) so freehand placement is not rounded to integer canvas coordinates. Verified: `tests/standalone-cad-workflow.test.tsx` plus `src/lib/cad/__tests__` (9 suites, 177 tests) pass; `tsc --noEmit` passes for app and tests.
- Error boundary i18n regression: `AppErrorBoundary` from branch commit `9cb48486` used `useLanguage()` without a provider and lost the asset-failure save-work message. It now uses reactive `useTr()` and `common.assetLoadFailed` added to all four locales (parity 1097 keys each); `tests/appRecovery.test.tsx` 8/8 passes.
- Lint gate: the 251 pre-existing ESLint errors across changed files were fixed with typed helpers, dead-code removal and justified fixture-only `no-restricted-syntax` disables (`transformIntegrity.test.ts`, `scripts/verify-subdivision-roundtrip.ts`); all 339 changed `.ts/.tsx` files pass `scripts/lint-changed-files.mjs`. Related Jest for the touched files (37 suites, 374 tests) and security/schema/api-row gates pass locally.
- Unstaged pre-existing `tsconfig.json` (`.next-source-qa/types` include) was left untouched and out of the commit.
- CI note: `.github/workflows/ci.yml` only triggers on push/PR to `main` and `codex/**`, and `deploy.yml` only on `main`; a push to `feature/collect-merge-2026-12-08` alone does not start CI, and no PR exists yet. Production promotion and field acceptance remain gated (KI-03, T-1108).

## 2026-12-24 integrated release candidate recheck

- The pending workspace localization changes now cover field-to-finish, cadastral reconciliation, subdivision deliverables, survey markup and the assistant controls. Catalog parity: 1,518 keys in each of en/ar/de/fr; zero missing, unused or parse errors. All three TypeScript projects and eight targeted Jest suites (39 tests) passed before the independent parser recheck. This is localization source/test evidence, not an all-route browser claim.
- The independent subdivision verifier initially failed the manifest check because it did not account for the Phase 4 plan-set PDF, GeoJSON and annotation CSV. Extended the verifier to parse those exports and require complete, unique manifest keys and exact byte lengths. All 24 independent parser checks now pass: an eight-page plan set, six closed projected polygons, four 450 m² lots, a 600 m² road reserve, coincident totals, nine uniquely anchored annotations and complete manifest sizes. This is synthetic parser evidence; a physical print check, native CAD/GIS application review and authenticated site walkthrough remain pending.
- Production public health independently reported healthy database, Redis and disk at release 07f90ac368c18b5bb329b7a6ce9b4695292f613f, matching its successful immutable-image deployment. No migration or deployment workflow changes are included in this candidate. The local Docker verifier remains unavailable and a fresh full restore rehearsal has not been proven. Leave production promotion pending until the required release gates are satisfied.

## 2026-12-24 PR #221 full CI findings

- CI and PR jobs ran on feature commit af4a47ea. CodeQL language analysis, gitleaks, API row typing, i18n, PostgreSQL design/set-out regression and Python worker passed. The full release is still blocked.
- Branch-specific regressions corrected: deleted the tracked Windows-only scratch regex diagnostic (preserved in Git history), named all three reconciliation filters, wired the two previously inert draft QA/QC export buttons to browser downloads of actual scan data (including separately not-evaluated inputs), and added focused tests. The PR axe job is pinned to Ubuntu 24.04 because its locked Playwright version rejected Chromium installation on the 26.04 runner; the same accessibility test remains blocking.
- Verified baseline comparison against main 07f90ac3 CI run 50501919278: the two Zod v3 contract/evidence failures, 25 fieldbook/login/landing responsive E2E test failures, and 11 existing color-contrast route violations reproduced on main. The dependency audit found 2 critical and 5 high runtime packages on the candidate (main had 2 critical/4 high in its earlier audit; PapaParse is the additional advisory). These are **not** cleared merely because they predate the feature branch. Keep the PR draft and address the actual failures without weakening tests or enabling an unsafe release. Authenticated synthetic browser and fresh recovery verification remain open.

- Full Jest: 9,114 passing tests, one UI glyph failure and one worker-serialization failure in the release contract suite. Replaced the prohibited pictographic warning with the existing icon library and moved the existing Babel import.meta transform into a resolvable module so Jest's worker configuration preserves it. Targeted parallel Jest rerun: all three suites, 75 tests passed. Increased the dark theme muted-text token from #8D8880 to #A39E96, improving nominal WCAG contrast on #222427 overlay from 4.42:1 to 5.84:1; actual full axe rerun is still required.

### Dependency audit remediation, 2026-12-24

- Updated the matched Capacitor 8.7.2 Android/core/CLI packages, DOMPurify 3.5.2, PapaParse 5.7.1, ws 8.23.0 and compatible cross-spawn 7.1.2. Scoped the ExcelJS unzipper override to patched 0.12.5; did not downgrade ExcelJS or use a blanket audit force/fix. Lockfile diff reviewed. The project's unmodified dependency audit script exits 0: runtime 0 critical, 0 high (14 moderate); full 0 critical (6 high, 44 moderate). No claim is made that every advisory is eliminated.
- Isolated installation of the patched ExcelJS/unzipper, PapaParse, DOMPurify and ws versions passed ordinary and streaming workbook reads, quoted CSV, sanitized report markup and local WebSocket echo. Added two reproducible XLSX/CSV Jest smoke tests, both passing. Local dependency tree was not reinstalled wholesale; the fresh CI lockfile install and Android/native verification remain required. Production is unchanged.

### Explicit CRS and retained-surface compatibility correction

- The captured Zod v3 fixtures exposed 22 intentional admission changes from main's MAP-01 (89bb50c5): a CRS is now mandatory, and four incomplete closing-coordinate pairs also fail when a CRS is supplied. Test now checks these exact historical cases for the exact error paths and codes, checks the complete synthetic declarations against the original accepted outputs, and retains the other 2,147 captured expectations unchanged.
- Main's axis-order metadata addition changed the canonical normalized reference digest for old surface-source-v2 records. Independently proved all four retained fixtures match the exact historical canonical shape (metres/easting-northing without the newly derived axisOrder). Verification first checks the current digest and then only that historical metre/easting-northing shape; it does not rewrite rows, bypass other evidence hashes or infer a CRS. Added a verification test that rejects a fabricated reference hash even after rehashing the outer snapshot. All five Node contract tests and 51 targeted surface and IO tests pass. This is synthetic retained-fixture proof, not a live customer-database recovery or field accuracy claim.
- Reconciled the local dependency directory with the patched lockfile (install scripts disabled on the local unsupported Node 26 host). The XLSX/CSV smoke and full reconciliation component tests pass with the patched dependencies. Fresh Node 22 CI remains required.

- Concurrent Cursor Agent commits appeared on the feature branch during the push. Integrated rather than force-pushed: preserved its checkout/project-new changes, assistant feet parsing correction and updated declared-grid fixture; kept all 22 exact historic requests in a separate synthetic fixture and the narrowed legacy metre/easting-northing hash match in the shared helper. All six Node contract tests passed after integration.

## 2026-12-24 remaining phase UI and import gaps

- `/cadastral-workflow` was redirected to login because middleware treated every path starting with `/cadastra` as protected. Route matching now requires an exact path or a following slash, so the cadastral hub and `/field-records` stay public while `/cadastra` and `/field/...` remain protected. `/projects` is listed explicitly so it stays signed-in.
- Field-to-finish KML/GPX/GeoPackage import no longer assumes UTM Zone 37S. Auto mode projects western longitudes to EPSG:21036 and eastern longitudes to EPSG:21037; the page also lets the surveyor declare the working grid. A projected GeoPackage whose SRS disagrees with the selected grid is refused.
- The cadastral hub, CAD page chrome and assistant chat controls are translated. The reconciliation route no longer renders two page headers. Subdivision draft exports remain available while review is incomplete, with an explicit not-ready warning.
- Mobile static export failed on `/tools/geofence` because the page awaited `searchParams`. Geofence and the legacy `/mobile/field` redirect now read query parameters on the client. Local `node scripts/mobile-build.mjs` succeeded after that change.
- Remaining limits: CAD canvas internals, toolbox catalog titles, subdivision engine check labels and assistant tool-registry copy are still largely English. Demo cadastral state, field-code libraries and company templates remain browser-local. Production promotion, field accuracy, native CAD/GIS round trip and authenticated acceptance are still open. Docker runtime verification is unavailable in this environment.
