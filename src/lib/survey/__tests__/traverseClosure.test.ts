import { bowditchAdjustment, type TraverseLeg, type TraverseStation } from '../traverse/engine'

const square: TraverseStation[] = [
  { name: 'A', easting: 0, northing: 0, isFixed: true },
  { name: 'B', isFixed: false },
  { name: 'C', isFixed: false },
  { name: 'D', easting: 100, northing: 0, isFixed: true },
]

const squareLegs: TraverseLeg[] = [
  { fromStation: 'A', toStation: 'B', bearing: 0, distance: 100 },
  { fromStation: 'B', toStation: 'C', bearing: 90, distance: 100 },
  { fromStation: 'C', toStation: 'D', bearing: 180, distance: 100 },
  { fromStation: 'D', toStation: 'A', bearing: 270, distance: 100 },
]

describe('bowditchAdjustment closure verdicts', () => {
  it('accepts a complete closure and never prints 1:Infinity as a precision', () => {
    const result = bowditchAdjustment(square, squareLegs, 3)
    expect(result.closureStatus).toBe('acceptable')
    expect(result.passesOrder).toBe(true)
    expect(result.misclosure.linear).toBeCloseTo(0, 10)
    // An exact closure has no finite ratio; it must be absent, not 1:Infinity.
    expect(result.misclosure.ratio).toBeNull()
    expect(result.misclosure.ratioValue).toBeNull()
  })

  it('reports an unfixed closing station as not evaluated instead of a pass', () => {
    const stations: TraverseStation[] = [
      { name: 'A', easting: 0, northing: 0, isFixed: true },
      { name: 'B', easting: 0, northing: 100, isFixed: true },
      { name: 'C', isFixed: false },
    ]
    const legs: TraverseLeg[] = [
      { fromStation: 'A', toStation: 'B', bearing: 0, distance: 100 },
      { fromStation: 'B', toStation: 'C', bearing: 90, distance: 100 },
    ]

    const result = bowditchAdjustment(stations, legs, 3)

    expect(result.closureStatus).toBe('not_evaluated')
    expect(result.passesOrder).toBeNull()
    expect(result.misclosure.linear).toBeNull()
    expect(result.misclosure.ratio).toBeNull()
    expect(result.misclosure.ratioValue).toBeNull()
    expect(result.warnings.join(' ')).toMatch(/not assessed/i)
  })

  it('fails a closure that does not meet the order requirement', () => {
    const stations: TraverseStation[] = [
      { name: 'A', easting: 0, northing: 0, isFixed: true },
      { name: 'B', easting: 0, northing: 100, isFixed: true },
    ]
    const legs: TraverseLeg[] = [
      { fromStation: 'A', toStation: 'B', bearing: 0, distance: 100 },
      { fromStation: 'B', toStation: 'A', bearing: 180, distance: 100.1 },
    ]

    const result = bowditchAdjustment(stations, legs, 1)

    expect(result.closureStatus).toBe('excessive')
    expect(result.passesOrder).toBe(false)
    expect(result.misclosure.linear).toBeCloseTo(0.1, 10)
    expect(result.misclosure.ratioValue).not.toBeNull()
  })
})
