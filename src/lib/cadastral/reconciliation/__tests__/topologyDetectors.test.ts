import {
  findDegenerateRings,
  findInteriorOverlaps,
  findMissingParcelNumbers,
  findSliverGaps,
} from '../topologyDetectors'
import { RULE_CODES, type ParcelSourceRecord, type Ring } from '../types'

function rect(x0: number, y0: number, x1: number, y1: number): Ring {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

function record(
  sourceId: string,
  rings: Ring[],
  overrides: Partial<ParcelSourceRecord> = {},
): ParcelSourceRecord {
  return {
    sourceId,
    parcelId: `parcel-${sourceId}`,
    parcelNumber: sourceId,
    rings,
    ...overrides,
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

describe('findDegenerateRings', () => {
  it('reports a ring with fewer than three distinct vertices as a blocking issue', () => {
    const records = [record('L1', [[[5, 5], [5, 5], [5, 5]]])]
    const result = findDegenerateRings(records)
    expect(result.ruleCode).toBe(RULE_CODES.degenerateRing)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({
      severity: 'blocking',
      sourceIds: ['L1'],
      status: 'open',
    })
    expect(result.issues[0].message).toMatch(/fewer than 3 distinct vertices/)
  })

  it('reports non-finite coordinates and zero-area rings', () => {
    const nan = record('L1', [[[0, 0], [Number.NaN, 1], [1, 1]]])
    const zeroArea = record('L2', [[[0, 0], [10, 0], [20, 0]]])
    const result = findDegenerateRings([nan, zeroArea])
    expect(result.issues.map(issue => issue.sourceIds[0]).sort()).toEqual(['L1', 'L2'])
  })

  it('accepts valid polygons including interior holes', () => {
    const valid = record('L1', [rect(0, 0, 20, 20), rect(5, 5, 15, 15)])
    expect(findDegenerateRings([valid]).issues).toEqual([])
  })

  it('produces stable issue ids for repeated scans', () => {
    const records = [record('L1', [[[5, 5], [5, 5], [5, 5]]])]
    expect(findDegenerateRings(records).issues[0].issueId).toBe(
      findDegenerateRings(records).issues[0].issueId,
    )
  })
})

describe('findMissingParcelNumbers', () => {
  it('flags null, missing and whitespace-only parcel numbers', () => {
    const records = [
      record('L1', [rect(0, 0, 10, 10)], { parcelNumber: null }),
      record('L2', [rect(10, 0, 20, 10)], { parcelNumber: '   ' }),
      record('L3', [rect(20, 0, 30, 10)], { parcelNumber: '007' }),
    ]
    const result = findMissingParcelNumbers(records)
    expect(result.ruleCode).toBe(RULE_CODES.missingNumber)
    expect(result.issues.map(issue => issue.sourceIds[0]).sort()).toEqual(['L1', 'L2'])
    expect(result.issues.every(issue => issue.severity === 'blocking')).toBe(true)
  })
})

describe('findInteriorOverlaps', () => {
  it('does not report parcels that only share a boundary', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(10, 0, 20, 10)])]
    expect(findInteriorOverlaps(records).issues).toEqual([])
  })

  it('reports a genuine interior overlap with its area', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(9, 0, 19, 10)])]
    const result = findInteriorOverlaps(records)
    expect(result.ruleCode).toBe(RULE_CODES.overlap)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['L1', 'L2'])
    expect(result.issues[0].severity).toBe('blocking')
    expect(Number(result.issues[0].metrics?.overlapAreaM2)).toBeCloseTo(10, 6)
    expect(Number(result.issues[0].metrics?.overlapRatioOfSmaller)).toBeCloseTo(0.1, 6)
  })

  it('reports a fully contained parcel as an overlap', () => {
    const records = [record('OUTER', [rect(0, 0, 100, 100)]), record('INNER', [rect(40, 40, 60, 60)])]
    const result = findInteriorOverlaps(records)
    expect(result.issues).toHaveLength(1)
    expect(Number(result.issues[0].metrics?.overlapAreaM2)).toBeCloseTo(400, 6)
  })

  it('respects an interior hole in the exterior polygon', () => {
    const outerWithHole = record('OUTER', [rect(0, 0, 100, 100), rect(40, 40, 60, 60)])
    const insideHole = record('IN_HOLE', [rect(45, 45, 55, 55)])
    const overlaps = findInteriorOverlaps([outerWithHole, insideHole])
    expect(overlaps.issues).toEqual([])
  })

  it('skips ignored duplicate pairs and same-parcel representations', () => {
    const duplicateRep = record('DUP', [rect(0, 0, 10, 10)])
    const sameParcel = record('SAME', [rect(0, 0, 10, 10)], { parcelId: 'parcel-L1' })
    const original = record('L1', [rect(0, 0, 10, 10)])
    const ignored = findInteriorOverlaps([original, duplicateRep], {
      ignoredPairs: [['L1', 'DUP']],
    })
    expect(ignored.issues).toEqual([])
    expect(findInteriorOverlaps([original, sameParcel]).issues).toEqual([])
  })

  it('reports degenerate input as not evaluated rather than passed', () => {
    const records = [record('BROKEN', [[[0, 0], [0, 0], [0, 0]]]), record('L1', [rect(0, 0, 10, 10)])]
    const result = findInteriorOverlaps(records)
    expect(result.issues).toEqual([])
    expect(result.notEvaluated).toHaveLength(1)
    expect(result.notEvaluated[0].sourceIds).toEqual(['BROKEN'])
  })

  it('does not mutate inputs and returns deterministic ids', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(9, 0, 19, 10)])]
    const before = clone(records)
    const first = findInteriorOverlaps(records)
    const second = findInteriorOverlaps(records)
    expect(records).toEqual(before)
    expect(second.issues[0].issueId).toBe(first.issues[0].issueId)
  })
})

describe('findSliverGaps', () => {
  it('reports a narrow gap between non-overlapping parcels', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(10.02, 0, 20.02, 10)])]
    const result = findSliverGaps(records)
    expect(result.ruleCode).toBe(RULE_CODES.sliverGap)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['L1', 'L2'])
    expect(Number(result.issues[0].metrics?.gapWidthM)).toBeCloseTo(0.02, 6)
    expect(Number(result.issues[0].metrics?.toleranceM)).toBeCloseTo(0.05, 6)
  })

  it('ignores touching boundaries and wider separations', () => {
    const touching = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(10, 0, 20, 10)])]
    const wider = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(10.2, 0, 20.2, 10)])]
    expect(findSliverGaps(touching).issues).toEqual([])
    expect(findSliverGaps(wider).issues).toEqual([])
  })

  it('does not report overlapping parcels as a gap', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(9, 0, 19, 10)])]
    expect(findSliverGaps(records).issues).toEqual([])
  })

  it('honours a configured gap tolerance', () => {
    const records = [record('L1', [rect(0, 0, 10, 10)]), record('L2', [rect(10.02, 0, 20.02, 10)])]
    expect(
      findSliverGaps(records, { tolerance: { sliverGapMaxWidthM: 0.01 } }).issues,
    ).toEqual([])
  })

  it('reports degenerate input as not evaluated rather than passed', () => {
    const records = [record('BROKEN', [[[0, 0], [0, 0], [0, 0]]]), record('L1', [rect(0, 0, 10, 10)])]
    const result = findSliverGaps(records)
    expect(result.notEvaluated).toHaveLength(1)
    expect(result.notEvaluated[0].sourceIds).toEqual(['BROKEN'])
  })
})
