# Implementation Roadmap

Last updated: 2026-12-20

The roadmap is measured by complete jobs with evidence, not by route or feature counts. Every
phase has an exit gate; later phases do not retroactively turn synthetic or draft results into
production or legal certainty.

## Phase 0 - Baseline and preservation (complete for this cycle)

- Audited repository, branch, HEAD and live site availability.
- Confirmed eight tracking documents were missing and created them.
- Preserved pre-existing dirty work; avoided duplicate previews/containers and Docker cleanup.
- Exit gate met: baseline recorded in `CURRENT_STATE_AUDIT.md`.

## Phase 1 - First cadastral-subdivision milestone in source (implemented, browser QA pending)

Scope:

- Declared projected CRS, boundary and projected parcel imports.
- Equal-area subdivision with optional road reserve and lot register.
- Reconciliation defects: duplicates, overlaps, sliver gaps, missing numbers, degenerate rings.
- Geometric access connectivity.
- Append-only reviewer decisions with blocking guard.
- Annotations, template, schedules, PDF/DXF/LandXML/data export and QA/QC report.
- Browser-local synthetic demonstration at `/cadastral-workflow`.

Exit gate:

- Focused unit/component tests pass. (Met: 12 suites, 135 tests.)
- Type checks pass. (Met at source level.)
- Demo usable in an ordinary browser session with downloads checked. (Pending.)
- Every-page review and Lighthouse/Core Web Vitals audit run and recorded. (Pending.)

## Phase 2 - Production promotion of the first milestone (pending)

- Review migration compatibility and backup/recovery evidence per `AGENTS.md`.
- Build one candidate image using the existing `metardu-app` stack; no extra preview stack.
- Verify `/cadastral-workflow` on the candidate with a synthetic project only, checking desktop,
  mobile and print-sized PDF output.
- Promote with a reusable candidate tag and verified current-production rollback tag.
- Re-run production health and focused smoke checks after promotion.

Exit gate: deployed revision matches tested source and documented rollback exists.

## Phase 3 - Persistent cadastral projects (next engineering priority)

- Store projects, boundary sources, imported parcels, lot register, annotations and issue
  decisions in the existing project/database architecture with ownership checks.
- Keep source revisions and append-only review history; never overwrite applied records.
- Reuse existing auth/tenant/project validation instead of creating a parallel store.
- Add transactional import/edit safeguards and audit trail coverage.

Exit gate: surveyor can create, reload, edit and export one synthetic cadastral project
end-to-end with ownership isolation proven.

## Phase 4 - Review and QA/QC workspace depth

- Review queue UI for real stored issues; filters by rule, block, severity and status.
- Explain each issue with source records, measurements and next action.
- Batch review for advisory issues only; blocking issues always require corrected source plus
  fresh scan.
- Clear not-evaluated reporting and exportable audit trail.
- Additional detectors for boundary closure, self-intersection, hole containment and
  multi-block reconciliation as contracts are defined.

Exit gate: an independent reviewer can reproduce the issue list and decisions from stored data.

## Phase 5 - Field-to-finish and engineering job paths

- Carry control, GNSS/total-station observations, adjustment metadata and revision provenance
  through computation, design and export.
- Complete road/corridor revision invalidation, cross-section completeness and setting-out
  reconciliation tests.
- Add field-note and evidence linkage to produced plans.

Exit gate: at least one surveying job path from observation to reviewed deliverable is proven
with independent checks, not only synthetic geometry.

## Phase 6 - Composition and bounded AI assistance

- Deed-plan/mutation composition templates with enforceable scale, labeling and reference rules.
- AI assistance limited to drafting, summarising, explaining checks and locating records;
  calculations, issue resolution and legal/regulatory statements stay deterministic or
  explicitly human-approved.
- Every AI output must cite the job data used and remain editable and rejectable.

Exit gate: assistance demonstrably reduces drafting time without introducing unverifiable
measurements or compliance claims.

## Cross-phase quality gate

Before any "production ready" or "intelligent workspace complete" statement:

- complete job acceptance matrix has evidence for the claimed workflow;
- browser/mobile verification and performance (Lighthouse/Core Web Vitals) results are recorded;
- known issues are either closed or explicitly accepted;
- no fabricated value, unverified field accuracy or regulatory claim is present in UI or docs.

## Checkpoint against the requested eight-phase product roadmap — 2026-12-22

| Phase | State | Next acceptance gate |
| --- | --- | --- |
| 0 Audit/stabilization | Partial | Full locale coverage, live runtime/backup/restore evidence and all-route QA |
| 1 CAD foundation | Source implementation | Authenticated desktop/mobile CAD regression and calibrated drawing round trip |
| 2 Cadastral intelligence | Partial | Persistent project-wide issue review, large real subdivision workflow |
| 3 Field-to-finish | Draft tool implemented | Project-bound import provenance, more CRS/format and coding conventions, authoritative review |
| 4 Professional deliverables | Draft source implementation | External CAD/GIS round trip, printed-scale verification, project template versioning |
| 5 Intelligent assistant | Bounded source implementation | Authenticated API/database acceptance, durable audit/plan revision and provider policy checks |
| 6 Topographic/engineering | Existing engines and workspaces; outstanding integrated acceptance | Verified observation-to-terrain and design-to-as-built jobs |
| 7 Internationalization/equipment | Partial | Additional datum/grid and jurisdiction acceptance, field equipment and full locale tests |
| 8 Commercial readiness | Pending | Production promotion gates, field pilot, independent accuracy and end-to-end performance evidence |

Prioritize a complete persisted cadastral job and authenticated field synchronization next, then the topographic and engineering job paths. The weekly markup prototype deliberately retains its own local records until appropriate project authorization and persistence can be tested.

Phase 6 source recheck: 11 targeted suites (113 tests, including the repeated weekly import/offline cases) passed against existing vertical profile, terrain volume, contour, road terrain/section, vertical alignment, as-built and topographic persistence modules. A complete authenticated job-to-deliverable browser/field acceptance run remains open.
