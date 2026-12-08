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
