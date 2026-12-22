# Architecture Decisions

Last updated: 2026-12-20

## AD-01 - Job-first workspace over feature count

**Decision:** Organise and report progress around complete surveying jobs with evidence.
Existing features are reused as building blocks and are not duplicated as parallel engines.

**Consequences:** New UI must compose real engines and expose their limits; feature screens
without a closed job path are not reported as milestone completion.

## AD-02 - Planar working-CRS metres for cadastral computation

**Decision:** Cadastral reconciliation and subdivision run on input coordinates in the caller's
declared projected CRS in metres. No Web Mercator and no silent transformation.

**Consequences:** Geographic or non-metre CRS inputs fail closed. Exports carry the declared CRS
and LandXML/DXF writers verify it. Ground-vs-grid scale factors remain explicit user review.

## AD-03 - Reconciliation reports; review decisions are append-only

**Decision:** Detectors return immutable issues with stable ids. Reviewer `review`, `waive` and
`reopen` actions are stored as appended decisions with reviewer, reason and timestamp.
Blocking issues cannot be reviewed or waived away by default; an explicit `allowBlockingWaiver`
option exists only for supervised cases.

**Consequences:** Issue lists can be re-evaluated without mutating source data. Rejected
decisions stay visible. The interactive demo does not expose a blocking waiver.

## AD-04 - Duplicate pairs excluded from overlap and sliver-gap reports

**Decision:** Pairs already identified as exact/near duplicate source representations are not
also reported as overlaps or sliver gaps.

**Consequences:** Avoids double-counting one source problem as several unrelated topology
faults. Other non-duplicate geometry still flows to topology detectors.

## AD-05 - Geometric access connectivity only

**Decision:** Access inspection builds a deterministic contact/adjacency graph between parcel
rings and declared access regions (including a constructed road reserve).

**Consequences:** Reports direct access contact and stranded parcels, but never infers legal
rights of way, easements, public-road status or planning compliance.

## AD-06 - Pure planning workflow separated from serialization

**Decision:** `runCadastralSubdivisionWorkflow` is deterministic and synchronous;
`exportSubdivisionDeliverables` is async and handles PDF/DXF/LandXML/CSV/JSON serialization.

**Consequences:** Detection, QA and UI summaries are cheap and testable without PDF or CAD
libraries; export failures surface separately. Template selection is a pure lookup over
`SUBDIVISION_TEMPLATES`.

## AD-07 - Browser-local synthetic demo integrated into existing workflow page

**Decision:** The first interactive demonstration is a client component attached to the
existing `/cadastral-workflow` page, using real workflow modules and client-side downloads.

**Consequences:** No new backend endpoint, container or preview stack is required for the
milestone. State is intentionally not persisted to the database in this step; that remains a
later phase. The page's existing checklist and links are preserved.

## AD-08 - Explicit draft status and limitation copy in every output

**Decision:** All outputs use draft labels (`DRAFT FOR PROFESSIONAL REVIEW`,
`WORKING DRAFT - NOT FOR FILING`), carry limitations in QA/QC data and manifest, and call
supplied owner text/parcel numbers review data rather than registry facts.

**Consequences:** Prevents overclaiming; reviewers must still verify authoritative records and
file formats in downstream systems.

## AD-09 - Verification and runtime preservation per AGENTS.md

**Decision:** Use existing `metardu-app` stack and `npm run docker:verify` for runtime checks;
no new preview containers or extra Buildx builders; no blanket prune; preserve localhost CAD
training drawing and unrelated dirty work.

**Consequences:** This cycle performed source verification only. Docker access was unavailable
from the shell, so runtime and production promotion gates remain pending.

## AD-10 — Isolate field issue markup from reference geometry

The markup prototype uses distinct OpenLayers vector sources: an imported WGS 84 read-only reference and a separate editable issue collection. Only the latter enters account-scoped browser storage and its GeoJSON export. Each issue records author, creation date, category and review status. The prototype does not write project or parcel data, sharing requires an explicit export, and project-scoped server persistence remains a later verified milestone.

## AD-11 — Bound assistant and spatial import changes

Cloud planning requires an explicit provider choice. The deterministic planner is the default, and the resulting answer is composed deterministically. Draft report IDs bind the authenticated account/project, plan and exact draft content to avoid duplicate writes after retry. Spatial field imports use the existing CRS authority; the supported GeoPackage SRS/zone limits and EPSG:1122 caveat are disclosed. DXF export is a reviewed draft action.
