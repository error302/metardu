import proj4 from 'proj4'

import {
  arc1960UTM37SToWGS84,
  computeBearingDistance,
  generateIDWGrid,
  parseCSVPoints,
  transformCoordinates,
  wgs84ToArc1960UTM37S,
} from '@/workers/compute.worker'
import { registerCrs } from '@/lib/spatial/projectCrs'

// Independent oracle: the EPSG:1122 Arc 1960 → WGS 84 3-parameter shift,
// exactly as registered for EPSG:21037 (src/lib/map/projectionConstants.ts).
const ARC1960_UTM37S =
  '+proj=utm +zone=37 +south +ellps=clrk80 +towgs84=-160,-6,-302 +units=m +no_defs'
const WGS84_UTM37S = '+proj=utm +zone=37 +south +datum=WGS84 +units=m +no_defs'
const WGS84_GEO = '+proj=longlat +datum=WGS84 +no_defs'

/**
 * Regression tests for generateIDWGrid (IDW interpolation) in
 * src/workers/compute.worker.ts.
 *
 * IDW_BUG (2026-08-13): batch 6 of the unused-vars grind found
 * `row.push(weightSum / weightSum)` — a variable divided by itself — so
 * every non-exact cell of the grid was exactly 1.0, silently destroying
 * the interpolation. Fixed to `weightedSum / weightSum`. These tests
 * lock that fix in: clustered points with differing values must produce
 * values strictly between the samples, never 1.0.
 */
describe('generateIDWGrid (IDW interpolation)', () => {
  const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 }
  const resolution = 2

  function gridAt(grid: number[][], x: number, y: number): number {
    const c = Math.round((x - bounds.minX) / resolution)
    const r = Math.round((y - bounds.minY) / resolution)
    return grid[r][c]
  }

  it('returns the sample value exactly at a sample location (dist < 0.0001 branch)', () => {
    const { grid } = generateIDWGrid({
      points: [{ x: 2, y: 2, value: 42 }],
      bounds,
      resolution,
    })
    expect(gridAt(grid, 2, 2)).toBe(42)
  })

  it('interpolates non-1.0 values between clustered points (the weightSum/weightSum regression)', () => {
    // Two points clustered near the origin with different values. With the
    // old bug every non-exact cell was exactly 1.0.
    const { grid, rows, cols } = generateIDWGrid({
      points: [
        { x: 0, y: 0, value: 10 },
        { x: 0.5, y: 0.5, value: 20 },
      ],
      bounds,
      resolution,
    })

    expect(rows).toBe(6)
    expect(cols).toBe(6)

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = bounds.minX + c * resolution
        const y = bounds.minY + r * resolution
        // The (0, 0) sample sits exactly on a grid cell; (0.5, 0.5) does
        // not, so all other cells must come from the weighted average.
        if (x === 0 && y === 0) continue
        const v = grid[r][c]
        expect(v).not.toBe(1) // the bug produced exactly 1.0 everywhere
        expect(v).toBeGreaterThan(10) // strictly between the two samples
        expect(v).toBeLessThan(20)
      }
    }
  })

  it('converges to the sample value far from other points (single-point IDW is exact)', () => {
    const { grid } = generateIDWGrid({
      points: [{ x: 7.5, y: 7.5, value: 33 }],
      bounds,
      resolution,
    })
    for (const row of grid) {
      for (const v of row) {
        // With one point, weightedSum/weightSum telescopes to the value.
        expect(v).toBeCloseTo(33, 6)
      }
    }
  })

  it('honors the power exponent (higher power = stronger nearest-point pull)', () => {
    const pts = [
      { x: 0, y: 0, value: 0 },
      { x: 1, y: 0, value: 100 },
    ]
    const run = (power: number) => {
      const { grid } = generateIDWGrid({ points: pts, bounds: { minX: 0, minY: 0, maxX: 3, maxY: 1 }, resolution: 0.5, power })
      // Cell at x=1.5 (c = 1.5/0.5 = 3), y=0 (r=0). The shared gridAt
      // helper indexes against the default resolution, so read directly.
      return grid[0][3]
    }
    // Query (1.5, 0) sits between the samples: 0.5 units from the 100,
    // 1.5 units from the 0. Both powers interpolate strictly between the
    // samples; the higher power must pull harder toward the nearer point.
    const power1 = run(1)
    const power4 = run(4)
    expect(power1).toBeGreaterThan(0)
    expect(power1).toBeLessThan(100)
    expect(power4).toBeGreaterThan(power1)
    expect(power4).toBeLessThan(100)
  })

  it('keeps the bounds/rows/cols shape stable', () => {
    const res = generateIDWGrid({
      points: [{ x: 1, y: 1, value: 5 }],
      bounds: { minX: 0, minY: 0, maxX: 6, maxY: 4 },
      resolution: 2,
    })
    expect(res.rows).toBe(3) // ceil(4/2)+1
    expect(res.cols).toBe(4) // ceil(6/2)+1
    expect(res.grid).toHaveLength(3)
    expect(res.grid[0]).toHaveLength(4)
    expect(res.bounds).toEqual({ minX: 0, minY: 0, maxX: 6, maxY: 4 })
  })
})
describe('parseCSVPoints (CSV column detection)', () => {
  // CSV_COLMAP_BUG (2026-08-13): the alias loop matched single-letter
  // aliases (n/e/x/y/h/z) with `headers[i].includes(a)`, so 'point'
  // matched the northing alias 'n' and 'north' matched the elevation
  // alias 'h' — colMap bound northing to the point-name column, every
  // row produced NaN northing, and the function returned []. Fixed by
  // requiring exact matches for single-char aliases and substring
  // matches only for multi-char aliases. These tests lock that in.
  it('maps Point/North/East/Elev/Code headers and converts UTM to WGS84', () => {
    const csv =
      'Point,North,East,Elev,Code\n' +
      'A1,9857700,237100,1720.5,CP\n' +
      'B2,9857600,237200,1721.25,BM\n'
    const pts = parseCSVPoints(csv)
    expect(pts).toHaveLength(2)

    expect(pts[0].pointName).toBe('A1')
    expect(pts[0].northing).toBe(9857700)
    expect(pts[0].easting).toBe(237100)
    expect(pts[0].elevation).toBe(1720.5)
    expect(pts[0].code).toBe('CP')
    // N/E columns are Arc 1960 UTM 37S; the inverse includes the EPSG:1122
    // datum shift (a pure WGS84 inverse lands ~300 m away).
    expect(pts[0].latitude).toBeCloseTo(-1.28906369, 6)
    expect(pts[0].longitude).toBeCloseTo(36.63832233, 6)

    expect(pts[1].pointName).toBe('B2')
    expect(pts[1].elevation).toBe(1721.25)
    expect(pts[1].code).toBe('BM')
  })

  it('recognizes y/x/z aliases for northing/easting/elevation', () => {
    const pts = parseCSVPoints('name,y,x,z,code\nP1,100,200,10,CP\n')
    expect(pts).toHaveLength(1)
    expect(pts[0].pointName).toBe('P1')
    expect(pts[0].northing).toBe(100)
    expect(pts[0].easting).toBe(200)
    expect(pts[0].elevation).toBe(10)
    expect(pts[0].code).toBe('CP')
  })

  it('handles single-letter n/e/h headers without cross-matching', () => {
    // Regression: 'pt' contains 'n' and 'type' contains 'e' — the old
    // includes() matching bound northing to the point-name column.
    const pts = parseCSVPoints('pt,n,e,h,type\nP1,100,200,10,CP\n')
    expect(pts).toHaveLength(1)
    expect(pts[0].pointName).toBe('P1')
    expect(pts[0].northing).toBe(100)
    expect(pts[0].easting).toBe(200)
    expect(pts[0].elevation).toBe(10)
    expect(pts[0].code).toBe('CP')
  })

  it('strips quotes and supports custom delimiters', () => {
    const pts = parseCSVPoints('"Point";"North";"East"\n"A1";100;200\n', ';')
    expect(pts).toHaveLength(1)
    expect(pts[0].pointName).toBe('A1')
    expect(pts[0].northing).toBe(100)
    expect(pts[0].easting).toBe(200)
  })

  it('handles CRLF line endings', () => {
    const pts = parseCSVPoints('point,north,east\r\nP1,100,200\r\n')
    expect(pts).toHaveLength(1)
    expect(pts[0].pointName).toBe('P1')
  })

  it('uses lat/lng columns verbatim when both are present', () => {
    const pts = parseCSVPoints(
      'name,latitude,longitude,north,east\nP1,-1.28,36.82,9857700,237100\n'
    )
    expect(pts).toHaveLength(1)
    expect(pts[0].latitude).toBeCloseTo(-1.28, 6)
    expect(pts[0].longitude).toBeCloseTo(36.82, 6)
  })

  it('returns [] for a header-only file and skips rows missing N/E', () => {
    expect(parseCSVPoints('point,north,east\n')).toEqual([])
    expect(parseCSVPoints('point,north,east\nP1,abc,200\n')).toEqual([])
    // No northing/easting columns at all → nothing can be parsed.
    expect(parseCSVPoints('name,latitude,longitude\nP1,-1.28,36.82\n')).toEqual([])
  })

  it('assigns PT{n} default names when no point-name column exists', () => {
    const pts = parseCSVPoints('north,east\n100,200\n')
    expect(pts).toHaveLength(1)
    expect(pts[0].pointName).toBe('PT1')
    expect(pts[0].code).toBe('PT')
    expect(pts[0].elevation).toBeNull()
  })
})

describe('wgs84ToArc1960UTM37S (datum-aware UTM Zone 37S transform)', () => {
  const NAIROBI = { lat: -1.286389, lng: 36.817223 }

  it('applies the Arc 1960 datum shift instead of a pure WGS84 projection', () => {
    const arc = wgs84ToArc1960UTM37S(NAIROBI.lat, NAIROBI.lng)
    // The same point through the WGS 84 / UTM 37S CRS (EPSG:32737) is a pure
    // projection with no datum change.
    const [wgs] = transformCoordinates({
      fromEpsg: 4326,
      toEpsg: 32737,
      coordinates: [{ latitude: NAIROBI.lat, longitude: NAIROBI.lng }],
    }) as Array<{ northing: number; easting: number }>

    // A WGS84 UTM coordinate must never be labelled Arc 1960...
    expect(arc.easting).not.toBeCloseTo(wgs.easting, 1)
    expect(arc.northing).not.toBeCloseTo(wgs.northing, 1)
    // ...the two differ by the EPSG:1122 datum shift (tens–hundreds of metres).
    expect(Math.abs(arc.easting - wgs.easting)).toBeGreaterThan(10)
    expect(Math.abs(arc.easting - wgs.easting)).toBeLessThan(400)
    expect(Math.abs(arc.northing - wgs.northing)).toBeGreaterThan(10)
    expect(Math.abs(arc.northing - wgs.northing)).toBeLessThan(400)
  })

  it('matches the independent proj4 oracle with identical datum parameters', () => {
    const arc = wgs84ToArc1960UTM37S(NAIROBI.lat, NAIROBI.lng)
    const [e, n] = proj4(WGS84_GEO, ARC1960_UTM37S, [NAIROBI.lng, NAIROBI.lat])
    expect(arc.easting).toBeCloseTo(e, 2)
    expect(arc.northing).toBeCloseTo(n, 2)
  })

  it('recovers a known Arc 1960 control point shifted from its WGS84 UTM position', () => {
    // Nairobi anchor from goldenRegression.test.ts: Arc 1960 UTM 37S
    // (257589 E, 9857406 N), proj4-verified.
    const [wgsE, wgsN] = proj4(ARC1960_UTM37S, WGS84_UTM37S, [257589, 9857406])
    expect(Math.abs(wgsE - 257589)).toBeGreaterThan(10) // datum shift is real…
    expect(Math.abs(wgsN - 9857406)).toBeGreaterThan(10)
    expect(Math.abs(wgsE - 257589)).toBeLessThan(400) // …and of datum scale
    expect(Math.abs(wgsN - 9857406)).toBeLessThan(400)

    const geo = arc1960UTM37SToWGS84(9857406, 257589)
    expect(geo.lng).toBeCloseTo(36.82235, 5)
    expect(geo.lat).toBeCloseTo(-1.29189, 5)
  })

  it('round-trips WGS84 → Arc 1960 → WGS84', () => {
    const arc = wgs84ToArc1960UTM37S(NAIROBI.lat, NAIROBI.lng)
    const back = arc1960UTM37SToWGS84(arc.northing, arc.easting)
    expect(back.lat).toBeCloseTo(NAIROBI.lat, 6)
    expect(back.lng).toBeCloseTo(NAIROBI.lng, 6)
  })
})

describe('computeBearingDistance (whole-circle bearings from north)', () => {
  it('reports cardinal directions with 0° = north, clockwise', () => {
    const n = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 1000, easting: 0 })
    expect(n.bearing).toBe(0)
    expect(n.distance).toBe(1000)

    const e = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 0, easting: 1000 })
    expect(e.bearing).toBe(90)

    const s = computeBearingDistance({ northing: 0, easting: 0 }, { northing: -1000, easting: 0 })
    expect(s.bearing).toBe(180)

    const w = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 0, easting: -1000 })
    expect(w.bearing).toBe(270)
  })

  it('computes the 45° northeast diagonal with √2 distance', () => {
    const res = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 1, easting: 1 })
    expect(res.bearing).toBe(45)
    expect(res.distance).toBeCloseTo(Math.SQRT2, 4)
    expect(res.dEasting).toBe(1)
    expect(res.dNorthing).toBe(1)
  })

  it('matches the 3-4-5 triangle (bearing atan2(3,4))', () => {
    const res = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 4, easting: 3 })
    expect(res.distance).toBe(5)
    expect(res.bearing).toBeCloseTo(36.8699, 4)
  })

  it('returns zero bearing/distance for coincident points', () => {
    const res = computeBearingDistance({ northing: 5, easting: 7 }, { northing: 5, easting: 7 })
    expect(res.bearing).toBe(0)
    expect(res.distance).toBe(0)
    expect(res.dEasting).toBe(0)
    expect(res.dNorthing).toBe(0)
  })

  it('is invariant to translation (relative offsets only)', () => {
    const a = computeBearingDistance({ northing: 0, easting: 0 }, { northing: 100, easting: 100 })
    const b = computeBearingDistance({ northing: 2000, easting: 3000 }, { northing: 2100, easting: 3100 })
    expect(b.bearing).toBe(a.bearing)
    expect(b.distance).toBe(a.distance)
  })
})

describe('worker message handler (dispatch protocol)', () => {
  const replies: unknown[] = []
  const handler = self.onmessage as (event: MessageEvent) => void

  beforeEach(() => {
    replies.length = 0
    jest.spyOn(self, 'postMessage').mockImplementation((msg: unknown) => {
      replies.push(msg)
    })
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  function dispatch(data: unknown) {
    handler({ data } as MessageEvent)
  }

  it('routes PARSE_CSV_POINTS to parseCSVPoints and replies PARSE_COMPLETE with the id', () => {
    dispatch({
      type: 'PARSE_CSV_POINTS',
      id: 'csv-1',
      payload: { csvText: 'point,north,east\nP1,9857711.22,257113.28\n', delimiter: ',' },
    })

    expect(replies).toHaveLength(1)
    const reply = replies[0] as {
      type: string
      id: string
      payload: { points: Array<{ pointName: string; latitude: number; longitude: number }>; count: number }
    }
    expect(reply.type).toBe('PARSE_COMPLETE')
    expect(reply.id).toBe('csv-1')
    expect(reply.payload.count).toBe(1)
    const [pt] = reply.payload.points
    expect(pt.pointName).toBe('P1')
    // N/E columns are transformed from Arc 1960 UTM 37S with the registered
    // datum shift — the same recovery the direct-function test locks in.
    expect(pt.latitude).toBeCloseTo(-1.28912341, 6)
    expect(pt.longitude).toBeCloseTo(36.81807977, 6)
  })

  it('routes TRANSFORM_COORDINATES through the declared fromEpsg/toEpsg pair', () => {
    dispatch({
      type: 'TRANSFORM_COORDINATES',
      id: 'tx-1',
      payload: {
        fromEpsg: 4326,
        toEpsg: 21037,
        coordinates: [{ latitude: -1.286389, longitude: 36.817223 }],
      },
    })

    expect(replies).toHaveLength(1)
    const reply = replies[0] as {
      type: string
      id: string
      payload: { coordinates: Array<{ northing: number; easting: number }>; count: number }
    }
    expect(reply.type).toBe('TRANSFORM_COMPLETE')
    expect(reply.id).toBe('tx-1')
    expect(reply.payload.count).toBe(1)
    const [pt] = reply.payload.coordinates
    // Arc 1960 UTM 37S with the datum shift applied (a pure WGS84
    // projection would be E 257113.279 / N 9857711.220).
    expect(pt.easting).toBeCloseTo(257017.639, 2)
    expect(pt.northing).toBeCloseTo(9858013.594, 2)
  })

  it('replies ERROR for an unregistered EPSG pair instead of assuming a datum', () => {
    dispatch({
      type: 'TRANSFORM_COORDINATES',
      id: 'tx-bad',
      payload: { fromEpsg: 4326, toEpsg: 9999, coordinates: [{ latitude: 0, longitude: 0 }] },
    })

    const reply = replies[0] as { type: string; id: string; payload: string }
    expect(reply.type).toBe('ERROR')
    expect(reply.id).toBe('tx-bad')
    expect(reply.payload).toMatch(/CRS_UNREGISTERED/)
  })

  it('refuses a CRS that needs an unavailable grid shift', () => {
    registerCrs(
      {
        code: 'EPSG:99001',
        name: 'Test grid-shift CRS',
        datum: 'Arc 1960',
        units: 'metres',
        projected: true,
      },
      '+proj=utm +zone=37 +south +ellps=clrk80 +nadgrids=arc1960.gsb +units=m +no_defs',
    )

    dispatch({
      type: 'TRANSFORM_COORDINATES',
      id: 'tx-grid',
      payload: { fromEpsg: 4326, toEpsg: 99001, coordinates: [{ latitude: 0, longitude: 39 }] },
    })

    const reply = replies[0] as { type: string; payload: string }
    expect(reply.type).toBe('ERROR')
    expect(reply.payload).toMatch(/grid shift/)
  })

  it('routes COMPUTE_BEARING_DISTANCE to computeBearingDistance and replies COMPUTE_COMPLETE with the id', () => {
    dispatch({
      type: 'COMPUTE_BEARING_DISTANCE',
      id: 'bd-7',
      payload: { from: { northing: 0, easting: 0 }, to: { northing: 1000, easting: 0 } },
    })

    expect(replies).toHaveLength(1)
    const reply = replies[0] as {
      type: string
      id: string
      payload: { bearing: number; distance: number; dEasting: number; dNorthing: number }
    }
    expect(reply.type).toBe('COMPUTE_COMPLETE')
    expect(reply.id).toBe('bd-7')
    expect(reply.payload.bearing).toBe(0) // due north
    expect(reply.payload.distance).toBe(1000)
    expect(reply.payload.dEasting).toBe(0)
    expect(reply.payload.dNorthing).toBe(1000)
  })

  it('replies PONG for PING with the request id', () => {
    dispatch({ type: 'PING', id: 'ping-9', payload: null })

    const reply = replies[0] as { type: string; id: string }
    expect(reply.type).toBe('PONG')
    expect(reply.id).toBe('ping-9')
  })

  it('replies ERROR for an unknown message type', () => {
    dispatch({ type: 'NOPE', id: 'x-1', payload: null })

    const reply = replies[0] as { type: string; id: string; payload: string }
    expect(reply.type).toBe('ERROR')
    expect(reply.id).toBe('x-1')
    expect(reply.payload).toMatch(/Unknown message type: NOPE/)
  })

  it('replies ERROR when the handler throws (null COMPUTE_AREA payload)', () => {
    dispatch({ type: 'COMPUTE_AREA', id: 'err-1', payload: { coordinates: null } })

    const reply = replies[0] as { type: string; id: string; payload: string }
    expect(reply.type).toBe('ERROR')
    expect(reply.id).toBe('err-1')
    expect(reply.payload).toMatch(/reading 'length'/)
  })
})

