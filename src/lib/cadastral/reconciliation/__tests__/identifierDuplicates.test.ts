import type { ParcelSourceRecord } from '../types'
import {
  findDuplicateParcelNumbers,
  findDuplicatePoints,
  findNearDuplicateIdentifiers,
  normalizeIdentifierForComparison,
} from '../identifierDuplicates'

function record(
  sourceId: string,
  parcelNumber?: string | null,
  blockId: string | null = null,
): ParcelSourceRecord {
  return { sourceId, parcelId: sourceId, parcelNumber, rings: [], blockId }
}

describe('findDuplicateParcelNumbers', () => {
  it('groups exact canonical collisions within a block when scopeByBlock is enabled', () => {
    const records = [
      record('s1', 'BLK-12', 'B1'),
      record('s2', 'blk-12 ', 'B1'),
      record('s3', 'BLK-12', 'B2'),
    ]
    const result = findDuplicateParcelNumbers(records, { scopeByBlock: true })
    expect(result.ruleCode).toBe('cadastral.duplicate.parcel_number')
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('blocking')
    expect(result.issues[0].sourceIds).toEqual(['s1', 's2'])
    expect(result.issues[0].metrics).toMatchObject({ scope: 'block', blockId: 'B1' })
    expect(result.issues[0].message).toContain('uniqueness scope: block')
  })

  it('falls back to project-wide scope by default and across blocks', () => {
    const records = [record('s1', 'BLK-12', 'B1'), record('s2', 'BLK-12', 'B2')]
    expect(findDuplicateParcelNumbers(records, { scopeByBlock: true }).issues).toHaveLength(0)

    const projectWide = findDuplicateParcelNumbers(records)
    expect(projectWide.issues).toHaveLength(1)
    expect(projectWide.issues[0].metrics).toMatchObject({ scope: 'project' })
    expect(projectWide.issues[0].sourceIds).toEqual(['s1', 's2'])
  })

  it('falls back to project-wide when a block id is missing', () => {
    const records = [record('s1', 'P-1', null), record('s2', 'P-1', null)]
    const result = findDuplicateParcelNumbers(records, { scopeByBlock: true })
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].metrics).toMatchObject({ scope: 'project' })
    expect(result.issues[0].message).toContain('uniqueness scope: project')
  })

  it('emits one issue per colliding group and keeps the original strings', () => {
    const records = [
      record('s1', 'abc-1'),
      record('s2', 'ABC-1'),
      record('s3', 'abc-1'),
      record('s4', 'OTHER'),
    ]
    const result = findDuplicateParcelNumbers(records)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].sourceIds).toEqual(['s1', 's2', 's3'])
    expect(result.issues[0].metrics?.parcelNumbers).toBe('ABC-1 | abc-1')
    expect(result.issues[0].message).toContain('"abc-1"')
    expect(result.issues[0].message).toContain('"ABC-1"')
  })

  it('never treats leading-zero variants as exact duplicates', () => {
    expect(findDuplicateParcelNumbers([record('s1', '012'), record('s2', '12')]).issues).toHaveLength(0)
  })

  it('ignores records without a usable parcel number', () => {
    expect(
      findDuplicateParcelNumbers([record('s1', null), record('s2', '   '), record('s3', '7')]).issues,
    ).toHaveLength(0)
  })

  it('produces stable ids for unchanged input and a new id when a number changes', () => {
    const first = findDuplicateParcelNumbers([record('s1', 'A-1'), record('s2', 'A-1')])
    const second = findDuplicateParcelNumbers([record('s1', 'A-1'), record('s2', 'A-1')])
    const changed = findDuplicateParcelNumbers([record('s1', 'A-2'), record('s2', 'A-2')])
    expect(first.issues[0].issueId).toBe(second.issues[0].issueId)
    expect(changed.issues[0].issueId).not.toBe(first.issues[0].issueId)
  })
})

describe('findNearDuplicateIdentifiers', () => {
  it('suggests leading-zero variants without ever making them equal', () => {
    const result = findNearDuplicateIdentifiers([record('s1', '012'), record('s2', '12')])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('advisory')
    expect(result.issues[0].metrics?.reasons).toContain('leading_zero')
    expect(result.issues[0].metrics?.identifiers).toBe('012 | 12')
  })

  it('suggests separator and case variants', () => {
    const result = findNearDuplicateIdentifiers([record('s1', 'AB-12'), record('s2', 'ab 12')])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].metrics?.reasons).toContain('separator_or_case')
    expect(result.issues[0].metrics?.identifiers).toBe('AB-12 | ab 12')
  })

  it('reports confusable hints such as 0/O', () => {
    const result = findNearDuplicateIdentifiers([record('s1', 'O12'), record('s2', '012')])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].metrics?.reasons).toContain('confusable')
    expect(result.issues[0].metrics?.confusableHints).toContain('0/O')
  })

  it('does not flag an unrelated identifier pair', () => {
    expect(findNearDuplicateIdentifiers([record('s1', 'AB-12'), record('s2', 'AB-99')]).issues).toHaveLength(0)
  })

  it('finds a fuzzy similarity pair through the blocking window', () => {
    const result = findNearDuplicateIdentifiers([
      record('s1', 'PARCEL0000000000001'),
      record('s2', 'PARCEL0000000000002'),
    ])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].metrics?.reasons).toContain('similarity')
  })

  it('scales to 10,000 identifiers and still finds a seeded near pair', () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let state = 0x9e3779b9
    const next = () => {
      state ^= state << 13
      state >>>= 0
      state ^= state >>> 17
      state ^= state << 5
      state >>>= 0
      return state >>> 8
    }
    const base = 'ZK9MQ4TX7B2A'
    const variant = 'ZK9MQ4TX7B2B'
    const ids = new Set<string>()
    let attempts = 0
    while (ids.size < 9998 && attempts < 200000) {
      attempts++
      let value = ''
      for (let index = 0; index < 12; index++) value += alphabet[next() % alphabet.length]
      if (value === base || value === variant) continue
      ids.add(value)
    }
    expect(ids.size).toBe(9998)
    const numbers = [...ids, base, variant]
    expect(numbers).toHaveLength(10000)
    const records = numbers.map((number, index) => record(`s${index}`, number))
    const baseIndex = numbers.indexOf(base)
    const variantIndex = numbers.indexOf(variant)

    const started = Date.now()
    const result = findNearDuplicateIdentifiers(records)
    const elapsed = Date.now() - started

    expect(
      result.issues.some(
        issue =>
          issue.sourceIds.includes(`s${baseIndex}`) && issue.sourceIds.includes(`s${variantIndex}`),
      ),
    ).toBe(true)
    expect(elapsed).toBeLessThan(5000)
  })

  it('leaves exact canonical collisions to the blocking parcel-number rule', () => {
    expect(findNearDuplicateIdentifiers([record('s1', 'AB-12'), record('s2', 'AB-12')]).issues).toHaveLength(0)
  })

  it('never proposes a merge', () => {
    const result = findNearDuplicateIdentifiers([record('s1', 'A-1'), record('s2', 'A 1')])
    expect(result.issues[0].nextAction).toMatch(/confirm/i)
    expect(result.issues[0].nextAction.toLowerCase()).not.toContain('merge')
  })

  it('normalizes for comparison only and preserves the original string', () => {
    expect(normalizeIdentifierForComparison(' Ab-12 ')).toBe('AB12')
  })
})

describe('findDuplicatePoints', () => {
  it('reports the same stable pointId as an exact blocking duplicate', () => {
    const result = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P1', x: 5, y: 5 },
    ])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('blocking')
    expect(result.issues[0].metrics?.kind).toBe('exact_point_duplicate')
  })

  it('reports nearby coordinates with different point ids as advisory', () => {
    const result = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P2', x: 0.005, y: 0 },
    ])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('advisory')
    expect(result.issues[0].metrics?.kind).toBe('near_duplicate_point')
    expect(result.issues[0].metrics?.maxDistanceM).toBeCloseTo(0.005)
  })

  it('does not treat two different epochs as duplicates of each other', () => {
    const result = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 10, y: 10, epoch: 'A' },
      { sourceId: 's2', pointId: 'P2', x: 10, y: 10, epoch: 'B' },
    ])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].severity).toBe('advisory')
    expect(result.issues[0].metrics).toMatchObject({
      kind: 'coincident_across_epochs',
      epochs: 'A | B',
    })
    expect(result.issues[0].message).toContain('not a duplicate record')
  })

  it('keeps the same pointId in different epochs as coincident, not blocking', () => {
    const result = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 3, y: 3, epoch: 'A' },
      { sourceId: 's2', pointId: 'P1', x: 3, y: 3, epoch: 'B' },
    ])
    expect(result.issues.filter(issue => issue.severity === 'blocking')).toHaveLength(0)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].metrics?.kind).toBe('coincident_across_epochs')
  })

  it('honours the proximity tolerance', () => {
    const points = [
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P2', x: 0.02, y: 0 },
    ]
    expect(findDuplicatePoints(points).issues).toHaveLength(0)
    expect(findDuplicatePoints(points, { tolerance: { vertexProximityM: 0.05 } }).issues).toHaveLength(1)
  })

  it('sends non-finite coordinates to notEvaluated and never compares them', () => {
    const result = findDuplicatePoints([
      { sourceId: 'bad', pointId: 'P1', x: Number.NaN, y: 0 },
      { sourceId: 'bad2', pointId: 'P1', x: 0, y: Number.POSITIVE_INFINITY },
      { sourceId: 'ok', pointId: 'P1', x: 0, y: 0 },
    ])
    expect(result.issues).toHaveLength(0)
    expect(result.notEvaluated).toHaveLength(1)
    expect(result.notEvaluated[0].sourceIds).toEqual(['bad', 'bad2'])
  })

  it('handles a large spread-out point set without all-pairs behaviour', () => {
    const points = Array.from({ length: 5000 }, (_, index) => ({
      sourceId: `s${index}`,
      pointId: `P${index}`,
      x: index,
      y: (index % 50) * 2,
    }))
    const started = Date.now()
    const result = findDuplicatePoints(points)
    const elapsed = Date.now() - started
    expect(result.issues).toHaveLength(0)
    expect(elapsed).toBeLessThan(5000)
  })

  it('produces stable ids for unchanged input and a new id when coordinates move', () => {
    const first = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P2', x: 0.005, y: 0 },
    ])
    const second = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P2', x: 0.005, y: 0 },
    ])
    const moved = findDuplicatePoints([
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0 },
      { sourceId: 's2', pointId: 'P2', x: 0.006, y: 0 },
    ])
    expect(first.issues[0].issueId).toBe(second.issues[0].issueId)
    expect(moved.issues[0].issueId).not.toBe(first.issues[0].issueId)
  })
})

describe('input preservation', () => {
  it('does not mutate records or points', () => {
    const records = [record('s1', 'A-1', 'B1'), record('s2', 'A 1', 'B1'), record('s3', '012', null)]
    const points = [
      { sourceId: 's1', pointId: 'P1', x: 0, y: 0, epoch: 'A' },
      { sourceId: 's2', pointId: 'P2', x: 0.001, y: 0, epoch: 'B' },
      { sourceId: 's3', pointId: 'P1', x: 0, y: 0, epoch: 'A' },
    ]
    const recordsSnapshot = JSON.parse(JSON.stringify(records)) as typeof records
    const pointsSnapshot = JSON.parse(JSON.stringify(points)) as typeof points

    findDuplicateParcelNumbers(records, { scopeByBlock: true })
    findNearDuplicateIdentifiers(records)
    findDuplicatePoints(points)

    expect(records).toEqual(recordsSnapshot)
    expect(points).toEqual(pointsSnapshot)
  })
})
