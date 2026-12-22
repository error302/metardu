# Survey Accuracy and Correctness Tests

Last updated: 2026-12-20

This document separates numeric consistency checks, synthetic geometry tests and field accuracy
tests. Passing any section here is not evidence of field accuracy, equipment performance,
regulatory compliance or registry acceptance.

## A. Implemented automated checks (synthetic / numeric)

| Area | Test intent | Evidence / location | Status |
| --- | --- | --- | --- |
| Area reconciliation | 4 equal lots from a 60 m x 40 m grid rectangle: net 1800 m2, gross 2400 m2, each lot 450 m2 | `subdivisionWorkflow.test.ts`, `parcelReview` implementation | pass |
| Road reserve deduction | 10 m x 60 m = 600 m2 reserve; net + reserve = gross within 0.0001 m2 | `subdivisionWorkflow.test.ts` QA totals | pass |
| Numeric tolerance labeling | 0.0001 m2 is a computational consistency threshold, not survey accuracy | Code comments, QA wording, docs | documented |
| CRS fail-closed | Rejects geographic CRS (`EPSG:4326`) and out-of-range boundary coordinates | `subdivisionWorkflow.test.ts` | pass |
| CRS provenance | Declared CRS retained in plan, DXF layer/text, LandXML `epsgCode`, QA report and manifest | `subdivisionWorkflow.test.ts` exports; `parcelExchange.ts` | pass |
| Boundary CSV import | Supports `name,easting,northing` and `easting,northing`; rejects bad rows | `subdivisionWorkflow.test.ts` | pass |
| Projected parcel GeoJSON import | Preserves source properties and coordinates without transformation; reports invalid geometry | `subdivisionWorkflow.test.ts` | pass |
| Duplicate identifier rejection | Rejects lot registers whose parcel numbers collide after canonical normalization | `subdivisionWorkflow.test.ts` | pass |
| Exact duplicate polygon | Same polygon with different encoding/source triggers rule | fixture + topology/benchmark tests | pass |
| Near duplicate polygon | 0.004 m shift triggers advisory similarity rule | fixture + benchmark tests | pass |
| Duplicate parcel number | Same normalized number on different geometry triggers blocking rule | fixture + benchmark tests | pass |
| Near identifier | Leading-zero/case/separator variants produce advisory suggestions, not equality rewrites | fixture + identifier tests | pass |
| Missing parcel number | Null/blank number triggers blocking rule | topology tests, demo test | pass |
| Degenerate ring | Single-vertex/repeated point ring triggers blocking rule | topology tests, demo test | pass |
| Interior overlap | Overlapping interior area triggers blocking rule; duplicate pairs excluded | topology tests, demo test | pass |
| Sliver gap | Narrow gap below configured width triggers rule; tolerance configurable | topology tests, demo test | pass |
| Stable issue ids | Same rule/version/sources/discriminator yields same id; changed discriminator changes id | reconciliation tests | pass |
| Not-evaluated reporting | Inputs the scan cannot judge are listed, never counted as passed | benchmark/workflow tests | pass |
| Access connectivity | Constructed lots touching road reserve are directly connected; no-candidate inputs yield none; non-contact isolation reported | `accessConnectivity.test.ts`, workflow test | pass |
| Blocking waiver guard | `review`/`waive` on blocking issue rejected unless explicit `allowBlockingWaiver`; demo never offers it | `issueReview.test.ts`, `subdivisionWorkflow.test.ts` | pass |
| Append-only review | Reviewer actions do not mutate issue input arrays; `reopen` clears status for that scan only | `issueReview.test.ts` | pass |
| Annotation validation | Unknown plot/vertex targets produce reported annotation errors and block draft readiness | `subdivisionWorkflow.test.ts`, demo test | pass |
| Export serialization | PDF starts `%PDF-`; DXF carries `DRAFT_EPSG_21037`; LandXML carries declared `epsgCode`; CSV/JSON parse; manifest byte lengths match | `subdivisionWorkflow.test.ts` | pass |
| Determinism | Workflow is pure for identical input in test environment (no clock/random dependency in planning pass) | code structure, repeated test runs | pass |

## B. Checks requiring independent application or human review (pending)

- Open exported A3 PDF at actual print size; confirm visibility of draft status, scale bar or
  declared scale, lot labels, areas and title block.
- Open DXF in a second CAD application; compare closed boundaries, vertices, layer names and
  areas to the schedule.
- Open LandXML in a second survey/CAD application; compare declared CRS, point coordinates,
  axis order and parcel areas.
- Verify CSV schedule rows reconcile with plan areas when filtered and summed per plot.
- Test browser demo on desktop and mobile, including download behavior in an ordinary browser
  profile (the component test mocks blob download).

## C. Field accuracy and geodetic test plan (not yet executed)

Field tests must be scoped and witnessed by a competent surveyor with declared equipment,
reference frame, epoch, method and tolerances.

| Test | Example procedure | Required evidence |
| --- | --- | --- |
| Control / GNSS baseline | Observe a known baseline with two receivers; compare baseline length and ellipsoidal height changes | Instrument calibration, observation logs, independent known coordinates, residual table, declared tolerance |
| Traverse closure | Run a closed traverse with total station; compare raw closure, adjusted coordinates and independent check points | Field book / raw observations, reduction and adjustment report, closure ratio, checked points |
| Grid vs ground | Compute combined scale factor for the job area; compare grid distances/areas against ground values | CRS/geoid metadata, elevation factor, point scale factor, transformation provenance |
| CRS transformation | Convert known control coordinates between declared CRS pairs; compare with authoritative transformation | EPSG operation metadata and residual differences |
| Leveling / vertical datum | Close a level loop and compare against known benchmark | Raw readings, closure, datum/geoid definition, tolerance |
| Point/beacon verification | Recover independent marks and compare computed vs observed positions | Field notes, beacon evidence, discrepancies, reviewer sign-off |
| Subdivision stakeout | Set out computed plot corners in the field and compare with plan coordinates | Stakeout sheets, observed coordinates, differences, reviewer sign-off |
| Export round-trip | Export from METARDU, reopen in second application, compare areas/coordinates/labels | File checksums, second-app report, discrepancy list |

No field dataset has been run against the first milestone in this cycle. Until section C is
completed, the workspace carries only synthetic numeric and geometry evidence.

## D. Independent coordinate oracle and offline transport benchmark (2026-12-22)

`src/lib/geo/__tests__/transformIntegrity.test.ts` compares six synthetic WGS 84 positions against pyproj's installed PROJ 9.5.1 EPSG database, including zones 37N/37S, 31N, 56S and Arc 1960 / UTM 36S and 37S. A 0.02 m numeric agreement threshold applies to like-for-like operations; the Arc 1960 case explicitly selects inverse EPSG:1122 (35 m published operation accuracy). This demonstrates numerical compatibility rather than measurement or legal accuracy. PROJ 9.9.1 and PROJ-data 1.26 were released 15 December 2026 (https://proj.org/en/stable/download.html); that version and verified physical control are still required for the requested upgrade evaluation. No production dependency version was changed.

`offlineResilience.test.ts` records 1,000 source observations in simulated IndexedDB, reopens the storage, simulates a previously committed delivery with an expired claim, runs bounded sync passes and checks every original measurement/accuracy field, receipt count and empty queue. The transport backend is simulated; a real isolated backend and physical device must repeat the benchmark before field acceptance.
