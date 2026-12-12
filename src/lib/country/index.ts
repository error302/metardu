/**
 * Country Survey Standards — Public API
 *
 * Usage:
 *   import { useCountry } from '@/lib/country'
 *   const { country, standard, getTraverseOrder, getAreaRule } = useCountry()
 *
 * Or without React:
 *   import { getCountryStandard, getTraverseOrderForEnvironment } from '@/lib/country'
 *   const std = getCountryStandard('kenya')
 *   const order = getTraverseOrderForEnvironment('kenya', 'urban')
 */

export {
  CountryProvider,
  useCountry,
  ALL_COUNTRIES,
  getCountryStandard,
  getCountryByISO,
  getTraverseOrderForEnvironment,
} from './context'

export {
  getAreaDecimalPlaces,
  getSlopeRule,
  getBeaconRule,
  getFieldNoteRule,
  getSurveyorReportRequirement,
} from './standards'

export {
  getJurisdictionProfile,
  jurisdictionDeclarationFor,
  hasReviewedTolerance,
} from './jurisdiction'

export type {
  CapabilityState,
  JurisdictionCapabilities,
  JurisdictionProfile,
  ProjectJurisdictionDeclaration,
} from './jurisdiction'

export type {
  SurveyingCountry,
  CountrySurveyStandard,
  TraverseOrderSpec,
  AreaPrecisionRule,
  SurveyEnvironment,
} from './standards'
