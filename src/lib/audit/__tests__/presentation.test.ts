import {
  auditActionMeta,
  auditAge,
  auditDetails,
  auditHref,
  auditResourceLabel,
  formatAuditTimestamp,
  humanizeToken,
  parseAuditFilters,
  AUDIT_PAGE_SIZE,
} from '../presentation'

describe('auditActionMeta', () => {
  it('maps known actions to readable labels and tones', () => {
    expect(auditActionMeta('create')).toEqual({ label: 'Created', tone: 'create' })
    expect(auditActionMeta('UPDATE')).toEqual({ label: 'Updated', tone: 'update' })
    expect(auditActionMeta('delete')).toEqual({ label: 'Deleted', tone: 'delete' })
    expect(auditActionMeta('login')).toEqual({ label: 'Signed in', tone: 'security' })
    expect(auditActionMeta('approve')).toEqual({ label: 'Approved', tone: 'access' })
  })

  it('humanizes unknown actions instead of showing raw identifiers', () => {
    expect(auditActionMeta('map_feature_rejected')).toEqual({ label: 'Map feature rejected', tone: 'neutral' })
    expect(auditActionMeta(null)).toEqual({ label: 'Activity', tone: 'neutral' })
  })
})

describe('auditResourceLabel', () => {
  it('uses known entity names', () => {
    expect(auditResourceLabel('survey_points')).toBe('Survey point')
    expect(auditResourceLabel('users')).toBe('Account')
  })

  it('falls back to a singularized readable label', () => {
    expect(auditResourceLabel('road_sections')).toBe('Road section')
    expect(auditResourceLabel('project_entries')).toBe('Project entry')
    expect(auditResourceLabel('status')).toBe('Status')
    expect(auditResourceLabel(null)).toBe('System')
  })
})

describe('auditDetails', () => {
  it('flattens primitives and summarises complex values', () => {
    const details = auditDetails({
      reason: 'duplicate beacon',
      verified: true,
      count: 0,
      tags: ['a', 'b'],
      before: { name: 'old' },
      empty: null,
    })
    expect(details).toEqual([
      { key: 'reason', label: 'Reason', value: 'duplicate beacon', isComplex: false },
      { key: 'verified', label: 'Verified', value: 'true', isComplex: false },
      { key: 'count', label: 'Count', value: '0', isComplex: false },
      { key: 'tags', label: 'Tags', value: '2 items', isComplex: true },
      { key: 'before', label: 'Before', value: '{"name":"old"}', isComplex: true },
    ])
  })

  it('pushes the user agent last and truncates very long values', () => {
    const details = auditDetails({ user_agent: 'Mozilla/5.0', note: 'x'.repeat(400) })
    expect(details.map((detail) => detail.key)).toEqual(['note', 'user_agent'])
    expect(details[0].value).toHaveLength(300)
    expect(details[0].value.endsWith('…')).toBe(true)
  })

  it('returns nothing for missing or non-object details', () => {
    expect(auditDetails(null)).toEqual([])
    expect(auditDetails('text')).toEqual([])
    expect(auditDetails([1, 2])).toEqual([])
  })
})

describe('parseAuditFilters', () => {
  it('defaults to the first page with no filters', () => {
    expect(parseAuditFilters({})).toEqual({
      action: '', table: '', from: '', to: '', page: 1, pageSize: AUDIT_PAGE_SIZE, offset: 0,
    })
  })

  it('accepts valid values and drops unusable dates', () => {
    const filters = parseAuditFilters({
      action: ['  create  '],
      table: 'survey_points',
      from: '2026-12-01',
      to: 'not-a-date',
      page: '3',
    })
    expect(filters).toMatchObject({ action: 'create', table: 'survey_points', from: '2026-12-01', to: '', page: 3 })
    expect(filters.offset).toBe(2 * AUDIT_PAGE_SIZE)
  })

  it('swaps an inverted date range and clamps the page', () => {
    expect(parseAuditFilters({ from: '2026-12-10', to: '2026-12-01' })).toMatchObject({ from: '2026-12-01', to: '2026-12-10' })
    expect(parseAuditFilters({ page: '-4' }).page).toBe(1)
    expect(parseAuditFilters({ page: '99999999' }).page).toBe(10_000)
    expect(parseAuditFilters({ action: 'x'.repeat(200) }).action).toHaveLength(80)
  })
})

describe('auditHref', () => {
  it('round-trips filters and omits the first page', () => {
    expect(auditHref({ action: 'create', table: 'survey_points', from: '2026-12-01', to: '2026-12-10', page: 2 }))
      .toBe('/audit-logs?action=create&table=survey_points&from=2026-12-01&to=2026-12-10&page=2')
    expect(auditHref({ action: 'create', page: 1 })).toBe('/audit-logs?action=create')
    expect(auditHref({})).toBe('/audit-logs')
  })
})

describe('timestamps', () => {
  it('formats in UTC regardless of host timezone', () => {
    expect(formatAuditTimestamp('2026-12-10T13:08:45Z')).toBe('10 Dec 2026, 13:08 UTC')
    expect(formatAuditTimestamp('nonsense')).toBe('Unknown time')
  })

  it('reports a coarse age', () => {
    const now = Date.parse('2026-12-12T12:00:00Z')
    expect(auditAge('2026-12-12T11:59:40Z', now)).toBe('just now')
    expect(auditAge('2026-12-12T11:30:00Z', now)).toBe('30 min ago')
    expect(auditAge('2026-12-12T09:00:00Z', now)).toBe('3 h ago')
    expect(auditAge('2026-12-01T12:00:00Z', now)).toBe('11 d ago')
  })

  it('humanizes snake and camel case tokens', () => {
    expect(humanizeToken('road_field_plan')).toBe('Road field plan')
    expect(humanizeToken('roadFieldPlan')).toBe('Road field plan')
    expect(humanizeToken('')).toBe('Unknown')
  })
})
