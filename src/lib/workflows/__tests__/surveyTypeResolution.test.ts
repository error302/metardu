import { resolveSurveyType } from '../surveyTypeResolution'

describe('resolveSurveyType', () => {
  it('resolves every canonical survey type', () => {
    for (const surveyType of ['cadastral', 'engineering', 'construction', 'topographic', 'geodetic', 'drone', 'deformation'] as const) {
      expect(resolveSurveyType(surveyType)).toEqual({ status: 'resolved', surveyType, raw: surveyType })
    }
  })

  it('normalizes case and surrounding whitespace', () => {
    expect(resolveSurveyType('  TOPOGRAPHIC ')).toEqual({ status: 'resolved', surveyType: 'topographic', raw: '  TOPOGRAPHIC ' })
  })

  it('resolves the established legacy aliases exactly as the previous helpers did', () => {
    expect(resolveSurveyType('boundary')).toEqual({ status: 'resolved', surveyType: 'cadastral', raw: 'boundary' })
    expect(resolveSurveyType('building')).toEqual({ status: 'resolved', surveyType: 'construction', raw: 'building' })
    expect(resolveSurveyType('pile')).toEqual({ status: 'resolved', surveyType: 'construction', raw: 'pile' })
    expect(resolveSurveyType('road')).toEqual({ status: 'resolved', surveyType: 'engineering', raw: 'road' })
    expect(resolveSurveyType('control')).toEqual({ status: 'resolved', surveyType: 'geodetic', raw: 'control' })
    expect(resolveSurveyType('uav')).toEqual({ status: 'resolved', surveyType: 'drone', raw: 'uav' })
    expect(resolveSurveyType('monitor')).toEqual({ status: 'resolved', surveyType: 'deformation', raw: 'monitor' })
  })

  it('resolves the long-form legacy/API survey-type values explicitly (SW-001)', () => {
    const cases: Array<[string, string]> = [
      ['cadastral_subdivision', 'cadastral'],
      ['cadastral_amalgamation', 'cadastral'],
      ['cadastral_resurvey', 'cadastral'],
      ['cadastral_mutation', 'cadastral'],
      ['engineering_road', 'engineering'],
      ['engineering_bridge', 'engineering'],
      ['engineering_dam', 'engineering'],
      ['engineering_pipeline', 'engineering'],
      ['engineering_railway', 'engineering'],
      ['engineering_tunnel', 'engineering'],
      ['engineering_building', 'construction'],
      ['topographic_site', 'topographic'],
      ['topographic_corridor', 'topographic'],
      ['geodetic_control', 'geodetic'],
      ['drone_uav', 'drone'],
      ['deformation_monitoring', 'deformation'],
    ]
    for (const [raw, surveyType] of cases) {
      expect(resolveSurveyType(raw)).toEqual({ status: 'resolved', surveyType, raw })
    }
  })

  it('leaves mining and hydrographic unresolved — no canonical workflow type exists to map them to', () => {
    expect(resolveSurveyType('mining')).toEqual({ status: 'unresolved', raw: 'mining', reason: 'unknown' })
    expect(resolveSurveyType('hydrographic')).toEqual({ status: 'unresolved', raw: 'hydrographic', reason: 'unknown' })
  })

  it('never defaults: empty values are unresolved', () => {
    expect(resolveSurveyType('')).toEqual({ status: 'unresolved', raw: '', reason: 'empty' })
    expect(resolveSurveyType('   ')).toEqual({ status: 'unresolved', raw: '   ', reason: 'empty' })
    expect(resolveSurveyType(null)).toEqual({ status: 'unresolved', raw: null, reason: 'empty' })
    expect(resolveSurveyType(undefined)).toEqual({ status: 'unresolved', raw: undefined, reason: 'empty' })
  })

  it('marks unknown values unresolved instead of inventing a type', () => {
    expect(resolveSurveyType('soil_profile')).toEqual({ status: 'unresolved', raw: 'soil_profile', reason: 'unknown' })
    expect(resolveSurveyType('topographic-survey-extra')).toEqual({ status: 'unresolved', raw: 'topographic-survey-extra', reason: 'unknown' })
  })
})
