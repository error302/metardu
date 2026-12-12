import {
  canonicalRing,
  findExactDuplicatePolygons,
  findNearDuplicatePolygons,
  geometryFingerprint,
} from '../geometryDuplicates'
import {
  DEFAULT_RECONCILIATION_TOLERANCE,
  type ParcelSourceRecord,
  type Ring,
} from '../types'

function square(x: number, y: number, size: number): Ring {
  return [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ]
}

function record(sourceId: string, rings: Ring[]): ParcelSourceRecord {
  return {
    sourceId,
    parcelId: `parcel-${sourceId}`,
    parcelNumber: sourceId,
    rings: rings.map((ring) => ring.map(([x, y]) => [x, y] as [number, number])),
  }
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

describe('canonicalRing', () => {
  it('normalises rotation, orientation and the closing vertex without mutating the input', () => {
    const input: Ring = [
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
      [10, 0],
    ]
    const before = deepClone(input)
    const canonical = canonicalRing(input)

    expect(input).toEqual(before)
    expect(canonical).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ])
  })

  it('forces the same orientation for a clockwise ring', () => {
    const counterClockwise = square(0, 0, 10)
    const clockwise = [...square(0, 0, 10)].reverse()
    expect(canonicalRing(clockwise)).toEqual(canonicalRing(counterClockwise))
  })

  it('rejects non-finite coordinates instead of silently producing garbage', () => {
    expect(() => canonicalRing([[0, 0], [Number.NaN, 0], [1, 1]])).toThrow(/finite/)
  })
})

describe('geometryFingerprint', () => {
  it('is equal for rotation, orientation and duplicated-last-vertex equivalents', () => {
    const base = geometryFingerprint([square(0, 0, 10)])
    const rotated = geometryFingerprint([[[10, 0], [10, 10], [0, 10], [0, 0]]])
    const reversed = geometryFingerprint([[...square(0, 0, 10)].reverse()])
    const duplicatedClosing = geometryFingerprint([[...square(0, 0, 10), [0, 0]]])

    expect(rotated).toBe(base)
    expect(reversed).toBe(base)
    expect(duplicatedClosing).toBe(base)
  })

  it('is different for a genuinely different shape', () => {
    const base = geometryFingerprint([square(0, 0, 10)])
    expect(geometryFingerprint([square(0.5, 0, 10)])).not.toBe(base)
    expect(geometryFingerprint([square(0, 0, 11)])).not.toBe(base)
  })

  it('is order-independent for holes and different when a hole changes', () => {
    const exterior = square(0, 0, 20)
    const holeA = square(2, 2, 3)
    const holeB = square(10, 10, 3)
    expect(geometryFingerprint([exterior, holeA, holeB])).toBe(
      geometryFingerprint([exterior, holeB, holeA]),
    )
    expect(geometryFingerprint([exterior, holeA, holeB])).not.toBe(
      geometryFingerprint([exterior, holeA, square(11, 10, 3)]),
    )
  })

  it('carries an explicit algorithm version', () => {
    expect(geometryFingerprint([square(0, 0, 10)])).toMatch(/^ring-fp-v1:/)
  })
})

describe('findExactDuplicatePolygons', () => {
  it('flags a pair whose ring order and orientation are reversed', () => {
    const a = record('a', [square(0, 0, 10)])
    const b = record('b', [[...square(0, 0, 10)].reverse()])
    const result = findExactDuplicatePolygons([a, b])

    expect(result.ruleCode).toBe('cadastral.duplicate.exact_polygon')
    expect(result.ruleVersion).toBe('1.0.0')
    expect(result.notEvaluated).toEqual([])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('blocking')
    expect(result.issues[0].sourceIds).toEqual(['a', 'b'])
    expect(result.issues[0].metrics?.groupSize).toBe(2)
    expect(result.issues[0].metrics?.areaM2).toBeCloseTo(100, 9)
  })

  it('produces one issue per duplicate group with every member listed', () => {
    const group = [
      record('a', [square(0, 0, 10)]),
      record('b', [[...square(0, 0, 10)].reverse()]),
      record('c', [[[10, 10], [0, 10], [0, 0], [10, 0]]]),
    ]
    const result = findExactDuplicatePolygons(group)

    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['a', 'b', 'c'])
    expect(result.issues[0].metrics?.groupSize).toBe(3)
  })

  it('compares holes, not just the exterior ring', () => {
    const exterior = square(0, 0, 10)
    const hole = square(3, 3, 4)
    const a = record('a', [exterior, hole])
    const b = record('b', [exterior, [...hole].reverse()])
    const c = record('c', [exterior, square(2, 2, 4)])

    const result = findExactDuplicatePolygons([a, b, c])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['a', 'b'])
    expect(result.issues[0].metrics?.holeCount).toBe(1)
  })

  it('does not flag distinct geometry', () => {
    const result = findExactDuplicatePolygons([
      record('a', [square(0, 0, 10)]),
      record('b', [square(0, 0, 10.001)]),
    ])
    expect(result.issues).toEqual([])
  })

  it('reports degenerate records as notEvaluated instead of counting them as a pass', () => {
    const collinear = record('collinear', [[[0, 0], [5, 5], [10, 10]]])
    const tooFew = record('too-few', [[[0, 0], [1, 0], [0, 0]]])
    const nonFinite = record('non-finite', [[[0, 0], [Number.NaN, 0], [1, 1]]])
    const result = findExactDuplicatePolygons([collinear, tooFew, nonFinite])

    expect(result.issues).toEqual([])
    expect(result.notEvaluated).toHaveLength(3)
    expect(result.notEvaluated.map((entry) => entry.sourceIds).flat().sort()).toEqual([
      'collinear',
      'non-finite',
      'too-few',
    ])
    expect(result.notEvaluated.every((entry) => entry.reason.length > 0)).toBe(true)
  })

  it('marks multipart records as notEvaluated with a clear reason', () => {
    const multipart = record('multipart', [square(0, 0, 10), square(20, 20, 5)])
    const result = findExactDuplicatePolygons([multipart])

    expect(result.issues).toEqual([])
    expect(result.notEvaluated).toHaveLength(1)
    expect(result.notEvaluated[0].sourceIds).toEqual(['multipart'])
    expect(result.notEvaluated[0].reason).toMatch(/multipart/)
  })
})

describe('findNearDuplicatePolygons', () => {
  it('flags a pair within the default area-ratio and boundary-distance tolerance as advisory', () => {
    const result = findNearDuplicatePolygons([
      record('a', [square(0, 0, 10)]),
      record('b', [square(0.01, 0, 10)]),
    ])

    expect(result.ruleCode).toBe('cadastral.duplicate.near_polygon')
    expect(result.notEvaluated).toEqual([])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('advisory')
    expect(result.issues[0].sourceIds).toEqual(['a', 'b'])
    expect(result.issues[0].metrics?.areaRatio as number).toBeGreaterThanOrEqual(
      DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateAreaRatio,
    )
    expect(result.issues[0].metrics?.boundaryDistanceM as number).toBeLessThanOrEqual(
      DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateBoundaryDistanceM,
    )
  })

  it('does not flag narrow adjacent parcels that merely share a boundary', () => {
    const left = record('left', [[[0, 0], [2, 0], [2, 10], [0, 10]]])
    const right = record('right', [[[2, 0], [4, 0], [4, 10], [2, 10]]])
    const result = findNearDuplicatePolygons([left, right])

    expect(result.issues).toEqual([])
  })

  it('requires the boundary distance, not just a high area ratio', () => {
    const a = record('a', [square(0, 0, 100)])
    // One corner pulled in by 0.1 m: area ratio ~0.999 but boundary distance
    // ~0.1 m, beyond the default 0.05 m.
    const b = record('b', [[[0, 0], [100, 0], [100, 100], [0.1, 99.9]]])
    const result = findNearDuplicatePolygons([a, b])

    expect(result.issues).toEqual([])
  })

  it('honours an explicit tolerance override', () => {
    const a = record('a', [square(0, 0, 100)])
    // Area ratio ~0.999 but boundary distance ~0.1 m: only the boundary
    // tolerance decides the outcome.
    const b = record('b', [[[0, 0], [100, 0], [100, 100], [0.1, 99.9]]])

    expect(findNearDuplicatePolygons([a, b]).issues).toHaveLength(0)
    expect(
      findNearDuplicatePolygons([a, b], {
        tolerance: { nearDuplicateBoundaryDistanceM: 0.5 },
      }).issues,
    ).toHaveLength(1)
  })

  it('evaluates a near duplicate that carries a hole', () => {
    const exterior = square(0, 0, 10)
    const hole = square(3, 3, 4)
    const result = findNearDuplicatePolygons([
      record('a', [exterior, hole]),
      record('b', [square(0.01, 0, 10), [...hole].reverse()]),
    ])

    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['a', 'b'])
  })

  it('never mutates stored geometry', () => {
    const records = [
      record('a', [square(0, 0, 10)]),
      record('b', [[...square(0, 0, 10)].reverse()]),
      record('c', [square(0.01, 0, 10)]),
      record('d', [square(0, 0, 10), square(3, 3, 4)]),
      record('e', [[[0, 0], [5, 5], [10, 10]]]),
    ]
    const before = deepClone(records)

    findExactDuplicatePolygons(records)
    findNearDuplicatePolygons(records)

    expect(records).toEqual(before)
  })

  it('keeps issue ids stable across repeated runs and changes them when geometry changes', () => {
    const records = [record('a', [square(0, 0, 10)]), record('b', [square(0.01, 0, 10)])]
    const first = findNearDuplicatePolygons(records).issues.map((issue) => issue.issueId)
    const second = findNearDuplicatePolygons(deepClone(records)).issues.map(
      (issue) => issue.issueId,
    )
    expect(second).toEqual(first)

    const moved = [records[0], record('b', [square(0.02, 0, 10)])]
    const third = findNearDuplicatePolygons(moved).issues.map((issue) => issue.issueId)
    expect(third).toHaveLength(1)
    expect(third).not.toEqual(first)
  })

  it('keeps exact duplicate ids stable across repeated runs', () => {
    const records = [
      record('a', [square(0, 0, 10)]),
      record('b', [[...square(0, 0, 10)].reverse()]),
    ]
    const first = findExactDuplicatePolygons(records).issues.map((issue) => issue.issueId)
    const second = findExactDuplicatePolygons(deepClone(records)).issues.map(
      (issue) => issue.issueId,
    )
    expect(second).toEqual(first)
  })

  it('completes over ~200 indexed records and finds the seeded near pair', () => {
    const records: ParcelSourceRecord[] = []
    for (let i = 0; i < 200; i++) {
      records.push(record(`r${i}`, [square((i % 20) * 40, Math.floor(i / 20) * 40, 10)]))
    }
    records.push(record('seed-near', [square((7 % 20) * 40 + 0.02, Math.floor(7 / 20) * 40, 10)]))

    const result = findNearDuplicatePolygons(records)

    expect(result.notEvaluated).toEqual([])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['r7', 'seed-near'])
  })

  it('completes over ~200 indexed records and finds the seeded exact pair', () => {
    const records: ParcelSourceRecord[] = []
    for (let i = 0; i < 200; i++) {
      records.push(record(`r${i}`, [square((i % 20) * 40, Math.floor(i / 20) * 40, 10)]))
    }
    records.push(record('seed-exact', [square((33 % 20) * 40, Math.floor(33 / 20) * 40, 10)]))

    const result = findExactDuplicatePolygons(records)

    expect(result.notEvaluated).toEqual([])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['r33', 'seed-exact'])
  })
})
