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
