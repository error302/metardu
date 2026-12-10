import { assertProjectedCrs, surveyArea, surveyPerimeter, type Position2D } from '@/lib/spatial/projectCrs'
import { isSimplePolygonRing, segmentsIntersect, strictPointInRing } from '@/lib/spatial/simplePolygon'

export interface ParcelSplit {
  polygon1: Position2D[]
  polygon2: Position2D[]
  area1: number
  area2: number
}

export type ParcelSplitErrorCode =
  | 'invalid-geometry'
  | 'non-simple-parent'
  | 'invalid-parent'
  | 'invalid-cut'
  | 'ill-conditioned-junction'
  | 'boundary-overlapping-cut'
  | 'multiple-junctions'
  | 'junction-count'
  | 'cut-outside-parent'
  | 'non-simple-result'
  | 'area-not-conserved'
  | 'hole-crosses-cut'

/**
 * Typed rejection for unsupported splits (MAP-02). Callers that historically
 * received `null` (splitPolygonWithLine) keep their contract; direct users
 * can distinguish "line does not cross" from "complex cut refused".
 */
export class ParcelSplitError extends Error {
  readonly code: ParcelSplitErrorCode
  constructor(code: ParcelSplitErrorCode, message: string) {
    super(`[${code}] ${message}`)
    this.name = 'ParcelSplitError'
    this.code = code
  }
}

function reject(code: ParcelSplitErrorCode, message: string): never {
  throw new ParcelSplitError(code, message)
}

const point = ([easting, northing]: Position2D) => ({ easting, northing })
const cross = (a: Position2D, b: Position2D) => a[0] * b[1] - a[1] * b[0]
const difference = (a: Position2D, b: Position2D): Position2D => [a[0] - b[0], a[1] - b[1]]
const distance = (a: Position2D, b: Position2D) => Math.hypot(a[0] - b[0], a[1] - b[1])

/**
 * Partition one simple, hole-free grid parcel by the actual drawn polyline.
 * Exactly two distinct boundary junctions and one interior cut path are required.
 * No cutter strip, endpoint extrapolation or coordinate rounding is introduced.
 * Unsupported geometry is rejected with a typed {@link ParcelSplitError};
 * this function never returns a partial or approximate split.
 */
export function splitSimpleParcel(parent: Position2D[], cut: Position2D[], crs: string): ParcelSplit {
  assertProjectedCrs(crs)
  if (parent.length < 3 || cut.length < 2 || [...parent, ...cut].some(p => p.length !== 2 || !p.every(Number.isFinite))) {
    return reject('invalid-geometry', 'Parent ring needs at least 3 finite vertices and the cut at least 2.')
  }
  const ring = parent.map(([x, y]): Position2D => [x, y])
  if (distance(ring[0], ring[ring.length - 1]) === 0) ring.pop()
  if (ring.length < 3) return reject('invalid-geometry', 'Parent ring collapses below 3 vertices after de-duplication.')
  if (!isSimplePolygonRing(ring.map(point))) return reject('non-simple-parent', 'Parent ring is not a simple polygon; holes and self-intersections are unsupported.')
  const parentArea = surveyArea(ring, crs)
  if (!(parentArea > 0) || !Number.isFinite(parentArea)) return reject('invalid-parent', 'Parent ring has no positive area in the declared CRS.')
  const magnitude = [...ring, ...cut].reduce((max, p) => Math.max(max, Math.abs(p[0]), Math.abs(p[1])), 1)
  const tolerance = Math.max(1e-9, Number.EPSILON * magnitude * 32)
  const cutPoints = cut.map(point)
  for (let i = 0; i < cut.length - 1; i++) {
    if (!(distance(cut[i], cut[i + 1]) > tolerance)) return reject('invalid-cut', 'Cut contains a zero-length leg.')
    for (let j = i + 1; j < cut.length - 1; j++) {
      if (j === i + 1) {
        const r = difference(cut[i + 1], cut[i]), s = difference(cut[j + 1], cut[j])
        if (Math.abs(cross(r, s)) <= tolerance * Math.hypot(...r) && r[0] * s[0] + r[1] * s[1] < 0) {
          return reject('invalid-cut', 'Cut doubles back on itself.')
        }
      } else if (segmentsIntersect(cutPoints[i], cutPoints[i + 1], cutPoints[j], cutPoints[j + 1])) {
        return reject('invalid-cut', 'Cut self-intersects.')
      }
    }
  }

  const junctions: Array<{ coordinate: Position2D; boundaryPosition: number; cutPosition: number }> = []
  for (let leg = 0; leg < cut.length - 1; leg++) {
    const a = cut[leg], r = difference(cut[leg + 1], a), rLength = Math.hypot(...r)
    for (let edge = 0; edge < ring.length; edge++) {
      const c = ring[edge], d = ring[(edge + 1) % ring.length], s = difference(d, c), sLength = Math.hypot(...s)
      const offset = difference(c, a), denominator = cross(r, s)
      const uncertainty = Number.EPSILON * 32 * (Math.abs(r[0] * s[1]) + Math.abs(r[1] * s[0]))
      if (Math.abs(denominator) <= uncertainty) {
        if (denominator !== 0) return reject('ill-conditioned-junction', 'Cut leg is near-parallel to a parent edge at their junction.')
        if (Math.abs(cross(offset, r)) / rLength <= tolerance) {
          const lengthSquared = rLength * rLength
          const t0 = (offset[0] * r[0] + offset[1] * r[1]) / lengthSquared
          const endOffset = difference(d, a)
          const t1 = (endOffset[0] * r[0] + endOffset[1] * r[1]) / lengthSquared
          if ((Math.min(1, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))) * rLength > tolerance) {
            return reject('boundary-overlapping-cut', 'Cut overlaps a parent edge instead of crossing it at a point.')
          }
        }
        continue
      }
      let t = cross(offset, s) / denominator
      let u = cross(offset, r) / denominator
      const tError = tolerance / rLength, uError = tolerance / sLength
      if (t < -tError || t > 1 + tError || u < -uError || u > 1 + uError) continue
      t = Math.abs(t) <= tError ? 0 : Math.abs(t - 1) <= tError ? 1 : t
      u = Math.abs(u) <= uError ? 0 : Math.abs(u - 1) <= uError ? 1 : u
      const coordinate: Position2D = u === 0 ? [...c] : u === 1 ? [...d] : [c[0] + u * s[0], c[1] + u * s[1]]
      if (!coordinate.every(Number.isFinite)) return reject('invalid-geometry', 'Junction coordinate is not finite.')
      const existing = junctions.find(junction => distance(junction.coordinate, coordinate) <= tolerance)
      if (!existing) junctions.push({ coordinate, boundaryPosition: (edge + u) % ring.length, cutPosition: leg + t })
      if (junctions.length > 2) return reject('multiple-junctions', 'Cut crosses the parent boundary more than twice; a two-parcel split cannot represent every resulting face.')
    }
  }
  if (junctions.length !== 2) return reject('junction-count', `Cut must cross the parent boundary at exactly two points; found ${junctions.length}.`)
  const [first, last] = junctions.sort((a, b) => a.cutPosition - b.cutPosition)
  const path: Position2D[] = [first.coordinate]
  for (let vertex = Math.floor(first.cutPosition) + 1; vertex < last.cutPosition; vertex++) path.push([...cut[vertex]])
  path.push(last.coordinate)
  const polygonPoints = ring.map(point)
  for (let i = 0; i < path.length - 1; i++) {
    const midpoint = { easting: (path[i][0] + path[i + 1][0]) / 2, northing: (path[i][1] + path[i + 1][1]) / 2 }
    if (!strictPointInRing(midpoint, polygonPoints)) return reject('cut-outside-parent', 'Interior cut path leaves the parent parcel.')
  }
  const boundaryArc = (start: typeof first, end: typeof first): Position2D[] => {
    const stop = end.boundaryPosition > start.boundaryPosition ? end.boundaryPosition : end.boundaryPosition + ring.length
    const arc: Position2D[] = [start.coordinate]
    for (let vertex = Math.floor(start.boundaryPosition) + 1; vertex < stop; vertex++) arc.push(ring[vertex % ring.length])
    arc.push(end.coordinate)
    return arc
  }
  const polygon1 = [...boundaryArc(first, last), ...path.slice(0, -1).reverse()]
  const polygon2 = [...boundaryArc(last, first), ...path.slice(1)]
  if (![polygon1, polygon2].every(polygon => isSimplePolygonRing(polygon.slice(0, -1).map(point)))) {
    return reject('non-simple-result', 'Split would produce a non-simple parcel.')
  }
  const area1 = surveyArea(polygon1, crs), area2 = surveyArea(polygon2, crs)
  const areaError = Math.max(parentArea * Number.EPSILON * 128, surveyPerimeter(ring, crs) * tolerance * 4)
  if (![area1, area2, areaError].every(Number.isFinite) || !(area1 > 0 && area2 > 0) || Math.abs(area1 + area2 - parentArea) > areaError) {
    return reject('area-not-conserved', 'Split areas do not sum to the parent area within tolerance.')
  }
  return { polygon1, polygon2, area1, area2 }
}

export interface ParcelSplitWithHoles {
  /** Child 1 rings: outer ring first, then its assigned interior rings. */
  rings1: Position2D[][]
  /** Child 2 rings: outer ring first, then its assigned interior rings. */
  rings2: Position2D[][]
  /** Net areas in grid square metres (outer minus assigned holes). */
  area1: number
  area2: number
}

const openRingOf = (ring: Position2D[]): Position2D[] => {
  const copy = ring.map(([x, y]): Position2D => [x, y])
  if (copy.length > 1 && distance(copy[0], copy[copy.length - 1]) === 0) copy.pop()
  return copy
}

const closedRingOf = (ring: Position2D[]): Position2D[] =>
  ring.length > 0 && distance(ring[0], ring[ring.length - 1]) === 0 ? ring : [...ring, [...ring[0]]]

/**
 * Split a parcel with interior rings (MAP-02 completion). The outer ring is
 * partitioned by the exact path logic of {@link splitSimpleParcel}; every
 * hole must lie strictly inside the outer ring, must not touch the outer
 * ring, another hole, or the cut, and is assigned to the child containing
 * it. A cut crossing a hole is refused with `hole-crosses-cut` — never a
 * partial or hole-dropping result.
 */
export function splitParcelWithHoles(parentRings: Position2D[][], cut: Position2D[], crs: string): ParcelSplitWithHoles {
  assertProjectedCrs(crs)
  if (!Array.isArray(parentRings) || parentRings.length === 0) {
    return reject('invalid-parent', 'Parent requires at least an outer ring.')
  }
  const rings = parentRings.map(openRingOf)
  for (const ring of rings) {
    if (ring.length < 3 || ring.some(p => p.length !== 2 || !p.every(Number.isFinite))) {
      return reject('invalid-parent', 'Every parent ring needs at least 3 finite vertices.')
    }
    if (!isSimplePolygonRing(ring.map(point))) {
      return reject('non-simple-parent', 'Parent outer ring or an interior ring is not simple.')
    }
  }
  const [outer, ...holes] = rings
  const outerPoints = outer.map(point)
  const cutPoints = cut.map(point)

  for (const hole of holes) {
    const holePoints = hole.map(point)
    for (const vertex of holePoints) {
      if (!strictPointInRing(vertex, outerPoints)) {
        return reject('invalid-parent', 'Interior ring vertex lies outside or on the outer ring.')
      }
    }
    for (let e = 0; e < hole.length; e++) {
      const a = holePoints[e]
      const b = holePoints[(e + 1) % hole.length]
      for (let o = 0; o < outer.length; o++) {
        if (segmentsIntersect(a, b, outerPoints[o], outerPoints[(o + 1) % outer.length])) {
          return reject('invalid-parent', 'Interior ring touches or crosses the outer ring.')
        }
      }
      for (let c = 0; c < cut.length - 1; c++) {
        if (segmentsIntersect(a, b, cutPoints[c], cutPoints[c + 1])) {
          return reject('hole-crosses-cut', 'Cut crosses an interior ring.')
        }
      }
    }
    for (const cutVertex of cutPoints) {
      if (strictPointInRing(cutVertex, holePoints)) {
        return reject('hole-crosses-cut', 'Cut passes through an interior ring.')
      }
    }
  }
  for (let h = 0; h < holes.length; h++) {
    for (let k = h + 1; k < holes.length; k++) {
      const aPoints = holes[h].map(point)
      const bPoints = holes[k].map(point)
      for (const vertex of aPoints) {
        if (strictPointInRing(vertex, bPoints)) return reject('invalid-parent', 'Interior rings overlap.')
      }
      for (let e = 0; e < aPoints.length; e++) {
        for (let f = 0; f < bPoints.length; f++) {
          if (segmentsIntersect(aPoints[e], aPoints[(e + 1) % aPoints.length], bPoints[f], bPoints[(f + 1) % bPoints.length])) {
            return reject('invalid-parent', 'Interior rings intersect.')
          }
        }
      }
    }
  }

  const outerClosed = closedRingOf(outer)
  const split = splitSimpleParcel(outerClosed, cut, crs)
  const child1Points = split.polygon1.slice(0, -1).map(point)
  const child2Points = split.polygon2.slice(0, -1).map(point)

  const assigned: Position2D[][][] = [[], []]
  for (const hole of holes) {
    const probe = point(hole[0])
    const inFirst = strictPointInRing(probe, child1Points)
    const inSecond = strictPointInRing(probe, child2Points)
    if (inFirst === inSecond) {
      return reject('hole-crosses-cut', 'Interior ring straddles the cut or lies on it.')
    }
    assigned[inFirst ? 0 : 1].push(closedRingOf(hole))
  }

  const holeArea = (holeRings: Position2D[][]) => holeRings.reduce((sum, ring) => sum + surveyArea(ring, crs), 0)
  const area1 = split.area1 - holeArea(assigned[0])
  const area2 = split.area2 - holeArea(assigned[1])
  const parentNetArea = surveyArea(outerClosed, crs) - holes.reduce((sum, hole) => sum + surveyArea(closedRingOf(hole), crs), 0)
  const areaTolerance = Math.max(parentNetArea * Number.EPSILON * 128, 1e-6)
  if (!(area1 > 0 && area2 > 0) || Math.abs(area1 + area2 - parentNetArea) > areaTolerance) {
    return reject('area-not-conserved', 'Holed split areas do not sum to the net parent area within tolerance.')
  }

  return {
    rings1: [split.polygon1, ...assigned[0]],
    rings2: [split.polygon2, ...assigned[1]],
    area1,
    area2,
  }
}
