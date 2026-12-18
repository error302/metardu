import { getCatalogTools, getQuickComputeGroups, getToolByHref } from './registry'

test('GNSS has one canonical card and baseline remains a search alias', () => {
  const gnss = getToolByHref('/tools/gnss')
  expect(gnss?.aliases).toContain('GNSS Baseline')
  expect(getCatalogTools().filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
  expect(getQuickComputeGroups().flatMap(group => group.items).filter(tool => tool.href === '/tools/gnss')).toHaveLength(1)
})
