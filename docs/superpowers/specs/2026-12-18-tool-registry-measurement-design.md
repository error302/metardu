# Tool registry and workflow measurement design

Date: 2026-12-18
Status: approved for implementation planning

## Context

The application has 100 individual `/tools/*` routes, but the main catalog,
Quick Compute panel, sidebar, and subscription gates are maintained separately.
The main catalog has only 65 entries, including two cards for `/tools/gnss`;
Quick Compute has duplicate COGO and Pipe Network links. This creates missing
and contradictory navigation without requiring route deletion.

Analytics events are already accepted by `POST /api/analytics` and stored in
`audit_logs`. Several existing helpers are unused, and important activation
outcomes are not recorded. This milestone adds precise success-only events and
a current-user readout without a database migration.

## Goals

- Account for every individual tool route in one canonical registry.
- Generate catalog, Quick Compute, sidebar metadata, icons, badges, and client
  plan-gate metadata from that registry.
- Preserve every existing route and all server-side plan enforcement.
- Measure successful project creation, point import, computation, export, and
  client-package handover outcomes.
- Show authenticated users their own event counts for the selected period.

## Non-goals

- No route deletion, dynamic route migration, or workflow merging.
- No large tool-page refactor.
- No server-side approval instrumentation or client approval redesign.
- No database migration, analytics dashboard redesign, or fabricated conversion
  rates.
- No changes to unrelated field, engineering, or offline work in the working
  tree.

## Registry architecture

Create `src/lib/tools/registry.ts` exporting a `ToolDefinition` contract and
selectors. Each definition contains:

- `href`: one canonical `/tools/*` route;
- `title`, `description`, `section`, and `keywords` for display and search;
- `icon`: the shared Lucide icon component;
- `catalog`: whether the tool is advertised in the main catalog;
- `quickCompute`: whether it appears in Quick Compute;
- `exclusionReason`: required when `catalog` is false, documenting a redirect,
  duplicate, utility, or other non-advertised route;
- optional `aliases`: additional search terms, not additional cards;
- optional `badge` and `newSince`: existing badge behavior and expiry;
- optional `gate`: minimum plan, feature key, and upgrade label.

Selectors provide the catalog list, Quick Compute groups, lookup by href, and
the gate map. `/tools/gnss` becomes one card with GNSS Baseline as an alias.
`/tools/gnss-baseline` remains an explicit redirect/exclusion entry rather than
a second card.

`src/app/tools/page.tsx` consumes the catalog selector and no longer owns tool
definitions, icon maps, gate data, or badge-start metadata.
`src/components/layout/QuickCompute.tsx` consumes Quick Compute groups and no
longer owns a separate tool array. `src/lib/navigation.ts` keeps its deliberate
selection of sidebar links but resolves their tool metadata through the
registry. `src/lib/subscription/toolGates.ts` re-exports the derived gate map
so existing `ToolGate` callers and feature checks remain compatible.

Every route must either be advertised or carry a specific exclusion reason.
Quick Compute implies catalog eligibility, and all public lists must have
unique hrefs.

## Workflow events

Extend `src/lib/analytics/events.ts` with these typed outcomes:

| Event | Emitted after | Allowed properties |
|---|---|---|
| `project_created` | project response contains a valid ID | `projectType`, `projectId` |
| `point_import_completed` | import receipt is confirmed | `projectId`, `format`, `rows` |
| `computation_completed` | traverse adjustment produces a result | `tool`, `method`, `stations` |
| `export_succeeded` | an export response becomes a download | `projectId`, `format`, `mode` |
| `client_package_prepared` | package route returns a signed link | `projectId` |
| `client_package_email_sent` | email endpoint accepts the handover | `projectId` |

The existing `project_created` helper is wired into project creation. The new
point-import, computation, export, and package helpers are wired into their
existing success paths. A WhatsApp link open is not recorded as a sent message.
No coordinates, observations, recipient addresses, file contents, or access
tokens are included. Existing production/authenticated-only behavior and the
current property sanitizer remain in force.

## Funnel readout

Add `GET /api/analytics/funnel?days=N`, where `N` is one of 7, 30, 90, or 365
and defaults to 30. The authenticated endpoint counts only the current user's
`audit_logs` rows whose `action` is one of the six workflow events and whose
`created_at` is inside the selected interval.

The response contains the selected day count and an ordered `steps` array with
`event`, `label`, and `count`. Counts are raw completion events, not unique
projects, unique users, or conversion percentages. Empty periods return zeroes.

The existing `/analytics` page displays a compact "Workflow completions" card
using its current period selector. It shows the six counts and an honest empty
state; it does not infer that every user follows the same linear sequence.

## Error handling and privacy

Analytics remains best-effort on the client and never blocks a survey action.
The funnel endpoint requires authentication and uses parameterized queries.
Invalid period values are rejected by the request schema. API failures leave
the existing analytics content usable and show a non-destructive unavailable
message for the workflow card. Registry exclusions must be intentional and
readable; unknown or duplicate public routes fail tests rather than silently
disappearing.

## Testing and acceptance

- Registry tests enumerate actual tool pages and require registration or an
  explicit exclusion for each route.
- Registry tests reject duplicate catalog/Quick Compute hrefs, missing pages,
  invalid sections, and invalid gate references.
- Existing subscription and navigation tests continue to pass.
- UI tests prove project, import, traverse, export, and package events occur
  only after success and not after failures or blocked exports.
- Funnel API tests verify authentication, period validation, user scoping, and
  ordered zero-filled results.
- Analytics page tests verify counts, empty state, and unavailable behavior.
- Run focused Jest suites, app/tests/tools typechecks, full lint, i18n check,
  and pre-push gates before one normal Azure deployment.

The milestone is accepted when all tool routes are accounted for, no duplicate
public navigation remains, gates are unchanged, the six outcomes are recorded
only on success, and the current-user readout works without a migration.
