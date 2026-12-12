/**
 * Deterministic cadastral reconciliation benchmarks (directive §5.10, §18).
 *
 * These fixtures describe *inputs and independent ground truth only*. They do
 * not import a detector, so the same fixture can drive every rule and remain
 * stable while rules change. Coordinates are working-CRS metres, rings are
 * closed, and no value depends on `Math.random`, the clock or the host.
 *
 * A fixture record is one *source representation* of a parcel. The small
 * fixture has 12 primary lots plus two extra source representations of
 * existing lots (an exact duplicate and a near duplicate); the scalable
 * fixture keeps exactly `size` records and seeds the same defect classes into
 * fixed indices.
 */

import { RULE_CODES, type ParcelSourceRecord, type Ring } from '../types'

export interface GroundTruthExpectation {
  ruleCode: string
  sourceIds: string[]
  note: string
}

export interface GroundTruthLegitimate {
  sourceIds: string[]
  note: string
}

export interface GroundTruth {
  expected: GroundTruthExpectation[]
  legitimate: GroundTruthLegitimate[]
}

export interface CadastralFixture {
  parent: Ring
  roadReserve: Ring
  records: ParcelSourceRecord[]
  groundTruth: GroundTruth
}

/** Rule codes used by the ground-truth manifest. Detectors own the real ones. */
export const FIXTURE_RULE_CODES = Object.freeze({
  exactDuplicate: RULE_CODES.exactPolygon,
  nearDuplicate: RULE_CODES.nearPolygon,
  duplicateNumber: RULE_CODES.parcelNumber,
  nearIdentifier: RULE_CODES.nearIdentifier,
  missingNumber: RULE_CODES.missingNumber,
  degenerateRing: RULE_CODES.degenerateRing,
  sliverGap: RULE_CODES.sliverGap,
  overlap: RULE_CODES.overlap,
})

// ---------------------------------------------------------------------------
// Geometry helpers (pure, deterministic)
// ---------------------------------------------------------------------------

/** Axis-aligned rectangle, counter-clockwise, closed. */
function rectRing(x0: number, y0: number, x1: number, y1: number): Ring {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

/** Interior hole, clockwise, closed. */
function holeRing(x0: number, y0: number, x1: number, y1: number): Ring {
  return [
    [x0, y0],
    [x0, y1],
    [x1, y1],
    [x1, y0],
    [x0, y0],
  ]
}

/**
 * Reverse vertex order (orientation) and rotate the start vertex. The result
 * is closed and represents the same polygon with a different ring encoding.
 */
function reverseAndRotate(ring: Ring, rotation: number): Ring {
  const open = ring.slice(0, -1)
  const reversed = open.slice().reverse()
  const n = reversed.length
  const offset = ((rotation % n) + n) % n
  const rotated = reversed.slice(offset).concat(reversed.slice(0, offset))
  return [...rotated, rotated[0]]
}

function translateRing(ring: Ring, dx: number, dy: number): Ring {
  return ring.map(([x, y]) => [x + dx, y + dy] as [number, number])
}

function record(
  sourceId: string,
  parcelId: string,
  parcelNumber: string | null,
  rings: Ring[],
  blockId: string,
  ownerText: string | null,
): ParcelSourceRecord {
  return { sourceId, parcelId, parcelNumber, rings, blockId, ownerText }
}

// ---------------------------------------------------------------------------
// Small fixture: 12 lots + road reserve, every seeded defect class
// ---------------------------------------------------------------------------

/**
 * Parent `320 x 180 m` with a `10 m` road reserve. Lots occupy the band
 * `y = 20..70`, left to right:
 *
 *   L01 L02 L03 L04 L05 L06 L07 L08 L09 |gap| L10 /overlap/ L11   L12
 *
 * Seeded defects and their record ids:
 *   exact duplicate        L01 <-> D01 (same ring, reversed rotation+orientation)
 *   near duplicate         L02 <-> D02 (shifted 0.004 m, IoU > 0.999)
 *   duplicate number       L03 / L04  ("101", same block, different geometry)
 *   leading-zero ids       L05 "012" / L06 "12"
 *   case/separator ids     L07 "A-12" / L08 "a 12"
 *   sliver gap             L09 / L10  (0.02 m)
 *   interior overlap       L10 / L11  (1.00 m)
 *   hole (legitimate)      L09        (outer ring + interior hole)
 *   missing number         L11        (parcelNumber = null)
 *   degenerate ring        L12        (one distinct vertex)
 */
export function buildSmallCadastralFixture(): CadastralFixture {
  const parent = rectRing(0, 0, 320, 180)
  const roadReserve = rectRing(0, 80, 320, 90)

  const y0 = 20
  const y1 = 70
  const band = (x0: number, x1: number): Ring => rectRing(x0, y0, x1, y1)

  const records: ParcelSourceRecord[] = [
    record('L01', 'P-01', '1', [band(10, 35)], 'BLK-A', 'Mwavumbo Family Trust'),
    record('L02', 'P-02', '2', [band(35, 60)], 'BLK-A', 'Mwavumbo Family Trust'),
    record('L03', 'P-03', '101', [band(60, 85)], 'BLK-A', 'Mwavumbo Family Trust'),
    record('L04', 'P-04', '101', [band(85, 110)], 'BLK-A', 'Ochieng Holdings'),
    record('L05', 'P-05', '012', [band(110, 135)], 'BLK-B', 'Ochieng Holdings'),
    record('L06', 'P-06', '12', [band(135, 160)], 'BLK-B', 'Mwavumbo Family Trust'),
    record('L07', 'P-07', 'A-12', [band(160, 185)], 'BLK-B', 'Njoroge Estate'),
    record('L08', 'P-08', 'a 12', [band(185, 210)], 'BLK-B', 'Njoroge Estate'),
    record('L09', 'P-09', '9', [band(210, 235), holeRing(218, 35, 227, 50)], 'BLK-C', 'Kamau Trust'),
    record('L10', 'P-10', '10', [band(235.02, 260.02)], 'BLK-C', 'Kamau Trust'),
    record('L11', 'P-11', null, [band(259.02, 284.02)], 'BLK-C', 'Achieng Family'),
    record(
      'L12',
      'P-12',
      '77',
      [
        [
          [290, 20],
          [290, 20],
          [290, 20],
          [290, 20],
        ],
      ],
      'BLK-C',
      'Achieng Family',
    ),
    // Extra source representations of existing lots.
    record('D01', 'P-01-DUP', '1-DUP', [reverseAndRotate(band(10, 35), 1)], 'BLK-A', 'Mwavumbo Family Trust'),
    record('D02', 'P-02-NEAR', '2-NEAR', [translateRing(band(35, 60), 0.004, 0.004)], 'BLK-A', 'Mwavumbo Family Trust'),
  ]

  const groundTruth: GroundTruth = {
    expected: [
      {
        ruleCode: FIXTURE_RULE_CODES.exactDuplicate,
        sourceIds: ['D01', 'L01'],
        note: 'same polygon encoded with reversed rotation and orientation, different sourceId/parcelId',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearDuplicate,
        sourceIds: ['D02', 'L02'],
        note: 'shifted 0.004 m; area ratio (IoU) 0.99952 > 0.999',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.duplicateNumber,
        sourceIds: ['L03', 'L04'],
        note: 'parcel number "101" twice in BLK-A with different geometry',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearIdentifier,
        sourceIds: ['L05', 'L06'],
        note: 'leading-zero pair "012" vs "12" on different parcels',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearIdentifier,
        sourceIds: ['L07', 'L08'],
        note: 'case/separator pair "A-12" vs "a 12" on different parcels',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.sliverGap,
        sourceIds: ['L09', 'L10'],
        note: '0.02 m sliver gap between adjacent lots',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.overlap,
        sourceIds: ['L10', 'L11'],
        note: 'interior overlap 1.00 m wide',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.missingNumber,
        sourceIds: ['L11'],
        note: 'parcelNumber is null',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.degenerateRing,
        sourceIds: ['L12'],
        note: 'ring has one distinct vertex (< 3)',
      },
    ],
    legitimate: [
      {
        sourceIds: ['L01', 'L02'],
        note: 'narrow adjacent lots that only share the x = 35 boundary; not an overlap',
      },
      {
        sourceIds: ['L03', 'L06'],
        note: 'co-owners with the same owner name on distinct parcels',
      },
      {
        sourceIds: ['L09'],
        note: 'interior hole is a legitimate cadastral enclave, not invalid geometry',
      },
    ],
  }

  return { parent, roadReserve, records, groundTruth }
}

// ---------------------------------------------------------------------------
// Scalable fixture: deterministic contiguous grid, same defect classes
// ---------------------------------------------------------------------------

/**
 * Deterministic `cols x rows` grid of `size` contiguous lots (20 m squares),
 * plus a road reserve. The same defect classes as the small fixture are
 * seeded at fixed indices:
 *
 *   0/1 exact duplicate, 2/3 near duplicate, 4/5 duplicate number,
 *   6/7 leading-zero ids, 8/9 case/separator ids, 10 hole,
 *   11 missing number, 12 degenerate ring, 13/(13+cols) sliver gap,
 *   14/(14+cols) overlap, 15/16 same owner (legitimate).
 *
 * Construction is O(size): one rectangle per lot and constant extra work.
 * Requires `size >= 20`.
 */
export function buildScalableCadastralFixture(size: number): CadastralFixture {
  if (!Number.isInteger(size) || size < 20) {
    throw new Error('buildScalableCadastralFixture requires an integer size >= 20')
  }

  const lot = 20
  const originX = 10
  const originY = 20
  const cols = Math.ceil(Math.sqrt(size))
  const rows = Math.ceil(size / cols)
  const sliverNeighbor = 13 + cols
  const overlapNeighbor = 14 + cols

  if (overlapNeighbor >= size) {
    // The two grid-dependent pairs need four indices beyond slot 14.
    throw new Error(`size ${size} is too small for the seeded grid defects`)
  }

  const parentWidth = originX * 2 + cols * lot
  const gridTop = originY + rows * lot
  const parent = rectRing(0, 0, parentWidth, gridTop + 30)
  const roadReserve = rectRing(0, gridTop + 10, parentWidth, gridTop + 20)

  const cell = (index: number): Ring => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const x0 = originX + col * lot
    const y0 = originY + row * lot
    return rectRing(x0, y0, x0 + lot, y0 + lot)
  }

  const defaultOwner = (index: number): string => `Owner ${index % 17}`

  const records: ParcelSourceRecord[] = []
  for (let i = 0; i < size; i++) {
    let rings: Ring[] = [cell(i)]
    let parcelNumber: string | null = String(i + 1).padStart(5, '0')
    let ownerText: string | null = defaultOwner(i)

    switch (i) {
      case 1: {
        rings = [reverseAndRotate(cell(0), 1)]
        parcelNumber = '00001-DUP'
        ownerText = defaultOwner(0)
        break
      }
      case 2: {
        rings = [translateRing(cell(3), 0.004, 0.004)]
        break
      }
      case 4:
      case 5: {
        parcelNumber = '101'
        break
      }
      case 6: {
        parcelNumber = '012'
        break
      }
      case 7: {
        parcelNumber = '12'
        break
      }
      case 8: {
        parcelNumber = 'A-12'
        break
      }
      case 9: {
        parcelNumber = 'a 12'
        break
      }
      case 10: {
        const outer = cell(10)
        const [x0, y0] = outer[0]
        rings = [outer, holeRing(x0 + 6, y0 + 6, x0 + 14, y0 + 14)]
        break
      }
      case 11: {
        parcelNumber = null
        break
      }
      case 12: {
        const [x0, y0] = cell(12)[0]
        rings = [
          [
            [x0, y0],
            [x0, y0],
            [x0, y0],
          ],
        ]
        break
      }
      case 15:
      case 16: {
        ownerText = 'Mwavumbo Family Trust'
        break
      }
      default:
        break
    }

    if (i === sliverNeighbor) {
      // Shrink the lower edge by 0.02 m: a sliver gap with index 13, without
      // disturbing the neighbour above.
      const [x0, y0] = cell(i)[0]
      rings = [rectRing(x0, y0 + 0.02, x0 + lot, y0 + lot)]
    }
    if (i === overlapNeighbor) {
      // Extend the lower edge 1 m down: an interior overlap with index 14.
      const [x0, y0] = cell(i)[0]
      rings = [rectRing(x0, y0 - 1, x0 + lot, y0 + lot)]
    }

    records.push({
      sourceId: `S${i}`,
      parcelId: `P-${i}`,
      parcelNumber,
      rings,
      blockId: `BLK-${Math.floor(i / (cols * 4))}`,
      ownerText,
    })
  }

  const groundTruth: GroundTruth = {
    expected: [
      {
        ruleCode: FIXTURE_RULE_CODES.exactDuplicate,
        sourceIds: ['S0', 'S1'],
        note: 'same polygon, reversed rotation and orientation, different ids',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearDuplicate,
        sourceIds: ['S2', 'S3'],
        note: 'shifted 0.004 m; IoU > 0.999',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.duplicateNumber,
        sourceIds: ['S4', 'S5'],
        note: 'parcel number "101" twice with different geometry',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearIdentifier,
        sourceIds: ['S6', 'S7'],
        note: 'leading-zero pair "012" vs "12"',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.nearIdentifier,
        sourceIds: ['S8', 'S9'],
        note: 'case/separator pair "A-12" vs "a 12"',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.sliverGap,
        sourceIds: ['S13', `S${sliverNeighbor}`],
        note: '0.02 m sliver gap between vertically adjacent lots',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.overlap,
        sourceIds: ['S14', `S${overlapNeighbor}`],
        note: '1.00 m interior overlap between vertically adjacent lots',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.missingNumber,
        sourceIds: ['S11'],
        note: 'parcelNumber is null',
      },
      {
        ruleCode: FIXTURE_RULE_CODES.degenerateRing,
        sourceIds: ['S12'],
        note: 'ring has fewer than three distinct vertices',
      },
    ],
    legitimate: [
      {
        sourceIds: ['S10'],
        note: 'interior hole is a legitimate cadastral enclave',
      },
      {
        sourceIds: ['S15', 'S16'],
        note: 'adjacent lots sharing only a boundary; same owner name but distinct parcels',
      },
    ],
  }

  return { parent, roadReserve, records, groundTruth }
}
