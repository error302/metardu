# METARDU Intelligent Surveying Workspace

Last updated: 2026-12-20

## Purpose

METARDU should be judged by complete professional surveying jobs, not by the number of
features or routes. The target is a workspace where a surveyor can carry one job from source
records and observations through computation, design, QA/QC, plan composition, export and
review without silently losing provenance, units, CRS or revisions.

A complete job means the surveyor can show:

- what was observed, by which method, in which reference frame and unit;
- what was computed or constructed, with revision and reviewer traceability;
- which checks ran, which inputs were not evaluated and which exceptions remain open;
- which outputs were produced and where they were independently checked;
- what remains a draft for professional review rather than a legal or field certainty.

## Product position

METARDU is an intelligent workspace layer over the existing OpenLayers, project, field,
engineering, cadastral and export architecture. It is not a generic chatbot and it does not
replace existing engines, data stores or user work. Assistance is useful only when it operates
on declared job data and returns inspectable, testable results.

The first concrete job slice is cadastral subdivision review. Other job families - topographic
capture, engineering corridors, deed/plan composition, field-to-finish and records QA - follow
the same pattern: source import, declared CRS, deterministic computation, exception detection,
reviewer decisions, composition, export and QA/QC evidence.

## Non-negotiable rules

1. Never fabricate coordinates, areas, observations, field accuracy, equipment performance,
   legal ownership or regulatory compliance.
2. Authoritative geometry is in a declared projected working CRS in metres. Web Mercator is
   not used for survey calculations.
3. Source observations and properties are preserved; conversion, splitting or rounding must be
   declared and must not rewrite source records silently.
4. Reconciliation reports exceptions. It never renumbers, merges or waives records silently.
5. Blocking exceptions require corrected source records and a fresh scan. Reviewer decisions
   are append-only records of who acknowledged or waived an advisory exception, when and why.
6. All generated drawings and schedules in this milestone are drafts for professional review.
7. Existing uncommitted work and production runtime state are preserved. No duplicate preview
   containers, no blanket Docker cleanup, no mutation of applied migration hashes.

## What exists after the first milestone

- Deterministic cadastral reconciliation scan with stable issue ids for duplicate geometry,
  identifier collisions, missing numbers, degenerate rings, interior overlaps and sliver gaps.
- Geometric access-contact inspection (contact graph only; no legal right-of-way inference).
- Append-only issue review decisions with a blocking-waiver guard.
- End-to-end synthetic subdivision workflow module combining project CRS validation, boundary
  CSV import, projected GeoJSON parcel import, equal-area subdivision, lot register assignment,
  annotations, output templates, schedules, PDF/DXF/LandXML/data exports and a QA/QC report.
- Interactive synthetic demonstration inside `/cadastral-workflow` that runs the real workflow
  in the browser, injects comparison defects, records advisory waivers, and prepares draft
  downloads.
- Focused automated tests for the workflow, detectors, access contact, issue review and demo UI.

## What does not exist yet

- Deployment of the first milestone to production.
- Browser walkthrough, every-page audit and Lighthouse/Core Web Vitals evidence for this work.
- Persistence of demonstration projects, imports, annotations or review decisions into the
  production project database.
- Field-accuracy validation, statutory compliance certification or registry integration.
- Full irregular-parcel subdivision, deed drafting, AI-assisted plan review and field-to-finish
  automation across all job types.

## How progress is reported

Each milestone is reported against `WORKFLOW_ACCEPTANCE_MATRIX.md` and measured by a complete
job path with evidence. Feature counts (routes, components, tests) are context only and are
never presented as job completion.

## 2026-12-22 integrated checkpoint

The requested implementation sequence has source-level work through Phase 5. The existing Phase 1–5 commits were reconciled into the current checkout; this remains a partial professional workspace. See `WORKFLOW_ACCEPTANCE_MATRIX.md` for the distinction between draft tools and complete project workflows. The new field-to-finish import tool, cadastral deliverables and assistant operations desk are discoverable in the application. The weekly brief adds a browser-local survey markup prototype, an independent numeric CRS oracle and a simulated offline delivery scale test. Phases 6–8 and the production/field acceptance gates remain open.
