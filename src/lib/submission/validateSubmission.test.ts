/**
 * validateSubmission fail-closed subtype handling (SW-001).
 *
 * An unrecognised subtype must block with UNKNOWN_SURVEY_SUBTYPE instead of
 * silently borrowing the cadastral precision standard, and the checklist
 * must not promise a precision item for a type with no standard.
 */
import { getSubmissionChecklist, validateSubmission } from './validateSubmission'
import type { SubmissionPackage } from './types'

function validPackage(overrides: Partial<SubmissionPackage> = {}): SubmissionPackage {
  return {
    submissionRef: 'SYN-001',
    projectId: 'project-1',
    surveyor: {
      registrationNumber: 'LIC-1',
      iskNumber: 'ISK-1',
      verifiedIsk: true,
      fullName: 'Synthetic Surveyor',
      firmName: 'Synthetic Firm',
      isKMemberActive: true,
    },
    subtype: 'cadastral_subdivision',
    parcel: {
      lrNumber: 'LR-1',
      parcelNumber: '1',
      county: 'Kiambu',
      division: 'Synthetic',
      district: 'Synthetic',
      locality: 'Synthetic',
      areaM2: 10000,
      perimeterM: 400,
      clientName: 'Synthetic Client',
    },
    traverse: {
      points: [
        { pointName: 'A', easting: 500000, northing: 9800000, adjustedEasting: 500000, adjustedNorthing: 9800000, observedBearing: 0, observedDistance: 100 },
        { pointName: 'B', easting: 500100, northing: 9800000, adjustedEasting: 500100, adjustedNorthing: 9800000, observedBearing: 90, observedDistance: 100 },
        { pointName: 'C', easting: 500100, northing: 9800100, adjustedEasting: 500100, adjustedNorthing: 9800100, observedBearing: 180, observedDistance: 100 },
      ],
      angularMisclosure: 0,
      linearMisclosure: 0,
      precisionRatio: '1:10000',
      closingErrorE: 0,
      closingErrorN: 0,
      adjustmentMethod: 'bowditch',
      areaM2: 10000,
      perimeterM: 400,
    },
    supportingDocs: [],
    generatedAt: '2026-11-17T06:00:00Z',
    revision: 1,
    ...overrides,
  }
}

describe('validateSubmission subtype handling', () => {
  it('passes a complete cadastral submission at the cadastral precision standard', () => {
    const result = validateSubmission(validPackage())
    expect(result.passed).toBe(true)
    expect(result.blockers).toEqual([])
  })

  it('blocks an unrecognised subtype instead of defaulting to cadastral', () => {
    const pkg = validPackage()
    ;(pkg as { subtype: string }).subtype = 'unrecognised_subtype'
    const result = validateSubmission(pkg)
    expect(result.passed).toBe(false)
    expect(result.blockers.map(b => b.code)).toContain('UNKNOWN_SURVEY_SUBTYPE')
    // No precision verdict may be invented for an unknown type.
    expect(result.blockers.map(b => b.code)).not.toContain('PRECISION_FAILURE')
  })

  it('still applies the precision standard for recognised subtypes', () => {
    const pkg = validPackage()
    pkg.traverse = { ...pkg.traverse, precisionRatio: '1:100' }
    const result = validateSubmission(pkg)
    expect(result.blockers.map(b => b.code)).toContain('PRECISION_FAILURE')
  })
})

describe('getSubmissionChecklist subtype handling', () => {
  it('includes the precision item for a recognised subtype', () => {
    const codes = getSubmissionChecklist('cadastral_subdivision').map(item => item.code)
    expect(codes).toContain('PRECISION')
  })

  it('omits the precision item for an unrecognised subtype', () => {
    const codes = getSubmissionChecklist('unrecognised_subtype').map(item => item.code)
    expect(codes).not.toContain('PRECISION')
    expect(codes).toContain('COORD_SYS')
  })
})
