/** @jest-environment node */
let subRow: Record<string, unknown> | null = null
let ownedCount = '0'
let pointsCount = '0'
let invitedCount = '0'

jest.mock('@/lib/db', () => {
  // Engine reads ADMIN_EMAILS at module load; set it before that happens.
  process.env.ADMIN_EMAILS = 'boss@example.com'
  return {
    db: {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM user_subscriptions')) return { rows: subRow ? [subRow] : [] }
        if (sql.includes('GROUP BY project_id')) return { rows: [] }
        if (sql.includes('FROM survey_points WHERE project_id = $1')) return { rows: [{ count: pointsCount }] }
        if (sql.includes('JOIN projects p')) return { rows: [{ count: invitedCount }] }
        if (sql.includes('FROM projects WHERE user_id')) return { rows: [{ count: ownedCount }] }
        return { rows: [] }
      }),
    },
  }
})

import { checkProjectLimit, checkPointsLimit, checkMemberLimit, checkFeatureAccess, getUsage } from '../subscriptionEngine'

const projectId = '22222222-2222-4222-8222-222222222222'
const subFor = (planId: string, seatCount = 0) => ({
  plan_id: planId,
  status: 'active',
  trial_ends_at: null,
  current_period_start: '2026-12-01T00:00:00.000Z',
  current_period_end: '2027-01-01T00:00:00.000Z',
  payment_method: null,
  currency: 'KES',
  seat_count: seatCount,
})

beforeEach(() => {
  subRow = null
  ownedCount = '0'
  pointsCount = '0'
  invitedCount = '0'
})

describe('checkPointsLimit', () => {
  it('denies the 51st free-tier point with an upgrade path', async () => {
    subRow = subFor('free')
    pointsCount = '50'
    const res = await checkPointsLimit('u1', 'crew@example.com', projectId, 1)
    expect(res.allowed).toBe(false)
    expect(res.upgradeTo).toBe('pro')
    expect(res.reason).toContain('(50/50)')
  })

  it('allows free-tier points under the limit', async () => {
    subRow = subFor('free')
    pointsCount = '49'
    await expect(checkPointsLimit('u1', 'crew@example.com', projectId, 1)).resolves.toEqual({ allowed: true })
  })

  it('counts the whole incoming batch against the limit', async () => {
    subRow = subFor('free')
    pointsCount = '48'
    const res = await checkPointsLimit('u1', 'crew@example.com', projectId, 5)
    expect(res.allowed).toBe(false)
  })

  it('treats a missing subscription row as free tier', async () => {
    subRow = null
    pointsCount = '50'
    const res = await checkPointsLimit('u1', 'crew@example.com', projectId, 1)
    expect(res.allowed).toBe(false)
    expect(res.upgradeTo).toBe('pro')
  })

  it('leaves paid tiers unlimited', async () => {
    subRow = subFor('pro')
    pointsCount = '9999'
    await expect(checkPointsLimit('u1', 'crew@example.com', projectId, 1)).resolves.toEqual({ allowed: true })
  })

  it('bypasses limits for admin emails', async () => {
    subRow = subFor('free')
    pointsCount = '50'
    await expect(checkPointsLimit('u1', 'boss@example.com', projectId, 1)).resolves.toEqual({ allowed: true })
  })
})

describe('feature upgrade target', () => {
  it('suggests Firm (not Team) when a Team account tries white-label', async () => {
    subRow = subFor('team')
    const res = await checkFeatureAccess('u1', 'white_label', 'crew@example.com')
    expect(res.allowed).toBe(false)
    expect(res.upgradeTo).toBe('firm')
  })

  it('suggests the first paid tier that has the feature from Free', async () => {
    subRow = subFor('free')
    const res = await checkFeatureAccess('u1', 'realtime_collab', 'crew@example.com')
    expect(res.upgradeTo).toBe('team')
  })
})

describe('seat usage (owner occupies the first seat)', () => {
  it('counts invited members across owned projects plus the owner', async () => {
    subRow = subFor('team')
    invitedCount = '2'
    const usage = await getUsage('u1')
    expect(usage.memberCount).toBe(3)
  })

  it('denies invites once the plan seats are full', async () => {
    subRow = subFor('team')
    invitedCount = '2'
    const res = await checkMemberLimit('u1', 'crew@example.com')
    expect(res.allowed).toBe(false)
    expect(res.canAddSeats).toBe(true)
  })

  it('allows invites while seats remain', async () => {
    subRow = subFor('team')
    invitedCount = '1'
    const res = await checkMemberLimit('u1', 'crew@example.com')
    expect(res.allowed).toBe(true)
  })
})

it('allows three owned projects on Free, including accounts without a billing row',async()=>{
  for (const sub of [null, subFor('free')]) {
    subRow=sub
    ownedCount='2'
    expect((await checkProjectLimit('u1')).allowed).toBe(true)
    ownedCount='3'
    expect((await checkProjectLimit('u1')).allowed).toBe(false)
  }
  subRow=subFor('pro')
  ownedCount='100'
  expect((await checkProjectLimit('u1')).allowed).toBe(true)
})
