import { readdirSync, existsSync } from 'node:fs'
import { TOOL_DEFINITIONS, TOOL_SECTION_ORDER, getCatalogTools, getQuickComputeGroups, getToolByHref, getToolGateMap } from './registry'

const routeHrefs = readdirSync('src/app/tools', { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(`src/app/tools/${entry.name}/page.tsx`))
  .map(entry => `/tools/${entry.name}`)

test('GNSS has one canonical card and baseline remains a search alias', () => {
  const gnss = getToolByHref('/tools/gnss')
  expect(gnss?.aliases).toContain('GNSS Baseline')
  expect(getCatalogTools().filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
  expect(getQuickComputeGroups().flatMap(group => group.items).filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
})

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
