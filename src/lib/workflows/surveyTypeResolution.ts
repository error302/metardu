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

/**
 * Exact tokens (after trimming/lowercasing) that map to a canonical type.
 *
 * Beyond the short aliases, this explicitly maps the long-form legacy/API
 * survey-type values (`SurveyTypeEnum` in validation/apiSchemas.ts and the
 * submission subtypes) whose canonical home is unambiguous (SW-001), so a
 * project created with one of those established values opens its workflow
 * instead of hitting the resolution gate. `mining` and `hydrographic`
 * deliberately stay unresolved: no canonical workflow type exists for them,
 * so the gate asks the owner to choose one rather than inventing a mapping.
 */
const RESOLUTIONS: Record<string, SurveyType> = {
  cadastral: 'cadastral',
  boundary: 'cadastral',
  cadastral_subdivision: 'cadastral',
  cadastral_amalgamation: 'cadastral',
  cadastral_resurvey: 'cadastral',
  cadastral_mutation: 'cadastral',
  engineering: 'engineering',
  road: 'engineering',
  engineering_road: 'engineering',
  engineering_bridge: 'engineering',
  engineering_dam: 'engineering',
  engineering_pipeline: 'engineering',
  engineering_railway: 'engineering',
  engineering_tunnel: 'engineering',
  construction: 'construction',
  building: 'construction',
  engineering_building: 'construction',
  pile: 'construction',
  topographic: 'topographic',
  topographic_site: 'topographic',
  topographic_corridor: 'topographic',
  geodetic: 'geodetic',
  control: 'geodetic',
  geodetic_control: 'geodetic',
  drone: 'drone',
  uav: 'drone',
  drone_uav: 'drone',
  deformation: 'deformation',
  monitor: 'deformation',
  deformation_monitoring: 'deformation',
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
