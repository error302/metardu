/**
 * Planar boundary distance helpers for cadastral topology checks.
 *
 * Coordinates are working-CRS metres; every distance here is planar metres,
 * never a geodesic distance on the ellipsoid. Callers must validate rings
 * first (see `validateRecord` in geometryDuplicates).
 */

import {
  pointToSegmentDistance,
  ringSegments,
  type Segment,
  type Vertex,
} from './geometryDuplicates'
import type { Ring } from './types'

function orientation(a: Vertex, b: Vertex, c: Vertex): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function onSegment(a: Vertex, b: Vertex, point: Vertex): boolean {
  const epsilon = 1e-9
  return (
    point[0] >= Math.min(a[0], b[0]) - epsilon &&
    point[0] <= Math.max(a[0], b[0]) + epsilon &&
    point[1] >= Math.min(a[1], b[1]) - epsilon &&
    point[1] <= Math.max(a[1], b[1]) + epsilon
  )
}

/** Inclusive segment intersection: touching endpoints count as intersecting. */
export function segmentsIntersect(a: Vertex, b: Vertex, c: Vertex, d: Vertex): boolean {
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)
  if (
    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
  ) {
    return true
  }
  return (
    (Math.abs(o1) <= 1e-9 && onSegment(a, b, c)) ||
    (Math.abs(o2) <= 1e-9 && onSegment(a, b, d)) ||
    (Math.abs(o3) <= 1e-9 && onSegment(c, d, a)) ||
    (Math.abs(o4) <= 1e-9 && onSegment(c, d, b))
  )
}

/** Minimum planar distance (metres) between two closed segments. */
export function segmentDistance(a: Vertex, b: Vertex, c: Vertex, d: Vertex): number {
  if (segmentsIntersect(a, b, c, d)) return 0
  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b),
  )
}

/**
 * Minimum planar distance (metres) between any two boundary segments of the
 * supplied rings (exterior and holes). Returns 0 when the boundaries touch or
 * cross. Returns `Infinity` if either side has no segments.
 */
export function ringsBoundaryDistance(ringsA: Ring[], ringsB: Ring[]): number {
  const segmentsA: Segment[] = ringsA.flatMap(ringSegments)
  const segmentsB: Segment[] = ringsB.flatMap(ringSegments)
  let minimum = Infinity
  for (const [a, b] of segmentsA) {
    for (const [c, d] of segmentsB) {
      const distance = segmentDistance(a, b, c, d)
      if (distance < minimum) minimum = distance
      if (minimum === 0) return 0
    }
  }
  return minimum
}

/**
 * Early-exit variant: true when any boundary segment pair is within
 * `maxDistance` metres (inclusive). Avoids measuring every pair once a
 * qualifying contact is found.
 */
export function ringsWithinDistance(
  ringsA: Ring[],
  ringsB: Ring[],
  maxDistance: number,
): boolean {
  const segmentsA: Segment[] = ringsA.flatMap(ringSegments)
  const segmentsB: Segment[] = ringsB.flatMap(ringSegments)
  for (const [a, b] of segmentsA) {
    for (const [c, d] of segmentsB) {
      if (segmentDistance(a, b, c, d) <= maxDistance) return true
    }
  }
  return false
}
