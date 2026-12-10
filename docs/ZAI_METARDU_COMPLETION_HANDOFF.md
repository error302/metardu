# METARDU completion handoff for Z.ai

## Read this first

You are implementing the remaining source work for METARDU, a field-to-finish engineering and surveying platform. A working surveyor should be able to declare control and reference systems, collect or import observations, recover work after an interruption, check it against project criteria, and issue a traceable package. Make that journey dependable and easy to understand on site and in the office. Carry work through implementation, verification, and reviewable Git commits. A roadmap or a screenshot alone does not meet the goal.

- Repository is `error302/metardu`. Base the work on `release/mpesa-checkout-2026-11-26`. On 5 December 2026 local and GitHub branch heads matched at `d4f76fce9a29681aac0c4e277de2440dd10edb15`. Confirm the current head before starting and record the actual base SHA. Use the release branch as the comparison base even if GitHub defaults to `main`.
- Publish to a task branch such as `zai/metardu-field-to-finish`. Keep commits small enough to review independently. Return the branch, base and head SHAs, and a draft PR targeting the release branch if your GitHub integration supports it. If the browser session can only chat, state the access limit and provide commit-ready unified diffs with affected paths, test commands, and what remains unrun for Codex. Use only the connected repository and synthetic fixtures.
- Follow `AGENTS.md`, then read `TASKS.md`, `docs/PRODUCTION_GOAL.md`, and the workflow references at the end of this handoff. Use current source, tests, and dated evidence to resolve stale checkboxes and contradictory notes. The 2 December record reports deployment of release `f821d000…` at migration 133. That is historical release evidence. Use the existing runtime verifier if you have the authorized host.
- Build on the unified collector, project import, Fieldbook and Control changes, observation supersession, correction provenance, client packages, mobile map, checkout, and Graphite Copper Survey theme already in the repository. Prove their behavior through normal entry points before changing them.

## 1. Deliver a complete first survey on Free

Start here. Trace the current signup, project setup, observe, check, and deliver paths. Reproduce the first blocking gap with an ordinary Free account and a small synthetic topographic job with 15–30 points, known control, and independently known expected values. Fix that gap and continue through the entire journey. Keep existing deep links and resume behavior.

- Setup shows the working CRS, units, control source and, where relevant, vertical reference. Give the user a clear next action. Ambiguous or incompatible inputs need a recoverable error with the conflicting references visible.
- Observe leads to the existing project-scoped import or unified collector. Exercise both entry points as applicable. A retry identifies the same import or capture receipt. The original records and correction history remain accessible.
- Check displays the adopted criterion and its source, the measured result, and the next action. Exercise a failed check, correct it with an auditable change, and re-run review against the new revision. Earlier review remains bound to its original revision.
- Deliver makes the promised Free PDF, coordinate CSV and recoverable originals easy to find and reopen. Verify that exported coordinates, units, CRS, heights, scale and revision match the retained record. Verify actual Free access with no active trial and after trial expiry. Confirm visible, server-enforced limits and whether advertised point metering matches behavior. Existing evidence and eligible exports must remain accessible at limits or expiry.
- Save the fixture identity, entry paths, expected values, actual file checks and pass or failure evidence. Report the authenticated browser journey separately from deterministic or component tests.

## 2. Prove field recovery, sync, and quality

Use the collector and Fieldbook together. Walk through manual entry with no instrument, a supported file import, offline capture, interruption and reopening, reconnect, reobservation or supersession, and durable acknowledgement. Check duplicate delivery, partial acknowledgement, account changes on a shared device, legacy records, storage quota, and stale or interrupted sessions. Preserve raw observations and attachments across failures. Present the pending, delivered, failed and review states with clear operator actions.

Keep project ownership, instrument provenance, observed values, referenced control and correction age tied to the correct capture. A phone location is approximate. Label simulated GNSS, external radio corrections and absent or stale app-managed corrections according to the available evidence. Record browser-offline fixtures separately from actual S22, installed Android or iPhone, and receiver or total-station tests. For field acceptance, specify device, OS, transport, instrument model and firmware, reference control, adopted tolerance, and the receipt or independently checked setout result.

## 3. Carry the survey record through engineering and delivery

Use `SURVEY_WORKFLOW_UPGRADE_MATRIX.md` to inventory actual entry points, retained inputs, computation, checks and outputs. Deliver topographic survey first. Then work through the verified gaps in cadastral and boundary drafting, roads and corridors, drainage, and construction setout and as-built work. Land one workflow slice at a time and continue other source work while an operator or professional check is pending.

- Topography needs retained control and input revisions, breaklines, exclusions, surface QA and contour criteria. Bind measured sections and cut/fill outputs to the saved surface revision and its review where the workflow uses them.
- Boundary work needs topology, area reconciliation, control and reference, retained decisions, and a consistent plan and register. Compare computed geometry against an independent reference. Keep formal filing claims tied to reviewed jurisdiction requirements and actual authority acceptance.
- Road and drainage work needs a coherent revision linking plan, profile, sections, design criteria, quantities, and setout. Verify the numerical chain from saved alignment or drainage design to issued stations, levels and quantities, including changes to the source design after review.
- Confirm that the preview, printed sheet, structured exports and client package all describe the same revision. Exercise any applicable CSV, PDF, DXF, LandXML and GeoJSON paths by parsing or opening the actual files with independent tooling. Include scale, units, CRS, vertical reference, and geometry or values as applicable. Trace changes-requested, reviewed-for-draft and actual issue states through the deliverable register. Professional approval remains an explicit attributed step with its own evidence.
- Verify package access and expiry, authorized issue, hash consistency, and clear recovery when mail fails. Exercise mail with an approved test transport or fixture. Keep real client delivery an operator acceptance item.
- Preserve existing supported survey tools. Park advanced native, instrument or interoperability claims until their installed build or receiving application has been exercised against an agreed reference job.

## 4. Refresh the product and measure performance

Polish the real work surfaces as each slice lands. Keep Graphite Copper Survey semantic tokens, consistent Lucide icon treatment, and the shipped no-emoji convention. Make Web the place to finish a standard survey, Field the place to open jobs, measure, set out and sync, and Desktop the place for supported local or heavier office work. Preserve job schedule, equipment tracker, marketplace, beacon registry, and field tools on mobile. Keep project and revision identity visible when moving between surfaces.

Check the public demo, the authenticated project stages, Fieldbook, collector, map and checkout at 360, 390 and 412 px and on desktop as applicable. Include keyboard focus, contrast, accessible labels, loading and empty states, safe-area positioning, offline and error recovery, and touch targets. Verify map gestures while drawing and after cancel or finish. Make the computation log reachable on mobile if the current audit reproduces the gap and a scoped fix fits the workflow. Use the synthetic A3 practice plan as a normal-browser download check, with a separate print review.

Measure before optimizing. Capture repeatable cold and warm samples for the map and the surfaces touched, with environment and input sizes. Use route timing, render responsiveness, bundle or transfer size, memory, and import or export duration where relevant. Trace the actual bottleneck before changing architecture. Prefer measured wins such as deferring expensive UI, reducing duplicate requests, or bounding large input work as supported by the measurements. Use the same sample after the change and record regressions. Preserve authenticated caching restrictions, offline writes, audit history, validation and precision. Treat historical edge timing and any proposed Cloudflare rule as investigation context. Cloudflare settings are owner-side release work.

## 5. Verify commercial and operational readiness

Verify the 14-day Pro trial starts once for a verified identity and becomes Free unless the user subscribes. Check replay and expiry, sign-in-provider behavior, plan entitlements, purchase and renewal states, and pricing consistency from server quote through receipt. Exercise configured M-Pesa and PayPal paths only where current source and environment support them. Use mocks or authorized provider sandboxes for callback replay, deliberate failure, cancellation, reconciliation and entitlement changes. Keep live charge, provider credentials, account changes, and production payment or configuration changes with the operator.

Use focused Jest suites for changed behavior, `npm run typecheck`, `npm run lint` and applicable build or CI jobs. Numerical changes need independent expected results and tolerance. Data-path changes need old records, retries, failure, concurrent ownership or revision cases where relevant. Publish exact commands with pass/fail/skip counts and CI links. Keep the existing CI gates and ratchets intact.

For runtime checks, start with `npm run docker:verify` on the existing `metardu-app` stack. Use the existing host source preview with its synthetic database and the owned loopback origin for browser QA. Preserve local CAD training data and use ordinary UI actions during browser automation. Leave Docker services and production data under operator control. Follow migration compatibility and backup/restore gates in `docs/DOCKER_RUNTIME_WORKFLOW.md`. Preserve applied migration hashes. A rejected customer clone stays rejected. Production promotion is a separately authorized, pinned release with a reusable candidate tag, verified current rollback, tested recovery and post-promotion checks. Leave deferred signing-key work with the owner.

## Evidence to return with every milestone

1. Base SHA, branch and head SHA, commit summaries, and draft PR link when available.
2. User-visible outcome, exact entry points, and before/after reproduction. Include an independently checked artifact or measurement when the change affects survey outputs or performance.
3. Commands and CI run outcomes. Mark current evidence explicitly as source, synthetic browser, authenticated browser, installed device or instrument, production, provider, or professional/field acceptance. Record unavailable checks and their precise reason.
4. Compatibility, migration, rollout and rollback implications, and the next remaining item from the acceptance matrix. Document material updates in the relevant repo evidence file or task board.

## Codex review and integration

Codex will fetch the published handoff branch into the existing checkout and compare its pinned commit range against the release branch. It will review for data loss, permissions, numerical integrity, migration and compatibility risk, payment regressions, usability and performance regressions. It will replay affected flows, correct findings in traceable commits, and integrate the reviewed changes into the release branch when ready to do so. It will keep source acceptance, runtime promotion and operator acceptance tied to their own evidence.

## Repository references

- `AGENTS.md` and `TASKS.md` for working rules, current priorities and recorded releases.
- `docs/PRODUCTION_GOAL.md`, `docs/FIRST_PROJECT_AND_PLATFORM_AUDIT_2026-11-28.md`, `docs/GUIDED_DEMO_AND_FIELD_ONBOARDING.md`, and `docs/RETAINED_SURVEY_JOURNEY_ACCEPTANCE_2026-10-26.md` for the core journey and previous proof.
- `docs/FIELD_SYNC_AND_RECOVERY_WORK.md`, `docs/CAPTURE_TO_FIELDBOOK.md`, `docs/FIELDBOOK_DELIVERY.md`, and `docs/FIELDBOOK_NATIVE_ACCEPTANCE.md` for field recovery and device boundaries.
- `docs/SURVEY_WORKFLOW_UPGRADE_MATRIX.md`, `docs/CREDIBILITY_ACCEPTANCE.md`, and `docs/ROAD_WORKSPACE_BENCHMARK_2026-10-26.md` for engineering workflows and acceptance.
- `docs/DOCKER_RUNTIME_WORKFLOW.md` for release ownership, runtime and recovery.
