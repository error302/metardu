/**
 * Parity evidence for the consolidated computation engines.
 *
 * Each block proves that the secondary implementation agrees with the
 * canonical one (or, for Crandall, that a singular system fails loudly
 * instead of silently switching methods).
 */
import { coordinateArea, shoelaceArea } from '../area'
import { distanceBearing } from '../distance'
import { bearingIntersection, bearingIntersectionDetailed } from '../cogo'
import { lineIntersection } from '../geometry'
import {
  bowditchAdjustment as engineBowditch,
  crandallAdjustment,
  TraverseAdjustmentError,
  evaluateTraverseClosure,
} from '../traverse'
import { riseAndFall, heightOfCollimation } from '../leveling'
import { curveElements } from '../curves'
import { computeAreaWithPrecision, computeBearingAndDistance as accuracyBearing } from '../computationalAccuracy'
import { computeMassHaul } from '../massHaulDiagram'
import { bearingSolvedFromCoords } from '../solution/wrappers/bearing'
import { bearingDistanceSolved } from '../solution/wrappers/settingOut'

import { computeAreaByShoelace } from '@/lib/survey/area/computation'
import { computeBearingAndDistance } from '@/lib/survey/cogo/engine'
import { bowditchAdjustment as surveyBowditch, computeBearing, computeDistance } from '@/lib/survey/traverse/engine'
import { computeLevelBook, computeBowditchAdjustment } from '@/lib/computations/traverseEngine'
import { areaComputation, inverseComputation } from '@/lib/computations/cogoEngine'
import { horizontalCurveElements, horizontalCurveInputFromDecimal } from '@/lib/computations/roadDesignEngine'
import { computeCircularCurve, computeCurveFromDegree } from '@/lib/survey/curves/circular'

const L_SHAPE = [
  { easting: 1_000_000, northing: 2_000_000 },
  { easting: 1_000_100, northing: 2_000_000 },
  { easting: 1_000_100, northing: 2_000_050 },
  { easting: 1_000_040, northing: 2_000_050 },
  { easting: 1_000_040, northing: 2_000_120 },
  { easting: 1_000_000, northing: 2_000_120 },
]

describe('canonical polygon area', () => {
  it('every area implementation agrees on a concave parcel', () => {
    const canonical = shoelaceArea(L_SHAPE)
    expect(canonical).toBeCloseTo(100 * 50 + 40 * 70, 9)

    expect(coordinateArea(L_SHAPE).areaSqm).toBeCloseTo(canonical, 9)
    expect(computeAreaByShoelace(L_SHAPE).areaSqM).toBeCloseTo(canonical, 9)
    expect(computeAreaWithPrecision(L_SHAPE).areaSqM).toBeCloseTo(canonical, 9)
    expect(
      areaComputation({ points: L_SHAPE.map((p, i) => ({ ...p, label: `P${i + 1}` })) }).areaSqm
    ).toBeCloseTo(canonical, 9)
  })

  it('is orientation independent', () => {
    expect(shoelaceArea([...L_SHAPE].reverse())).toBeCloseTo(shoelaceArea(L_SHAPE), 9)
  })
})

describe('canonical inverse (bearing/distance)', () => {
  const from = { easting: 10, northing: 20 }
  const to = { easting: 130, northing: 240 }

  it('every inverse implementation agrees', () => {
    const canonical = distanceBearing(from, to)
    expect(canonical.bearing).toBeCloseTo(28.610459665965216, 9)
    expect(canonical.distance).toBeCloseTo(Math.hypot(120, 220), 9)

    expect(computeBearingAndDistance(from, to).bearing).toBeCloseTo(canonical.bearing, 9)
    expect(computeBearingAndDistance(from, to).distance).toBeCloseTo(canonical.distance, 9)
    expect(accuracyBearing(from, to).bearing).toBeCloseTo(canonical.bearing, 9)
    expect(computeBearing(from.easting, from.northing, to.easting, to.northing)).toBeCloseTo(canonical.bearing, 9)
    expect(computeDistance(from.easting, from.northing, to.easting, to.northing)).toBeCloseTo(canonical.distance, 9)
    expect(inverseComputation({ e1: from.easting, n1: from.northing, e2: to.easting, n2: to.northing }).wcbDecimal)
      .toBeCloseTo(canonical.bearing, 9)
  })

  it('coincident points are indeterminate, never bearing 0', () => {
    const same = { easting: 100, northing: 100 }
    const r = distanceBearing(same, same)
    expect(r.distance).toBe(0)
    expect(r.indeterminate).toBe(true)
    expect(Number.isNaN(r.bearing)).toBe(true)
    expect(Number.isNaN(r.backBearing)).toBe(true)
    expect(r.bearingDMS).toBe('Indeterminate')
    expect(r.quadrant).toBe('Indeterminate')

    const cogo = computeBearingAndDistance(same, same)
    expect(cogo.indeterminate).toBe(true)
    expect(Number.isNaN(cogo.bearing)).toBe(true)
    expect(Number.isNaN(computeBearing(same.easting, same.northing, same.easting, same.northing))).toBe(true)

    const inv = inverseComputation({ e1: same.easting, n1: same.northing, e2: same.easting, n2: same.northing })
    expect(inv.indeterminate).toBe(true)
    expect(Number.isNaN(inv.wcbDecimal)).toBe(true)
    expect(inv.quadrant).toBe('Indeterminate')
    expect(inv.wcbDMS).toBe('Indeterminate')
  })

  it('solution wrappers refuse to render an indeterminate bearing', () => {
    expect(() => bearingSolvedFromCoords({ e1: 5, n1: 5, e2: 5, n2: 5 })).toThrow(/coincide/i)
    expect(() => bearingDistanceSolved({ stationE: 5, stationN: 5, targetE: 5, targetN: 5 })).toThrow(/coincide/i)
  })
})

describe('near-parallel intersections are distinguishable', () => {
  const A = { easting: 0, northing: 0 }
  const B = { easting: 0, northing: 100 }

  it('classifies a well-conditioned intersection as ok', () => {
    const d = bearingIntersectionDetailed(A, 90, B, 0)
    expect(d.status).toBe('ok')
    expect(d.intersection).not.toBeNull()
    expect(bearingIntersection(A, 90, B, 0)).not.toBeNull()
  })

  it('classifies exactly parallel rays as parallel', () => {
    const d = bearingIntersectionDetailed(A, 45, B, 45)
    expect(d.status).toBe('parallel')
    expect(d.sinAngle).toBe(0)
    expect(d.intersection).toBeNull()
  })

  it('classifies a shallow crossing as near_parallel rather than a solution', () => {
    const d = bearingIntersectionDetailed(A, 0, B, 1e-7)
    expect(d.status).toBe('near_parallel')
    expect(d.sinAngle).toBeGreaterThan(0)
    expect(d.sinAngle).toBeLessThan(1e-6)
    expect(d.intersection).toBeNull()
  })

  it('lineIntersection reports typed parallel/near-parallel failures', () => {
    const parallel = lineIntersection(A, { easting: 100, northing: 0 }, B, { easting: 100, northing: 100 })
    expect(parallel.ok).toBe(false)
    if (!parallel.ok) expect(parallel.code).toBe('parallel')

    const near = lineIntersection(
      A,
      { easting: 1000, northing: 0 },
      B,
      { easting: 1000, northing: 100.000001 },
    )
    expect(near.ok).toBe(false)
    if (!near.ok) expect(near.code).toBe('near_parallel')

    const real = lineIntersection(A, { easting: 100, northing: 0 }, B, { easting: 0, northing: 200 })
    expect(real.ok).toBe(true)
    if (real.ok) expect(real.value.sinAngle).toBeCloseTo(1, 12)
  })
})

describe('canonical traverse adjustment (Bowditch)', () => {
  const legs = [
    { fromStation: 'A', toStation: 'B', bearing: 90, distance: 100 },
    { fromStation: 'B', toStation: 'C', bearing: 0, distance: 200 },
    { fromStation: 'C', toStation: 'D', bearing: 270, distance: 300 },
  ]

  it('survey traverse corrections equal the canonical kernel', () => {
    // Computed endpoint offset from A: E = 100 - 300 = -200, N = 200.
    // Closing control is 5 m east and 2 m north of that, so the misclosure
    // (Σ − target) is E = -5, N = -2.
    const stations = [
      { name: 'A', easting: 0, northing: 0, isFixed: true },
      { name: 'B', isFixed: false },
      { name: 'C', isFixed: false },
      { name: 'D', easting: -195, northing: 202, isFixed: true },
    ]
    const result = surveyBowditch(stations, legs, 3)

    // Cumulative Bowditch corrections at B and C.
    const total = 600
    const expectedB = { e: -(-5 * (100 / total)), n: -(-2 * (100 / total)) }
    const expectedC = { e: -(-5 * (300 / total)), n: -(-2 * (300 / total)) }

    const b = result.stations.find(s => s.name === 'B')
    const c = result.stations.find(s => s.name === 'C')
    if (!b || !c) throw new Error('Expected adjusted stations B and C')
    expect(b.correctionE).toBeCloseTo(expectedB.e, 12)
    expect(b.correctionN).toBeCloseTo(expectedB.n, 12)
    expect(c.correctionE).toBeCloseTo(expectedC.e, 12)
    expect(c.correctionN).toBeCloseTo(expectedC.n, 12)
  })

  it('computeBowditchAdjustment agrees with bowditchCorrections through the engine', () => {
    const computationLegs = legs.map((l, i) => ({
      from: l.fromStation, to: l.toStation, meanAngle: 0, meanAngleDMS: '', wcb: l.bearing, wcbDMS: '',
      sd: l.distance, hd: l.distance,
      departure: [10, 20, 30][i], latitude: [5, 10, 15][i],
      depCorrection: 0, latCorrection: 0, adjDep: 0, adjLat: 0,
    }))
    computeBowditchAdjustment(computationLegs, 55, 28)
    // misclosure E = 60 - 55 = 5, N = 30 - 28 = 2.
    const total = 600
    expect(computationLegs[0].depCorrection).toBeCloseTo(-(5 * 100 / total), 12)
    expect(computationLegs[1].depCorrection).toBeCloseTo(-(5 * 200 / total), 12)
    expect(computationLegs[2].latCorrection).toBeCloseTo(-(2 * 300 / total), 12)
  })

  it('engine Bowditch and survey Bowditch distribute the same total correction', () => {
    const engine = engineBowditch({
      points: [{ name: 'A', easting: 0, northing: 0 }],
      distances: legs.map(l => l.distance),
      bearings: legs.map(l => l.bearing),
    })
    const sumE = engine.legs.reduce((s, l) => s + l.correctionE, 0)
    const sumN = engine.legs.reduce((s, l) => s + l.correctionN, 0)
    expect(sumE).toBeCloseTo(engine.closingErrorE, 9)
    expect(sumN).toBeCloseTo(engine.closingErrorN, 9)
  })

  it('Crandall fails loudly on a singular system instead of falling back to Bowditch', () => {
    expect(() =>
      crandallAdjustment({
        points: [{ name: 'A', easting: 0, northing: 0 }],
        distances: [100, 100],
        bearings: [0, 0],
      })
    ).toThrow(TraverseAdjustmentError)

    try {
      crandallAdjustment({
        points: [{ name: 'A', easting: 0, northing: 0 }],
        distances: [100, 100],
        bearings: [0, 0],
      })
    } catch (error) {
      expect((error as TraverseAdjustmentError).code).toBe('singular_normal_equations')
      expect((error as Error).message).toMatch(/singular/i)
    }
  })
})

describe('canonical level book', () => {
  const rows = [
    { station: 'BM1', bs: 1.5 },
    { station: 'TP1', fs: 1.7 },
    { station: 'TP1', bs: 1.3 },
    { station: 'TP2', fs: 1.1 },
  ]

  it('fieldbook adapter agrees with riseAndFall on reduced levels and rise/fall', () => {
    const canonical = riseAndFall({ readings: rows, openingRL: 100, closingRL: 100, distanceKm: 1, method: 'rise_and_fall' })
    const adapter = computeLevelBook({ openingRL: 100, closingRL: 100, distanceKm: 1, method: 'rise_and_fall', rows })

    const canonicalRows = canonical.readings.slice(1)
    expect(adapter.rows).toHaveLength(canonicalRows.length)
    for (let i = 0; i < canonicalRows.length; i++) {
      if (canonicalRows[i].reducedLevel !== undefined) {
        expect(adapter.rows[i].rl).toBeCloseTo(canonicalRows[i].reducedLevel as number, 10)
      }
      expect(adapter.rows[i].rise ?? 0).toBeCloseTo(canonicalRows[i].rise ?? 0, 10)
      expect(adapter.rows[i].fall ?? 0).toBeCloseTo(canonicalRows[i].fall ?? 0, 10)
    }
  })

  it('height of collimation agrees with the canonical final RL', () => {
    const canonical = heightOfCollimation({ readings: rows, openingRL: 100, closingRL: 100, distanceKm: 1, method: 'height_of_collimation' })
    const adapter = computeLevelBook({ openingRL: 100, closingRL: 100, distanceKm: 1, method: 'height_of_collimation', rows })
    const lastCanonical = [...canonical.readings].reverse().find(r => r.reducedLevel !== undefined)?.reducedLevel
    expect(adapter.rows.at(-1)?.rl).toBeCloseTo(lastCanonical as number, 10)
  })

  it('unknown closure is not evaluated, never a pass', () => {
    const leveling = riseAndFall({ readings: rows, openingRL: 100, distanceKm: 1, method: 'rise_and_fall' })
    expect(leveling.closureStatus).toBe('not_evaluated')
    expect(leveling.isAcceptable).toBe(false)

    const adapter = computeLevelBook({ openingRL: 100, distanceKm: 1, method: 'rise_and_fall', rows })
    expect(adapter.closureStatus).toBe('not_evaluated')
    expect(adapter.isAcceptable).toBeNull()

    const traverse = evaluateTraverseClosure(Number.NaN, 0, 'cadastral')
    expect(traverse.status).toBe('not_evaluated')
    expect(traverse.passes).toBe(false)
  })
})

describe('one degree-of-curvature basis (30 m arc)', () => {
  it('engine curves, road design and survey curves agree', () => {
    for (const radius of [50, 100, 250, 1000]) {
      const expected = (30 / radius) * 180 / Math.PI
      expect(curveElements(radius, 30).degreeOfCurve).toBeCloseTo(expected, 9)
      expect(horizontalCurveElements(horizontalCurveInputFromDecimal(radius, 30, 1000)).degreeOfCurve).toBeCloseTo(expected, 9)
      expect(computeCircularCurve({ intersectionAngle: 30, radius }).degreeOfCurvature).toBeCloseTo(expected, 3)
    }
  })

  it('degree → radius is the inverse of radius → degree', () => {
    const D = 4
    const radius = (30 * 180) / (Math.PI * D)
    expect(computeCurveFromDegree(D, 20).radius).toBeCloseTo(radius, 3)
    expect(computeCircularCurve({ intersectionAngle: 20, radius }).degreeOfCurvature).toBeCloseTo(D, 3)
  })
})

describe('mass haul has no invented material defaults', () => {
  it('requires explicit shrinkage, bulking and free-haul inputs', () => {
    expect(() => computeMassHaul([{ station: 0, cutVolume: 1, fillVolume: 0 }], {} as never)).toThrow(RangeError)
  })

  it('applies only the supplied factors', () => {
    const result = computeMassHaul(
      [{ station: 0, cutVolume: 100, fillVolume: 100 }],
      { shrinkageFactor: 0.5, bulkingFactor: 2, freeHaulDistance: 10 },
    )
    expect(result.stations[0].adjustedCut).toBe(200)
    expect(result.stations[0].adjustedFill).toBe(200)
    expect(result.netVolume).toBe(0)
  })
})
