/**
 * METARDU CAD Geometry Editing
 *
 * Pure, immutable geometry editing operations for the professional CAD
 * workspace. Every function takes a CADDocument (or geometry primitives)
 * and returns a new document / value — never mutating in place — so edits
 * are undo/redo friendly and transactional.
 *
 * Operations:
 *  - Move, rotate, mirror, scale (transforms about a point / axis)
 *  - Trim, extend, split, join, fillet (boundary topology)
 *  - Vertex / beacon editing
 *
 * Coordinates are canvas SVG coordinates. When a drawing is calibrated
 * (metersPerPixel known), transforms preserve real-world metric
 * relationships — screen pixels are never treated as survey units.
 */

import type {
  CADBeacon,
  CADBoundary,
  CADAnnotation,
  CADDocument,
} from '@/components/cad-editor/CADEditor'
import { measureCadCanvasSegment } from '../cadGeometry'

/** A point in canvas space. */
export interface CadPoint { x: number; y: number }

/** Selection of geometry to edit. Identifies which beacons/boundaries are
 * part of the current edit operation. */
export interface CadEditSelection {
  beaconIds: ReadonlySet<string>
  boundaryIds: ReadonlySet<string>
  annotationIds: ReadonlySet<string>
}

export const EMPTY_SELECTION: CadEditSelection = {
  beaconIds: new Set(),
  boundaryIds: new Set(),
  annotationIds: new Set(),
}

/** Result of an editing operation. */
export interface CadEditResult {
  doc: CADDocument
  message: string
}

/** Rotate a point (px,py) about centre (cx,cy) by angleDeg. */
export function rotatePoint(px: number, py: number, cx: number, cy: number, angleDeg: number): CadPoint {
  const rad = (angleDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const dx = px - cx
  const dy = py - cy
  return {
    x: cx + dx * c - dy * s,
    y: cy + dx * s + dy * c,
  }
}

/** Mirror (reflect) a point across the infinite line through (ax,ay)-(bx,by). */
export function mirrorPoint(px: number, py: number, ax: number, ay: number, bx: number, by: number): CadPoint {
  const abx = bx - ax
  const aby = by - ay
  const len2 = abx * abx + aby * aby
  if (len2 === 0) return { x: px, y: py } // degenerate axis: no change
  const ux = abx / Math.sqrt(len2)
  const uy = aby / Math.sqrt(len2)
  const apx = px - ax
  const apy = py - ay
  const proj = apx * ux + apy * uy // dot((p-a), u)
  // Reflection: p' = a + 2*proj*u - (p-a)
  const fx = ax + 2 * proj * ux - apx
  const fy = ay + 2 * proj * uy - apy
  return { x: fx, y: fy }
}

/** Scale a point about centre (cx,cy) by factors sx, sy. */
export function scalePoint(px: number, py: number, cx: number, cy: number, sx: number, sy: number): CadPoint {
  return {
    x: cx + (px - cx) * sx,
    y: cy + (py - cy) * sy,
  }
}

/** Recompute bearing/distance measurements for all boundaries attached to
 * moved beacons, using the document scale when available. */
function recalcAttachedBoundaries(doc: CADDocument, beaconIds: ReadonlySet<string>): CADBoundary[] {
  const affected = new Set<string>()
  for (const b of doc.boundaries) {
    if (beaconIds.has(b.fromId) || beaconIds.has(b.toId)) affected.add(b.id)
  }
  const metersPerPx = doc.metersPerPixel ?? undefined
  return doc.boundaries.map(b => {
    if (!affected.has(b.id)) return b
    const from = doc.beacons.find(be => be.id === b.fromId)
    const to = doc.beacons.find(be => be.id === b.toId)
    if (!from || !to) return b
    const m = measureCadCanvasSegment(from, to, metersPerPx)
    return { ...b, bearing: m.bearing, bearingDeg: m.bearingDeg, distance: m.distance, distanceM: m.distanceM }
  })
}

/** Apply a transform function to selected beacons and return a new doc with
 * boundaries recalculated. */
function transformBeacons(
  doc: CADDocument,
  selection: CadEditSelection,
  fn: (px: number, py: number) => CadPoint,
): CADDocument {
  const nextBeacons = doc.beacons.map(b => {
    if (!selection.beaconIds.has(b.id)) return b
    const moved = fn(b.x, b.y)
    return { ...b, x: moved.x, y: moved.y }
  })
  const affected = new Set(selection.beaconIds)
  const nextBoundaries = recalcAttachedBoundaries({ ...doc, beacons: nextBeacons }, affected)
  return { ...doc, beacons: nextBeacons, boundaries: nextBoundaries }
}

/** Move selected beacons by delta (dx, dy). Returns new doc + message. */
export function moveSelection(doc: CADDocument, selection: CadEditSelection, dx: number, dy: number): CadEditResult {
  if (selection.beaconIds.size === 0 && selection.annotationIds.size === 0 && selection.boundaryIds.size === 0) {
    return { doc, message: 'Nothing selected to move.' }
  }
  let next = doc
  if (selection.beaconIds.size > 0) {
    next = transformBeacons(next, selection, (px, py) => ({ x: px + dx, y: py + dy }))
  }
  // Move annotations (draft shapes / text) by delta
  if (selection.annotationIds.size > 0) {
    next = {
      ...next,
      annotations: next.annotations.map(a => {
        if (!selection.annotationIds.has(a.id)) return a
        const moved = { x: a.x + dx, y: a.y + dy }
        if (a.x2 !== undefined && a.y2 !== undefined) {
          return { ...a, ...moved, x2: a.x2 + dx, y2: a.y2 + dy }
        }
        return { ...a, ...moved }
      }),
    }
  }
  return {
    doc: next,
    message: `Moved ${selection.beaconIds.size} beacon(s), ${selection.annotationIds.size} annotation(s).`,
  }
}

/** Rotate selected beacons about centre (cx, cy) by angleDeg. */
export function rotateSelection(doc: CADDocument, selection: CadEditSelection, cx: number, cy: number, angleDeg: number): CadEditResult {
  if (selection.beaconIds.size === 0) {
    return { doc, message: 'No beacons selected to rotate.' }
  }
  const next = transformBeacons(doc, selection, (px, py) => rotatePoint(px, py, cx, cy, angleDeg))
  return {
    doc: next,
    message: `Rotated ${selection.beaconIds.size} beacon(s) ${angleDeg.toFixed(1)}° about centre.`,
  }
}

/** Mirror selected beacons across the line through (ax, ay)-(bx, by). */
export function mirrorSelection(doc: CADDocument, selection: CadEditSelection, ax: number, ay: number, bx: number, by: number): CadEditResult {
  if (selection.beaconIds.size === 0) {
    return { doc, message: 'No beacons selected to mirror.' }
  }
  const next = transformBeacons(doc, selection, (px, py) => mirrorPoint(px, py, ax, ay, bx, by))
  return {
    doc: next,
    message: `Mirrored ${selection.beaconIds.size} beacon(s) across axis.`,
  }
}

/** Scale selected beacons about centre (cx, cy) by factors sx, sy. */
export function scaleSelection(doc: CADDocument, selection: CadEditSelection, cx: number, cy: number, sx: number, sy: number): CadEditResult {
  if (selection.beaconIds.size === 0) {
    return { doc, message: 'No beacons selected to scale.' }
  }
  const next = transformBeacons(doc, selection, (px, py) => scalePoint(px, py, cx, cy, sx, sy))
  return {
    doc: next,
    message: `Scaled ${selection.beaconIds.size} beacon(s) about centre.`,
  }
}

/** Split a boundary at canvas point (px, py). Inserts a new beacon at the
 * point and replaces the boundary with two boundaries (from->new, new->to).
 * Returns null if the point is not on the boundary segment. */
export function splitBoundary(doc: CADDocument, boundaryId: string, px: number, py: number): CadEditResult | null {
  const boundary = doc.boundaries.find(b => b.id === boundaryId)
  if (!boundary) return null
  const from = doc.beacons.find(b => b.id === boundary.fromId)
  const to = doc.beacons.find(b => b.id === boundary.toId)
  if (!from || !to) return null

  const proj = pointToSegment(px, py, from.x, from.y, to.x, to.y)
  // Only split if the click is reasonably close to the segment
  if (proj.dist > 6) return null

  const newBeacon: CADBeacon = {
    id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `B${doc.beacons.length + 1}`,
    x: proj.tx,
    y: proj.ty,
    easting: from.easting,
    northing: from.northing,
    symbol: from.symbol,
    locked: from.locked,
    layerId: from.layerId,
  }

  const metersPerPx = doc.metersPerPixel ?? undefined
  const m1 = measureCadCanvasSegment(from, newBeacon, metersPerPx)
  const m2 = measureCadCanvasSegment(newBeacon, to, metersPerPx)

  const b1: CADBoundary = {
    id: `bdy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId: from.id,
    toId: newBeacon.id,
    ...m1,
    type: boundary.type,
    roadLabel: boundary.roadLabel,
    layerId: boundary.layerId,
  }
  const b2: CADBoundary = {
    id: `bdy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId: newBeacon.id,
    toId: to.id,
    ...m2,
    type: boundary.type,
    roadLabel: boundary.roadLabel,
    layerId: boundary.layerId,
  }

  const nextDoc: CADDocument = {
    ...doc,
    beacons: [...doc.beacons, newBeacon],
    boundaries: doc.boundaries.flatMap(b => b.id === boundaryId ? [b1, b2] : [b]),
  }
  return {
    doc: nextDoc,
    message: `Split boundary into two legs at new beacon ${newBeacon.label}.`,
  }
}

/** Join two adjacent, collinear boundaries into one. The shared middle
 * beacon is removed and the two boundaries replaced by a single boundary
 * from the outer beacon of the first to the outer beacon of the second.
 * Returns null if not joinable. */
export function joinBoundaries(doc: CADDocument, boundaryId1: string, boundaryId2: string): CadEditResult | null {
  const b1 = doc.boundaries.find(b => b.id === boundaryId1)
  const b2 = doc.boundaries.find(b => b.id === boundaryId2)
  if (!b1 || !b2) return null
  if (b1.layerId !== b2.layerId) return null

  const sharedId = [b1.fromId, b1.toId].find(id => id === b2.fromId || id === b2.toId)
  if (!sharedId) return null

  const outer1Id = b1.fromId === sharedId ? b1.toId : b1.fromId
  const outer2Id = b2.fromId === sharedId ? b2.toId : b2.fromId

  const shared = doc.beacons.find(b => b.id === sharedId)
  const outer1 = doc.beacons.find(b => b.id === outer1Id)
  const outer2 = doc.beacons.find(b => b.id === outer2Id)
  if (!shared || !outer1 || !outer2) return null

  // Must be collinear: shared beacon lies on segment outer1-outer2
  if (!pointOnSegment(shared, outer1, outer2)) return null

  const metersPerPx = doc.metersPerPixel ?? undefined
  const m = measureCadCanvasSegment(outer1, outer2, metersPerPx)

  // Use the type of the longer boundary
  const d1 = Math.hypot(outer1.x - shared.x, outer1.y - shared.y)
  const d2 = Math.hypot(outer2.x - shared.x, outer2.y - shared.y)
  const primary = d1 >= d2 ? b1 : b2

  const joined: CADBoundary = {
    id: `bdy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId: outer1Id,
    toId: outer2Id,
    ...m,
    type: primary.type,
    roadLabel: primary.roadLabel,
    layerId: primary.layerId,
  }

  const nextDoc: CADDocument = {
    ...doc,
    beacons: doc.beacons.filter(b => b.id !== sharedId),
    boundaries: doc.boundaries.filter(b => b.id !== boundaryId1 && b.id !== boundaryId2).concat([joined]),
  }
  return {
    doc: nextDoc,
    message: `Joined two boundaries into one (removed shared vertex beacon).`,
  }
}

/** Trim a boundary to a cut point: keeps the portion from `from` beacon to
 * the cut point, discarding the rest. The cut point becomes the new to-beacon.
 * Returns null if the cut point is not on the segment. */
export function trimBoundary(doc: CADDocument, boundaryId: string, cutX: number, cutY: number, keepFrom: boolean): CadEditResult | null {
  const boundary = doc.boundaries.find(b => b.id === boundaryId)
  if (!boundary) return null
  const from = doc.beacons.find(b => b.id === boundary.fromId)
  const to = doc.beacons.find(b => b.id === boundary.toId)
  if (!from || !to) return null

  const proj = pointToSegment(cutX, cutY, from.x, from.y, to.x, to.y)
  if (proj.dist > 6) return null

  const metersPerPx = doc.metersPerPixel ?? undefined

  if (keepFrom) {
    // Keep from -> cut, discard cut -> to
    const newTo: CADBeacon = {
      id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `B${doc.beacons.length + 1}`,
      x: proj.tx,
      y: proj.ty,
      easting: from.easting,
      northing: from.northing,
      symbol: from.symbol,
      locked: from.locked,
      layerId: from.layerId,
    }
    const m = measureCadCanvasSegment(from, newTo, metersPerPx)
    const trimmed: CADBoundary = {
      id: boundary.id,
      fromId: from.id,
      toId: newTo.id,
      ...m,
      type: boundary.type,
      roadLabel: boundary.roadLabel,
      layerId: boundary.layerId,
    }
    const nextDoc: CADDocument = {
      ...doc,
      beacons: [...doc.beacons, newTo],
      boundaries: doc.boundaries.map(b => b.id === boundaryId ? trimmed : b),
    }
    return { doc: nextDoc, message: `Trimmed boundary to cut point (kept from-end).` }
  } else {
    // Keep cut -> to, discard from -> cut
    const newFrom: CADBeacon = {
      id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `B${doc.beacons.length + 1}`,
      x: proj.tx,
      y: proj.ty,
      easting: to.easting,
      northing: to.northing,
      symbol: to.symbol,
      locked: to.locked,
      layerId: to.layerId,
    }
    const m = measureCadCanvasSegment(newFrom, to, metersPerPx)
    const trimmed: CADBoundary = {
      id: boundary.id,
      fromId: newFrom.id,
      toId: to.id,
      ...m,
      type: boundary.type,
      roadLabel: boundary.roadLabel,
      layerId: boundary.layerId,
    }
    const nextDoc: CADDocument = {
      ...doc,
      beacons: [...doc.beacons, newFrom],
      boundaries: doc.boundaries.map(b => b.id === boundaryId ? trimmed : b),
    }
    return { doc: nextDoc, message: `Trimmed boundary to cut point (kept to-end).` }
  }
}

/** Extend a boundary so its `from` or `to` beacon meets another boundary.
 * Moves the endpoint beacon to the intersection with the target boundary's
 * infinite line. Returns null if lines are parallel or no intersection. */
export function extendBoundary(doc: CADDocument, boundaryId: string, extendFrom: boolean, targetBoundaryId: string): CadEditResult | null {
  const boundary = doc.boundaries.find(b => b.id === boundaryId)
  const target = doc.boundaries.find(b => b.id === targetBoundaryId)
  if (!boundary || !target) return null
  const from = doc.beacons.find(b => b.id === boundary.fromId)
  const to = doc.beacons.find(b => b.id === boundary.toId)
  const tFrom = doc.beacons.find(b => b.id === target.fromId)
  const tTo = doc.beacons.find(b => b.id === target.toId)
  if (!from || !to || !tFrom || !tTo) return null

  const endpoint = extendFrom ? from : to
  const other = extendFrom ? to : from

  const inter = lineInfiniteIntersection(endpoint.x, endpoint.y, other.x, other.y, tFrom.x, tFrom.y, tTo.x, tTo.y)
  if (!inter) return null

  const metersPerPx = doc.metersPerPixel ?? undefined
  const m = measureCadCanvasSegment(inter, extendFrom ? other : endpoint, metersPerPx)

  const movedEndpoint: CADBeacon = {
    ...endpoint,
    x: inter.x,
    y: inter.y,
  }

  const nextDoc: CADDocument = {
    ...doc,
    beacons: doc.beacons.map(b => b.id === endpoint.id ? movedEndpoint : b),
    boundaries: doc.boundaries.map(b => b.id === boundaryId ? {
      ...b,
      fromId: extendFrom ? movedEndpoint.id : b.fromId,
      toId: extendFrom ? b.toId : movedEndpoint.id,
      bearing: m.bearing,
      bearingDeg: m.bearingDeg,
      distance: m.distance,
      distanceM: m.distanceM,
    } : b),
  }
  return {
    doc: nextDoc,
    message: `Extended boundary to meet target boundary.`,
  }
}

/** Fillet (round) the corner between two adjacent boundaries by trimming
 * both back from the corner by `radius` and inserting temporary beacons at
 * the fillet start/end points. The CAD model lacks arc annotations, so a gap
 * is left between the fillet points that the surveyor may fill with an arc
 * annotation. Returns null if not joinable or radius too large. */
export function filletCorner(doc: CADDocument, boundaryId1: string, boundaryId2: string, radius: number): CadEditResult | null {
  if (radius <= 0) return null
  const b1 = doc.boundaries.find(b => b.id === boundaryId1)
  const b2 = doc.boundaries.find(b => b.id === boundaryId2)
  if (!b1 || !b2) return null

  const sharedId = [b1.fromId, b1.toId].find(id => id === b2.fromId || id === b2.toId)
  if (!sharedId) return null

  const outer1Id = b1.fromId === sharedId ? b1.toId : b1.fromId
  const outer2Id = b2.fromId === sharedId ? b2.toId : b2.fromId
  const corner = doc.beacons.find(b => b.id === sharedId)
  const o1 = doc.beacons.find(b => b.id === outer1Id)
  const o2 = doc.beacons.find(b => b.id === outer2Id)
  if (!corner || !o1 || !o2) return null

  const d1 = Math.hypot(o1.x - corner.x, o1.y - corner.y)
  const d2 = Math.hypot(o2.x - corner.x, o2.y - corner.y)
  if (d1 < radius || d2 < radius) return null

  const t1 = radius / d1
  const t2 = radius / d2
  const p1 = { x: corner.x + (o1.x - corner.x) * t1, y: corner.y + (o1.y - corner.y) * t1 }
  const p2 = { x: corner.x + (o2.x - corner.x) * t2, y: corner.y + (o2.y - corner.y) * t2 }

  const metersPerPx = doc.metersPerPixel ?? undefined
  const m1 = measureCadCanvasSegment(o1, p1, metersPerPx)
  const m2 = measureCadCanvasSegment(p2, o2, metersPerPx)

  const trim1: CADBoundary = {
    id: `bdy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId: outer1Id,
    toId: `fillet-p1-${Date.now()}`,
    ...m1,
    type: b1.type,
    roadLabel: b1.roadLabel,
    layerId: b1.layerId,
  }
  const trim2: CADBoundary = {
    id: `bdy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId: `fillet-p2-${Date.now()}`,
    toId: outer2Id,
    ...m2,
    type: b2.type,
    roadLabel: b2.roadLabel,
    layerId: b2.layerId,
  }

  // Temporary beacons at fillet start/end
  const bp1: CADBeacon = { id: trim1.toId, label: 'F1', x: p1.x, y: p1.y, layerId: b1.layerId }
  const bp2: CADBeacon = { id: trim2.fromId, label: 'F2', x: p2.x, y: p2.y, layerId: b2.layerId }

  const nextDoc: CADDocument = {
    ...doc,
    beacons: [...doc.beacons.filter(b => b.id !== sharedId), bp1, bp2],
    boundaries: doc.boundaries.filter(b => b.id !== boundaryId1 && b.id !== boundaryId2).concat([trim1, trim2]),
  }
  return {
    doc: nextDoc,
    message: `Fillet corner radius ${radius.toFixed(2)} — arc gap left between fillet points.`,
  }
}

/** Move a single beacon to exact coordinates (vertex editing). Recalculates
 * attached boundaries. */
export function moveBeacon(doc: CADDocument, beaconId: string, x: number, y: number): CadEditResult {
  const beacon = doc.beacons.find(b => b.id === beaconId)
  if (!beacon) return { doc, message: 'Beacon not found.' }
  const next = transformBeacons(doc, { beaconIds: new Set([beaconId]), boundaryIds: new Set(), annotationIds: new Set() }, () => ({ x, y }))
  return { doc: next, message: `Moved beacon ${beacon.label} to (${x.toFixed(1)}, ${y.toFixed(1)}).` }
}

/*──────────────────────────────────────────────────────────────*/
/* Private helpers                                                */
/*──────────────────────────────────────────────────────────────*/

function pointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const abx = bx - ax
  const aby = by - ay
  const apx = px - ax
  const apy = py - ay
  const abLen2 = abx * abx + aby * aby
  if (abLen2 === 0) return { dist: Math.hypot(apx, apy), tx: ax, ty: ay, t: 0 }
  let t = (apx * abx + apy * aby) / abLen2
  t = Math.max(0, Math.min(1, t))
  const tx = ax + t * abx
  const ty = ay + t * aby
  return { dist: Math.hypot(px - tx, py - ty), tx, ty, t }
}

function lineInfiniteIntersection(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const abx = bx - ax
  const aby = by - ay
  const cdx = dx - cx
  const cdy = dy - cy
  const den = abx * cdy - aby * cdx
  if (Math.abs(den) < 1e-10) return null
  const acx = cx - ax
  const acy = cy - ay
  const t = (acx * cdy - acy * cdx) / den
  return { x: ax + t * abx, y: ay + t * aby, t }
}

function pointOnSegment(p: CadPoint, a: CadPoint, b: CadPoint): boolean {
  const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)
  if (Math.abs(cross) > 2) return false // not collinear
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)
  const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
  return dot >= 0 && dot <= len2
}
