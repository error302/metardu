import {
  FIXTURE_RULE_CODES,
  buildScalableCadastralFixture,
  buildSmallCadastralFixture,
  type CadastralFixture,
} from '../cadastralBenchmark'
import type { ParcelSourceRecord, Ring } from '../../types'

// ---------------------------------------------------------------------------
// Independent geometry helpers (deliberately not imported from the fixture)
// ---------------------------------------------------------------------------

function openRing(ring: Ring): Array<[number, number]> {
  const points = ring.slice()
  const first = points[0]
  const last = points[points.length - 1]
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1]) {
    points.pop()
  }
  return points
}

function isClosed(ring: Ring): boolean {
  const first = ring[0]
  const last = ring[ring.length - 1]
  return first[0] === last[0] && first[1] === last[1]
}

function ringArea(ring: Ring): number {
  const points = openRing(ring)
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2
}

function distinctVertexCount(ring: Ring): number {
  return new Set(openRing(ring).map(([x, y]) => `${x},${y}`)).size
}

/** Rotation/orientation-invariant key: smallest of every rotation in both directions. */
function canonicalRingKey(ring: Ring): string {
  const points = openRing(ring)
  if (points.length === 0) return ''
  const orientations = [points, points.slice().reverse()]
  const variants: string[] = []
  for (const sequence of orientations) {
    for (let offset = 0; offset < sequence.length; offset++) {
      const rotated = sequence.slice(offset).concat(sequence.slice(0, offset))
      variants.push(rotated.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(';'))
    }
  }
  return variants.sort()[0]
}

interface Bounds {
  x0: number
  x1: number
  y0: number
  y1: number
}

function bounds(ring: Ring): Bounds {
  const points = openRing(ring)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

/** IoU for axis-aligned rectangle rings (all pairs used here are rectangles). */
function rectIoU(a: Ring, b: Ring): number {
  const A = bounds(a)
  const B = bounds(b)
  const intersectionWidth = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0))
  const intersectionHeight = Math.max(0, Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0))
  const intersection = intersectionWidth * intersectionHeight
  const areaA = (A.x1 - A.x0) * (A.y1 - A.y0)
  const areaB = (B.x1 - B.x0) * (B.y1 - B.y0)
  return intersection / (areaA + areaB - intersection)
}

function bySourceId(fixture: CadastralFixture): Map<string, ParcelSourceRecord> {
  return new Map(fixture.records.map((record) => [record.sourceId, record]))
}

/** Fail the test with a clear message instead of asserting non-null everywhere. */
function requireRecord(records: Map<string, ParcelSourceRecord>, id: string): ParcelSourceRecord {
  const record = records.get(id)
  if (!record) throw new Error(`fixture is missing record ${id}`)
  return record
}

function allGroundTruthSourceIds(fixture: CadastralFixture): string[] {
  return [
    ...fixture.groundTruth.expected.flatMap((entry) => entry.sourceIds),
    ...fixture.groundTruth.legitimate.flatMap((entry) => entry.sourceIds),
  ]
}

// ---------------------------------------------------------------------------
// Small fixture
// ---------------------------------------------------------------------------

describe('buildSmallCadastralFixture', () => {
  const fixture = buildSmallCadastralFixture()
  const records = bySourceId(fixture)

  it('is deterministic', () => {
    expect(buildSmallCadastralFixture()).toEqual(buildSmallCadastralFixture())
  })

  it('contains 12 primary lots, 2 duplicate representations and a valid parent/reserve', () => {
    expect(fixture.records).toHaveLength(14)
    expect(fixture.records.filter((record) => /^L\d{2}$/.test(record.sourceId))).toHaveLength(12)
    expect(fixture.records.filter((record) => /^D\d{2}$/.test(record.sourceId))).toHaveLength(2)

    expect(isClosed(fixture.parent)).toBe(true)
    expect(isClosed(fixture.roadReserve)).toBe(true)
    const parent = bounds(fixture.parent)
    const road = bounds(fixture.roadReserve)
    expect(road.x0).toBeGreaterThanOrEqual(parent.x0)
    expect(road.x1).toBeLessThanOrEqual(parent.x1)
    expect(road.y0).toBeGreaterThanOrEqual(parent.y0)
    expect(road.y1).toBeLessThanOrEqual(parent.y1)
    expect(ringArea(fixture.roadReserve)).toBeGreaterThan(0)
  })

  it('declares 9 expected defects and 3 legitimate groups', () => {
    expect(fixture.groundTruth.expected).toHaveLength(9)
    expect(fixture.groundTruth.legitimate).toHaveLength(3)
    expect(new Set(fixture.groundTruth.expected.map((entry) => entry.ruleCode))).toEqual(
      new Set(Object.values(FIXTURE_RULE_CODES)),
    )
  })

  it('references only existing source ids in the ground truth', () => {
    const ids = new Set(fixture.records.map((record) => record.sourceId))
    for (const sourceId of allGroundTruthSourceIds(fixture)) {
      expect(ids.has(sourceId)).toBe(true)
    }
  })

  it('has equal canonical geometry for the exact duplicate and different for the near duplicate', () => {
    const l01 = requireRecord(records, 'L01')
    const d01 = requireRecord(records, 'D01')
    const l02 = requireRecord(records, 'L02')
    const d02 = requireRecord(records, 'D02')

    expect(canonicalRingKey(d01.rings[0])).toBe(canonicalRingKey(l01.rings[0]))
    // Same polygon, different encoding: raw sequences differ.
    expect(d01.rings[0]).not.toEqual(l01.rings[0])
    expect(ringArea(d01.rings[0])).toBeCloseTo(ringArea(l01.rings[0]), 9)

    expect(canonicalRingKey(d02.rings[0])).not.toBe(canonicalRingKey(l02.rings[0]))
    expect(rectIoU(d02.rings[0], l02.rings[0])).toBeGreaterThan(0.999)
    expect(rectIoU(d02.rings[0], l02.rings[0])).toBeLessThan(1)
  })

  it('seeds the sliver gap (0.02 m) and the interior overlap (1.00 m)', () => {
    const l09 = bounds(requireRecord(records, 'L09').rings[0])
    const l10 = bounds(requireRecord(records, 'L10').rings[0])
    const l11 = bounds(requireRecord(records, 'L11').rings[0])

    expect(l10.x0 - l09.x1).toBeCloseTo(0.02, 10)
    expect(l10.x1 - l11.x0).toBeCloseTo(1.0, 10)
  })

  it('seeds duplicate, leading-zero and case/separator identifiers', () => {
    const duplicateNumbers = fixture.records.filter((record) => record.parcelNumber === '101')
    expect(duplicateNumbers).toHaveLength(2)
    expect(duplicateNumbers[0].blockId).toBe(duplicateNumbers[1].blockId)
    expect(canonicalRingKey(duplicateNumbers[0].rings[0])).not.toBe(
      canonicalRingKey(duplicateNumbers[1].rings[0]),
    )

    const l05 = requireRecord(records, 'L05')
    const l06 = requireRecord(records, 'L06')
    if (l05.parcelNumber == null || l06.parcelNumber == null) throw new Error('fixture numbers missing')
    expect(l05.parcelNumber.replace(/^0+/, '')).toBe(l06.parcelNumber)
    expect(l05.parcelId).not.toBe(l06.parcelId)

    const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
    const l07 = requireRecord(records, 'L07')
    const l08 = requireRecord(records, 'L08')
    if (l07.parcelNumber == null || l08.parcelNumber == null) throw new Error('fixture numbers missing')
    expect(normalize(l07.parcelNumber)).toBe(normalize(l08.parcelNumber))
    expect(l07.parcelId).not.toBe(l08.parcelId)
  })

  it('has a legitimate hole lot, a missing number and a degenerate ring', () => {
    const l09 = requireRecord(records, 'L09')
    expect(l09.rings).toHaveLength(2)
    const outer = bounds(l09.rings[0])
    const hole = bounds(l09.rings[1])
    expect(hole.x0).toBeGreaterThan(outer.x0)
    expect(hole.x1).toBeLessThan(outer.x1)
    expect(hole.y0).toBeGreaterThan(outer.y0)
    expect(hole.y1).toBeLessThan(outer.y1)
    expect(ringArea(l09.rings[1])).toBeGreaterThan(0)
    expect(ringArea(l09.rings[0]) - ringArea(l09.rings[1])).toBeGreaterThan(0)

    expect(requireRecord(records, 'L11').parcelNumber).toBeNull()
    expect(distinctVertexCount(requireRecord(records, 'L12').rings[0])).toBeLessThan(3)
  })

  it('keeps every ring closed except the degenerate one', () => {
    for (const record of fixture.records) {
      if (record.sourceId === 'L12') continue
      for (const ring of record.rings) {
        expect(isClosed(ring)).toBe(true)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Scalable fixture
// ---------------------------------------------------------------------------

describe('buildScalableCadastralFixture', () => {
  it.each([20, 500, 5000])('builds %i deterministic records with every defect class', (size) => {
    const fixture = buildScalableCadastralFixture(size)

    expect(fixture.records).toHaveLength(size)
    expect(new Set(fixture.records.map((record) => record.sourceId)).size).toBe(size)
    expect(fixture.records.map((record) => record.sourceId)).toEqual(
      Array.from({ length: size }, (_, index) => `S${index}`),
    )

    expect(new Set(fixture.groundTruth.expected.map((entry) => entry.ruleCode))).toEqual(
      new Set(Object.values(FIXTURE_RULE_CODES)),
    )

    const ids = new Set(fixture.records.map((record) => record.sourceId))
    for (const sourceId of allGroundTruthSourceIds(fixture)) {
      expect(ids.has(sourceId)).toBe(true)
    }

    expect(isClosed(fixture.parent)).toBe(true)
    expect(isClosed(fixture.roadReserve)).toBe(true)
  })

  it('is deterministic at 500 lots', () => {
    expect(buildScalableCadastralFixture(500)).toEqual(buildScalableCadastralFixture(500))
  })

  it('keeps the duplicate/near-duplicate, sliver and overlap geometry at 500 lots', () => {
    const fixture = buildScalableCadastralFixture(500)
    const records = bySourceId(fixture)

    expect(canonicalRingKey(requireRecord(records, 'S1').rings[0])).toBe(
      canonicalRingKey(requireRecord(records, 'S0').rings[0]),
    )
    expect(canonicalRingKey(requireRecord(records, 'S2').rings[0])).not.toBe(
      canonicalRingKey(requireRecord(records, 'S3').rings[0]),
    )
    expect(rectIoU(requireRecord(records, 'S2').rings[0], requireRecord(records, 'S3').rings[0])).toBeGreaterThan(0.999)

    const sliverAnchor = bounds(requireRecord(records, 'S13').rings[0])
    const sliverNeighbor = bounds(
      requireRecord(records, `S${13 + Math.ceil(Math.sqrt(500))}`).rings[0],
    )
    expect(sliverNeighbor.y0 - sliverAnchor.y1).toBeCloseTo(0.02, 10)

    const overlapAnchor = bounds(requireRecord(records, 'S14').rings[0])
    const overlapNeighbor = bounds(
      requireRecord(records, `S${14 + Math.ceil(Math.sqrt(500))}`).rings[0],
    )
    expect(overlapAnchor.y1 - overlapNeighbor.y0).toBeCloseTo(1.0, 10)
  })

  it('builds 5000 lots quickly', () => {
    const start = performance.now()
    const fixture = buildScalableCadastralFixture(5000)
    const elapsedMs = performance.now() - start

    expect(fixture.records).toHaveLength(5000)
    expect(elapsedMs).toBeLessThan(1000)
  })

  it('rejects sizes that cannot hold the seeded defects', () => {
    expect(() => buildScalableCadastralFixture(19)).toThrow(/>= 20/)
  })
})
