# Tool Registry and Workflow Measurement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build one canonical registry for every tool route and measure six successful workflow outcomes with an authenticated current-user readout.

**Architecture:** A static `ToolDefinition` registry feeds the existing catalog, Quick Compute, sidebar metadata, and compatibility gate map without moving routes. A shared funnel-definition module drives typed client events, an audit-log aggregation endpoint, and an isolated analytics card.

**Tech Stack:** Next.js App Router, React, TypeScript, PostgreSQL `audit_logs`, Zod, Jest, Testing Library, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-18-tool-registry-measurement-design.md`

## Global Constraints

- Preserve every existing tool route and all server-side plan enforcement.
- No database migration, route deletion, dynamic route migration, or large tool-page refactor.
- Preserve unrelated modified and untracked working-tree files; stage only files listed in each task.
- Analytics is best-effort and never blocks a survey action.
- Never include coordinates, observations, recipient addresses, file contents, or share tokens in analytics.
- Use lucide icons, no emojis, and keep the analytics card usable at 360–412 px.
- Do not add hard-coded `EPSG:...` literals in function calls.
- Run the required tests before each commit and full gates before pushing to `main`.

---

### Task 1: Registry contract and canonical GNSS entry

**Files:**
- Create: `src/lib/tools/registry.ts`
- Test: `src/lib/tools/registry.test.ts`

**Interfaces:**
- Consumes: `PlanId` from `src/lib/subscription/catalog`, `FeatureKey` from `src/lib/subscription/featureGates`.
- Produces: `ToolDefinition`, `ToolGateInfo`, `ToolSection`, `TOOL_SECTION_ORDER`, `TOOL_DEFINITIONS`, `getCatalogTools()`, `getQuickComputeGroups()`, `getToolByHref()`, `getToolGateMap()`.

- [ ] **Step 1: Write the failing contract test**

```ts
import { getCatalogTools, getQuickComputeGroups, getToolByHref } from './registry'

test('GNSS has one canonical card and baseline remains a search alias', () => {
  const gnss = getToolByHref('/tools/gnss')
  expect(gnss?.aliases).toContain('GNSS Baseline')
  expect(getCatalogTools().filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
  expect(getQuickComputeGroups().flatMap(group => group.items).filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest src/lib/tools/registry.test.ts --runInBand`
Expected: FAIL because `./registry` does not exist.

- [ ] **Step 3: Implement the registry contract with one real entry**

```ts
import type { ComponentType } from 'react'
import { Satellite } from 'lucide-react'
import type { PlanId } from '@/lib/subscription/catalog'
import type { FeatureKey } from '@/lib/subscription/featureGates'

export const TOOL_SECTION_ORDER = [
  'Documents & Certificates', 'Field Layout', 'Leveling', 'Calculations',
  'Traverse & Adjustment', 'Road Design', 'Earthworks & Volumes',
  'Specialized Surveys', 'Drone-to-Cadastral Bridge', 'Engineering',
  'Data Export', 'Reference',
] as const
export type ToolSection = typeof TOOL_SECTION_ORDER[number]
export interface ToolGateInfo { minPlan: PlanId; feature: FeatureKey; label: string }
export interface ToolDefinition {
  href: `/tools/${string}`
  title: string
  description: string
  section: ToolSection
  keywords: string
  icon: ComponentType<{ className?: string }>
  catalog: boolean
  quickCompute: boolean
  exclusionReason?: string
  aliases?: string[]
  badge?: 'NEW' | 'BETA'
  newSince?: string
  gate?: ToolGateInfo
}
export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [{
  href: '/tools/gnss', title: 'GNSS',
  description: 'GNSS observation & baseline processing',
  section: 'Traverse & Adjustment', keywords: 'gnss observation baseline processing',
  icon: Satellite, catalog: true, quickCompute: true,
  aliases: ['GNSS Baseline', 'geodesic baseline network adjustment'],
}]
export const getCatalogTools = () => TOOL_DEFINITIONS.filter(tool => tool.catalog)
export const getQuickComputeGroups = () => TOOL_SECTION_ORDER
  .map(section => ({ section, items: getCatalogTools().filter(tool => tool.section === section && tool.quickCompute) }))
  .filter(group => group.items.length > 0)
export const getToolByHref = (href: string) => TOOL_DEFINITIONS.find(tool => tool.href === href)
export const getToolGateMap = () => Object.fromEntries(
  TOOL_DEFINITIONS.filter(tool => tool.gate).map(tool => [tool.href, tool.gate]),
) as Record<string, ToolGateInfo>
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest src/lib/tools/registry.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit the isolated contract**

```bash
git add src/lib/tools/registry.ts src/lib/tools/registry.test.ts
git commit -m "feat(tools): add the canonical tool registry contract"
```

---

### Task 2: Register all 100 routes and preserve the eight gates

**Files:**
- Modify: `src/lib/tools/registry.ts`
- Modify: `src/lib/tools/registry.test.ts`

**Interfaces:**
- Consumes: the Task 1 registry contract.
- Produces: complete route coverage; 97 advertised tools; 54 canonical Quick Compute links; the existing eight gate records.

- [ ] **Step 1: Add failing route-coverage and gate-preservation tests**

```ts
import { readdirSync, existsSync } from 'node:fs'
import { TOOL_DEFINITIONS, TOOL_SECTION_ORDER, getCatalogTools, getQuickComputeGroups, getToolGateMap } from './registry'

const routeHrefs = readdirSync('src/app/tools', { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(`src/app/tools/${entry.name}/page.tsx`))
  .map(entry => `/tools/${entry.name}`)

test('every tool route is registered with unique public lists', () => {
  expect(TOOL_DEFINITIONS.map(tool => tool.href).sort()).toEqual(routeHrefs.sort())
  for (const tool of TOOL_DEFINITIONS) {
    expect(TOOL_SECTION_ORDER).toContain(tool.section)
    if (!tool.catalog) expect(tool.exclusionReason?.length).toBeGreaterThan(10)
    if (tool.quickCompute) expect(tool.catalog).toBe(true)
  }
  for (const hrefs of [getCatalogTools().map(tool => tool.href), getQuickComputeGroups().flatMap(group => group.items.map(tool => tool.href))]) {
    expect(new Set(hrefs).size).toBe(hrefs.length)
  }
  expect(getCatalogTools()).toHaveLength(routeHrefs.length - 3)
  expect(getQuickComputeGroups().flatMap(group => group.items)).toHaveLength(54)
})

test('the existing plan gates survive unchanged', () => {
  expect(getToolGateMap()).toEqual({
    '/tools/civil-export': { minPlan: 'pro', feature: 'dxf_export', label: 'DXF Export' },
    '/tools/gis-export': { minPlan: 'pro', feature: 'landxml', label: 'LandXML' },
    '/tools/machine-control': { minPlan: 'pro', feature: 'dxf_export', label: 'DXF Export' },
    '/tools/topo-drawing': { minPlan: 'pro', feature: 'dxf_export', label: 'DXF Export' },
    '/tools/survey-plan-demo': { minPlan: 'pro', feature: 'full_pdf', label: 'Full PDF' },
    '/tools/drone': { minPlan: 'pro', feature: 'process_notes', label: 'Process Notes' },
    '/tools/slope-analysis': { minPlan: 'pro', feature: 'full_pdf', label: 'Full PDF' },
    '/tools/progress-monitor': { minPlan: 'team', feature: 'realtime_collab', label: 'Collaboration' },
  })
})
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `npx jest src/lib/tools/registry.test.ts --runInBand`
Expected: FAIL because only `/tools/gnss` is registered.

- [ ] **Step 3: Migrate existing metadata and add the missing route records**

Move the current unique `TOOL_DEFS`, `TOOL_ICONS`, `NEW_BADGE_START`, and eight gate records into `TOOL_DEFINITIONS` without changing their text or gates. Remove the second `/tools/gnss` card and retain its baseline wording in `aliases`. Preserve the existing Quick Compute membership except: keep COGO only under Traverse & Adjustment, Pipe Network only under Road Design, and use `/tools/gnss` only once; this yields 54 links.

Use these exact exclusions:

```ts
{ href: '/tools/gnss-baseline', title: 'GNSS Baseline', description: 'Legacy redirect to the live GNSS tool.', section: 'Specialized Surveys', keywords: 'gnss baseline redirect', icon: Satellite, catalog: false, quickCompute: false, exclusionReason: 'Client redirect to /tools/gnss; not a separate tool.' }
{ href: '/tools/land-law', title: 'Land Law', description: 'Legacy redirect to the land-law workspace.', section: 'Reference', keywords: 'land law redirect', icon: BookOpenText, catalog: false, quickCompute: false, exclusionReason: 'Redirects to /land-law; not a standalone tool.' }
{ href: '/tools/all', title: 'Processing Toolbox', description: 'Alternate searchable processing toolbox launcher.', section: 'Reference', keywords: 'processing toolbox launcher', icon: FileCog, catalog: false, quickCompute: false, exclusionReason: 'Alternate toolbox launcher; avoid duplicating the main catalog.' }
```

Add these routes with `catalog: true`; keep `quickCompute: false` so the existing Quick Compute scope does not expand. Use the listed title, section, and icon, and use the description shown:

| Route | Title | Section | Icon | Description |
|---|---|---|---|---|
| 3d-viewer | 3D Terrain Viewer | Specialized Surveys | Box | Interactive 3D terrain and point-cloud visualization. |
| adverse-possession | Adverse Possession | Reference | Scale | Evaluate occupation claims against Limitation of Actions Act criteria. |
| as-built-deviation | As-Built Deviation | Engineering | ClipboardCheck | Compare design and as-built coordinates with declared tolerance limits. |
| boundary-dispute | Boundary Dispute Analysis | Documents & Certificates | ShieldAlert | Overlay legal boundaries and physical occupation for dispute review. |
| cogo-reconstruct | COGO Deed Plan Reconstructor | Traverse & Adjustment | DraftingCompass | Reconstruct parcel geometry from deed-plan bearings and distances. |
| community-land | Community Land Survey | Reference | Users | Communal boundary workflow guided by the Community Land Act 2016. |
| composite-plans | Composite Plans | Documents & Certificates | Layers | Compose multi-parcel layouts on A1/A0 sheets and registry index maps. |
| control-point-verification | Field Control Checks | Field Layout | ClipboardCheck | Record physical inspections or measured comparisons against saved control. |
| corridor | Corridor / Chainage Mode | Road Design | Milestone | Compute corridor and chainage geometry for route surveys. |
| cut-fill | Cut & Fill Volumes | Earthworks & Volumes | ChartNoAxesCombined | Calculate cut-and-fill volumes from supplied surface sections. |
| deformation | Deformation Monitoring | Engineering | TrendingUp | Compare survey epochs and track structural displacement. |
| deformation-monitoring | Deformation Monitoring | Engineering | TrendingUp | Analyze deformation-monitoring observations and displacement trends. |
| encumbrance | Encumbrance Review | Documents & Certificates | FileSearch | Review parcel encumbrances and supporting schedule information. |
| gcp-optimizer | GCP Optimizer | Drone-to-Cadastral Bridge | Target | Plan drone-survey ground control points and controller-ready exports. |
| geodetic-reduction | Geodetic Reduction Sheet | Calculations | FileSpreadsheet | Reduce geodetic observations in a Survey of Kenya computation sheet. |
| gnss-rinex | GNSS RINEX Processing | Traverse & Adjustment | Satellite | Inspect and process GNSS RINEX observation files. |
| grade-analysis | Grade Analysis | Road Design | TrendingUp | Evaluate sustained grades, critical lengths, and climbing-lane warrants. |
| lsa | Least Squares Adjustment | Traverse & Adjustment | FileSpreadsheet | Adjust survey networks and produce a least-squares report. |
| mass-haul | Mass Haul Optimization | Earthworks & Volumes | Mountain | Analyze free-haul, overhaul, borrow, and spoil movements. |
| orthometric-height | Orthometric Height | Calculations | ArrowRightLeft | Convert ellipsoidal heights using an explicitly selected geoid model. |
| pier-alignment | Bridge Pier Alignment | Engineering | MapPinned | Calculate perpendicular pier offsets from a bridge centerline. |
| pipeline-asbuilt | Pipeline As-Built | Engineering | Construction | Review and export pipeline as-built records by project. |
| portfolio | License Application Portfolio | Documents & Certificates | FileBadge | Assemble a professional license application portfolio. |
| regulatory-checklist | Regulatory Checklist | Reference | ClipboardCheck | Review regulatory requirements for the selected survey workflow. |
| rtk-corrections | RTK Corrections (NTRIP) | Traverse & Adjustment | RadioTower | Connect to real-time GNSS correction streams from CORS networks. |
| scale-factor | Combined Scale Factor | Calculations | Calculator | Compute grid, elevation, and combined scale factors from declared inputs. |
| sectional-properties | Sectional Properties | Engineering | ChartArea | Calculate geometric properties of structural sections. |
| site-calibration | Site Calibration | Traverse & Adjustment | Target | Calibrate local site coordinates with rigorous transformation residuals. |
| staking-table | Staking Table | Field Layout | FileSpreadsheet | Generate batch staking and chainage schedules for setting out. |
| super-runout | Superelevation Runout | Road Design | TrendingUp | Plot cross-slope transition profiles for superelevation runout. |
| title-comparison | Title Comparison | Documents & Certificates | FileSearch | Compare title and survey boundary records for discrepancies. |
| topographic-survey | Topographic Survey | Specialized Surveys | Mountain | Process topographic observations into a project-ready survey dataset. |
| topology-check | Topology Pre-Flight Check | Specialized Surveys | ShieldAlert | Check parcel topology before computation or export. |

Import only the lucide icons used by the completed registry. Existing `FileCog` remains the generic icon only where no specific icon existed before.

- [ ] **Step 4: Run the tests and verify they pass**

Run: `npx jest src/lib/tools/registry.test.ts --runInBand`
Expected: PASS, including 97 catalog entries and 54 Quick Compute links.

- [ ] **Step 5: Commit the complete registry**

```bash
git add src/lib/tools/registry.ts src/lib/tools/registry.test.ts
git commit -m "feat(tools): register every tool route in one catalog"
```

---

### Task 3: Migrate the main catalog to the registry

**Files:**
- Modify: `src/app/tools/page.tsx`
- Create: `src/app/tools/page.test.tsx`

**Interfaces:**
- Consumes: `getCatalogTools()`, `getToolByHref()`, `TOOL_SECTION_ORDER`, `ToolDefinition`, `ToolGateInfo`.
- Produces: catalog rendering with one GNSS card and registry-driven gates/icons/badges.

- [ ] **Step 1: Write the failing catalog test**

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import ToolsPage from './page'

jest.mock('@/lib/subscription/subscriptionContext', () => ({ useSubscription: () => ({ hasFeature: () => true }) }))
jest.mock('@/lib/analytics/events', () => ({ trackToolUsed: jest.fn() }))

test('baseline search returns one canonical GNSS card', () => {
  render(<ToolsPage />)
  fireEvent.change(screen.getByLabelText('Search tools'), { target: { value: 'GNSS Baseline' } })
  expect(document.querySelectorAll('a[href="/tools/gnss"]')).toHaveLength(1)
  expect(screen.getByText('GNSS observation & baseline processing')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest src/app/tools/page.test.tsx --runInBand`
Expected: FAIL because the current catalog produces duplicate GNSS entries and does not search aliases.

- [ ] **Step 3: Replace local catalog metadata with registry selectors**

Delete local `TOOL_DEFS`, `TOOL_ICONS`, `TOOL_GATES` imports, `NEW_BADGE_START`, and `SECTION_ORDER`. Use:

```ts
import { getCatalogTools, getToolByHref, TOOL_SECTION_ORDER, type ToolDefinition, type ToolGateInfo } from '@/lib/tools/registry'
const TOOL_DEFS = getCatalogTools()
const SECTION_ORDER = TOOL_SECTION_ORDER
```

Update search filtering to include `tool.aliases?.join(' ')` and use `tool.newSince` in `isActiveNewBadge(tool)` / `getEffectiveBadge(tool)`. In `ToolLink`, resolve the icon with `getToolByHref(href)?.icon ?? FileCog`, use `ToolGateInfo` for the gate type, and pass `gate={tool.gate}` at every card render. Keep recent/favorite behavior and `trackToolUsed(href)` unchanged.

- [ ] **Step 4: Run the catalog and registry tests**

Run: `npx jest src/app/tools/page.test.tsx src/lib/tools/registry.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit the catalog migration**

```bash
git add src/app/tools/page.tsx src/app/tools/page.test.tsx
git commit -m "refactor(tools): drive the catalog from the shared registry"
```

---

### Task 4: Migrate Quick Compute, sidebar metadata, and gate compatibility

**Files:**
- Modify: `src/components/layout/QuickCompute.tsx`
- Modify: `src/lib/navigation.ts`
- Modify: `src/lib/subscription/toolGates.ts`
- Create: `src/components/layout/QuickCompute.test.tsx`

**Interfaces:**
- Consumes: `getQuickComputeGroups()`, `getToolByHref()`, `getToolGateMap()`, `ToolGateInfo`.
- Produces: duplicate-free Quick Compute and the existing `TOOL_GATES`, `GateInfo`, `getToolGate()` compatibility API.

- [ ] **Step 1: Write failing Quick Compute and compatibility tests**

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { QuickCompute } from './QuickCompute'
import { TOOL_GATES } from '@/lib/subscription/toolGates'

test('Quick Compute exposes each canonical href once and preserves gates', () => {
  render(<QuickCompute />)
  fireEvent.click(screen.getByRole('button', { name: 'Quick Compute tools' }))
  const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href')).filter((href): href is string => Boolean(href?.startsWith('/tools/')))
  expect(new Set(hrefs).size).toBe(hrefs.length)
  expect(hrefs).not.toContain('/tools/gnss-baseline')
  expect(TOOL_GATES['/tools/civil-export'].feature).toBe('dxf_export')
})
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `npx jest src/components/layout/QuickCompute.test.tsx --runInBand`
Expected: FAIL because the current panel contains duplicates and `/tools/gnss-baseline`.

- [ ] **Step 3: Replace duplicated metadata**

In `QuickCompute.tsx`, delete the local `TOOLS` array and derive the same shape:

```ts
import { getQuickComputeGroups } from '@/lib/tools/registry'
const TOOLS = getQuickComputeGroups().map(group => ({
  category: group.section,
  items: group.items.map(tool => ({ label: tool.title, href: tool.href })),
}))
```

In `toolGates.ts`, retain `PLAN_RANK` and `getToolGate()`, but replace the handwritten map and interface with:

```ts
import { getToolGateMap, type ToolGateInfo } from '@/lib/tools/registry'
export type GateInfo = ToolGateInfo
export const TOOL_GATES: Record<string, GateInfo> = getToolGateMap()
```

In `navigation.ts`, add a helper and spread it only into entries whose href begins `/tools/`; keep non-tool entries, groups, badges, and subscription restrictions unchanged. Remove lucide imports that become unused, while retaining icons used by non-tool entries:

```ts
import { getToolByHref } from '@/lib/tools/registry'
function toolMetadata(href: string) {
  const tool = getToolByHref(href)
  if (!tool) throw new Error(`Unregistered navigation tool: ${href}`)
  return { label: tool.title, description: tool.description, icon: tool.icon }
}
// Example: { ...toolMetadata('/tools/traverse'), href: '/tools/traverse', group: 'CORE_TOOLS' }
```

- [ ] **Step 4: Run navigation, gate, registry, and Quick Compute tests**

Run: `npx jest src/components/layout/QuickCompute.test.tsx src/lib/tools/registry.test.ts src/lib/__tests__/navigation-shell.test.ts src/lib/subscription/__tests__/toolGates.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit the consumer migration**

```bash
git add src/components/layout/QuickCompute.tsx src/components/layout/QuickCompute.test.tsx src/lib/navigation.ts src/lib/subscription/toolGates.ts
git commit -m "refactor(navigation): consume the canonical tool registry"
```

---

### Task 5: Define shared workflow events and typed client helpers

**Files:**
- Create: `src/lib/analytics/workflowFunnel.ts`
- Modify: `src/lib/analytics/events.ts`
- Create: `src/lib/analytics/workflowFunnel.test.ts`

**Interfaces:**
- Consumes: existing production/authenticated `trackEvent()` transport.
- Produces: `WORKFLOW_FUNNEL_STEPS`, `WORKFLOW_FUNNEL_PERIODS`, `WorkflowEventName`, `WorkflowFunnelResponse`, and the five new tracking helpers; `trackProjectCreated(projectType, projectId?)`.

- [ ] **Step 1: Write failing event-definition tests**

```ts
import { WORKFLOW_FUNNEL_STEPS, WORKFLOW_FUNNEL_PERIODS } from './workflowFunnel'

test('workflow steps are ordered, unique, and limited to supported periods', () => {
  expect(WORKFLOW_FUNNEL_STEPS.map(step => step.event)).toEqual([
    'project_created', 'point_import_completed', 'computation_completed',
    'export_succeeded', 'client_package_prepared', 'client_package_email_sent',
  ])
  expect(new Set(WORKFLOW_FUNNEL_STEPS.map(step => step.event)).size).toBe(WORKFLOW_FUNNEL_STEPS.length)
  expect(WORKFLOW_FUNNEL_PERIODS).toEqual([7, 30, 90, 365])
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest src/lib/analytics/workflowFunnel.test.ts --runInBand`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the shared definitions and helpers**

```ts
export const WORKFLOW_FUNNEL_STEPS = [
  { event: 'project_created', label: 'Projects created' },
  { event: 'point_import_completed', label: 'Point imports confirmed' },
  { event: 'computation_completed', label: 'Computations completed' },
  { event: 'export_succeeded', label: 'Exports downloaded' },
  { event: 'client_package_prepared', label: 'Client packages prepared' },
  { event: 'client_package_email_sent', label: 'Client package emails sent' },
] as const
export const WORKFLOW_FUNNEL_PERIODS = [7, 30, 90, 365] as const
export type WorkflowEventName = typeof WORKFLOW_FUNNEL_STEPS[number]['event']
export type WorkflowFunnelPeriod = typeof WORKFLOW_FUNNEL_PERIODS[number]
export interface WorkflowFunnelResponse {
  days: WorkflowFunnelPeriod
  steps: Array<{ event: WorkflowEventName; label: string; count: number }>
}
```

In `events.ts`, add `WorkflowEventName` to `EventType`, make the second project parameter optional, and add:

```ts
export function trackProjectCreated(projectType: string, projectId?: string) {
  return trackEvent('project_created', { projectType, ...(projectId ? { projectId } : {}) })
}
export function trackPointImportCompleted(input: { projectId: string; format: string; rows: number }) {
  return trackEvent('point_import_completed', input)
}
export function trackComputationCompleted(input: { tool: 'traverse'; method: string; stations: number }) {
  return trackEvent('computation_completed', input)
}
export function trackExportSucceeded(input: { projectId: string; format: string; mode: 'final' | 'draft' }) {
  return trackEvent('export_succeeded', input)
}
export function trackClientPackagePrepared(projectId: string) {
  return trackEvent('client_package_prepared', { projectId })
}
export function trackClientPackageEmailSent(projectId: string) {
  return trackEvent('client_package_email_sent', { projectId })
}
```

- [ ] **Step 4: Run the definition test**

Run: `npx jest src/lib/analytics/workflowFunnel.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit the shared event contract**

```bash
git add src/lib/analytics/workflowFunnel.ts src/lib/analytics/workflowFunnel.test.ts src/lib/analytics/events.ts
git commit -m "feat(analytics): define the workflow completion event contract"
```

---

### Task 6: Instrument project creation, import confirmation, and traverse completion

**Files:**
- Modify: `src/app/project/new/page.tsx`
- Modify: `src/app/project/new/page.test.tsx`
- Modify: `src/app/import/page.tsx`
- Modify: `src/app/import/page.test.tsx`
- Modify: `src/app/tools/traverse/page.tsx`
- Create: `src/app/tools/traverse/page.test.tsx`

**Interfaces:**
- Consumes: `trackProjectCreated()`, `trackPointImportCompleted()`, `trackComputationCompleted()`.
- Produces: success-only events at the three activation steps.

- [ ] **Step 1: Add failing success/failure assertions**

In `page.test.tsx` for new projects, mock `trackProjectCreated` and extend the successful creation test:

```ts
jest.mock('@/lib/analytics/events', () => ({ trackProjectCreated: jest.fn() }))
import { trackProjectCreated } from '@/lib/analytics/events'
// After the successful response assertion:
expect(trackProjectCreated).toHaveBeenCalledWith('small', 'synthetic-project')
```

In `page.test.tsx` for imports, mock `trackPointImportCompleted`, assert it is called with `{ projectId: project, format: 'csv', rows: 2 }` after a confirmed receipt, and assert it is not called after the 409 rejection.

Create a traverse test with navigation, language, diagram, and solution-renderer mocks; keep the real adjustment engine:

```tsx
jest.mock('@/lib/analytics/events', () => ({ trackEvent: jest.fn(), trackComputationCompleted: jest.fn() }))
// Render with the default four legs, click 'Calculate Adjustment', then:
expect(trackComputationCompleted).toHaveBeenCalledWith({ tool: 'traverse', method: 'bowditch', stations: 4 })
```

- [ ] **Step 2: Run the three test suites and verify the new assertions fail**

Run: `npx jest src/app/project/new/page.test.tsx src/app/import/page.test.tsx src/app/tools/traverse/page.test.tsx --runInBand`
Expected: FAIL on the new event assertions.

- [ ] **Step 3: Emit events after confirmed success**

After a valid project ID in `project/new/page.tsx`:

```ts
trackProjectCreated(projectType, project.id)
```

After `validatePointImportReceipt()` succeeds in `import/page.tsx` and before the confirmed dispatch:

```ts
trackPointImportCompleted({ projectId: capture.projectId, format: parsed?.format ?? format, rows: saved.imported })
```

Immediately after a successful traverse result in `traverse/page.tsx`, retaining `trackEvent('tool_used', ...)`:

```ts
trackComputationCompleted({ tool: 'traverse', method, stations: legs.length })
```

- [ ] **Step 4: Run the three suites and verify they pass**

Run: `npx jest src/app/project/new/page.test.tsx src/app/import/page.test.tsx src/app/tools/traverse/page.test.tsx --runInBand`
Expected: PASS, including no import event on rejection.

- [ ] **Step 5: Commit activation instrumentation**

```bash
git add src/app/project/new/page.tsx src/app/project/new/page.test.tsx src/app/import/page.tsx src/app/import/page.test.tsx src/app/tools/traverse/page.tsx src/app/tools/traverse/page.test.tsx
git commit -m "feat(analytics): measure successful activation steps"
```

---

### Task 7: Instrument export and client-package handover

**Files:**
- Modify: `src/components/workspace/stages/DeliverStagePanel.tsx`
- Modify: `src/components/workspace/stages/__tests__/DeliverStagePanel.test.tsx`

**Interfaces:**
- Consumes: `trackExportSucceeded()`, `trackClientPackagePrepared()`, `trackClientPackageEmailSent()`.
- Produces: events only after download, signed-link creation, or email acceptance.

- [ ] **Step 1: Add failing analytics assertions to existing success and failure tests**

Mock the three helpers at the top of the suite. In the package success test, expect prepared and email-sent with `p1`; in the blocked-package and refused-email tests, expect the corresponding helper was not called. Add a successful final DXF response test and expect:

```ts
expect(trackExportSucceeded).toHaveBeenCalledWith({ projectId: 'p1', format: 'dxf', mode: 'final' })
```

Extend the blocked-export test with `expect(trackExportSucceeded).not.toHaveBeenCalled()` and the draft-working-copy test with `mode: 'draft'`.

- [ ] **Step 2: Run the suite and verify the new assertions fail**

Run: `npx jest src/components/workspace/stages/__tests__/DeliverStagePanel.test.tsx --runInBand`
Expected: FAIL because no workflow helpers are called.

- [ ] **Step 3: Add success-only instrumentation**

After the export blob download is initiated:

```ts
trackExportSucceeded({ projectId, format, mode })
```

After `preparePackage()` receives and validates a signed URL:

```ts
trackClientPackagePrepared(projectId)
```

After the email endpoint returns a successful accepted response:

```ts
trackClientPackageEmailSent(projectId)
```

Do not emit email-sent for WhatsApp, clipboard copies, refused packages, refused email, or failed downloads.

- [ ] **Step 4: Run the suite and verify it passes**

Run: `npx jest src/components/workspace/stages/__tests__/DeliverStagePanel.test.tsx --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit handover instrumentation**

```bash
git add src/components/workspace/stages/DeliverStagePanel.tsx src/components/workspace/stages/__tests__/DeliverStagePanel.test.tsx
git commit -m "feat(analytics): measure export and client handover success"
```

---

### Task 8: Add the authenticated funnel aggregation endpoint

**Files:**
- Create: `src/app/api/analytics/funnel/route.ts`
- Create: `src/app/api/analytics/funnel/route.test.ts`

**Interfaces:**
- Consumes: `WORKFLOW_FUNNEL_STEPS`, `WORKFLOW_FUNNEL_PERIODS`, `WorkflowFunnelPeriod`, `WorkflowFunnelResponse`, `db.query`, `apiHandler({ auth: true })`.
- Produces: `GET /api/analytics/funnel?days=N` returning `WorkflowFunnelResponse`.

- [ ] **Step 1: Write failing API tests**

```ts
/** @jest-environment node */
import { NextRequest } from 'next/server'
const mockQuery = jest.fn()
jest.mock('@/lib/db', () => ({ db: { query: (...args: unknown[]) => mockQuery(...args) } }))
const mockApiHandler = jest.fn((_options: unknown, handler: (req: NextRequest, ctx: { userId: string }) => Promise<Response>) => async (req: NextRequest) => handler(req, { userId: 'current-user' }))
jest.mock('@/lib/apiHandler', () => ({ apiHandler: mockApiHandler }))
import { GET } from './route'

const request = (days = '30') => new NextRequest(`http://localhost/api/analytics/funnel?days=${days}`)

test('returns ordered zero-filled counts for the current user and period', async () => {
  mockQuery.mockResolvedValue({ rows: [{ action: 'project_created', count: 3 }] })
  const response = await GET(request('7'))
  expect(response.status).toBe(200)
  const body = await response.json()
  expect(body.days).toBe(7)
  expect(body.steps).toHaveLength(6)
  expect(body.steps[0]).toEqual({ event: 'project_created', label: 'Projects created', count: 3 })
  expect(body.steps[1].count).toBe(0)
  expect(mockQuery.mock.calls[0][1]).toEqual(['current-user', [
    'project_created', 'point_import_completed', 'computation_completed',
    'export_succeeded', 'client_package_prepared', 'client_package_email_sent',
  ], 7])
  expect(mockQuery.mock.calls[0][0]).toContain('user_id = $1')
  expect(mockApiHandler).toHaveBeenCalledWith(expect.objectContaining({ auth: true }), expect.any(Function))
})

test.each(['0', 'NaN', '31', '-7'])('rejects invalid days=%s without querying', async days => {
  expect((await GET(request(days))).status).toBe(400)
  expect(mockQuery).not.toHaveBeenCalled()
})
```

- [ ] **Step 2: Run the API test and verify it fails**

Run: `npx jest src/app/api/analytics/funnel/route.test.ts --runInBand`
Expected: FAIL because the route does not exist.

- [ ] **Step 3: Implement the endpoint**

```ts
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { WORKFLOW_FUNNEL_STEPS, WORKFLOW_FUNNEL_PERIODS, type WorkflowFunnelPeriod, type WorkflowFunnelResponse } from '@/lib/analytics/workflowFunnel'

interface CountRow { action: string; count: number }
const events = WORKFLOW_FUNNEL_STEPS.map(step => step.event)
export const GET = apiHandler({ auth: true, rateLimit: { max: 60, windowMs: 60000 } }, async (req, ctx) => {
  const raw = req.nextUrl.searchParams.get('days') ?? '30'
  const numeric = Number(raw)
  if (!WORKFLOW_FUNNEL_PERIODS.includes(numeric as WorkflowFunnelPeriod)) {
    return NextResponse.json({ error: 'days must be one of 7, 30, 90, or 365' }, { status: 400 })
  }
  const days = numeric as WorkflowFunnelPeriod
  const { rows } = await db.query<CountRow>(
    `SELECT action, COUNT(*)::int AS count FROM audit_logs
     WHERE user_id = $1 AND action = ANY($2::text[])
       AND created_at >= NOW() - make_interval(days => $3)
     GROUP BY action`,
    [ctx.userId, [...events], days],
  )
  const counts = new Map(rows.map(row => [row.action, Number(row.count)]))
  const body: WorkflowFunnelResponse = {
    days,
    steps: WORKFLOW_FUNNEL_STEPS.map(step => ({ ...step, count: counts.get(step.event) ?? 0 })),
  }
  return NextResponse.json(body, { headers: { 'cache-control': 'private, no-store' } })
})
```

- [ ] **Step 4: Run the API test and verify it passes**

Run: `npx jest src/app/api/analytics/funnel/route.test.ts --runInBand`
Expected: PASS, including all invalid-period cases.

- [ ] **Step 5: Commit the endpoint**

```bash
git add src/app/api/analytics/funnel/route.ts src/app/api/analytics/funnel/route.test.ts
git commit -m "feat(analytics): add a user-scoped workflow funnel endpoint"
```

---

### Task 9: Add the isolated analytics workflow card

**Files:**
- Create: `src/components/analytics/WorkflowFunnelCard.tsx`
- Create: `src/components/analytics/WorkflowFunnelCard.test.tsx`
- Modify: `src/app/analytics/page.tsx`

**Interfaces:**
- Consumes: `GET /api/analytics/funnel?days=N`, `WorkflowFunnelResponse`, `WorkflowFunnelPeriod`.
- Produces: `<WorkflowFunnelCard period="7d" />` with loading, zero-filled, and unavailable states.

- [ ] **Step 1: Write failing card tests**

```tsx
import { render, screen } from '@testing-library/react'
import WorkflowFunnelCard from './WorkflowFunnelCard'
const originalFetch = global.fetch
afterEach(() => { global.fetch = originalFetch })

test('shows ordered completion counts for the selected period', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    days: 7,
    steps: [
      { event: 'project_created', label: 'Projects created', count: 2 },
      { event: 'point_import_completed', label: 'Point imports confirmed', count: 1 },
      { event: 'computation_completed', label: 'Computations completed', count: 0 },
      { event: 'export_succeeded', label: 'Exports downloaded', count: 0 },
      { event: 'client_package_prepared', label: 'Client packages prepared', count: 0 },
      { event: 'client_package_email_sent', label: 'Client package emails sent', count: 0 },
    ],
  }) })) as unknown as typeof fetch
  render(<WorkflowFunnelCard period="7d" />)
  expect(await screen.findByText('Projects created')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
  expect(global.fetch).toHaveBeenCalledWith('/api/analytics/funnel?days=7', expect.objectContaining({ signal: expect.any(AbortSignal) }))
})

test('shows an honest empty state when every completion count is zero', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    days: 30,
    steps: ['project_created', 'point_import_completed', 'computation_completed', 'export_succeeded', 'client_package_prepared', 'client_package_email_sent']
      .map(event => ({ event, label: event, count: 0 })),
  }) })) as unknown as typeof fetch
  render(<WorkflowFunnelCard period="30d" />)
  expect(await screen.findByText('No completed workflow steps in this period.')).toBeInTheDocument()
})

test('shows an unavailable message without replacing it with zeroes', async () => {
  global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch
  render(<WorkflowFunnelCard period="30d" />)
  expect(await screen.findByText('Workflow completions are unavailable right now.')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run the card test and verify it fails**

Run: `npx jest src/components/analytics/WorkflowFunnelCard.test.tsx --runInBand`
Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement the card and integrate it into the existing page**

Create a client component that maps `7d/30d/90d/1y` to `7/30/90/365`, aborts superseded requests, validates the six-step response shape, and renders a responsive six-item definition list. Include the exact empty message `No completed workflow steps in this period.` when every count is zero and `Workflow completions are unavailable right now.` on failure. Use `role="status"` for loading and `role="alert"` for failure. The visible note is `Completion events, not unique projects or conversion rates.`

Add to `src/app/analytics/page.tsx`:

```tsx
import WorkflowFunnelCard from '@/components/analytics/WorkflowFunnelCard'
// Immediately before the Storage, API, and Team info section:
<WorkflowFunnelCard period={period} />
```

- [ ] **Step 4: Run card and analytics-related tests**

Run: `npx jest src/components/analytics/WorkflowFunnelCard.test.tsx src/app/api/analytics/funnel/route.test.ts src/lib/analytics/workflowFunnel.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit the readout**

```bash
git add src/components/analytics/WorkflowFunnelCard.tsx src/components/analytics/WorkflowFunnelCard.test.tsx src/app/analytics/page.tsx
git commit -m "feat(analytics): show workflow completion counts"
```

---

### Task 10: Full verification and one production promotion

**Files:**
- Review only: all files changed in Tasks 1–9 plus the approved spec.
- Do not stage unrelated existing working-tree changes.

**Interfaces:**
- Consumes: all prior task deliverables.
- Produces: verified release on `metardu.space`.

- [ ] **Step 1: Run focused tests and static gates**

```bash
npx jest src/lib/tools/registry.test.ts src/app/tools/page.test.tsx src/components/layout/QuickCompute.test.tsx src/lib/analytics/workflowFunnel.test.ts src/app/project/new/page.test.tsx src/app/import/page.test.tsx src/app/tools/traverse/page.test.tsx src/components/workspace/stages/__tests__/DeliverStagePanel.test.tsx src/app/api/analytics/funnel/route.test.ts src/components/analytics/WorkflowFunnelCard.test.tsx --runInBand
npm run typecheck
node scripts/i18n-sync.mjs --check
npm run lint
```

Expected: all tests and gates pass with no skipped failures.

- [ ] **Step 2: Review the exact release diff and invariants**

```bash
git diff --check
git status --short
git diff --stat 18f275a9..HEAD
```

Confirm: every tool route remains present, only three explicit unlisted routes exist, eight gates are unchanged, no analytics payload contains sensitive content, and unrelated files are not staged.

- [ ] **Step 3: Push the reviewed commits to main**

```bash
git push origin HEAD:main
```

Expected: pre-push security, schema, type, lint, secret, and changed-file test gates pass.

- [ ] **Step 4: Verify the deployment and production health**

Identify the run with `gh run list --workflow "Deploy to Production" --branch main --limit 1`, wait with `gh run watch <run-id> --exit-status`, then verify:

```bash
curl.exe -sS https://metardu.space/api/public/health
curl.exe -sS -o NUL -w "root_status=%{http_code}\n" https://metardu.space/
```

Expected: workflow success, HTTP 200, and `releaseId` equal to the pushed HEAD. Record the run ID and release ID in the completion report. Do not claim field/device proof from synthetic tests.
