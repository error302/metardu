# Task Queue

Last updated: 2026-12-20

Status values: `done` (source verified), `in_progress`, `pending`, `blocked`.
Evidence is recorded in `CURRENT_STATE_AUDIT.md` or the referenced files.

## Done in this cycle

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-001 | Audit checkout, live site, existing cadastral/export architecture and preserve dirty work | done | `CURRENT_STATE_AUDIT.md` |
| T-002 | Add missing reconciliation detectors: overlap, sliver gap, missing number, degenerate ring | done | `topologyDetectors.ts`, tests, 11 cadastral suites passing |
| T-003 | Add geometric access connectivity inspection | done | `accessConnectivity.ts`, tests |
| T-004 | Add append-only issue review decisions with blocking waiver guard | done | `issueReview.ts`, tests |
| T-005 | Build end-to-end subdivision workflow module and exports | done | `subdivisionWorkflow.ts`, `subdivisionWorkflow.test.ts` |
| T-006 | Add interactive synthetic subdivision workspace under `/cadastral-workflow` | done (source) | `SubdivisionReviewDemo.tsx`, `SubdivisionReviewDemo.test.tsx` |
| T-007 | Create eight persistent root tracking documents | done | this and sibling root documents |
| T-008 | Run focused tests, type checks and focused ESLint | done | 135 tests passed; app/test type checks passed; focused ESLint clean |
| T-009 | Fit the workspace demo into the existing checklist UI and apply verified a11y fixes | done | Boundary schedule preview table, anchor link and header sentence on `/cadastral-workflow`, `aria-busy` exports, scoped table headers, road/frontage hint, landing photo-credit underline |
| T-010 | Complete repository-wide lint | done | `npm run lint`: 3,764 files, 0 errors, 0 warnings, ratchet baselines held |
| T-011 | Lighthouse/Core Web Vitals audit of live production | done (lab only) | Mobile Perf `/` 71, `/tools/area` 67, `/tools/topology-check` 44, `/map` 42, login 57; BP 77 site-wide (Cloudflare script); findings KI-23..KI-31; no CrUX field data |
| T-012 | Loading status labels follow the active language; incorrect RTL CSS overrides removed | done | `src/lib/i18n/loadingText.ts`, 13 files unified to `loadingText()`, `tsc --noEmit` exit 0, jest SkeletonHandoff + motion-primitives 12 passed |
| T-013 | Wire remaining hardcoded English JSX strings to `t('ui.*')` keys | done | `ui` object with 69 keys in `messages/en.json`, `messages/ar.json`, `messages/de.json`, `messages/fr.json`; affected `.tsx` files call `tr('ui.<key>')`; `tsc --noEmit` exit 0; focused jest suites passed |

## Next - quality and audit gates

| ID | Task | Priority | Status | Acceptance evidence |
| --- | --- | --- | --- | --- |
| T-101 | Browser walkthrough of `/cadastral-workflow` demo on desktop and mobile viewport (requires approved synthetic authenticated session; local preview redirects to `/login`) | P0 | pending | Screenshots/notes for default run, each injected defect, advisory waiver/reopen, annotation error, PDF/DXF/CSV download open/parse |
| T-102 | Open exported PDF, DXF, LandXML and CSVs in a second application and compare lots, areas, CRS and labels | P0 | pending | Round-trip notes; any discrepancy either fixed or listed in `KNOWN_ISSUES.md` |
| T-103 | Audit every website page for broken links, wrong claims, misleading buttons, inaccessible controls and layout errors | P0 | partially done | Partial host-dev-server audit recorded in `KNOWN_ISSUES.md` ("Every-page website audit"); ~81 of 244 route patterns timed out during the run, and wrong-claim verification is still open |
| T-104 | Re-run Lighthouse after deploy to confirm KI-23..KI-31 fixes and measure the new demo route authenticated | P1 | partially done | Re-run done on live production (desktop+mobile, `/`, `/tools/area`, `/tools/topology-check`, `/map`, `/login`); KI-23..KI-31 fixes not confirmed because production does not include the working tree; CrUX field data and authenticated demo route still pending |
| T-105 | Surveyor-style review of first milestone wording and workflow realism | P0 | blocked | Subagent terminated with `Free usage limit reached`; re-run when provider capacity is available |
| T-106 | Review background repository-wide lint result and fix only issues caused by this task | P1 | pending | Lint output comparison and focused clean run |
| T-107 | Check A3 PDF at actual print size; verify scale, legibility and that draft watermark/status is visible | P1 | pending | Printed or print-preview check notes |
| T-108 | Review Cloudflare configuration for JS Detections/Bot Fight and Rocket Loader impact on Best Practices/TBT | P1 | pending | Operator changes or documented exception; re-run Lighthouse |
| T-109 | Repeat `/tools/topology-check` mobile Lighthouse run to confirm CLS 0.302; fix shifting block if stable | P1 | pending | Repeat runs and reserved layout height |
| T-110 | Address verified production accessibility/SEO defects: `/` photo-credit link underline, `/tools/area` table headers, `/map` indexing/canonical/bfcache decision | P2 | pending | Focused fixes with Lighthouse/accessibility evidence |
| T-111 | Reduce client JS/CSS on `/tools/area`, `/tools/topology-check` and `/map` (lazy OpenLayers, code split, unused CSS) | P2 | pending | Measured bundle and Lighthouse before/after on candidate |

## Next - engineering follow-up

| ID | Task | Priority | Status | Acceptance evidence |
| --- | --- | --- | --- | --- |
| T-201 | Persist cadastral demo projects, imports, annotations and reviewer decisions in existing project storage | P1 | pending | Owned project survives reload; audit trail; isolation tests |
| T-202 | Connect division/reconciliation UI to stored projects rather than synthetic-only component state | P1 | pending | Browser walkthrough with real stored synthetic project |
| T-203 | Validate candidate build and production promotion on existing `metardu-app` stack with rollback tag | P1 | pending | `docker:verify`, candidate smoke evidence, backup/recovery gate |
| T-204 | Extend subdivision to non-rectangular convex and vertex-traverse splits with tests | P2 | pending | Accuracy and topology tests; UI copy updated |
| T-205 | Add independent DXF/LandXML round-trip checks to CI | P2 | pending | Automated parser-based verification |
| T-206 | Define and execute field-accuracy test plan (`SURVEY_ACCURACY_TESTS.md` section C) | P2 | pending | Field dataset with known reference values and documented tolerances |

## Loading screen + Arabic RTL internationalization fix

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-401 | Make LoadingState.tsx self-translate via useLanguage (consistent, translated loading screen) | done | `src/components/shared/LoadingState.tsx` now reads `t('common.loading')` as default message |
| T-402 | Update all 7 route loading.tsx files to use consistent translated loading | done | `loading.tsx` for root, fieldbook, tools, process, map, dashboard, project/[id] all use FullPageLoading with no hardcoded English message |
| T-403 | Design-system contract and reusable skill from official guidelines (Carbon + Ant grid/spacing, Fluent 4px, HIG/M3 restraint) | done | `DESIGN.md` created from the real tokens in `src/app/globals.css` + `tailwind.config.ts`; reusable skill at `.opencode/skills/metardu-design/SKILL.md` |
| T-404 | Fix skip-link raw translation key on every page (rendered outside LanguageProvider) | done | `src/components/shared/SkipToContent.tsx` now uses `useTr()`; key `common.skipToContent` added to en/ar/de/fr; verified live in Arabic |
| T-405 | Translate the map workspace chrome (status bar, header, basemap bar, right dock, layers panel) and loading/error states | done | `map.*` + `toolUI` keys added to en/ar/de/fr; `MapStatusBar`, `MapWorkspaceHeader`, `MapRightDock`, `LayerControl`, `MapLoadingOverlay`, `MapClient`, `src/app/map/page.tsx`, engineering loading use them; live `/map` and `/tools/area` verified in Arabic at 390px; no RTL clipping, jest 68 tests + tsc pass |

## Next - i18n/design follow-up

| ID | Task | Priority | Status | Acceptance evidence |
| --- | --- | --- | --- | --- |
| T-406 | Translate remaining tool/workflow pages (topology-check, subdivision-generator, pricing, demo, etc.) - chrome is translated, page bodies still English on some routes | P1 | pending | Arabic body text on every public route at 390/1280 |
| T-407 | Sweep remaining hardcoded inline loading strings (~60 files found by grep) onto `common.loading`/skeletons | P2 | pending | grep returns no `Loading ...` literals in shared chrome |
| T-403 | Add head script in root layout.tsx to set dir/lang before paint (prevent RTL flash/cut-off) | done | `src/app/layout.tsx` adds `#metardu-dir-lang` head script setting `document.documentElement.lang`/`dir` from saved preference before body parses |
| T-404 | Add [dir="rtl"] CSS overrides in globals.css | done | `src/app/globals.css` RTL block mirrors loading brand, text alignment, and horizontal spacing utilities under `[dir="rtl"]` |
| T-405 | Complete Arabic translations in messages/ar.json (fix Thai bug, translate English strings) | done | Fixed Thai-language bug in `voiceDictation.stopDictation`/`listening`; translated all remaining English strings in `tools.*` descriptions, `toolUI.*`, `fieldMode.*`, `instrument.*`, `photoCapture.processing`, `nav.back/newProject/accountSettings`, `common.tryAgain/pageLoadFailed/reload` |
| T-406 | Translate hardcoded English in error.tsx and AppErrorBoundary.tsx | done | Both error boundaries now use `t()` for heading, body, buttons and links via new `common.tryAgain/pageLoadFailed/reload` keys |
| T-407 | Translate hardcoded English in NavBar.tsx ("Back", "New project", "Account Settings") | done | `t('nav.back')`, `t('nav.newProject')`, `t('nav.accountSettings')` |
| T-408 | Run type check / build / tests | done | `tsc --noEmit` clean; `next build` succeeded (with `--max-old-space-size=4096`); jest suites pass (135 tests across src/__tests__, fieldbook, cad-editor, admin) |
| T-409 | Commit all work | done | `9cb48486` (18 task files) + `e9f91858` (de/fr translations); unrelated pre-existing modifications left unstaged per KI-02 |

## i18n completion (all four languages)

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-410 | Complete German translations (nav.*, common.*) | done | `messages/de.json` now 476/476 strings, 0 missing |
| T-411 | Complete French translations (nav.*, common.*) | done | `messages/fr.json` now 476/476 strings, 0 missing |
| T-412 | Verify all four languages have 0 missing strings | done | en: 476/476, ar: 476/476, de: 476/476, fr: 476/476; missing-string script run |

## Phase 1 — CAD snapping engine

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-501 | Replace beacon-only pixel snapping with multi-type snapping engine | done | `src/lib/cad/cadSnapping.ts` — endpoint, midpoint, intersection, perpendicular, nearest, monument, grid, tangent, extension, coordinate |
| T-502 | Metre-based configurable tolerance (not screen pixels) when calibrated | done | `toleranceM` resolved via `metersPerPixel`; pixel fallback when uncalibrated; per AGENTS.md screen pixels never treated as survey units |
| T-503 | Integrate snapping into CADEditor with snap-type config + tolerance state | done | `CADEditor.tsx` uses `snapToGeometry`; `snapTypes` + `snapToleranceM` state (default 0.5 m) |
| T-504 | Unit tests for all snap types, tolerance modes, edge cases | done | `src/lib/cad/__tests__/cadSnapping.test.ts` — 23 tests, all passing |
| T-505 | Run type check / build / tests | done | `tsc --noEmit` clean; 174 tests pass across 16 cad suites |
| T-506 | Commit all work | done | `8125039b` — 4 files, snapping engine + tests + CADEditor integration |

## Phase 1 — CAD layer management

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-511 | Layer data model + default system layers (0, BEACONS, BOUNDARIES, ANNOTATIONS, REFERENCE, QC) | done | `src/lib/cad/cadLayers.ts` — CADLayer, CADLayerType, line weights/types, validation, sorting, default layers, Kenya cadastral template |
| T-512 | Layer association on geometry (beacons, boundaries, annotations) | done | `layerId` on CADBeacon/CADBoundary/CADAnnotation; `layers` + `activeLayerId` on CADDocument |
| T-513 | Layer management handlers (add/delete/toggle visibility/toggle lock/set color/move order/set active) | done | Generic functions in cadLayers.ts; delete repoints geometry to layer 0; refuses system/last layer |
| T-514 | Layer panel UI in properties sidebar (visibility, lock, active, color, line type, order, add/delete) | done | CADEditor.tsx layer panel; geometry filtered to visible layers; snapping scoped to visible layers |
| T-515 | Wire layers into document creation (page.tsx default doc, projectCadDocument.ts) | done | Both document creators now include buildDefaultLayers() + activeLayerId |
| T-516 | Unit tests for layer model and handlers | done | `src/lib/cad/__tests__/cadLayers.test.ts` — 26 tests, all passing |
| T-517 | Run type check / build / tests | done | `tsc --noEmit` clean; 200 tests pass across 17 cad suites |
| T-518 | Commit all work | done | `a0d6bd5b` — 6 files, layer management system + tests |

## Phase 1 — CAD geometry editing (complete)

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-521 | Geometry editing library (move, rotate, mirror, scale, trim, extend, split, join, fillet) | done | `src/lib/cad/cadGeometryEditing.ts` — pure immutable operations, metre-based measurements |
| T-522 | Geometry editing unit tests | done | `src/lib/cad/__tests__/cadGeometryEditing.test.ts` — 27 tests, all passing |
| T-523 | Geometry editing UI integration in CADEditor | done | Beacon panel (move/rotate/mirror/scale) + boundary panel (split/trim/extend/join/fillet) in properties sidebar |
| T-524 | Run type check / build / tests | done | `tsc --noEmit` clean; 227 tests pass across 18 CAD suites |
| T-525 | Commit all work | done | `d80c0814` — CADEditor.tsx geometry editing UI integration |

## Phase 1 complete

All Phase 1 items done:
- Precision drawing (pre-existing)
- Geometry editing (done — T-521 to T-525)
- Snapping (done — T-501 to T-506)
- Layer management (done — T-511 to T-518)
- Coordinate system integrity (pre-existing)
- Undo and redo (pre-existing)
- Reliable persistence (pre-existing)

## Phase 2 — Cadastral intelligence

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-601 | Reconciliation detectors library (exact/near duplicate polygons, duplicate parcel numbers, near-duplicate identifiers, duplicate points, degenerate rings, missing parcel numbers, interior overlaps, sliver gaps) | done | `src/lib/cadastral/reconciliation/` — pre-existing, 129 tests passing |
| T-602 | Scan orchestrator (`runCadastralReconciliation`) composing all detectors | done | `src/lib/cadastral/reconciliation/scan.ts` — pre-existing |
| T-603 | Access connectivity analysis (geometric contact vs legal access distinction) | done | `src/lib/cadastral/reconciliation/accessConnectivity.ts` — pre-existing |
| T-604 | Issue review (append-only reviewer decisions, blocking waiver guard) | done | `src/lib/cadastral/reconciliation/issueReview.ts` — pre-existing |
| T-605 | Subdivision workflow (end-to-end cadastral review draft) | done | `src/lib/cadastral/subdivisionWorkflow.ts` — pre-existing |
| T-606 | Interactive QA/QC workspace UI — dashboard stats, issue table, filtering | done | `src/components/cadastral/ReconciliationDashboard.tsx` — new |
| T-607 | Issue detail panel with spatial location, metrics, suggested resolution | done | `IssueDetailPanel` in ReconciliationDashboard.tsx — new |
| T-608 | Append-only issue review (review/waive/reopen) via applyIssueReviews | done | `IssueDetailPanel` review dialog — new |
| T-609 | Unit tests for QA/QC dashboard (rendering, issues, stats, empty state) | done | `src/components/cadastral/__tests__/ReconciliationDashboard.test.tsx` — 8 tests passing |
| T-610 | Route page for cadastral reconciliation QA/QC | done | `src/app/tools/cadastral-reconciliation/page.tsx` — new |
| T-611 | Run type check / build / tests | done | `tsc --noEmit` clean; 241 tests pass across 20 CAD + cadastral suites |
| T-612 | Commit all work | done | `5c9650a4` — 4 files, QA/QC workspace + tests |

## Blocked or externally gated

| ID | Task | Blocker |
| --- | --- | --- |
| T-301 | Docker runtime inventory (`npm run docker:verify`) | Shell Docker access failed (`Docker ps failed`); operator must check Docker access |
| T-302 | Production promotion and live smoke test | Depends on T-101, T-102, T-103, T-104 and promotion gate |
| T-303 | Legal/regulatory form acceptance | Requires licensed-surveyor and authority confirmation; out of scope for software claims |

## Phase 3 — Field-to-finish automation

Added: 2026-12-20

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-701 | Field-to-finish engine unit tests | done | `src/lib/engine/__tests__/fieldToFinish.test.ts` — 13 tests passing |
| T-702 | Enhanced engine: start/end feature commands (FB/FE markers) | done | Extended `src/lib/engine/fieldToFinish.ts` |
| T-703 | Enhanced engine: curve commands and curve fitting | done | Extended `src/lib/engine/fieldToFinish.ts` |
| T-704 | Enhanced engine: breakline support for terrain modeling | done | Extended `src/lib/engine/fieldToFinish.ts` |
| T-705 | Enhanced engine: offset features from reference lines | done | Extended `src/lib/engine/fieldToFinish.ts` |
| T-706 | Enhanced engine: uncertain connections flagged for review | done | `uncertainConnections` + `preview` in result |
| T-707 | Column-mapping import UI for arbitrary CSV/TXT | done | `src/components/cadastral/ColumnMappingImport.tsx` — new component |
| T-708 | Field-code library management UI (create/import/export/reuse) | done | `src/components/cadastral/FieldCodeLibraryManager.tsx` — localStorage load/seed fix, New Code form wired to add, edit mode fix, typed import/export, `FieldCodeLibraryManager.test.tsx` (4 tests pass) |
| T-709 | Drafting preview UI (preview geometry before committing) | done | Integrated into ColumnMappingImport.tsx preview step; preview now derived with `useMemo`, DXF export uses `fieldToFinishDXF`; `ColumnMappingImport.test.tsx` (3 tests pass) |
| T-710 | KML/GPX/GeoPackage import support | done | KML/GPX adapters and tests pass (`kmlGpxImport.test.ts`); KML/GPX load in the `/tools/field-to-finish` upload flow through `src/lib/import/kmlGpxFieldImport.ts` (WGS84 lon/lat projected to Arc 1960 / UTM Zone 37S). GeoPackage features now load with a lazy `sql.js` WASM reader in `src/lib/import/geopackageImport.ts` (gpkg_contents/gpkg_geometry_columns/attribute columns/WKB + GP header; EPSG:4326 and EPSG:21037; tile tables and unsupported SRS skipped with errors); `geopackageImport.test.ts` (8 tests), `kmlGpxFieldImport.test.ts`, and `ColumnMappingImport.test.tsx` cover the flow. Binary is copied to `public/wasm/sql-wasm-browser.wasm`; `next build` passed, SQL chunk/WASM are outside the initial route chunks, and a headless Chromium check on 127.0.0.1 loaded `/wasm/sql-wasm-browser.wasm` and previewed a synthetic point feature. Dependency choice documented in `KNOWN_ISSUES.md` |
| T-711 | Run type check / build / tests | done | `tsc --noEmit` clean; focused Jest suites pass (43 tests across field-to-finish, import adapters, cadastral UI, registry, route page); `next build` passed; full `tsconfig.tests.json` still has 20 pre-existing errors in unrelated CAD/report fixtures; changed test files are clean |
| T-712 | Commit all work | done | Committed with the Phase 3 field-to-finish changes |
| T-713 | Field-to-finish route, tool registry entry and UI tests | done | `src/app/tools/field-to-finish/page.tsx` (route + page test), `src/lib/tools/registry.ts` entry for `/tools/field-to-finish` and missing `/tools/cadastral-reconciliation` entry; `registry.test.ts` passes |

## Phase 4 — Professional deliverables

Added: 2026-12-21

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-901 | Automatic annotation generator with drawing anchors and preview | done | `src/lib/cadastral/professionalDeliverables.ts` builds deterministic lot labels (plot, parcel number, area), road reserve label and boundary point labels, plus resolved manual notes with anchors; demo shows the automatic annotation list. `buildAnnotationRegisterCsv` exports the register |
| T-902 | Reusable company template schema, validation and browser persistence | done | `normalizeCompanyTemplate` validates name/colour/lengths and section toggles; demo section 5 edits company name, address, contact, surveyor, registration, accent colour, footer note and plan-set sections, saved in `localStorage` under `metardu_company_deliverable_template` with a reset action |
| T-903 | Plan composer and vector plan-set PDF | done | `composePlanSetPdf` uses jsPDF vector output: plan sheet(s), cover with template and project details, parcel schedule, boundary schedule, annotation register, QA/QC checks, issue register, not-evaluated inputs and append-only reviewer decisions; optional sections follow template toggles. Tested with `pdf-lib` page counts |
| T-904 | Parcel schedules and manifest extensions | done | Existing lot-register and boundary CSV schedules retained; new annotation register CSV; manifest records company template, automatic/manual annotation counts, file byte lengths and draft notice |
| T-905 | Reliable DXF export | done | `exportProfessionalDxf` writes metre units, declared CRS layer (`DRAFT_EPSG_...`), parent boundary, lots, reserve, point layers, `LOT_LABELS`, `ANNOTATIONS`, title block and draft disclaimer; validates closed rings and CRS coordinate ranges; rejects non-Latin-1 text instead of corrupting it; round-trip parsed by `parseDXFFileContent` |
| T-906 | Projected GIS GeoJSON export | done | `exportProfessionalGeoJson` writes parent, lot and reserve Polygon features in declared projected CRS with CRS metadata, parcel/owner/area/access properties, annotation metadata and draft notice; no WGS 84 transform; tested coordinates and rings |
| T-907 | Wire professional deliverables into subdivision workspace and tests | done | `SubdivisionReviewDemo.tsx` adds plan-set PDF, projected GeoJSON and annotation CSV download actions plus company template controls; `professionalDeliverables.test.ts` (12 tests), `subdivisionWorkflow.test.ts` and `SubdivisionReviewDemo.test.tsx` pass (26 tests across the three suites) |
| T-908 | Run type check / build / tests | done | `tsc --noEmit` clean; focused test typecheck clean (20 pre-existing unrelated errors remain in full `tsconfig.tests.json`); focused ESLint clean; focused Jest 26/26 pass; `next build` exit 0 (`/cadastral-workflow` route built, 40.2 kB / 351 kB). No browser visual check or second-application round trip was run; limits recorded in `KNOWN_ISSUES.md` |
| T-909 | Commit all work | done | Committed with the Phase 4 professional deliverables changes |

## Phase 5 — Intelligent Assistant

Added: 2026-12-21

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-1001 | Typed surveying tool registry | done | `src/lib/assistant/toolRegistry.ts` defines six Zod-typed tools with category, risk (`read` / `compute` / `write`), approval flag, output validation and summary: `project.summary`, `survey.distanceBearing`, `survey.area`, `survey.settingOut`, `deed.interpret`, `project.reportDraft`. Read/compute tools reuse existing deterministic engines (`computeBearingAndDistance`, `coordinateArea`, `reconstructBoundary`); the write tool is marked `requiresApproval` and requires an owned project |
| T-1002 | Structured operation planning, validation and revalidation | done | `src/lib/assistant/deterministicPlanner.ts` maps explicit wording and explicit values to plan steps without inventing data; `src/lib/assistant/planner.ts` validates steps against the registry, computes risk/approval flags from trusted tool metadata, appends sequential audit events, and `revalidateSubmittedPlan` discards client-submitted risk flags, approvals, results and project objects before execution |
| T-1003 | Provider adapters | done | `src/lib/assistant/providers.ts` provides a deterministic local planner, an NVIDIA NIM cloud adapter (structured JSON plan proposal plus answer composition) and an offline WebGPU/LLM adapter, all with injected chat functions. `proposePlanWithProvider` validates proposals against the registry and falls back to deterministic planning with a recorded reason when the preferred provider is unavailable, returns no operations or proposes invalid tools/arguments |
| T-1004 | Approval mechanisms for writes | done | `project.reportDraft` never runs without an approval record. The execute API accepts explicit current-request approvals (`stepId`, `approver`, optional note), calls `approvePlanStep` server-side and requires the authenticated account plus approver name. No report insert occurs without approval. Approved drafts insert into `survey_reports` as `assistant_draft` / `draft` only for a project owned by the signed-in account, with HTML-escaped draft content and revision `Draft 0` |
| T-1005 | Project-aware assistance and auditability | done | `src/app/api/ai/assistant/route.ts` (`GET` / `POST`) requires auth via `apiHandler`, loads only owned projects with declared/legacy CRS resolution, returns the typed tool catalog and provider state, and logs assistant events to `audit_logs` (`assistant_plan` resource, plan id, step id, tool id, actor account and name, provider). `/assistant` now has an Operations desk tab (`src/components/ai/AssistantWorkspace.tsx`) with project context, request examples, plan review, per-step approval, run results, deed view and audit JSON export; the existing chat tab is retained |
| T-1006 | Deterministic deed interpretation | done | `src/lib/assistant/deedInterpretation.ts` extracts quadrant and whole-circle DMS bearings, metre/feet distances, parcel references and area mentions, builds a candidate local unadjusted geometry only when at least three complete metre calls exist, records warnings/uncertainties and confidence, and always includes a legal notice that this is not a legal interpretation, title opinion or boundary determination |
| T-1007 | Focused unit, route and component tests | done | `src/lib/assistant/__tests__/assistant.test.ts` (17), `src/app/api/ai/assistant/__tests__/route.test.ts` (11), `src/components/ai/__tests__/AssistantWorkspace.test.tsx` (2): 30 tests, all pass. Covers deed extraction, planner validation, approval gate, forged-plan rejection, ownership 404, audit persistence, NVIDIA fake-chat validation/fallback and UI approval/deed flows |
| T-1008 | Checks | done | Focused ESLint clean for all changed assistant files; `tsc --noEmit` exit 0; focused test typecheck has no errors in the assistant test files; focused Jest 30/30 across the three suites; `NODE_OPTIONS=--max-old-space-size=3072 npx next build` exit 0 (`/assistant` 4.57 kB / 131 kB, `/api/ai/assistant` 1.16 kB / 113 kB). No live browser, database or cloud provider check was run; limits are recorded in `KNOWN_ISSUES.md` |
| T-1009 | Commit all work | done | Committed locally with the Phase 5 intelligent assistant changes; limits are recorded in `KNOWN_ISSUES.md` |

## Reactive i18n + loading screen consistency pass

Added: 2026-12-21

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-801 | Make `tr()` reactive with `useTr()` (`useSyncExternalStore`); move hook to client module `src/lib/i18n/client.ts` so server components can import `tr()` | done | `src/lib/i18n/runtime.ts`, `src/lib/i18n/client.ts`; `tsc --noEmit` clean |
| T-802 | Persist language switch with cookie + `router.refresh()`; add cookie fallback in `detectLanguage()` | done | `LanguageContext.tsx`, `loadingText.ts` |
| T-803 | Wire landing, footer, navbar, mobile nav, login, notifications and docs shell to translated keys | done | `messages/*.json`: 695 keys, parity across en/ar/de/fr; 0 used keys missing |
| T-804 | Convert server pages to `getServerTranslator()` cookie translation | done | 25 server pages updated; JSX `<tr>` regression restored after codemod |
| T-805 | Replace remaining non-reactive module/class `tr()` calls with reactive `TranslatedText` or local hook | done | Error boundaries, dynamic loading fallbacks, helper arrays, print/column panels |
| T-806 | Unify loading screens: route `loading.tsx`, `LoadingState` wordmark, auth/checkout Suspense fallbacks | done | `tests/loading-state.test.tsx`, `login/page.test.tsx`, `NavBar.hydration.test.tsx`, `Footer.test.tsx`, `dashboard/page.test.tsx` pass |
| T-807 | Type check + production build | done | `tsc --noEmit` clean; `next build` exit 0 (compile, type check and route table passed; first attempt hit worker 0xC0000142, retry passed) |
| T-808 | Browser visual QA of Arabic/English switch and loading screens | verified-browser-synthetic | 2026-12-23 host `next dev` on `127.0.0.1:3100`: switching EN↔AR through the language menu (`عربي`→`English`→`عربي`) updated `/help` (client component) and `/docs/faq` (server refresh) without reload; `lang`/`dir` flipped and `scrollWidth === clientWidth` (no cut-off). `/docs` and `/map` rendered Arabic RTL with no overflow; map dock categories Arabic (استطلاع/التقاط/حساب/التوقيع/تصدير). Loading screens are covered by `tests/loading-state.test.tsx` (jsdom); no captured browser loading frame. Synthetic/browser only, not production/field proof |
| T-809 | Translate remaining help FAQ, map labels, dashboard body and docs content | partial | 2026-12-23: nested `ui.help` (15 Q/A + 8 categories, search/support), `ui.dash` (dashboard server body), `ui.docsIndex` (index + bottom CTA), `ui.docsFaq` (16 Q/A, categories, CTA) and `ui.mapDock` (Recon/Capture/Compute/Set Out/Layers/Export panels, project picker/badge, hints, ARIA) wired; en/ar/de/fr parity 1096 keys each, 0 missing/extra. Remaining English: other map panels (`CogoToolsPanel`, `IdentifyPanel`, etc.), notifications relative times, tool/article bodies and metadata titles (documented in `KNOWN_ISSUES.md`). `tsc --noEmit`, focused ESLint, focused Jest and `next build` pass |

## Integrated verification and weekly brief — 2026-12-22

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-1101 | Reconcile prior phase commits in current checkout | done-source | Phase 3–5 implementation, loading and locale changes integrated |
| T-1102 | Strengthen field import integrity | done-source | Strict finite coordinate parsing, draft review gate, preservation of source shape, distinct FB/FE groups, invalid spatial-feature refusal |
| T-1103 | Review assistant security | done-source | Default deterministic planner, explicit cloud choice, account-derived approval actor, retry-bound report ID |
| T-1104 | Compare independent CRS oracle | partial | Six PROJ 9.5.1 reference cases; PROJ 9.9.1 and observed control points remain pending |
| T-1105 | Separate survey markup prototype | done-source | `/tools/survey-markup`, distinct OpenLayers sources, browser-local scoped storage, filters, review status and GeoJSON export; authenticated browser check pending |
| T-1106 | Simulate 1,000 offline observations and interruption | verified-synthetic | `offlineResilience.test.ts` uses fake IndexedDB with actual storage/sync service and a simulated receipt endpoint; no loss or duplicates, replay preserved; real backend/device benchmark pending |
| T-1107 | Localized field-to-finish UI | verified-browser-partial | 127.0.0.1:3021, EN → AR → EN; localized headline/navigation/file controls; full all-route translation pending |
| T-1108 | Production deployment and field acceptance | pending | Public health works; Docker inventory unavailable and no independent recovery or field acceptance in this cycle |

## CAD round-trip, error-boundary i18n and pre-push lint cleanup — 2026-12-24

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| T-810 | Preserve CAD layer metadata in draft validation and keep coordinate snap opt-in | done | `cadDocumentValidation.ts` accepts optional `layers`/`activeLayerId` and per-feature `layerId` (legacy drafts stay valid); `CADEditor.tsx` defaults exclude `'coordinate'`. `tests/standalone-cad-workflow.test.tsx` + `src/lib/cad/__tests__`: 9 suites, 177 tests pass; app and test `tsc --noEmit` exit 0 |
| T-811 | Fix `AppErrorBoundary` i18n regression and clear changed-file lint gate | done | `AppErrorBoundary` uses `useTr()` + localized `common.assetLoadFailed` (en/ar/de/fr parity 1097 keys); `tests/appRecovery.test.tsx` 8/8; 339 changed `.ts/.tsx` files pass `scripts/lint-changed-files.mjs`; related Jest 37 suites/374 tests; security/schema/api-row gates pass. Synthetic/source verification only; production/field acceptance remains gated (`KNOWN_ISSUES.md`) |
