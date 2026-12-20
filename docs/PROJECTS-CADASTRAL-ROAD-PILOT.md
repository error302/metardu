# Project and survey delivery review · 13 December 2026

## What changed in source

Collect offers a project list and an explicit resume action. Change project clears the active link and previous workflow. A linked job must pass the project picker before capture. The register exposes branding, archiving and restoration. Free allows three owned projects, including archived projects. Paid plans have no project count cap. The dashboard hides archived projects and removes deletion controls for shared projects. Archiving changes register visibility and retains the underlying job. It does not revoke access or stop pending offline deliveries.

Use a cadastral project's Deliver stage with a declared metric grid and ordered adjusted stations, or open Tools → Area, enter ordered grid coordinates and calculate. Select one plot or an equal-area split. Export the A3 plan and boundary CSV together. The CSV repeats the plot area on each leg. Sum one area per plot. Existing point names are retained when supplied. Generated P identifiers and parcel references are provisional. Check their correspondence to actual beacon evidence.

The synthetic 60 × 40 m rectangle produced one 2,400 m² plot and four 600 m² plots. An independent calculation from the exported coordinates checked closed point sequences and areas. A tapered boundary test checks both cutting directions, reversed winding and an explicit closing vertex. The split tolerance of 0.0001 m² is numerical and says nothing about field accuracy.

Only straight north–south or east–west cuts across a convex single ring are supported for subdivision. For a grid-aligned rectangle, specify a south or west access strip and minimum frontage. No rights of way, easements, external connections, planning rules or consent are inferred. The road example deducts 600 m² from 2,400 m², leaving four lots of 450 m². Another example splits a trapezoid into four lots of 560 m² with varying widths. Values are grid measurements. The drawings require independent review.

## Drawing basis and file checks

The [Survey Regulations published by the Land Surveyors Board](https://portal.lsb.go.ke/media/Resource/resource_2025-11-06%2008%3A36%3A29.278131%2B00%3A00/The_Survey_Regulations_1994.pdf#page=26) informed the scale selection, reference grid, grid north, boundary annotation and precision choices. See regulations 84 and 86–95. Printed lengths and coordinates use two decimal places. Areas use unrounded input geometry. Coordinate rounding may change a reconstructed bearing. Read the digital schedule for additional precision. The worksheets do not assign official numbers, supply missing abuttals, establish a cadastral datum or replace the Director's forms. Confirm the applicable edition before filing.

The five-station sample uses the demo Bowditch adjustment and retains MB1 through MB5. The printed area is 3.282 ha. An independent CSV check reproduced 32,820.9641 m². An ezdxf audit reported zero errors and zero fixes. The five closed-polyline vertices matched the LandXML point coordinates after accounting for axis order. This check covers linework, not a native parcel registry or a round trip through Civil 3D.

The road schedule carries a digest of the project, reference and road inputs. Changing a horizontal endpoint in a test with bound sections suppressed those stale targets and quantities. The test reach is 20 m long with a 7 m² constant cut section and 140 m³ total cut. A downloaded PDF cannot be recalled automatically. Reconcile the revision before using a printed sheet.

## Before releasing

- On the isolated synthetic service, create two projects under an eligible test account. Open A, collect, switch to B, reload and confirm that A's drafts and observations remain separate. Check an unavailable deep link and an offline road plan. Verify the Free limit and a shared user's permissions.
- Export and back up the disposable fixture, cancel deletion once, then delete only the fixture. Check the register, audit result, related records and queued device writes. The current automated test covers cancellation and a rejected request. No customer deletion was attempted.
- Test paid upload, replacement, removal, account switching and expiry on an authenticated device. Compare each exported page with the Free version. Check logos on maps, computation sheets, contour PDFs and parcel plans. Network failures can fall back to the Free mark. Audit the remaining SVG, CAD, report and print paths separately.
- Check mobile and desktop usability, including the fixed confirmation dialog and long job names. Review an A3 physical print at actual size. Confirm the 80 mm scale bar and independent plot dimensions. Keep approval, datum and review warnings regardless of subscription.
- Run the repository's Docker checks, backup and recovery gates before promoting a single candidate. Repeat the export checks against the deployed revision.

## Proposed road pilot

Use a synthetic two-kilometre rehabilitation corridor. Set 20 m as a test interval, with extra sections at a culvert, junction, crest and abrupt terrain changes. The supervising engineer sets the actual interval, accuracy, scales and acceptance criteria for each contract. [KeNHA's RREDP terms of reference](https://kenha.co.ke/wp-content/uploads/2026/01/KeNHA-2928-2026-TERMS-OF-REFERENCE_RREDP-.pdf) illustrate the breadth of a corridor assignment.

| Stage | Crew action | Evidence to hand over |
| --- | --- | --- |
| Control | Record benchmarks, reference frames, geoid, units, instrument checks and independent closures | Control register, adjustment and rejected observations |
| Existing road | Capture chainage, signed offset, level, feature code, photos and source observation ID | Centreline, edges, shoulders, drains, utility crossings and survey gaps |
| Terrain | Review breaklines, culvert inverts and surface triangles before generating contours | Existing-ground model, plan and longitudinal profile, cross-sections, drainage and reserve overlays |
| Construction | Lock an approved alignment revision, issue station offsets and design levels, then measure independently | Setting-out sheets, cut and fill by chainage, as-built deviations and exceptions |
| Delivery | Reopen exports in a second application and compare selected stations, elevations and quantities | Indexed PDF, CSV, DXF and LandXML package with issue register and review signatures |

The existing chainage, corridor, cross-section, setting-out, earthworks and as-built tools are starting points. The road workspace links field planning, alignment, sections, target schedules, quantity review and as-built checks. Finish carrying the same revision through field issue and all receiving systems. Demonstrate that a changed design invalidates affected stakeout sheets and quantities. Check signed offsets on both sides of a curve, reversed alignment, missing sections and a duplicate offline sync. A missing section must not silently contribute zero volume.

## International rollout priorities

1. Carry horizontal and vertical reference, epoch where applicable, units, scale factor and transformation provenance from observation to export. Block unexplained conversions.
2. Version country and contract profiles separately. Keep feature dictionaries, station notation, languages, tolerances, title blocks and approval roles configurable. Require local review before advertising compliance.
3. Preserve source point IDs, evidence, revisions and review signatures. Test archive and recovery before expanding destructive actions. Check owner-scoped offline recovery on real devices.
4. Test interchange on the same reference corridor in two independent survey or CAD systems. Publish round-trip differences and unimplemented fields. Pilot with one Kenyan team and a second team using a different grid and unit convention.

## Source verification on 13 December 2026

The focused run passed 342 tests across 46 suites. Application, test and tool type checks passed. The native road recovery suite was skipped. Running it separately failed because the isolated metardu_runtime_verify database was absent. Production health checks passed. These results cover source and synthetic examples only.

The sample pack includes a single rectangle (Plots-1), four equal lots (Plots-4), an irregular boundary (Plots-5), four tapered lots (Plots-9), a separate access reserve (Plots-access) and the homepage traverse (Plots-demo). File suffixes identify examples, not registered plot numbers. Review the drawings at actual print size. All examples require professional review before use.
