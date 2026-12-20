import { describe, it, expect } from '@jest/globals'
import {
  rotatePoint, mirrorPoint, scalePoint,
  moveSelection, rotateSelection, mirrorSelection, scaleSelection,
  splitBoundary, joinBoundaries, trimBoundary, extendBoundary,
  filletCorner, moveBeacon,
  type CadEditSelection,
} from '../cadGeometryEditing'
import type { CADDocument, CADBeacon, CADBoundary } from '../../components/cad-editor/CADEditor'

function beacon(id: string, x: number, y: number, label?: string, easting?: number, northing?: number): CADBeacon {
  return {
    id, label: label ?? id, x, y, easting, northing,
    symbol: 'concrete_beacon', locked: false, layerId: 'layer-0',
  }
}

function boundary(id: string, fromId: string, toId: string, type: CADBoundary['type'] = 'standard', layerId: string = 'layer-0'): CADBoundary {
  return {
    id, fromId, toId, bearing: '0°00\'00"', bearingDeg: 0, distance: '0.000', distanceM: 0,
    type, layerId,
  }
}

function makeDoc(beacons: CADBeacon[] = [], boundaries: CADBoundary[] = []): CADDocument {
  return {
    beacons,
    boundaries,
    annotations: [],
    northArrow: { x: 100, y: 100, rotation: 0, type: 'grid', bearing: '0°' },
    scaleBar: { x: 50, y: 700, scaleMeters: 50 },
    titleBlock: { projectName: 'Test', lrNumber: '', surveyor: '', regNo: '', date: '', scale: '', sheet: '1 of 1' },
    width: 1122, height: 794,
    metersPerPixel: 1,
    originEasting: 250000, originNorthing: 9799406,
    coordinateReferenceSystem: 'EPSG:21037',
    layers: [
      { id: 'layer-0', name: '0', type: 'standard', visible: true, locked: false, order: 0, color: '#FFFFFF', lineWeight: 0.25, lineType: 'CONTINUOUS' },
    ],
    activeLayerId: 'layer-0',
  }
}

function sel(beaconIds: string[] = [], boundaryIds: string[] = [], annotationIds: string[] = []): CadEditSelection {
  return {
    beaconIds: new Set(beaconIds),
    boundaryIds: new Set(boundaryIds),
    annotationIds: new Set(annotationIds),
  }
}

describe('cadGeometryEditing — primitives', () => {
  describe('rotatePoint', () => {
    it('rotates 90° about origin', () => {
      const p = rotatePoint(1, 0, 0, 0, 90)
      expect(p.x).toBeCloseTo(0, 4)
      expect(p.y).toBeCloseTo(1, 4)
    })

    it('rotates 180° about a non-origin centre', () => {
      const p = rotatePoint(2, 2, 1, 1, 180)
      expect(p.x).toBeCloseTo(0, 4)
      expect(p.y).toBeCloseTo(0, 4)
    })

    it('returns same point for 0° rotation', () => {
      const p = rotatePoint(5, 7, 1, 1, 0)
      expect(p.x).toBe(5)
      expect(p.y).toBe(7)
    })
  })

  describe('mirrorPoint', () => {
    it('mirrors across vertical line x=0', () => {
      const p = mirrorPoint(3, 4, 0, -10, 0, 10)
      expect(p.x).toBeCloseTo(-3, 4)
      expect(p.y).toBeCloseTo(4, 4)
    })

    it('mirrors across horizontal line y=0', () => {
      const p = mirrorPoint(3, 4, -10, 0, 10, 0)
      expect(p.x).toBeCloseTo(3, 4)
      expect(p.y).toBeCloseTo(-4, 4)
    })

    it('leaves a point on the axis unchanged', () => {
      const p = mirrorPoint(0, 5, 0, -10, 0, 10)
      expect(p.x).toBeCloseTo(0, 4)
      expect(p.y).toBeCloseTo(5, 4)
    })
  })

  describe('scalePoint', () => {
    it('scales about origin by 2x', () => {
      const p = scalePoint(3, 4, 0, 0, 2, 2)
      expect(p.x).toBe(6)
      expect(p.y).toBe(8)
    })

    it('scales about non-origin centre', () => {
      const p = scalePoint(10, 10, 5, 5, 2, 2)
      expect(p.x).toBe(15)
      expect(p.y).toBe(15)
    })

    it('uniform scale of 1 is identity', () => {
      const p = scalePoint(3, 4, 0, 0, 1, 1)
      expect(p.x).toBe(3)
      expect(p.y).toBe(4)
    })
  })
})

describe('cadGeometryEditing — document operations', () => {
  const b1 = beacon('b1', 0, 0, 'B1', 250000, 9800000)
  const b2 = beacon('b2', 100, 0, 'B2', 250100, 9800000)
  const b3 = beacon('b3', 100, 100, 'B3', 250100, 9800100)
  const e1 = boundary('e1', 'b1', 'b2')
  const e2 = boundary('e2', 'b2', 'b3')

  describe('moveSelection', () => {
    it('moves selected beacons by delta', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = moveSelection(doc, sel(['b1']), 10, 20)
      expect(res.doc.beacons.find(b => b.id === 'b1')?.x).toBe(10)
      expect(res.doc.beacons.find(b => b.id === 'b1')?.y).toBe(20)
      // boundary recalculated: b1(10,20) to b2(100,0) = sqrt(90^2 + 20^2) ≈ 92.2
      const edge = res.doc.boundaries.find(b => b.id === 'e1')
      expect(edge?.distanceM).toBeCloseTo(92.1954, 4)
      expect(res.message).toContain('Moved 1 beacon(s)')
    })

    it('returns same doc when nothing selected', () => {
      const doc = makeDoc([b1], [e1])
      const res = moveSelection(doc, sel(), 10, 10)
      expect(res.doc).toBe(doc)
    })
  })

  describe('rotateSelection', () => {
    it('rotates beacons about centre', () => {
      const doc = makeDoc([b1, b2], [e1])
      // Rotate b1 (0,0) 90° about centre (50, 0) -> (50, -50) [CCW in canvas coords]
      const res = rotateSelection(doc, sel(['b1']), 50, 0, 90)
      const moved = res.doc.beacons.find(b => b.id === 'b1')
      expect(moved?.x).toBeCloseTo(50, 4)
      expect(moved?.y).toBeCloseTo(-50, 4)
      expect(res.message).toContain('Rotated 1 beacon(s)')
    })
  })

  describe('mirrorSelection', () => {
    it('mirrors beacons across vertical axis', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = mirrorSelection(doc, sel(['b1']), 50, -100, 50, 100)
      const moved = res.doc.beacons.find(b => b.id === 'b1')
      // b1 (0,0) mirrored across x=50 -> (100, 0)
      expect(moved?.x).toBeCloseTo(100, 4)
      expect(moved?.y).toBeCloseTo(0, 4)
    })
  })

  describe('scaleSelection', () => {
    it('scales beacons about centre', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = scaleSelection(doc, sel(['b1', 'b2']), 50, 0, 2, 2)
      const m1 = res.doc.beacons.find(b => b.id === 'b1')
      const m2 = res.doc.beacons.find(b => b.id === 'b2')
      // b1 (0,0) about (50,0) scale 2 -> (-50, 0)
      expect(m1?.x).toBeCloseTo(-50, 4)
      // b2 (100,0) about (50,0) scale 2 -> (150, 0)
      expect(m2?.x).toBeCloseTo(150, 4)
    })
  })

  describe('splitBoundary', () => {
    it('splits a boundary at its midpoint', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = splitBoundary(doc, 'e1', 50, 0)
      expect(res).not.toBeNull()
      expect(res!.doc.beacons).toHaveLength(3)
      expect(res!.doc.boundaries).toHaveLength(2)
      // New beacon at (50,0)
      const nb = res!.doc.beacons.find(b => b.label === 'B3')
      expect(nb?.x).toBeCloseTo(50, 4)
      expect(nb?.y).toBeCloseTo(0, 4)
      expect(res!.message).toContain('Split boundary into two legs')
    })

    it('returns null when point is not on segment', () => {
      const doc = makeDoc([b1, b2], [e1])
      expect(splitBoundary(doc, 'e1', 500, 500)).toBeNull()
    })
  })

  describe('joinBoundaries', () => {
    it('joins two collinear adjacent boundaries', () => {
      const bMid = beacon('bMid', 100, 0, 'BMid')
      const b3c = beacon('b3c', 200, 0, 'B3c')
      // e1c: b1(0,0) -> bMid(100,0), e2c: bMid(100,0) -> b3c(200,0) — collinear
      const e1c = boundary('e1c', 'b1', 'bMid')
      const e2c = boundary('e2c', 'bMid', 'b3c')
      // Non-collinear case: bMid(100,0) -> b3(100,100) is vertical
      const docNonCollinear = makeDoc([b1, bMid, b3], [e1c, e2])
      expect(joinBoundaries(docNonCollinear, 'e1c', 'e2')).toBeNull()

      // Collinear case
      const doc2 = makeDoc([b1, bMid, b3c], [e1c, e2c])
      const res = joinBoundaries(doc2, 'e1c', 'e2c')
      expect(res).not.toBeNull()
      expect(res!.doc.beacons).toHaveLength(2) // bMid removed
      expect(res!.doc.boundaries).toHaveLength(1)
      expect(res!.doc.boundaries[0].fromId).toBe('b1')
      expect(res!.doc.boundaries[0].toId).toBe('b3c')
      expect(res!.message).toContain('Joined two boundaries into one')
    })

    it('returns null for non-adjacent boundaries', () => {
      const b4 = beacon('b4', 200, 200, 'B4')
      const e3 = boundary('e3', 'b4', 'b4') // degenerate, not adjacent
      const doc = makeDoc([b1, b2, b4], [e1, e3])
      expect(joinBoundaries(doc, 'e1', 'e3')).toBeNull()
    })
  })

  describe('trimBoundary', () => {
    it('trims keeping from-end', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = trimBoundary(doc, 'e1', 30, 0, true)
      expect(res).not.toBeNull()
      const edge = res!.doc.boundaries.find(b => b.id === 'e1')
      expect(edge?.toId).not.toBe('b2')
      expect(res!.doc.beacons).toHaveLength(3) // new beacon added
      expect(res!.message).toContain('kept from-end')
    })

    it('trims keeping to-end', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = trimBoundary(doc, 'e1', 70, 0, false)
      expect(res).not.toBeNull()
      const edge = res!.doc.boundaries.find(b => b.id === 'e1')
      expect(edge?.fromId).not.toBe('b1')
      expect(res!.message).toContain('kept to-end')
    })

    it('returns null when cut point off segment', () => {
      const doc = makeDoc([b1, b2], [e1])
      expect(trimBoundary(doc, 'e1', 500, 500, true)).toBeNull()
    })
  })

  describe('extendBoundary', () => {
    it('extends a boundary to meet another', () => {
      // e1: b1(0,0)->b2(100,0). target: vertical line x=150 from (150,-50) to (150,50)
      const t1 = beacon('t1', 150, -50, 'T1')
      const t2 = beacon('t2', 150, 50, 'T2')
      const e3 = boundary('e3', 't1', 't2')
      const doc = makeDoc([b1, b2, t1, t2], [e1, e3])
      // Extend e1's to-end (b2 at 100,0) toward... actually extend from-end or to-end to meet x=150
      // Extend to-end (b2) toward from (b1): line b1->b2 extended meets x=150 at (150,0)
      const res = extendBoundary(doc, 'e1', false, 'e3')
      expect(res).not.toBeNull()
      const moved = res!.doc.beacons.find(b => b.id === 'b2')
      expect(moved?.x).toBeCloseTo(150, 4)
      expect(moved?.y).toBeCloseTo(0, 4)
      expect(res!.message).toContain('Extended boundary to meet target boundary')
    })

    it('returns null for parallel lines', () => {
      const t1 = beacon('t1', 0, 200, 'T1')
      const t2 = beacon('t2', 100, 200, 'T2')
      const e3 = boundary('e3', 't1', 't2') // parallel to e1
      const doc = makeDoc([b1, b2, t1, t2], [e1, e3])
      expect(extendBoundary(doc, 'e1', false, 'e3')).toBeNull()
    })
  })

  describe('filletCorner', () => {
    it('fillets a 90° corner', () => {
      const bMid = beacon('bMid', 100, 0, 'BMid')
      const bEnd = beacon('bEnd', 100, 100, 'BEnd')
      const e1 = boundary('e1', 'b1', 'bMid') // horizontal
      const e2 = boundary('e2', 'bMid', 'bEnd') // vertical
      const doc = makeDoc([b1, bMid, bEnd], [e1, e2])
      const res = filletCorner(doc, 'e1', 'e2', 20)
      expect(res).not.toBeNull()
      // Corner beacon removed, two fillet beacons added
      expect(res!.doc.beacons.find(b => b.id === 'bMid')).toBeUndefined()
      expect(res!.doc.beacons.filter(b => b.label.startsWith('F'))).toHaveLength(2)
      expect(res!.message).toContain('Fillet corner radius 20.00')
    })

    it('returns null when radius too large', () => {
      const bMid = beacon('bMid', 100, 0, 'BMid')
      const bEnd = beacon('bEnd', 100, 10, 'BEnd') // only 10m leg
      const e1 = boundary('e1', 'b1', 'bMid')
      const e2 = boundary('e2', 'bMid', 'bEnd')
      const doc = makeDoc([b1, bMid, bEnd], [e1, e2])
      expect(filletCorner(doc, 'e1', 'e2', 20)).toBeNull()
    })
  })

  describe('moveBeacon', () => {
    it('moves a single beacon to exact coordinates', () => {
      const doc = makeDoc([b1, b2], [e1])
      const res = moveBeacon(doc, 'b1', 50, 60)
      const moved = res.doc.beacons.find(b => b.id === 'b1')
      expect(moved?.x).toBe(50)
      expect(moved?.y).toBe(60)
      expect(res.message).toContain('Moved beacon B1')
    })

    it('returns same doc for unknown beacon', () => {
      const doc = makeDoc([b1], [e1])
      const res = moveBeacon(doc, 'nope', 1, 1)
      expect(res.doc).toBe(doc)
    })
  })
})
