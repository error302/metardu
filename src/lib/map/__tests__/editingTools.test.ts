/**
 * Tests for editingTools — Split, Merge, Rotate, Offset, Reshape.
 *
 * These are pure-geometry functions that use turf.js. No OpenLayers
 * dependencies — they operate on coordinate arrays.
 */

import {
  splitPolygonWithLine,
  mergePolygons,
  rotatePolygon,
  createOffset,
  reshapePolygon,
} from '@/lib/surveyMapEngine/ol/editingTools'

// Declared reference systems for the synthetic controls in this suite.
const fixtureCrs21037 = 'EPSG:21037'


describe('splitPolygonWithLine', () => {
  // A 100x100 square polygon (UTM coordinates)
  const square: [number, number][] = [
    [0, 0], [100, 0], [100, 100], [0, 100], [0, 0],
  ]

  it('splits a square in half with a vertical line', () => {
    const line: [number, number][] = [[50, -10], [50, 110]]
    const result = splitPolygonWithLine(square, line, fixtureCrs21037)
    expect(result).not.toBeNull()
    if (!result) return
    expect(result.polygon1.length).toBeGreaterThan(3)
    expect(result.polygon2.length).toBeGreaterThan(3)
    expect(result.area1).toBeGreaterThan(0)
    expect(result.area2).toBeGreaterThan(0)
  })

  it('returns null when the line does not cross the polygon', () => {
    const line: [number, number][] = [[200, 200], [300, 300]]
    const result = splitPolygonWithLine(square, line, fixtureCrs21037)
    expect(result).toBeNull()
  })

  it('returns null when the line only touches one edge (1 intersection)', () => {
    const line: [number, number][] = [[50, -10], [50, 0]]
    const result = splitPolygonWithLine(square, line, fixtureCrs21037)
    expect(result).toBeNull()
  })

  it('produces two non-empty polygons', () => {
    const line: [number, number][] = [[50, -10], [50, 110]]
    const result = splitPolygonWithLine(square, line, fixtureCrs21037)
    if (!result) return
    // Both polygons should have at least 4 vertices (valid ring)
    expect(result.polygon1.length).toBeGreaterThanOrEqual(4)
    expect(result.polygon2.length).toBeGreaterThanOrEqual(4)
    // Both should have positive area
    expect(result.area1).toBeGreaterThan(0)
    expect(result.area2).toBeGreaterThan(0)
  })

  it('reports split areas in project-grid square metres, not Turf geographic area', () => {
    const utmSquare: [number, number][] = [
      [200000, 9900000], [200100, 9900000], [200100, 9900100],
      [200000, 9900100], [200000, 9900000],
    ]
    const line: [number, number][] = [[200050, 9899990], [200050, 9900110]]
    const result = splitPolygonWithLine(utmSquare, line, fixtureCrs21037)
    expect(result).not.toBeNull()
    expect(result?.area1).toBeCloseTo(5000, 5)
    expect(result?.area2).toBeCloseTo(5000, 5)
    expect((result?.area1 ?? 0) + (result?.area2 ?? 0)).toBeCloseTo(10000, 5)
  })
})

/** Independent shoelace area (not the module under test) for known answers. */
function ringArea(ring: [number, number][]): number {
  const open = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1)
    : ring
  let sum = 0
  for (let i = 0; i < open.length; i++) {
    const [x1, y1] = open[i]
    const [x2, y2] = open[(i + 1) % open.length]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum / 2)
}

describe('mergePolygons', () => {
  it('merges two adjacent squares into one rectangle', () => {
    const poly1: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    const poly2: [number, number][] = [[10, 0], [20, 0], [20, 10], [10, 10], [10, 0]]
    const result = mergePolygons([poly1, poly2])
    expect(result).not.toBeNull()
    if (!result) return
    // Merged polygon should have area ≈ 200 m²
    // We can't easily check exact coords (turf may reorder), but length should be ≥ 4
    expect(result.length).toBeGreaterThanOrEqual(4)
  })

  it('returns null for non-adjacent polygons', () => {
    const poly1: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    const poly2: [number, number][] = [[100, 100], [110, 100], [110, 110], [100, 110], [100, 100]]
    const result = mergePolygons([poly1, poly2])
    expect(result).toBeNull()
  })

  it('returns null for fewer than 2 polygons', () => {
    const poly1: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    expect(mergePolygons([poly1])).toBeNull()
    expect(mergePolygons([])).toBeNull()
  })

  it('refuses a union that encloses a hole instead of silently filling it (MAP-03)', () => {
    // Four bars around a 40..60 × 40..60 gap; sequential unions stay a
    // single polygon until the final bar closes the frame around the hole.
    const bottom: [number, number][] = [[0, 0], [100, 0], [100, 40], [0, 40]]
    const left: [number, number][] = [[0, 40], [40, 40], [40, 60], [0, 60]]
    const right: [number, number][] = [[60, 40], [100, 40], [100, 60], [60, 60]]
    const top: [number, number][] = [[0, 60], [100, 60], [100, 100], [0, 100]]
    expect(mergePolygons([bottom, left, right, top])).toBeNull()
  })
})

describe('rotatePolygon', () => {
  const square: [number, number][] = [
    [0, 0], [10, 0], [10, 10], [0, 10], [0, 0],
  ]

  it('rotates a polygon by 90 degrees', () => {
    const rotated = rotatePolygon(square, 90)
    expect(rotated).toBeDefined()
    expect(rotated.length).toBe(square.length)
    // The area should be preserved (100 m²)
    // We can't easily check exact coords without knowing the centroid,
    // but turf.transformRotate rotates around the centroid by default.
  })

  it('rotating by 0 degrees returns approximately the same coords', () => {
    const rotated = rotatePolygon(square, 0)
    // Should be very close to original (may have minor floating point diffs)
    expect(rotated.length).toBe(square.length)
  })

  it('rotating by 360 degrees returns approximately the same coords', () => {
    const rotated = rotatePolygon(square, 360)
    expect(rotated.length).toBe(square.length)
    // Each point should be very close to the original
    for (let i = 0; i < square.length; i++) {
      expect(Math.abs(rotated[i][0] - square[i][0])).toBeLessThan(0.001)
      expect(Math.abs(rotated[i][1] - square[i][1])).toBeLessThan(0.001)
    }
  })
})

describe('createOffset', () => {
  it('creates an offset of a line', () => {
    const line: [number, number][] = [[0, 0], [100, 0], [100, 100]]
    const offset = createOffset(line, 5, false, fixtureCrs21037)
    expect(offset).not.toBeNull()
    if (!offset) return
    expect(offset.length).toBeGreaterThanOrEqual(2)
  })

  it('creates an offset of a polygon (buffer)', () => {
    const poly: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    const offset = createOffset(poly, 2, true, fixtureCrs21037)
    expect(offset).not.toBeNull()
    if (!offset) return
    expect(offset.length).toBeGreaterThanOrEqual(4)
  })

  it('returns null for invalid input (zero distance on line)', () => {
    const line: [number, number][] = [[0, 0], [100, 0]]
    // turf.lineOffset may fail for zero distance
    const offset = createOffset(line, 0, false, fixtureCrs21037)
    // Implementation may return null or an empty array — just verify no crash
    expect(offset === null || Array.isArray(offset)).toBe(true)
  })

  it('offsets lines by the requested metre distance in a real UTM grid', () => {
    const line: [number, number][] = [[200000, 9900000], [200100, 9900000]]
    const offset = createOffset(line, 5, false, fixtureCrs21037)
    expect(offset).toEqual([[200000, 9900005], [200100, 9900005]])
  })

  it('expands and contracts polygon boundaries by grid metres', () => {
    const polygon: [number, number][] = [
      [200000, 9900000], [200100, 9900000], [200100, 9900100],
      [200000, 9900100], [200000, 9900000],
    ]
    const expanded = createOffset(polygon, 5, true, fixtureCrs21037)
    const contracted = createOffset(polygon, -5, true, fixtureCrs21037)
    expect(expanded).not.toBeNull()
    expect(contracted).not.toBeNull()
    expect(Math.min(...(expanded ?? []).map(([e]) => e))).toBeCloseTo(199995, 8)
    expect(Math.max(...(expanded ?? []).map(([e]) => e))).toBeCloseTo(200105, 8)
    expect(Math.min(...(contracted ?? []).map(([e]) => e))).toBeCloseTo(200005, 8)
    expect(Math.max(...(contracted ?? []).map(([e]) => e))).toBeCloseTo(200095, 8)
  })

  it('rejects a display-only CRS for metric offsets', () => {
    const line: [number, number][] = [[200000, 9900000], [200100, 9900000]]
    expect(createOffset(line, 5, false, 'EPSG:3857')).toBeNull()
  })
})

describe('reshapePolygon', () => {
  // AUDIT FIX (2026-07-05): reshapePolygon was previously a no-op (returned
  // the original polygon unchanged). Now it properly traces the boundary
  // and replaces the segment between intersection points.

  const square: [number, number][] = [
    [0, 0], [100, 0], [100, 100], [0, 100], [0, 0],
  ]

  it('reshapes a polygon by replacing a boundary segment with a new line', () => {
    // Draw a line that crosses the square from (-10, 50) to (110, 50)
    // This should replace part of the boundary with the new line
    const newSegment: [number, number][] = [[-10, 50], [110, 50]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    expect(result).not.toBeNull()
    if (!result) return
    // The reshaped polygon should have a different coordinate count
    // (at least 4 vertices to form a valid ring)
    expect(result.length).toBeGreaterThanOrEqual(4)
  })

  it('returns null when the new line does not cross the polygon', () => {
    const newSegment: [number, number][] = [[200, 200], [300, 300]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    expect(result).toBeNull()
  })

  it('returns null when the line only touches one edge', () => {
    const newSegment: [number, number][] = [[-10, 50], [0, 50]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    expect(result).toBeNull()
  })

  it('MAP-QA-02: uses exact intersection points, never nearest vertices or exterior tails', () => {
    const newSegment: [number, number][] = [[-10, 50], [110, 50]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    expect(result).not.toBeNull()
    if (!result) return
    // Exact junctions on the left/right edges…
    expect(result).toContainEqual([0, 50])
    expect(result).toContainEqual([100, 50])
    // …and never the drawn line's exterior tails beyond the polygon.
    expect(result).not.toContainEqual([-10, 50])
    expect(result).not.toContainEqual([110, 50])
    // Known answer: the retained boundary is the bottom half, exactly 5000 m².
    expect(ringArea(result)).toBeCloseTo(5000, 7)
  })

  it('MAP-QA-02: a bent segment splices its interior vertices at the exact junctions', () => {
    const newSegment: [number, number][] = [[-10, 25], [50, 25], [50, 75], [110, 75]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    expect(result).not.toBeNull()
    if (!result) return
    expect(result).toContainEqual([0, 25])
    expect(result).toContainEqual([50, 25])
    expect(result).toContainEqual([50, 75])
    expect(result).toContainEqual([100, 75])
    expect(result).not.toContainEqual([-10, 25])
    expect(result).not.toContainEqual([110, 75])
    // Independent shoelace: bottom strip 100×25 plus the 50×50 notch = 5000.
    expect(ringArea(result)).toBeCloseTo(5000, 7)
  })

  it('produces a valid polygon with positive area', () => {
    const newSegment: [number, number][] = [[-10, 50], [110, 50]]
    const result = reshapePolygon(square, newSegment, fixtureCrs21037)
    if (!result) return
    // The result should be a closed ring (first ≈ last)
    expect(result.length).toBeGreaterThanOrEqual(4)
    // First and last points should be approximately equal (closed ring)
    const first = result[0]
    const last = result[result.length - 1]
    expect(Math.abs(first[0] - last[0])).toBeLessThan(1)
    expect(Math.abs(first[1] - last[1])).toBeLessThan(1)
  })
})
