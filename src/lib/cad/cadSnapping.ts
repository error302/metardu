'use client'

import type { CADBeacon, CADBoundary, CADAnnotation } from '@/components/cad-editor/CADEditor'

/** Snap target types supported by the professional snapping engine. */
export type SnapType =
  | 'endpoint'      // snap to a beacon / vertex
  | 'midpoint'      // snap to the midpoint of a boundary line
  | 'intersection'  // snap to the intersection of two boundary lines
  | 'perpendicular' // snap to the perpendicular foot from cursor to a line
  | 'nearest'       // snap to the nearest point on any geometry
  | 'monument'      // snap to an existing survey monument (beacon)
  | 'grid'          // snap to a configurable grid
  | 'tangent'       // snap tangent to a circle / arc
  | 'extension'     // snap to the extension of a boundary line
  | 'coordinate'    // snap to an exact coordinate

export interface SnapResult {
  type: SnapType | null
  /** Snapped canvas X coordinate */
  x: number
  /** Snapped canvas Y coordinate */
  y: number
  /** The geometry point that was snapped to (canvas space) */
  snapPoint?: { x: number; y: number }
  /** ID of the snapped element, when applicable */
  targetId?: string
  /** Distance from cursor to snap point in metres (when calibrated) */
  distanceM?: number | null
  /** Distance from cursor to snap point in pixels */
  distancePx: number
}

/** Configuration for the snapping engine. Tolerances may be expressed in
 * metres (when the drawing is calibrated) or pixels (when uncalibrated).
 * Per AGENTS.md: screen pixels must never be treated as survey measurement
 * units — when a CRS/scale is known, tolerances resolve to metres. */
export interface SnapOptions {
  /** Which snap types are active. */
  types: ReadonlySet<SnapType>
  /** Snap tolerance in metres. Used when metersPerPixel is known. */
  toleranceM?: number | null
  /** Snap tolerance in pixels. Fallback when uncalibrated. */
  tolerancePx?: number
  /** Canvas scale (metres per pixel). Required to convert toleranceM ↔ px. */
  metersPerPixel?: number | null
  /** Grid size in metres (calibrated) or pixels (uncalibrated). */
  gridSizeM?: number | null
  /** Grid size in pixels (fallback). */
  gridSizePx?: number
  /** Survey beacons / monuments. */
  beacons: ReadonlyArray<CADBeacon>
  /** Boundary lines. */
  boundaries: ReadonlyArray<CADBoundary>
  /** Draft annotations (lines, rectangles, circles). */
  annotations: ReadonlyArray<CADAnnotation>
  /** Current cursor position in canvas space. */
  cursorX: number
  /** Current cursor position in canvas space. */
  cursorY: number
}

/** Resolve the active snap tolerance in pixels. When calibrated, the
 * tolerance is stored in metres and converted using metersPerPixel so the
 * tolerance is consistent in real-world units regardless of zoom. */
function resolveTolerancePx(opts: SnapOptions): number {
  const px = opts.tolerancePx ?? 12
  if (opts.metersPerPixel && opts.metersPerPixel > 0 && opts.toleranceM != null && opts.toleranceM > 0) {
    return opts.toleranceM / opts.metersPerPixel
  }
  return px
}

function resolveGridPx(opts: SnapOptions): number {
  if (opts.metersPerPixel && opts.metersPerPixel > 0 && opts.gridSizeM != null && opts.gridSizeM > 0) {
    return opts.gridSizeM / opts.metersPerPixel
  }
  return opts.gridSizePx ?? 50
}

function dist2(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  return dx * dx + dy * dy
}

/** Distance from point P to the line segment AB, plus the closest point on
 * the segment and the parameter t (0 = at A, 1 = at B). */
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

/** Intersection of two infinite lines AB and CD. Returns null if parallel. */
function lineIntersection(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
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

/** Perpendicular foot of point P on infinite line AB (unclamped). */
function infiniteLineFoot(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const abx = bx - ax
  const aby = by - ay
  const apx = px - ax
  const apy = py - ay
  const abLen2 = abx * abx + aby * aby
  if (abLen2 === 0) return { x: ax, y: ay, t: 0 }
  const t = (apx * abx + apy * aby) / abLen2
  return { x: ax + t * abx, y: ay + t * aby, t }
}

/** All segment endpoints from boundaries and annotations. */
function collectSegments(opts: SnapOptions): Array<{ id: string; ax: number; ay: number; bx: number; by: number }> {
  const segs: Array<{ id: string; ax: number; ay: number; bx: number; by: number }> = []
  for (const b of opts.boundaries) {
    const from = opts.beacons.find(p => p.id === b.fromId)
    const to = opts.beacons.find(p => p.id === b.toId)
    if (from && to) {
      segs.push({ id: b.id, ax: from.x, ay: from.y, bx: to.x, by: to.y })
    }
  }
  for (const a of opts.annotations) {
    if (a.type === 'line' && a.x2 !== undefined && a.y2 !== undefined) {
      segs.push({ id: a.id, ax: a.x, ay: a.y, bx: a.x2, by: a.y2 })
    }
    if (a.type === 'rectangle' && a.x2 !== undefined && a.y2 !== undefined) {
      // Four edges of the rectangle
      segs.push({ id: `${a.id}-top`, ax: a.x, ay: a.y, bx: a.x2, by: a.y })
      segs.push({ id: `${a.id}-right`, ax: a.x2, ay: a.y, bx: a.x2, by: a.y2 })
      segs.push({ id: `${a.id}-bottom`, ax: a.x2, ay: a.y2, bx: a.x, by: a.y2 })
      segs.push({ id: `${a.id}-left`, ax: a.x, ay: a.y2, bx: a.x, by: a.y })
    }
    if (a.type === 'circle' && a.x2 !== undefined && a.y2 !== undefined) {
      // Approximated by bounding-box edges for snapping purposes
      const r = Math.hypot(a.x2 - a.x, a.y2 - a.y)
      segs.push({ id: `${a.id}-top`, ax: a.x - r, ay: a.y, bx: a.x + r, by: a.y })
      segs.push({ id: `${a.id}-right`, ax: a.x + r, ay: a.y - r, bx: a.x + r, by: a.y + r })
      segs.push({ id: `${a.id}-bottom`, ax: a.x + r, ay: a.y + r, bx: a.x - r, by: a.y + r })
      segs.push({ id: `${a.id}-left`, ax: a.x - r, ay: a.y + r, bx: a.x - r, by: a.y - r })
    }
  }
  return segs
}

/** Candidate snap points from beacon vertices and annotation corners. */
function collectPoints(opts: SnapOptions): Array<{ id: string; x: number; y: number; kind: 'beacon' | 'vertex' }> {
  const pts: Array<{ id: string; x: number; y: number; kind: 'beacon' | 'vertex' }> = []
  for (const b of opts.beacons) {
    pts.push({ id: b.id, x: b.x, y: b.y, kind: 'beacon' })
  }
  for (const a of opts.annotations) {
    if (a.x2 !== undefined && a.y2 !== undefined) {
      if (a.type === 'rectangle' || a.type === 'line') {
        pts.push({ id: `${a.id}-tl`, x: a.x, y: a.y, kind: 'vertex' })
        pts.push({ id: `${a.id}-tr`, x: a.x2, y: a.y, kind: 'vertex' })
        pts.push({ id: `${a.id}-bl`, x: a.x, y: a.y2, kind: 'vertex' })
        pts.push({ id: `${a.id}-br`, x: a.x2, y: a.y2, kind: 'vertex' })
      }
      if (a.type === 'circle') {
        const r = Math.hypot(a.x2 - a.x, a.y2 - a.y)
        pts.push({ id: `${a.id}-center`, x: a.x, y: a.y, kind: 'vertex' })
      }
    }
  }
  return pts
}

/**
 * Professional snapping engine. Returns the best snap result for the cursor
 * position across all active snap types, preferring the closest valid snap.
 *
 * Snapping honours the configured tolerance. When the drawing is calibrated
 * (metersPerPixel known), tolerance is evaluated in metres so the snap
 * behaviour is consistent in real-world survey units at any zoom level.
 */
export function snapToGeometry(opts: SnapOptions): SnapResult {
  const tolPx = resolveTolerancePx(opts)
  const gridPx = resolveGridPx(opts)
  const { cursorX, cursorY } = opts

  const best: SnapResult = { type: null, x: cursorX, y: cursorY, distancePx: Infinity }

  const consider = (type: SnapType, x: number, y: number, targetId?: string, snapPoint?: { x: number; y: number }) => {
    const d = Math.hypot(x - cursorX, y - cursorY)
    if (d <= tolPx && d < best.distancePx) {
      best.type = type
      best.x = x
      best.y = y
      best.targetId = targetId
      best.snapPoint = snapPoint
      best.distancePx = d
      best.distanceM = opts.metersPerPixel && opts.metersPerPixel > 0 ? d * opts.metersPerPixel : null
    }
  }

  // ─── Monument / Endpoint snapping (beacons) ────────────────────────────
  if (opts.types.has('monument') || opts.types.has('endpoint')) {
    for (const b of opts.beacons) {
      consider(opts.types.has('monument') ? 'monument' : 'endpoint', b.x, b.y, b.id, { x: b.x, y: b.y })
    }
  }

  // ─── Vertex snapping from draft annotations ────────────────────────────
  if (opts.types.has('endpoint')) {
    for (const p of collectPoints(opts)) {
      if (p.kind === 'vertex') {
        consider('endpoint', p.x, p.y, p.id, { x: p.x, y: p.y })
      }
    }
  }

  const segments = collectSegments(opts)

  // ─── Midpoint snapping ─────────────────────────────────────────────────
  if (opts.types.has('midpoint')) {
    for (const s of segments) {
      const mx = (s.ax + s.bx) / 2
      const my = (s.ay + s.by) / 2
      consider('midpoint', mx, my, s.id, { x: mx, y: my })
    }
  }

  // ─── Nearest-point-on-segment snapping ─────────────────────────────────
  if (opts.types.has('nearest')) {
    for (const s of segments) {
      const proj = pointToSegment(cursorX, cursorY, s.ax, s.ay, s.bx, s.by)
      consider('nearest', proj.tx, proj.ty, s.id, { x: proj.tx, y: proj.ty })
    }
  }

  // ─── Perpendicular foot snapping ───────────────────────────────────────
  if (opts.types.has('perpendicular')) {
    for (const s of segments) {
      const foot = infiniteLineFoot(cursorX, cursorY, s.ax, s.ay, s.bx, s.by)
      consider('perpendicular', foot.x, foot.y, s.id, { x: foot.x, y: foot.y })
    }
  }

  // ─── Intersection snapping ─────────────────────────────────────────────
  if (opts.types.has('intersection')) {
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i]
        const b = segments[j]
        const inter = lineIntersection(a.ax, a.ay, a.bx, a.by, b.ax, b.ay, b.bx, b.by)
        if (inter) {
          consider('intersection', inter.x, inter.y, `${a.id}∩${b.id}`, { x: inter.x, y: inter.y })
        }
      }
    }
  }

  // ─── Extension snapping — snap to a point on the infinite line through a
  // segment, only when the closest point on the infinite line falls outside
  // the segment endpoints (i.e. on the extension, not the segment itself).
  if (opts.types.has('extension')) {
    for (const s of segments) {
      const foot = infiniteLineFoot(cursorX, cursorY, s.ax, s.ay, s.bx, s.by)
      const onSegment = foot.t > 0 && foot.t < 1
      if (!onSegment) {
        consider('extension', foot.x, foot.y, s.id, { x: foot.x, y: foot.y })
      }
    }
  }

  // ─── Grid snapping ─────────────────────────────────────────────────────
  if (opts.types.has('grid')) {
    const gx = Math.round(cursorX / gridPx) * gridPx
    const gy = Math.round(cursorY / gridPx) * gridPx
    consider('grid', gx, gy, 'grid', { x: gx, y: gy })
  }

  // ─── Coordinate snapping — snap to exact round coordinates when the
  // cursor is within tolerance of a whole-number grid position.
  if (opts.types.has('coordinate')) {
    const cx = Math.round(cursorX)
    const cy = Math.round(cursorY)
    const d = Math.hypot(cx - cursorX, cy - cursorY)
    if (d <= tolPx) {
      consider('coordinate', cx, cy, 'coord', { x: cx, y: cy })
    }
  }

  return best
}

/** Whether a snap result is active (a valid snap within tolerance). */
export function hasSnap(result: SnapResult): boolean {
  return result.type !== null && result.distancePx < Infinity
}
