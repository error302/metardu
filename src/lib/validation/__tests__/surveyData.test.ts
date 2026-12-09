/**
 * Tests for surveyData — declared-CRS coordinate and project validation.
 *
 * Critical invariants tested:
 *   - Coordinates are validated in their explicitly declared projected CRS
 *     through the CRS authority — never against a remembered country bbox
 *   - SRID is required; there is no silent 21037 default (MAP-01)
 *   - Levelling closure tolerance uses 10√K (RDM 1.1), not 12√K
 */

import {
  CoordinateSchema,
  CreateProjectSchema,
  LevellingObservationSchema,
  validateCoordinates,
} from '../surveyData'
import fs from 'fs'
import path from 'path'

describe('CoordinateSchema', () => {
  const validCoord = {
    point_id: 'PT001',
    easting: 500000,
    northing: 9800000,
    srid: 21037,
  }

  it('accepts a coordinate inside its declared CRS domain', () => {
    const result = CoordinateSchema.safeParse(validCoord)
    expect(result.success).toBe(true)
  })

  it('keeps the explicitly declared SRID and never invents one', () => {
    const result = CoordinateSchema.safeParse(validCoord)
    if (!result.success) throw new Error('should have parsed')
    expect(result.data.srid).toBe(21037)
  })

  it('rejects a coordinate with no SRID — there is no silent 21037 default', () => {
    const result = CoordinateSchema.safeParse({
      point_id: 'PT001',
      easting: 500000,
      northing: 9800000,
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'srid')).toBe(true)
    }
  })

  it('accepts the same grid values in a different declared projected CRS', () => {
    // 500000 / 9800000 is ordinary southern-hemisphere UTM in zone 36S too;
    // the schema must validate against the declared frame, not Kenya.
    const result = CoordinateSchema.safeParse({ ...validCoord, srid: 32736 })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.srid).toBe(32736)
  })

  it('accepts a northing outside the old Kenya bbox when it fits the declared CRS', () => {
    // 9,000,000 m is below the retired Kenya minimum (9,140,000) but is a
    // valid southern-zone UTM northing. The country bbox must not return.
    const result = CoordinateSchema.safeParse({ ...validCoord, northing: 9000000 })
    expect(result.success).toBe(true)
  })

  it('rejects an unregistered SRID', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, srid: 99999 })
    expect(result.success).toBe(false)
  })

  it('rejects the display-only CRS EPSG:3857 for survey coordinates', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, srid: 3857 })
    expect(result.success).toBe(false)
  })

  it('rejects the geographic CRS EPSG:4326 for projected coordinates', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, srid: 4326 })
    expect(result.success).toBe(false)
  })

  it('accepts an optional elevation between -100 and 6000', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, elevation: 2000 })
    expect(result.success).toBe(true)
  })

  it('rejects an elevation above 6000m', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, elevation: 7000 })
    expect(result.success).toBe(false)
  })

  it('rejects an easting below the UTM domain (degrees loaded as metres)', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, easting: 100 })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'easting')).toBe(true)
    }
  })

  it('rejects an easting above the UTM domain (1,000,000 m)', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, easting: 1100000 })
    expect(result.success).toBe(false)
  })

  it('rejects a northing above the southern-zone domain (10,000,000 m)', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, northing: 11000000 })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'northing')).toBe(true)
    }
  })

  it('rejects a missing point_id', () => {
    const result = CoordinateSchema.safeParse({ easting: 500000, northing: 9800000, srid: 21037 })
    expect(result.success).toBe(false)
  })

  it('rejects a non-numeric easting', () => {
    const result = CoordinateSchema.safeParse({ ...validCoord, easting: '500000' })
    expect(result.success).toBe(false)
  })
})

describe('validateCoordinates (convenience wrapper)', () => {
  it('returns success=true for valid input in the declared CRS', () => {
    const result = validateCoordinates({
      point_id: 'BM1',
      easting: 600000,
      northing: 9900000,
      srid: 32736,
    })
    expect(result.success).toBe(true)
  })

  it('returns success=false for invalid input', () => {
    const result = validateCoordinates({
      point_id: 'BM1',
      easting: 100, // below the UTM easting domain
      northing: 9900000,
      srid: 21037,
    })
    expect(result.success).toBe(false)
  })

  it('returns success=false when the CRS is not declared', () => {
    const result = validateCoordinates({
      point_id: 'BM1',
      easting: 600000,
      northing: 9900000,
    })
    expect(result.success).toBe(false)
  })
})

describe('CreateProjectSchema', () => {
  it('accepts a valid cadastral project', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'Kiambu Subdivision',
      survey_type: 'cadastral_subdivision',
    })
    expect(result.success).toBe(true)
  })

  it('accepts an engineering road project', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'Nairobi-Thika Road',
      survey_type: 'engineering_road',
      county: 'Kiambu',
    })
    expect(result.success).toBe(true)
  })

  it('rejects a name shorter than 3 characters', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'AB',
      survey_type: 'cadastral_subdivision',
    })
    expect(result.success).toBe(false)
  })

  it('rejects a name longer than 200 characters', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'A'.repeat(201),
      survey_type: 'cadastral_subdivision',
    })
    expect(result.success).toBe(false)
  })

  it('rejects an unknown survey type', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'Test Project',
      survey_type: 'unknown_type',
    })
    expect(result.success).toBe(false)
  })

  it('accepts a description up to 2000 characters', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'Test Project',
      survey_type: 'topographic',
      description: 'A'.repeat(2000),
    })
    expect(result.success).toBe(true)
  })

  it('rejects a description longer than 2000 characters', () => {
    const result = CreateProjectSchema.safeParse({
      name: 'Test Project',
      survey_type: 'topographic',
      description: 'A'.repeat(2001),
    })
    expect(result.success).toBe(false)
  })
})

describe('LevellingObservationSchema', () => {
  it('accepts a valid levelling observation', () => {
    const result = LevellingObservationSchema.safeParse({
      benchmark_id: 'BM_001',
      rl: 1893.456,
      distance_km: 1.2,
    })
    expect(result.success).toBe(true)
  })

  it('rejects a missing benchmark_id', () => {
    const result = LevellingObservationSchema.safeParse({
      rl: 1893.456,
      distance_km: 1.2,
    })
    expect(result.success).toBe(false)
  })

  it('rejects a non-positive distance', () => {
    const result = LevellingObservationSchema.safeParse({
      benchmark_id: 'BM_001',
      rl: 1893.456,
      distance_km: 0,
    })
    expect(result.success).toBe(false)
  })

  it('rejects a negative distance', () => {
    const result = LevellingObservationSchema.safeParse({
      benchmark_id: 'BM_001',
      rl: 1893.456,
      distance_km: -1,
    })
    expect(result.success).toBe(false)
  })

  it('accepts a benchmark_id up to 50 chars', () => {
    const result = LevellingObservationSchema.safeParse({
      benchmark_id: 'A'.repeat(50),
      rl: 1000,
      distance_km: 1,
    })
    expect(result.success).toBe(true)
  })

  it('rejects a benchmark_id longer than 50 chars', () => {
    const result = LevellingObservationSchema.safeParse({
      benchmark_id: 'A'.repeat(51),
      rl: 1000,
      distance_km: 1,
    })
    expect(result.success).toBe(false)
  })
})

/**
 * Critical invariant: the levelling closure tolerance MUST be 10√K mm
 * per RDM 1.1 (2025) Table 5.1. The 12√K value was used in older
 * standards and is no longer correct.
 *
 * These tests verify that the constant 12 does NOT appear anywhere
 * in the validation module's source code in the context of closure
 * tolerances. (A simple grep of the source would also work, but
 * importing here makes it part of the test suite.)
 */
describe('RDM 1.1 levelling closure tolerance invariant', () => {
  it('the surveyData module must not export a 12√K tolerance constant', () => {
    // Read the module's source as text and assert no "12√K" or
    // "12 * Math.sqrt" or "12*Math.sqrt" pattern appears.
    // This catches accidental regression to the old standard.
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'surveyData.ts'),
      'utf8',
    )
    // Look for "12√K" or numeric 12 followed by sqrt usage
    expect(src).not.toMatch(/12\s*[√*]\s*Math\.sqrt/i)
    expect(src).not.toMatch(/12\s*\\u221A\s*K/)
    // The CRITICAL INVARIANT comment should explicitly say "10√K"
    expect(src).toMatch(/10\s*[√]K/)
  })
})
