/**
 * Motion principles registry: completeness, Doherty budget, easing purity.
 */
import {
  MOTION_DOHTERY_BUDGET_MS,
  MOTION_FAST_MS,
  MOTION_MEDIUM_MS,
  MOTION_PRINCIPLES,
  MOTION_SLOW_MS,
  easeOutExpo,
  interpolateRollingValue,
  staggerDelayMs,
  withinDohertyBudget,
} from '../principles'

test('all 19 principles are registered exactly once, in order', () => {
  expect(MOTION_PRINCIPLES).toHaveLength(19)
  expect(MOTION_PRINCIPLES.map(p => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
  expect(new Set(MOTION_PRINCIPLES.map(p => p.slug)).size).toBe(19)
  for (const principle of MOTION_PRINCIPLES) {
    expect(principle.name.length).toBeGreaterThan(0)
    expect(principle.application.length).toBeGreaterThan(20)
  }
})

test('every shipped duration sits inside the Doherty budget', () => {
  expect(MOTION_DOHTERY_BUDGET_MS).toBeLessThanOrEqual(400)
  for (const ms of [MOTION_FAST_MS, MOTION_MEDIUM_MS, MOTION_SLOW_MS]) {
    expect(ms).toBeLessThanOrEqual(MOTION_DOHTERY_BUDGET_MS)
  }
  expect(withinDohertyBudget(5000)).toBe(MOTION_DOHTERY_BUDGET_MS)
  expect(withinDohertyBudget(120)).toBe(120)
  expect(withinDohertyBudget(Number.NaN)).toBe(MOTION_MEDIUM_MS)
})

test('stagger delays are capped so the cascade never exceeds the budget', () => {
  expect(staggerDelayMs(0)).toBe(0)
  expect(staggerDelayMs(3)).toBe(135)
  expect(staggerDelayMs(50)).toBe(MOTION_DOHTERY_BUDGET_MS)
})

test('easing and interpolation are bounded and hit exact endpoints', () => {
  expect(easeOutExpo(0)).toBe(0)
  expect(easeOutExpo(1)).toBe(1)
  expect(easeOutExpo(-1)).toBe(0)
  expect(easeOutExpo(2)).toBe(1)
  expect(interpolateRollingValue(10, 110, 0)).toBe(10)
  expect(interpolateRollingValue(10, 110, 1)).toBe(110)
  const mid = interpolateRollingValue(0, 100, 0.5)
  expect(mid).toBeGreaterThan(50)
  expect(mid).toBeLessThan(100)
})
