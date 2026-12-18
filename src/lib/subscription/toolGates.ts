/**
 * Tool plan-gate registry — compatibility facade over the canonical registry.
 * ==========================================================================
 *
 * Maps each gated tool route to the minimum plan + feature key required.
 * Tools NOT in this map are available on ALL tiers (free+).
 *
 * P0-2 (2026-07-24): Previously this map lived only inside
 * `src/app/tools/page.tsx` as a local const, so the catalog page could
 * show lock badges — but the actual tool `page.tsx` files never
 * re-checked the gate. A free user could bypass the gate by typing the
 * URL directly (e.g. `/tools/civil-export`).
 *
 * Now this shared module re-exports the gate map from the canonical
 * tool registry (`src/lib/tools/registry.ts`), keeping the historical
 * `TOOL_GATES` / `GateInfo` / `getToolGate()` API stable for the
 * catalog page, `<ToolGate toolPath="/tools/...">`, and tests.
 *
 * Note: this is a CLIENT-SIDE gate for UX. The real enforcement for
 * any tool that calls a gated server-side API (e.g. /api/export/*)
 * happens server-side via the `requirePlan()` decorator on the API
 * route. This client gate just prevents the user from seeing the tool
 * UI when they can't use it.
 */

import { getToolGateMap, type ToolGateInfo } from '@/lib/tools/registry'
import type { PlanId } from '@/lib/subscription/catalog'

export type GateInfo = ToolGateInfo

export const TOOL_GATES: Record<string, GateInfo> = getToolGateMap()

/** Plan rank for comparison (free < pro < team < firm < enterprise). */
export const PLAN_RANK: Record<PlanId, number> = {
  free: 0,
  pro: 1,
  team: 2,
  firm: 3,
  enterprise: 4,
}

/**
 * Look up the gate for a tool path. Returns `null` if the tool is free.
 */
export function getToolGate(toolPath: string): GateInfo | null {
  return TOOL_GATES[toolPath] ?? null
}
