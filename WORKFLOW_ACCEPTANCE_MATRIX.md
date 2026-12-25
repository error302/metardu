# Workflow Acceptance Matrix

Last updated: 2026-12-20

Status legend:

- `verified-source`: implemented and covered by focused automated tests/type checks.
- `partial`: module behavior verified, but interactive surface or downstream check is incomplete.
- `pending`: not yet verified.
- `not-claimed`: outside current evidence; no claim made.

## First milestone - complete cadastral subdivision demonstration

| # | Acceptance step | Implementation | Evidence | Status |
| --- | --- | --- | --- | --- |
| 1 | Create cadastral project with job metadata | `subdivisionWorkflow.ts` project record (id, name, job, revision, CRS, date, preparer, draft status) | `subdivisionWorkflow.test.ts` | verified-source; not persisted (KI-10) |
| 2 | Import points / parcels | Boundary CSV import and projected GeoJSON parcel import with source properties and errors | `subdivisionWorkflow.test.ts` | partial: both module-verified; demo exposes boundary textarea and preset comparison parcels, not arbitrary GeoJSON upload |
| 3 | Configure CRS | Declared projected metre CRS required; geographic CRS and out-of-range coordinates rejected; CRS propagated to outputs | Workflow tests, DXF/LandXML assertions | verified-source |
| 4 | Construct parcels | Equal-area subdivision via existing `parcelReview`; 4 x 450 m2 lots and 600 m2 road reserve from 60 x 40 m rectangle | Workflow and export tests | verified-source |
| 5 | Assign identifiers / ownership | Lot register with parcel number, owner text, block; normalized duplicate identifiers rejected | Workflow tests | verified-source (caller-supplied, not registry title) |
| 6 | Compute areas | Plot areas, hectares, boundary schedule, reserve and gross reconciliation | Workflow test totals and schedule rows | verified-source |
| 7 | Detect injected duplicates / overlaps / gaps / missing / degenerate | Reconciliation detectors + demo defect toggles | Detector tests, benchmark test, workflow test, demo UI tests | verified-source |
| 8 | Inspect access connectivity | Contact graph against road reserve; all 4 lots directly connected; stranded reporting supported | `accessConnectivity.test.ts`, workflow test, demo UI test | verified-source (geometric contact only) |
| 9 | Resolve approved issues | Append-only review/waive/reopen; blocking issues cannot be waived in demo; rejected decisions shown | `issueReview.test.ts`, workflow test, demo UI test | verified-source |
| 10 | Annotate | Target validation for project/boundary/plot/vertex; invalid target reports error; demo add form | Workflow test, demo UI test | partial: validation and QA data verified; annotations not rendered into PDF/DXF |
| 11 | Apply output template | `cadastral-review-draft` and `subdivision-scheme-draft` change title, status wording and manifest | Workflow test, demo select | verified-source |
| 12 | Generate schedule and printable plan | Boundary and lot register schedules; A3 draft PDF generation | Workflow/export tests; demo shows layout/checks | partial: print-size and visual fidelity pending (KI-08) |
| 13 | Export PDF / DXF / data | PDF, boundary CSV, lot register CSV, DXF, LandXML, QA/QC JSON, manifest; demo download buttons | Export test, mocked-download UI test | partial: generation verified; real-browser download and second-app round trip pending |
| 14 | Produce QA/QC report | Structured `QaQcReport` with checks, totals, issues, access, annotations, limitations and draft readiness | Workflow test, demo summary UI | verified-source |

### Milestone gate summary

- Source implementation: **complete for the tested scope**, with 12 suites / 135 tests passing
  and app/test type checks passing.
- Browser demonstration verification: **pending** (auth-gated route; no approved synthetic
  session used).
- Every-page review: **blocked** (subagent hit `Free usage limit reached`; no evidence produced).
- Lighthouse/Core Web Vitals: **measured for live production lab only**; production does not
  include this uncommitted milestone, no CrUX field data, no authenticated-route measurement.
  Findings recorded as KI-23..KI-31; no speed or production-readiness claim is made.
- Production promotion: **pending**.
- Field accuracy / legal acceptance: **not claimed**.

## Broader intelligent-workspace workflow matrix

| Job family | Desired complete job outcome | Current coverage | Status |
| --- | --- | --- | --- |
| Cadastral subdivision review | Source boundary + register -> construct -> detect -> review -> annotate -> plan/schedule/export -> QA report | First milestone modules + browser-local synthetic demo | partial (source done; persistence/browser QA pending) |
| Existing parcel / deed reconstruction | Reconstruct deed geometry, compare to source, export reviewed deed plan | Existing COGO/deed-plan/parcel tools reused; integrated workflow not re-verified this cycle | not re-audited |
| Topographic field-to-finish | Observations -> adjustment -> surface/contours -> checked plan and data | Existing field/traverse/contour tools present; no new end-to-end acceptance run in this cycle | not re-audited |
| Engineering corridor | Control + alignment + sections -> quantities -> setting-out -> as-built review | Existing road workspace modules and pilot notes; new cycle only read prior pilot doc | not re-audited |
| Records QA/QC | Import multi-source parcels, reconcile conflicts, reviewer queue, audit trail | Reconciliation detectors and append-only decisions now exist; persisted queue is pending | partial |
| Plan composition | Template/scale/label rules, title block, annotations, print checks | Existing A3 draft export and two workflow templates; annotation rendering and print checks pending | partial |
| Bounded AI assistance | Explain issues, draft notes, locate records, never fabricate measurements or approvals | Not implemented in this milestone | not-claimed |

## Required evidence before any production-ready claim

1. Real-browser walkthrough of the claimed job path, desktop and mobile.
2. All website pages inspected; fixed defects retested.
3. Lighthouse and Core Web Vitals measurements recorded with environment and interpretation.
4. Exported files opened in a second application and compared quantitatively.
5. Production runtime inventory and promotion evidence using the existing stack.
6. Clear statement of remaining limits from `KNOWN_ISSUES.md`.

## 2026-12-22 integrated workflow checkpoint

| Workflow | Evidence | Gate |
| --- | --- | --- |
| Field-to-finish draft | File/library UI, strict mapping, geometric conversion, generated preview and DXF unit/component tests; public English/Arabic UI inspected | Partial: persistent job, actual export round trip and field validation pending |
| Professional deliverables | Vector PDF and layered DXF / projected GeoJSON source tests | Partial: actual printed-scale and second-application checks pending |
| Assistant | Typed tool, ownership/approval, deterministic calculation and route/component tests | Partial: authenticated database and policy acceptance pending |
| Survey markup | Separate OpenLayers reference and issue sources, storage/export validation unit test | Prototype: authenticated UI and project sharing/persistence pending |
| Offline collection | 1,000 local simulated observations, expired delivery claim, replay and raw metadata verified | Synthetic only: real backend/device retry benchmark pending |
| CRS | Six independent numeric PROJ 9.5.1 cases, explicit operation warnings | Partial: requested PROJ 9.9.1 and observed-control checks pending |
