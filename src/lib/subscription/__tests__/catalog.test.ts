import { PLAN_CATALOG, getPlan } from '../catalog'
import { TIERS, FEATURE_LABELS, canAccess } from '../featureGates'

it('derives marketed plan features from the enforced entitlement tiers', () => {
  for (const plan of PLAN_CATALOG) {
    expect(plan.features).toEqual(TIERS[plan.id].features.map((key) => FEATURE_LABELS[key]))
  }
})

it('gates white-label configuration to Firm and Enterprise only', () => {
  expect(canAccess('firm', 'white_label')).toBe(true)
  expect(canAccess('enterprise', 'white_label')).toBe(true)
  expect(canAccess('team', 'white_label')).toBe(false)
  expect(canAccess('pro', 'white_label')).toBe(false)
  expect(canAccess('free', 'white_label')).toBe(false)
  expect(getPlan('firm')?.features).toContain('White-label configuration')
  expect(getPlan('team')?.features).not.toContain('White-label configuration')
})

it('keeps firm/enterprise product features at parity (seats are the difference)', () => {
  expect(getPlan('firm')?.features).toEqual(getPlan('enterprise')?.features)
  expect(getPlan('firm')?.includedSeats).toBe(5)
  expect(getPlan('enterprise')?.includedSeats).toBe(-1)
})
