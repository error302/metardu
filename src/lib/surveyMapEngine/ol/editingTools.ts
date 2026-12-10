/**
 * Editing Tools — real geometry operations for Split, Merge, Reshape, Rotate, Offset
 *
 * Splitting retains the actual cut path through the shared planar partitioner;
 * merge and validity operations use Turf on declared project-grid coordinates.
 * Grid areas use the shared project-CRS authority, and offsets use projected
 * metres. The useDigitizingTools hook calls these from OL drawend and Apply.
 *
 * T0.6 FIX (2026-07-09): The floating DigitizingToolbar.tsx that previously
 * called these has been deleted (it was dead code — zero importers). The
 * live UI is now MapToolDock.tsx's "Advanced" section, which routes through
 * MapClient's useDigitizingTools hook.
 */

import { logger } from '@/lib/logger'
import * as turf from '@turf/turf'
import type { Feature, Polygon as GeoPolygon } from 'geojson'
import { assertProjectedCrs, surveyArea } from '@/lib/spatial/projectCrs'
import { segmentsIntersect, strictPointInRing } from '@/lib/spatial/simplePolygon'
import { splitSimpleParcel, splitParcelWithHoles, ParcelSplitError, type ParcelSplitWithHoles } from '../core/parcelSplit'

export interface SplitResult {
  polygon1: [number, number][]
  polygon2: [number, number][]
  area1: number
  area2: number
}

export interface HoledSplitResult {
  /** Child 1 rings (outer first, then assigned interior rings). */
  rings1: [number, number][][]
  /** Child 2 rings (outer first, then assigned interior rings). */
  rings2: [number, number][][]
  area1: number
  area2: number
}

/**
 * Split a polygon with a line in a declared projected project grid.
 * Returns the two resulting polygons and their grid areas in square metres.
 */
export function splitPolygonWithLine(
  polygonCoords: [number, number][],
  lineCoords: [number, number][],
  projectCrs: string,
): SplitResult | null {
  try {
    return splitSimpleParcel(polygonCoords, lineCoords, projectCrs)
  } catch (err) {
    // Typed rejections (MAP-02) are logged with their code so the refusal
    // reason is distinguishable from an unexpected failure; the UI contract
    // (null = no split) is unchanged.
    if (err instanceof ParcelSplitError) {
      logger.error('[editingTools] splitPolygonWithLine refused:', { code: err.code, error: err.message })
    } else {
      logger.error('[editingTools] splitPolygonWithLine failed:', { error: err })
    }
    return null
  }
}

/**
 * Split a polygon with interior rings by a line in a declared projected
 * project grid (MAP-02 completion). Holes are assigned to the child that
 * contains them; a cut crossing a hole refuses (null, logged code) instead
 * of producing partial geometry.
 */
export function splitHoledPolygonWithLine(
  polygonRings: [number, number][][],
  lineCoords: [number, number][],
  projectCrs: string,
): HoledSplitResult | null {
  try {
    const result: ParcelSplitWithHoles = splitParcelWithHoles(polygonRings, lineCoords, projectCrs)
    return result
  } catch (err) {
    if (err instanceof ParcelSplitError) {
      logger.error('[editingTools] splitHoledPolygonWithLine refused:', { code: err.code, error: err.message })
    } else {
      logger.error('[editingTools] splitHoledPolygonWithLine failed:', { error: err })
    }
    return null
  }
}

/**
 * Merge two or more polygons (each given as rings: outer first, then any
 * interior rings) into one, preserving holes (MAP-03). Returns all rings
 * of the unioned polygon (outer first), or null when the union is disjoint
 * (MultiPolygon) or invalid — multipart results are rejected explicitly,
 * never silently truncated to the first part.
 */
export function mergePolygonRings(
  polygons: Array<Array<[number, number][]>>,
): [number, number][][] | null {
  if (polygons.length < 2) return null

  try {
    const toFeature = (rings: Array<[number, number][]>) =>
      turf.polygon(rings.map(ring => ensureClosed(ring))) as Feature<GeoPolygon>

    let result = toFeature(polygons[0])

    for (let i = 1; i < polygons.length; i++) {
      const next = toFeature(polygons[i])
      const union = turf.union(turf.featureCollection([result, next]))
      if (union && union.geometry?.type === 'Polygon') {
        result = turf.polygon((union.geometry as GeoPolygon).coordinates) as Feature<GeoPolygon>
      } else if (union && union.geometry?.type === 'MultiPolygon') {
        logger.error('[editingTools] mergePolygonRings refused: disjoint polygons would form a MultiPolygon')
        return null
      } else {
        return null
      }
    }

    return (result.geometry as GeoPolygon).coordinates as [number, number][][]
  } catch (err) {
    logger.error('[editingTools] mergePolygonRings failed:', { error: err })
    return null
  }
}

/**
 * Merge two or more single-ring polygons into one ring using turf.union.
 * Single-ring contract: a union enclosing a hole is refused (null) rather
 * than silently filled — use mergePolygonRings when holes must survive.
 */
export function mergePolygons(
  polygons: [number, number][][],
): [number, number][] | null {
  const rings = mergePolygonRings(polygons.map(ring => [ring]))
  if (!rings) return null
  if (rings.length > 1) {
    logger.error('[editingTools] mergePolygons refused: union encloses an interior ring that a single-ring result cannot preserve')
    return null
  }
  return rings[0]
}

/**
 * Rotate a polygon around its centroid by a given angle (degrees).
 *
 * T0.2 FIX (2026-07-09): Previously delegated to turf.transformRotate, which
 * throws "coordinates must contain numbers" on certain polygon shapes (e.g.
 * L-shapes, concave rings) — the silent catch returned the input unchanged,
 * meaning rotation quietly no-op'd for anything but simple squares. The
 * hardcoded `15` in the old MapClient handler hid this bug for months.
 *
 * Now we do the 2D rotation manually: compute the centroid, then apply the
 * standard rotation matrix to each vertex. This is O(n), CRS-agnostic, and
 * has no turf dependency.
 */
export function rotatePolygon(
  coords: [number, number][],
  angleDeg: number,
  origin?: [number, number],
): [number, number][] | null {
  // Fail loud (MAP-03): invalid geometry/angle returns null — never the
  // input silently returned as if a rotation had happened. Callers must
  // handle null. Centroid rotation is used only when no explicit origin
  // is supplied; digitizing caller always passes its computed origin.
  if (
    coords.length === 0
    || !Number.isFinite(angleDeg)
    || coords.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))
    || (origin !== undefined && (!Number.isFinite(origin[0]) || !Number.isFinite(origin[1])))
  ) {
    logger.error('[editingTools] rotatePolygon refused invalid input')
    return null
  }
  try {
    const closed = ensureClosed(coords)
    let cx = origin?.[0] ?? 0
    let cy = origin?.[1] ?? 0
    if (!origin) {
      const n = closed.length - 1
      for (let i = 0; i < n; i++) {
        cx += closed[i][0]
        cy += closed[i][1]
      }
      cx /= n
      cy /= n
    }

    const rad = (angleDeg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)

    const rotated: [number, number][] = closed.map(([x, y]) => [
      cx + (x - cx) * cos - (y - cy) * sin,
      cy + (x - cx) * sin + (y - cy) * cos,
    ])
    return rotated
  } catch (err) {
    logger.error('[editingTools] rotatePolygon failed:', { error: err })
    return null
  }
}

/**
 * Create a parallel offset of a line or polygon boundary.
 * Uses planar grid coordinates in a declared projected CRS whose linear unit
 * is metres. Positive line offsets are left of the digitised direction;
 * positive polygon offsets expand outwards.
 */
export function createOffset(
  coords: [number, number][],
  distance: number,
  isPolygon: boolean,
  projectCrs: string,
): [number, number][] | null {
  try {
    assertProjectedCrs(projectCrs)
    if (!Number.isFinite(distance) || distance === 0) return null
    if (coords.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return null

    if (!isPolygon) return offsetOpenLine(coords, distance)

    return offsetSinglePolygonRing(coords, distance, projectCrs)
  } catch (err) {
    logger.error('[editingTools] createOffset failed:', { error: err })
  }
  return null
}

/**
 * Offset one closed polygon ring: positive distances expand the ring's own
 * interior, negative shrink it. Planar metric work in the declared grid.
 */
function offsetSinglePolygonRing(
  coords: [number, number][],
  distance: number,
  projectCrs: string,
): [number, number][] | null {
  const closed = ensureClosed(coords)
  const openRing = stripClosingCoordinate(closed)
  if (openRing.length < 3) return null
  const orientation = Math.sign(signedRingArea(openRing))
  if (orientation === 0) return null

  const signedDistance = distance * -orientation
  const shifted = offsetClosedRing(openRing, signedDistance)
  if (!shifted || shifted.length < 4) return null
  const originalArea = surveyArea(closed, projectCrs)
  const shiftedArea = surveyArea(shifted, projectCrs)
  const areaTolerance = Math.max(1e-8, originalArea * 1e-12)
  if (distance > 0 ? shiftedArea <= originalArea + areaTolerance : shiftedArea >= originalArea - areaTolerance) return null

  const shiftedPolygon = turf.polygon([shifted])
  if (!turf.booleanValid(shiftedPolygon)) return null
  if (Math.sign(signedRingArea(shifted)) !== orientation) return null
  return shifted
}

/**
 * Offset a polygon with interior rings (MAP-03 completion). The outer ring
 * expands/shrinks with `distance`; each hole moves the opposite way (the
 * void shrinks as material expands). Every shifted hole must remain
 * strictly inside the shifted outer ring and clear of the other holes, or
 * the whole offset refuses (null) — never a self-intersecting result.
 */
export function createOffsetRings(
  rings: Array<[number, number][]>,
  distance: number,
  projectCrs: string,
): [number, number][][] | null {
  try {
    assertProjectedCrs(projectCrs)
    if (rings.length === 0 || !Number.isFinite(distance) || distance === 0) return null
    if (rings.some(ring => ring.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y)))) return null

    const shiftedOuter = offsetSinglePolygonRing(rings[0], distance, projectCrs)
    if (!shiftedOuter) return null
    const outerOpenPoints = stripClosingCoordinate(shiftedOuter).map(([x, y]) => ({ easting: x, northing: y }))

    const shiftedHoles: [number, number][][] = []
    for (const hole of rings.slice(1)) {
      const shiftedHole = offsetSinglePolygonRing(hole, -distance, projectCrs)
      if (!shiftedHole) return null
      const holeOpen = stripClosingCoordinate(shiftedHole)
      for (const [x, y] of holeOpen) {
        if (!strictPointInRing({ easting: x, northing: y }, outerOpenPoints)) return null
      }
      for (let e = 0; e < holeOpen.length; e++) {
        const a = { easting: holeOpen[e][0], northing: holeOpen[e][1] }
        const b = { easting: holeOpen[(e + 1) % holeOpen.length][0], northing: holeOpen[(e + 1) % holeOpen.length][1] }
        for (let o = 0; o < outerOpenPoints.length; o++) {
          if (segmentsIntersect(a, b, outerOpenPoints[o], outerOpenPoints[(o + 1) % outerOpenPoints.length])) return null
        }
        for (const other of shiftedHoles) {
          const otherOpen = stripClosingCoordinate(other)
          for (let q = 0; q < otherOpen.length; q++) {
            const c = { easting: otherOpen[q][0], northing: otherOpen[q][1] }
            const d = { easting: otherOpen[(q + 1) % otherOpen.length][0], northing: otherOpen[(q + 1) % otherOpen.length][1] }
            if (segmentsIntersect(a, b, c, d)) return null
          }
        }
      }
      shiftedHoles.push(shiftedHole)
    }

    return [ensureClosed(shiftedOuter), ...shiftedHoles.map(hole => ensureClosed(hole))]
  } catch (err) {
    logger.error('[editingTools] createOffsetRings failed:', { error: err })
  }
  return null
}

/**
 * Reshape: replace part of a polygon boundary with a new line segment.
 */
export function reshapePolygon(
  polygonCoords: [number, number][],
  newSegmentCoords: [number, number][],
  projectCrs: string,
): [number, number][] | null {
  try {
    assertProjectedCrs(projectCrs)
    const closed = ensureClosed(polygonCoords)
    const newLine = turf.lineString(newSegmentCoords)
    const polyBoundary = turf.lineString(closed)
    const ixns = turf.lineIntersect(newLine, polyBoundary)

    if (ixns.features.length < 2) {
      const splitResult = splitPolygonWithLine(closed, newSegmentCoords, projectCrs)
      if (!splitResult) return null
      const area0 = surveyArea(splitResult.polygon1, projectCrs)
      const area1 = surveyArea(splitResult.polygon2, projectCrs)
      return area0 > area1 ? splitResult.polygon1 : splitResult.polygon2
    }

    // Exact-intersection splice (MAP-03): junctions are the true crossing
    // points located on their ring edges and new-line legs — never snapped
    // to the nearest original vertex, and the new line's exterior tails
    // beyond the junctions are not inserted into the ring.
    const ringOpen = stripClosingCoordinate(closed)
    const ringLength = ringOpen.length
    if (ringLength < 3) return null

    const locateOnPolyline = (point: [number, number], polyline: [number, number][]): number | null => {
      let bestPosition: number | null = null
      let bestDistance = Infinity
      for (let i = 0; i < polyline.length - 1; i++) {
        const [ax, ay] = polyline[i]
        const [bx, by] = polyline[i + 1]
        const dx = bx - ax
        const dy = by - ay
        const lengthSq = dx * dx + dy * dy
        if (lengthSq === 0) continue
        const t = Math.min(1, Math.max(0, ((point[0] - ax) * dx + (point[1] - ay) * dy) / lengthSq))
        const px = ax + t * dx
        const py = ay + t * dy
        const distSq = (point[0] - px) ** 2 + (point[1] - py) ** 2
        if (distSq < bestDistance) {
          bestDistance = distSq
          bestPosition = i + t
        }
      }
      return bestPosition
    }

    interface Junction { coordinate: [number, number]; boundaryPosition: number; linePosition: number }
    const junctions: Junction[] = []
    for (const feature of ixns.features) {
      const coordinate = feature.geometry.coordinates as [number, number]
      if (junctions.some(j => Math.hypot(j.coordinate[0] - coordinate[0], j.coordinate[1] - coordinate[1]) <= 1e-7)) continue
      const boundaryPosition = locateOnPolyline(coordinate, [...ringOpen, ringOpen[0]])
      const linePosition = locateOnPolyline(coordinate, newSegmentCoords)
      if (boundaryPosition === null || linePosition === null) return null
      junctions.push({ coordinate: [...coordinate], boundaryPosition, linePosition })
    }
    if (junctions.length < 2) return null

    const byBoundary = [...junctions].sort((a, b) => a.boundaryPosition - b.boundaryPosition)
    const first = byBoundary[0]
    const second = byBoundary[byBoundary.length - 1]
    if (first.boundaryPosition === second.boundaryPosition) return null

    // Interior new-line vertices between the junctions, oriented first→second.
    const lineLo = Math.min(first.linePosition, second.linePosition)
    const lineHi = Math.max(first.linePosition, second.linePosition)
    const lineInterior: [number, number][] = []
    for (let v = Math.floor(lineLo) + 1; v < lineHi; v++) lineInterior.push([...newSegmentCoords[v]])
    if (first.linePosition > second.linePosition) lineInterior.reverse()

    // Kept boundary arc: second → first going forward (wrapping).
    const keptInterior: [number, number][] = []
    const startVertex = Math.floor(second.boundaryPosition) + 1
    const endVertex = Math.floor(first.boundaryPosition) + ringLength
    for (let v = startVertex; v <= endVertex; v++) {
      keptInterior.push([...ringOpen[v % ringLength]])
    }

    const reshaped = ensureClosed([first.coordinate, ...lineInterior, second.coordinate, ...keptInterior])
    if (reshaped.length < 4 || !turf.booleanValid(turf.polygon([reshaped]))) return null
    if (surveyArea(reshaped, projectCrs) <= 0) return null
    return reshaped
  } catch {
    return null
  }
}

/**
 * Reshape a polygon with interior rings (MAP-03 completion). The outer ring
 * is reshaped by the exact-junction splice; every hole must survive wholly
 * inside the reshaped outer ring without touching the new segment, or the
 * reshape refuses (null) — holes are never silently dropped or moved.
 */
export function reshapeHoledPolygon(
  rings: Array<[number, number][]>,
  newSegmentCoords: [number, number][],
  projectCrs: string,
): [number, number][][] | null {
  try {
    assertProjectedCrs(projectCrs)
    if (rings.length === 0) return null
    const newOuter = reshapePolygon(rings[0], newSegmentCoords, projectCrs)
    if (!newOuter) return null

    const outerOpenPoints = stripClosingCoordinate(newOuter).map(([x, y]) => ({ easting: x, northing: y }))
    const segmentPoints = newSegmentCoords.map(([x, y]) => ({ easting: x, northing: y }))
    const preservedHoles: [number, number][][] = []

    for (const hole of rings.slice(1)) {
      const holeOpen = stripClosingCoordinate(ensureClosed(hole))
      const holePoints = holeOpen.map(([x, y]) => ({ easting: x, northing: y }))
      for (const vertex of holePoints) {
        if (!strictPointInRing(vertex, outerOpenPoints)) return null
      }
      for (let e = 0; e < holeOpen.length; e++) {
        const a = holePoints[e]
        const b = holePoints[(e + 1) % holeOpen.length]
        for (let s = 0; s < segmentPoints.length - 1; s++) {
          if (segmentsIntersect(a, b, segmentPoints[s], segmentPoints[s + 1])) return null
        }
        for (let o = 0; o < outerOpenPoints.length; o++) {
          if (segmentsIntersect(a, b, outerOpenPoints[o], outerOpenPoints[(o + 1) % outerOpenPoints.length])) return null
        }
      }
      preservedHoles.push(ensureClosed(holeOpen))
    }

    return [ensureClosed(newOuter), ...preservedHoles]
  } catch (err) {
    logger.error('[editingTools] reshapeHoledPolygon failed:', { error: err })
  }
  return null
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function stripClosingCoordinate(coords: [number, number][]): [number, number][] {
  return isClosed(coords) ? coords.slice(0, -1) : coords.slice()
}

function signedRingArea(coords: [number, number][]): number {
  let sum = 0
  for (let i = 0; i < coords.length; i++) {
    const next = coords[(i + 1) % coords.length]
    sum += coords[i][0] * next[1] - next[0] * coords[i][1]
  }
  return sum / 2
}

function leftNormal(a: [number, number], b: [number, number]): [number, number] | null {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = Math.hypot(dx, dy)
  return length === 0 ? null : [-dy / length, dx / length]
}

function offsetSegment(
  a: [number, number],
  b: [number, number],
  distance: number,
): [[number, number], [number, number]] | null {
  const normal = leftNormal(a, b)
  if (!normal) return null
  const dx = normal[0] * distance
  const dy = normal[1] * distance
  return [[a[0] + dx, a[1] + dy], [b[0] + dx, b[1] + dy]]
}

function intersectOffsetSegments(
  previous: [[number, number], [number, number]],
  next: [[number, number], [number, number]],
  originalVertex: [number, number],
  distance: number,
): [number, number] | null {
  const [p, pEnd] = previous
  const [q, qEnd] = next
  const rx = pEnd[0] - p[0]
  const ry = pEnd[1] - p[1]
  const sx = qEnd[0] - q[0]
  const sy = qEnd[1] - q[1]
  const denominator = rx * sy - ry * sx
  const rLength = Math.hypot(rx, ry)
  const sLength = Math.hypot(sx, sy)

  if (Math.abs(denominator) <= Math.max(1e-12, rLength * sLength * 1e-12)) {
    // Parallel segments share an offset line unless they reverse direction.
    if (rx * sx + ry * sy <= 0) return null
    return [(pEnd[0] + q[0]) / 2, (pEnd[1] + q[1]) / 2]
  }

  const qpx = q[0] - p[0]
  const qpy = q[1] - p[1]
  const t = (qpx * sy - qpy * sx) / denominator
  const intersection: [number, number] = [p[0] + t * rx, p[1] + t * ry]
  const miterLength = Math.hypot(intersection[0] - originalVertex[0], intersection[1] - originalVertex[1])
  if (!Number.isFinite(miterLength) || miterLength > Math.max(Math.abs(distance) * 20, 1e-6)) return null
  return intersection
}

function offsetOpenLine(coords: [number, number][], distance: number): [number, number][] | null {
  const points = coords.filter((point, index) => index === 0 || point[0] !== coords[index - 1][0] || point[1] !== coords[index - 1][1])
  if (points.length < 2) return null
  const segments: Array<[[number, number], [number, number]]> = []
  for (let i = 0; i < points.length - 1; i++) {
    const segment = offsetSegment(points[i], points[i + 1], distance)
    if (!segment) return null
    segments.push(segment)
  }

  const result: [number, number][] = [segments[0][0]]
  for (let i = 1; i < points.length - 1; i++) {
    const corner = intersectOffsetSegments(segments[i - 1], segments[i], points[i], distance)
    if (!corner) return null
    result.push(corner)
  }
  result.push(segments[segments.length - 1][1])
  return result.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? result : null
}

function offsetClosedRing(points: [number, number][], distance: number): [number, number][] | null {
  if (points.length < 3) return null
  const segments: Array<[[number, number], [number, number]]> = []
  for (let i = 0; i < points.length; i++) {
    const segment = offsetSegment(points[i], points[(i + 1) % points.length], distance)
    if (!segment) return null
    segments.push(segment)
  }

  const result: [number, number][] = []
  for (let i = 0; i < points.length; i++) {
    const previous = segments[(i + points.length - 1) % points.length]
    const next = segments[i]
    const corner = intersectOffsetSegments(previous, next, points[i], distance)
    if (!corner) return null
    result.push(corner)
  }
  if (!result.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return null
  result.push([...result[0]])
  return result
}

function isClosed(coords: [number, number][]): boolean {
  if (coords.length < 2) return false
  const first = coords[0]
  const last = coords[coords.length - 1]
  return first[0] === last[0] && first[1] === last[1]
}

function ensureClosed(coords: [number, number][]): [number, number][] {
  if (isClosed(coords)) return coords
  return [...coords, coords[0]]
}

