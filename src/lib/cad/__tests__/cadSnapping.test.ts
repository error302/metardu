import { describe, it, expect } from '@jest/globals'
import { snapToGeometry, hasSnap, type SnapOptions, type SnapType } from '../cadSnapping'

const baseOpts: SnapOptions = {
  types: new Set<SnapType>(['endpoint', 'midpoint', 'nearest', 'perpendicular', 'intersection', 'monument', 'grid', 'tangent', 'extension', 'coordinate']),
  toleranceM: null,
  tolerancePx: 12,
  metersPerPixel: null,
  gridSizeM: null,
  gridSizePx: 50,
  beacons: [],
  boundaries: [],
  annotations: [],
  cursorX: 100,
  cursorY: 100,
}

function makeOpts(overrides: Partial<SnapOptions>): SnapOptions {
  return { ...baseOpts, ...overrides }
}

describe('cadSnapping', () => {
  describe('endpoint / monument snapping', () => {
    it('snaps to a beacon within tolerance', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 100 }],
        types: new Set(['monument']),
      }))
      expect(res.type).toBe('monument')
      expect(res.x).toBe(100)
      expect(res.y).toBe(100)
      expect(hasSnap(res)).toBe(true)
    })

    it('does not snap to a beacon outside tolerance', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 200 }],
        tolerancePx: 12,
        types: new Set(['monument']),
      }))
      expect(res.type).toBeNull()
      expect(hasSnap(res)).toBe(false)
    })

    it('prefers the closest beacon when multiple are within tolerance', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 100, y: 105 },
          { id: 'b2', label: 'B2', x: 100, y: 101 },
        ],
        types: new Set(['monument']),
      }))
      expect(res.type).toBe('monument')
      expect(res.targetId).toBe('b2')
      expect(res.y).toBe(101)
    })

    it('treats endpoint snap identically to monument for beacons', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 100 }],
        types: new Set(['endpoint']),
      }))
      expect(res.type).toBe('endpoint')
      expect(res.x).toBe(100)
      expect(res.y).toBe(100)
    })
  })

  describe('midpoint snapping', () => {
    it('snaps to the midpoint of a boundary', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 100 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 50,
        cursorY: 50,
        types: new Set(['midpoint']),
      }))
      expect(res.type).toBe('midpoint')
      expect(res.x).toBe(50)
      expect(res.y).toBe(50)
    })

    it('does not snap to midpoint when cursor is far from it', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 100 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 200,
        cursorY: 200,
        tolerancePx: 12,
        types: new Set(['midpoint']),
      }))
      expect(res.type).toBeNull()
    })
  })

  describe('nearest point snapping', () => {
    it('snaps to the nearest point on a segment', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 0 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 30,
        cursorY: 5,
        types: new Set(['nearest']),
      }))
      expect(res.type).toBe('nearest')
      expect(res.x).toBe(30)
      expect(res.y).toBe(0)
      expect(res.distancePx).toBe(5)
    })

    it('clamps to segment endpoints when nearest point is outside', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 0 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: -10,
        cursorY: 5,
        tolerancePx: 12,
        types: new Set(['nearest']),
      }))
      expect(res.type).toBe('nearest')
      expect(res.x).toBe(0)
      expect(res.y).toBe(0)
    })
  })

  describe('perpendicular snapping', () => {
    it('snaps to the perpendicular foot on a horizontal line', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 0 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 40,
        cursorY: 5,
        types: new Set(['perpendicular']),
      }))
      expect(res.type).toBe('perpendicular')
      expect(res.x).toBe(40)
      expect(res.y).toBe(0)
    })

    it('snaps to perpendicular foot on a vertical line', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 0, y: 100 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 5,
        cursorY: 40,
        types: new Set(['perpendicular']),
      }))
      expect(res.type).toBe('perpendicular')
      expect(res.x).toBe(0)
      expect(res.y).toBe(40)
    })
  })

  describe('intersection snapping', () => {
    it('snaps to the intersection of two crossing boundaries', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 100 },
          { id: 'b3', label: 'B3', x: 0, y: 100 },
          { id: 'b4', label: 'B4', x: 100, y: 0 },
        ],
        boundaries: [
          { id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' },
          { id: 'e2', fromId: 'b3', toId: 'b4', type: 'standard', bearing: '', distance: '' },
        ],
        cursorX: 50,
        cursorY: 50,
        types: new Set(['intersection']),
      }))
      expect(res.type).toBe('intersection')
      expect(res.x).toBeCloseTo(50, 4)
      expect(res.y).toBeCloseTo(50, 4)
    })

    it('does not snap to intersection when lines are parallel', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 0 },
          { id: 'b3', label: 'B3', x: 0, y: 50 },
          { id: 'b4', label: 'B4', x: 100, y: 50 },
        ],
        boundaries: [
          { id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' },
          { id: 'e2', fromId: 'b3', toId: 'b4', type: 'standard', bearing: '', distance: '' },
        ],
        cursorX: 50,
        cursorY: 25,
        types: new Set(['intersection']),
      }))
      expect(res.type).toBeNull()
    })
  })

  describe('extension snapping', () => {
    it('snaps to the extension of a line outside the segment', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 50, y: 0 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 80,
        cursorY: 5,
        tolerancePx: 12,
        types: new Set(['extension']),
      }))
      expect(res.type).toBe('extension')
      expect(res.x).toBe(80)
      expect(res.y).toBe(0)
    })

    it('does not snap via extension when the perpendicular foot is on the segment', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [
          { id: 'b1', label: 'B1', x: 0, y: 0 },
          { id: 'b2', label: 'B2', x: 100, y: 0 },
        ],
        boundaries: [{ id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' }],
        cursorX: 50,
        cursorY: 5,
        tolerancePx: 12,
        types: new Set(['extension']),
      }))
      expect(res.type).toBeNull()
    })
  })

  describe('grid snapping', () => {
    it('snaps cursor to nearest grid point', () => {
      const res = snapToGeometry(makeOpts({
        cursorX: 17,
        cursorY: 23,
        gridSizePx: 10,
        types: new Set(['grid']),
      }))
      expect(res.type).toBe('grid')
      expect(res.x).toBe(20)
      expect(res.y).toBe(20)
    })

    it('snaps cursor exactly on a grid point with zero offset', () => {
      const res = snapToGeometry(makeOpts({
        cursorX: 30,
        cursorY: 40,
        gridSizePx: 10,
        types: new Set(['grid']),
      }))
      expect(res.type).toBe('grid')
      expect(res.x).toBe(30)
      expect(res.y).toBe(40)
      expect(res.distancePx).toBe(0)
    })
  })

  describe('coordinate snapping', () => {
    it('snaps to round coordinates when within tolerance', () => {
      const res = snapToGeometry(makeOpts({
        cursorX: 100.3,
        cursorY: 100.7,
        tolerancePx: 2,
        types: new Set(['coordinate']),
      }))
      expect(res.type).toBe('coordinate')
      expect(res.x).toBe(100)
      expect(res.y).toBe(101)
    })

    it('does not snap to coordinates outside tolerance', () => {
      const res = snapToGeometry(makeOpts({
        cursorX: 100.6,
        cursorY: 100,
        tolerancePx: 0.2,
        types: new Set(['coordinate']),
      }))
      expect(res.type).toBeNull()
    })
  })

  describe('tolerance in metres (calibrated drawing)', () => {
    it('converts metre tolerance to pixels using metersPerPixel', () => {
      // 1 metre = 10 pixels (metersPerPixel = 0.1). Tolerance 0.5m = 5px.
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 100 }],
        cursorX: 100,
        cursorY: 104, // 4px away
        metersPerPixel: 0.1,
        toleranceM: 0.5, // = 5px
        types: new Set(['monument']),
      }))
      expect(res.type).toBe('monument')
      expect(res.distancePx).toBe(4)
      expect(res.distanceM).toBeCloseTo(0.4, 4)
    })

    it('does not snap when beyond metre tolerance', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 100 }],
        cursorX: 100,
        cursorY: 106, // 6px away
        metersPerPixel: 0.1,
        toleranceM: 0.5, // = 5px
        types: new Set(['monument']),
      }))
      expect(res.type).toBeNull()
    })
  })

  describe('multiple snap types', () => {
    it('prefers the closest snap across all active types', () => {
      const res = snapToGeometry(makeOpts({
        beacons: [{ id: 'b1', label: 'B1', x: 100, y: 100 }],
        boundaries: [
          { id: 'e1', fromId: 'b1', toId: 'b2', type: 'standard', bearing: '', distance: '' },
        ],
        annotations: [],
        cursorX: 100,
        cursorY: 100,
        metersPerPixel: null,
        tolerancePx: 12,
        types: new Set(['monument', 'endpoint', 'midpoint', 'grid']),
        gridSizePx: 50,
      }))
      // Cursor is exactly on the beacon, distance 0, should win over grid
      expect(res.type).toBe('monument')
      expect(res.distancePx).toBe(0)
    })

    it('returns null snap when nothing is within tolerance', () => {
      const res = snapToGeometry(makeOpts({
        cursorX: 525,
        cursorY: 525,
        tolerancePx: 12,
        types: new Set(['monument', 'endpoint', 'midpoint', 'grid']),
      }))
      expect(res.type).toBeNull()
      expect(res.x).toBe(525)
      expect(res.y).toBe(525)
      expect(hasSnap(res)).toBe(false)
    })
  })

  describe('draft annotation vertices', () => {
    it('snaps to rectangle corner vertices', () => {
      const res = snapToGeometry(makeOpts({
        annotations: [{
          id: 'r1', type: 'rectangle', x: 0, y: 0, x2: 100, y2: 100, lineStyle: 'solid',
        }],
        cursorX: 0,
        cursorY: 0,
        tolerancePx: 12,
        types: new Set(['endpoint']),
      }))
      expect(res.type).toBe('endpoint')
      expect(res.x).toBe(0)
      expect(res.y).toBe(0)
    })
  })
})
