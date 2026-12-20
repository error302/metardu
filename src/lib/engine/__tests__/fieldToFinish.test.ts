import { describe, it, expect } from '@jest/globals'
import {
  fieldToFinish,
  fieldToFinishDXF,
  type CodedFieldPoint,
  type FieldCodeDefinition,
  type FieldToFinishResult,
} from '../fieldToFinish'

function point(
  name: string,
  easting: number,
  northing: number,
  code: string,
  elevation?: number,
): CodedFieldPoint {
  return { name, easting, northing, code, elevation }
}

describe('fieldToFinish', () => {
  describe('basic feature connection', () => {
    it('connects sequential points with the same code into a polyline', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
        point('P4', 0, 10, 'BLD'),
      ]
      const result = fieldToFinish(points)

      expect(result.summary.featuresGenerated).toBe(1)
      expect(result.summary.unmatchedPoints).toBe(0)
      const feature = result.features[0]
      expect(feature.code).toBe('BLD')
      expect(feature.layer).toBe('BUILDINGS')
      expect(feature.isClosed).toBe(true)
      expect(feature.points).toHaveLength(4)
      expect(result.summary.closedPolygons).toBe(1)
    })

    it('calculates perimeter and area for closed polygons', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
        point('P4', 0, 10, 'BLD'),
      ]
      const result = fieldToFinish(points)
      const feature = result.features[0]
      expect(feature.perimeterM).toBe(40)
      expect(feature.areaSqm).toBe(100)
    })

    it('does not close polylines when closeable is false', () => {
      const points = [
        point('P1', 0, 0, 'RD'),
        point('P2', 10, 0, 'RD'),
        point('P3', 20, 0, 'RD'),
      ]
      const result = fieldToFinish(points)
      const feature = result.features[0]
      expect(feature.isClosed).toBe(false)
      expect(feature.perimeterM).toBe(20)
      expect(feature.areaSqm).toBeUndefined()
      expect(result.summary.openPolylines).toBe(1)
    })

    it('treats single-point groups as isolated symbols', () => {
      const points = [point('P1', 0, 0, 'CP')]
      const result = fieldToFinish(points)
      expect(result.isolatedSymbols.length).toBe(1)
      expect(result.summary.featuresGenerated).toBe(0)
    })
  })

  describe('sequence-based grouping', () => {
    it('groups points by base code and sequence', () => {
      const points = [
        point('P1', 0, 0, 'BLD1'),
        point('P2', 10, 0, 'BLD1'),
        point('P3', 0, 10, 'BLD2'),
        point('P4', 10, 10, 'BLD2'),
      ]
      const result = fieldToFinish(points)
      expect(result.summary.featuresGenerated).toBe(2)
    })

    it('strips trailing digits and separators from descriptions', () => {
      const points = [
        point('P1', 0, 0, 'BLD-3'),
        point('P2', 10, 0, 'BLD_3'),
        point('P3', 20, 0, 'BLD 3'),
      ]
      const result = fieldToFinish(points)
      expect(result.summary.featuresGenerated).toBe(1)
    })
  })

  describe('unmatched points', () => {
    it('returns points with unknown codes as unmatched', () => {
      const points = [
        point('P1', 0, 0, 'UNKNOWN'),
        point('P2', 10, 0, 'BLD'),
      ]
      const result = fieldToFinish(points)
      expect(result.summary.unmatchedPoints).toBe(1)
      expect(result.unmatchedPoints[0].name).toBe('P1')
    })

    it('counts matched and unmatched correctly', () => {
      const points = [
        point('P1', 0, 0, 'UNKNOWN'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
      ]
      const result = fieldToFinish(points)
      expect(result.summary.matchedPoints).toBe(2)
      expect(result.summary.unmatchedPoints).toBe(1)
      expect(result.summary.totalPoints).toBe(3)
    })
  })

  describe('DXF export', () => {
    it('generates valid DXF structure', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
        point('P4', 0, 10, 'BLD'),
      ]
      const result = fieldToFinish(points)
      const dxf = fieldToFinishDXF(result)

      expect(dxf).toContain('SECTION')
      expect(dxf).toContain('ENTITIES')
      expect(dxf).toContain('LWPOLYLINE')
      expect(dxf).toContain('BUILDINGS')
      expect(dxf).toContain('EOF')
    })

    it('includes isolated symbols as CIRCLE entities', () => {
      const points = [point('P1', 0, 0, 'CP')]
      const result = fieldToFinish(points)
      const dxf = fieldToFinishDXF(result)

      expect(dxf).toContain('CIRCLE')
      expect(dxf).toContain('CONTROL')
    })

    it('includes unmatched points as POINT entities on layer 0', () => {
      const points = [point('P1', 0, 0, 'UNKNOWN')]
      const result = fieldToFinish(points)
      const dxf = fieldToFinishDXF(result)

      expect(dxf).toContain('POINT')
      expect(dxf).toContain('\n8\n0\n')
    })
  })

  describe('elevation handling', () => {
    it('preserves elevations in feature points', () => {
      const points = [
        point('P1', 0, 0, 'BLD', 100.5),
        point('P2', 10, 0, 'BLD', 101.0),
        point('P3', 10, 10, 'BLD', 101.5),
        point('P4', 0, 10, 'BLD', 100.0),
      ]
      const result = fieldToFinish(points)
      const feature = result.features[0]
      expect(feature.points[0].elevation).toBe(100.5)
      expect(feature.points[1].elevation).toBe(101.0)
    })
  })

  describe('multiple simultaneous feature strings', () => {
    it('generates separate features for different codes interleaved in observation order', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 0, 10, 'FNC'),
        point('P3', 10, 0, 'BLD'),
        point('P4', 10, 10, 'FNC'),
      ]
      const result = fieldToFinish(points)
      expect(result.summary.featuresGenerated).toBe(2)
      const codes = result.features.map(f => f.code).sort()
      expect(codes).toEqual(['BLD', 'FNC'])
    })
  })
})
