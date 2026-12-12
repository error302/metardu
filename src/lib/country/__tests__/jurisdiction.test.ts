import {
  getJurisdictionProfile,
  hasReviewedTolerance,
  jurisdictionDeclarationFor,
} from '../jurisdiction'
import { getCountryStandard, getTraverseOrderForEnvironment } from '../standards'

describe('jurisdiction profiles', () => {
  it('does not treat a country name as a reviewed pack', () => {
    const uk = getJurisdictionProfile('uk')
    expect(uk.packStatus).toBe('criteria_required')
    expect(uk.capabilities.reviewedTolerance).toBe('criteria_required')
    expect(uk.capabilities.submission).toBe('not_supported')
    expect(hasReviewedTolerance(uk)).toBe(false)
  })

  it('records the documented print pack without claiming full compliance', () => {
    const kenya = getJurisdictionProfile('kenya')
    expect(kenya.packStatus).toBe('reviewed')
    expect(kenya.evidence).toMatch(/PRINT_JURISDICTION_SCOPE/)
    expect(kenya.capabilities.reviewedForms).toBe('reviewed')
    // A print pack never implies a reviewed tolerance or external submission.
    expect(kenya.capabilities.reviewedTolerance).toBe('criteria_required')
    expect(kenya.capabilities.submission).toBe('not_supported')
  })

  it('builds a declaration with all six capability states explicit', () => {
    const declaration = jurisdictionDeclarationFor('new_zealand', {
      subJurisdiction: 'Canterbury',
      ruleProfileId: 'nz-cadastral',
      ruleProfileVersion: '2026.1',
      effectiveDate: '2026-01-01',
      authorityCitation: 'LINZ Survey Rules',
    })
    expect(Object.keys(declaration.capabilities).sort()).toEqual([
      'math',
      'professionalValidation',
      'reference',
      'reviewedForms',
      'reviewedTolerance',
      'submission',
    ])
    expect(declaration.subJurisdiction).toBe('Canterbury')
    expect(declaration.ruleProfileVersion).toBe('2026.1')
  })
})

describe('EAC entries without a cited source', () => {
  it.each(['rwanda', 'burundi', 'south_sudan'] as const)(
    '%s no longer reuses Kenyan tolerances under an EAC label',
    (country) => {
      const std = getCountryStandard(country)
      expect(std.slopeCorrection.maxSlopeSingleFace).toBe(0)
      expect(std.slopeCorrection.required).toBe(false)
      expect(std.curvilinearBoundary.maxOffsetLarge).toBe(0)
      expect(std.areaPrecision[0].regulation).toMatch(/criteria required/i)
      expect(std.areaPrecision[0].regulation).not.toMatch(/EAC harmonized/i)
      expect(getTraverseOrderForEnvironment(country, 'default')?.order).toBe('criteria_required')
    },
  )
})
