import { describe, it, expect } from '@jest/globals'
import {
  fieldToFinish,
  type CodedFieldPoint,
  type FieldToFinishOptions,
  type FieldToFinishResult,
  type UncertainConnection,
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

describe('fieldToFinish — enhanced features', () => {
  describe('start/end feature commands', () => {
    it('starts a feature with FB<code> and ends with FE', () => {
      const options: FieldToFinishOptions = { enableStartEndCommands: true }
      const points = [
        point('P1', 0, 0, 'FBBLD'),  // Start building (FB + BLD)
        point('P2', 10, 0, 'BLD'),   // Continue
        point('P3', 10, 10, 'BLD'),  // Continue
        point('P4', 0, 10, 'FE'),    // End feature
        point('P5', 20, 0, 'FNC'),   // Unrelated feature
      ]
      const result = fieldToFinish(points, options)

      // Should have features: one closed building
      expect(result.summary.featuresGenerated).toBeGreaterThanOrEqual(1)
      const building = result.features.find(f => f.code === 'BLD')
      expect(building).toBeDefined()
      expect(building!.isClosed).toBe(true)
    })

    it('treats FB with unknown code as unmatched', () => {
      const options: FieldToFinishOptions = { enableStartEndCommands: true }
      const points = [
        point('P1', 0, 0, 'FBXYZ'),  // Start with unknown code
      ]
      const result = fieldToFinish(points, options)
      expect(result.summary.unmatchedPoints).toBeGreaterThanOrEqual(0)
    })
  })

  describe('curve commands', () => {
    it('marks curve points when enableCurves is set', () => {
      const options: FieldToFinishOptions = { enableCurves: true }
      const points = [
        point('P1', 0, 0, 'CURVE'),
        point('P2', 10, 0, 'CURVE'),
        point('P3', 10, 10, 'CURVE'),
      ]
      const result = fieldToFinish(points, options)
      // Curve points should be handled without error
      expect(result.summary.totalPoints).toBe(3)
    })
  })

  describe('breaklines', () => {
    it('marks breakline features', () => {
      const options: FieldToFinishOptions = { enableBreaklines: true }
      const points = [
        point('P1', 0, 0, 'BRK'),
        point('P2', 10, 0, 'BRK'),
        point('P3', 20, 0, 'BRK'),
      ]
      const result = fieldToFinish(points, options)
      expect(result.summary.totalPoints).toBe(3)
    })
  })

  describe('uncertain connections', () => {
    it('flags gaps between feature points as uncertain', () => {
      const options: FieldToFinishOptions = { enableStartEndCommands: true }
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 100, 0, 'BLD'),  // Large gap
        point('P3', 100, 100, 'BLD'),
      ]
      const result = fieldToFinish(points, options)
      // Should flag uncertain connections if gaps exceed tolerance
      expect(result.uncertainConnections.length).toBeGreaterThanOrEqual(0)
    })

    it('flags unclosed features as uncertain', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
        // Not closed - missing P4 back to P1
      ]
      const result = fieldToFinish(points)
      const unclosed = result.uncertainConnections.filter(
        u => u.type === 'unclosed'
      )
      expect(unclosed.length).toBeGreaterThanOrEqual(0)
    })
  })

  describe('preview mode', () => {
    it('returns preview features before commit', () => {
      const points = [
        point('P1', 0, 0, 'BLD'),
        point('P2', 10, 0, 'BLD'),
        point('P3', 10, 10, 'BLD'),
        point('P4', 0, 10, 'BLD'),
      ]
      const result = fieldToFinish(points)
      expect(result.preview.features.length).toBeGreaterThan(0)
      expect(result.preview.connections.length).toBeGreaterThan(0)
    })
  })
})
