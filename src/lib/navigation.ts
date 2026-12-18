import {
  BadgeDollarSign, BarChart2,
  BookOpen, Building2, CalendarDays,
  CodeXml,
  CreditCard, FileBadge,
  FileSearch, FileSpreadsheet, FolderKanban,
  Globe, GraduationCap, HardDrive, IdCard,
  LandPlot, Layout, MapPinned, Mountain,
  NotebookPen, Radar, RadioTower, Route,
  Scale, ScanSearch, Settings2,
  ShieldCheck, Store,
  UserRound, Users, Workflow
} from 'lucide-react'
import type { ComponentType } from 'react'
import { getToolByHref } from '@/lib/tools/registry'

/**
 * Sidebar metadata for registered tool routes comes from the canonical
 * registry — the label, description and icon are the tool's own. Only
 * entries whose href begins `/tools/` use this; non-tool navigation
 * (workspaces, documents, settings, admin) keeps its own metadata.
 * Throws at module load if a navigation entry points at an unregistered
 * tool route, so the sidebar can never drift from the registry.
 */
function toolMetadata(href: string) {
  const tool = getToolByHref(href)
  if (!tool) throw new Error(`Unregistered navigation tool: ${href}`)
  return { label: tool.title, description: tool.description, icon: tool.icon }
}

export interface NavItem {
  label: string
  href: string
  icon: ComponentType<{ className?: string }>
  badge?: 'NEW' | 'AI' | 'BETA'
  description: string
  group: NavGroup
  requiresSubscription?: 'pro' | 'enterprise'
  adminOnly?: boolean
}

export type NavGroup =
  | 'CORE_TOOLS'
  | 'DOCUMENTS'
  | 'DATA'
  | 'COMMUNITY'
  | 'ENTERPRISE'
  | 'SETTINGS'
  | 'AI_MODULES'
  | 'ADMIN'

export const NAV_GROUPS: Record<NavGroup, { label: string; order: number }> = {
  CORE_TOOLS: { label: 'Survey Tools', order: 1 },
  DOCUMENTS: { label: 'Documents', order: 2 },
  DATA: { label: 'Data & Integration', order: 3 },
  COMMUNITY: { label: 'Community', order: 4 },
  ENTERPRISE: { label: 'Enterprise', order: 5 },
  SETTINGS: { label: 'Settings', order: 6 },
  AI_MODULES: { label: 'AI Modules', order: 7 },
  ADMIN: { label: 'Admin', order: 0 },
}

export const NAV_ITEMS: NavItem[] = [
  // CORE TOOLS
  { label: 'Dashboard', href: '/dashboard', icon: Layout, group: 'CORE_TOOLS', description: 'Project overview and recent activity' },
  { ...toolMetadata('/tools/traverse'), href: '/tools/traverse', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/cogo'), href: '/tools/cogo', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/leveling'), href: '/tools/leveling', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/road-design'), href: '/tools/road-design', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/setting-out'), href: '/tools/setting-out', group: 'CORE_TOOLS' },
  { label: 'Job Schedule', href: '/schedule', icon: CalendarDays, group: 'CORE_TOOLS', description: 'Plan and track survey job schedules with reminders' },
  { label: 'Field Book', href: '/fieldbook', icon: NotebookPen, group: 'CORE_TOOLS', description: 'Digital field book with offline sync' },
  { ...toolMetadata('/tools/coordinates'), href: '/tools/coordinates', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/distance'), href: '/tools/distance', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/bearing'), href: '/tools/bearing', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/area'), href: '/tools/area', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/grade'), href: '/tools/grade', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/curves'), href: '/tools/curves', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/vertical-curve-designer'), href: '/tools/vertical-curve-designer', group: 'CORE_TOOLS', badge: 'NEW' },
  { ...toolMetadata('/tools/chainage'), href: '/tools/chainage', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/tacheometry'), href: '/tools/tacheometry', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/cross-sections'), href: '/tools/cross-sections', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/two-peg-test'), href: '/tools/two-peg-test', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/earthworks'), href: '/tools/earthworks', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/gnss'), href: '/tools/gnss', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/missing-line'), href: '/tools/missing-line', group: 'CORE_TOOLS' },
  { ...toolMetadata('/tools/3d-viewer'), href: '/tools/3d-viewer', group: 'CORE_TOOLS', badge: 'NEW' },
  { ...toolMetadata('/tools/rtk-corrections'), href: '/tools/rtk-corrections', group: 'CORE_TOOLS', badge: 'NEW' },
  { label: 'Road Design', href: '/engineering-workflow', icon: Route, group: 'CORE_TOOLS', badge: 'NEW', description: 'Integrated road design: horizontal → vertical → sections → earthworks → export' },
  { label: 'Topo Pipeline', href: '/topographic-workflow', icon: Mountain, group: 'CORE_TOOLS', badge: 'NEW', description: 'Integrated topo survey: import → contours → drawing → export' },

  // DOCUMENTS
  { label: 'Deed Plan', href: '/deed-plan', icon: FileBadge, group: 'DOCUMENTS', badge: 'NEW', description: 'Kenya Survey Regulations compliant deed plans' },
  { ...toolMetadata('/tools/survey-report-builder'), href: '/tools/survey-report-builder', group: 'DOCUMENTS', badge: 'NEW' },
  { ...toolMetadata('/tools/beacon-reference'), href: '/tools/beacon-reference', group: 'DOCUMENTS' },
  { ...toolMetadata('/tools/survey-regulations'), href: '/tools/survey-regulations', group: 'DOCUMENTS' },
  { ...toolMetadata('/tools/us-survey-reference'), href: '/tools/us-survey-reference', group: 'DOCUMENTS' },

  // AI MODULES
  { label: 'FieldGuard AI', href: '/fieldguard', icon: ShieldCheck, group: 'AI_MODULES', badge: 'AI', description: 'GNSS/total-station data cleaner and outlier detection', requiresSubscription: 'pro' },
  { label: 'CadastraAI', href: '/cadastra', icon: LandPlot, group: 'AI_MODULES', badge: 'AI', description: 'Boundary dispute detection, overlap and gap analysis', requiresSubscription: 'pro' },
  { label: 'SurveyFlow', href: '/automator', icon: Workflow, group: 'AI_MODULES', badge: 'NEW', description: 'Drag-and-drop workflow automation builder', requiresSubscription: 'pro' },

  // DATA
  { label: 'Projects', href: '/projects', icon: FolderKanban, group: 'DATA', description: 'Manage survey projects and revision history' },
  { label: 'Online Services', href: '/online', icon: Globe, group: 'DATA', description: 'GNSS baseline, coordinate API, Sentinel-2 imagery' },
  { label: 'Parcel Records', href: '/parcel', icon: IdCard, group: 'DATA', description: 'Account records, shared references, and official Ardhisasa handoff' },
  { label: 'Land Law', href: '/land-law', icon: Scale, group: 'DATA', badge: 'NEW', description: 'Boundary law, dispute resolution, plan compliance' },
  { label: 'KenCORS', href: '/kencors', icon: RadioTower, group: 'DATA', description: 'Kenya CORS RTK correction network' },
  { label: 'Field Data', href: '/field', icon: HardDrive, group: 'DATA', description: 'Field data collection and sync' },
  { label: 'Import', href: '/import', icon: FileSpreadsheet, group: 'DATA', description: 'Import survey data from various formats' },
  { label: 'CP Certificates', href: '/cpd', icon: FileSearch, group: 'DATA', description: 'CPD tracker and certificates' },

  // COMMUNITY
  { label: 'Community', href: '/community', icon: Users, group: 'COMMUNITY', badge: 'NEW', description: 'Surveyor network hub' },
  { label: 'Marketplace', href: '/marketplace', icon: Store, group: 'COMMUNITY', badge: 'NEW', description: 'Buy, sell and rent survey equipment' },
  // Peer Review page removed — feature not yet built. Will re-add when implemented.
  { label: 'Beacons Map', href: '/beacons', icon: MapPinned, group: 'COMMUNITY', description: 'Community beacon map' },
  { label: 'Plan Checker', href: '/ai-plan-checker', icon: ScanSearch, group: 'COMMUNITY', description: 'Compliance check against Survey Act & RDM 1.1' },

  // ENTERPRISE
  { label: 'Analytics', href: '/analytics', icon: BarChart2, group: 'ENTERPRISE', description: 'Usage analytics and performance', requiresSubscription: 'enterprise' },
  { label: 'Audit Logs', href: '/audit-logs', icon: ShieldCheck, group: 'ENTERPRISE', description: 'Security and compliance audit trail', requiresSubscription: 'enterprise' },
  { label: 'White Label', href: '/white-label', icon: Building2, group: 'ENTERPRISE', badge: 'NEW', description: 'Enterprise branding configuration', requiresSubscription: 'enterprise' },
  { label: 'Organization', href: '/organization', icon: Users, group: 'ENTERPRISE', badge: 'NEW', description: 'Manage organization seats and members', requiresSubscription: 'enterprise' },
  { label: 'University', href: '/university', icon: GraduationCap, group: 'ENTERPRISE', badge: 'NEW', description: 'University API and student management', requiresSubscription: 'enterprise' },
  { label: 'API Docs', href: '/api-docs', icon: CodeXml, group: 'ENTERPRISE', description: 'REST API documentation and keys' },

  // ADMIN
  { label: 'Admin Dashboard', href: '/admin', icon: ShieldCheck, group: 'ADMIN', description: 'Platform administration', adminOnly: true },
  { label: 'User Management', href: '/admin/users', icon: Users, group: 'ADMIN', description: 'Manage users and roles', adminOnly: true },

  // SETTINGS
  { label: 'Profile', href: '/profile', icon: UserRound, group: 'SETTINGS', description: 'User profile settings' },
  { label: 'Account', href: '/account', icon: Settings2, group: 'SETTINGS', description: 'Account management' },
  { label: 'Equipment Tracker', href: '/equipment', icon: Radar, group: 'SETTINGS', description: 'Instrument calibration tracker and reminders' },
  { label: 'Billing', href: '/checkout', icon: CreditCard, group: 'SETTINGS', description: 'Subscription and payment history' },
  { label: 'Pricing', href: '/pricing', icon: BadgeDollarSign, group: 'SETTINGS', description: 'Subscription plans' },
  { label: 'Documentation', href: '/docs', icon: BookOpen, group: 'SETTINGS', description: 'Knowledge base and guides' },
]

export function getNavGroup(group: NavGroup): NavItem[] {
  return NAV_ITEMS.filter((item) => item.group === group)
}

export function getActiveGroups(): NavGroup[] {
  const groupsWithItems = new Set(NAV_ITEMS.map((item) => item.group))
  return Object.entries(NAV_GROUPS)
    .filter(([group]) => groupsWithItems.has(group as NavGroup))
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([group]) => group as NavGroup)
}

export function getNavItemByHref(href: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.href === href)
}
