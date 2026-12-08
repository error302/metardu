/**
 * Shared survey-type resolution.
 *
 * One resolver for every screen that reads `projects.survey_type`. It keeps
 * the alias mapping the four former per-file `normalizeSurveyType` helpers
 * used, but never invents a default: empty and unknown values are reported as
 * unresolved so callers can fail closed instead of silently treating a
 * project as topographic.
 */

export type SurveyType =
  | 'cadastral'
  | 'engineering'
  | 'construction'
  | 'topographic'
  | 'geodetic'
  | 'drone'
  | 'deformation'

export type SurveyTypeResolution =
  | { status: 'resolved'; surveyType: SurveyType; raw: string | null | undefined }
  | { status: 'unresolved'; raw: string | null | undefined; reason: 'empty' | 'unknown' }

/** Exact tokens (after trimming/lowercasing) that map to a canonical type. */
const RESOLUTIONS: Record<string, SurveyType> = {
  cadastral: 'cadastral',
  boundary: 'cadastral',
  engineering: 'engineering',
  road: 'engineering',
  construction: 'construction',
  building: 'construction',
  pile: 'construction',
  topographic: 'topographic',
  geodetic: 'geodetic',
  control: 'geodetic',
  drone: 'drone',
  uav: 'drone',
  deformation: 'deformation',
  monitor: 'deformation',
}

export function resolveSurveyType(raw: string | null | undefined): SurveyTypeResolution {
  const normalized = (raw ?? '').trim().toLowerCase()
  if (normalized === '') {
    return { status: 'unresolved', raw, reason: 'empty' }
  }
  const surveyType = RESOLUTIONS[normalized]
  if (surveyType) {
    return { status: 'resolved', surveyType, raw }
  }
  return { status: 'unresolved', raw, reason: 'unknown' }
}
