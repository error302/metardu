/**
 * Jurisdiction capability model.
 *
 * A country name is not a reviewed rule pack. Each capability is tracked
 * separately so that "the CRS is supported" never implies "the statutory
 * tolerance has been reviewed", and a print pack never implies submission or
 * professional-validation support.
 *
 * Directive §4.2: persist jurisdiction and sub-jurisdiction, rule-profile
 * id/version, effective date and cited authority on each job; where no reviewed
 * pack exists, offer generic land surveying with declared user/project criteria
 * and a conspicuous limitation on statutory claims.
 */

import type { SurveyingCountry } from './standards'

/**
 * State of one capability for a jurisdiction.
 *
 * - `supported`         implemented in METARDU, no statutory claim
 * - `reviewed`          checked against the cited authority
 * - `criteria_required` no reviewed pack; the user/project must supply criteria
 * - `not_supported`     deliberately not offered
 * - `not_declared`      the project has not stated anything yet
 */
export type CapabilityState =
  | 'supported'
  | 'reviewed'
  | 'criteria_required'
  | 'not_supported'
  | 'not_declared'

export interface JurisdictionCapabilities {
  /** CRS/units/axis metadata can be declared and transformed. */
  reference: CapabilityState
  /** Plane/geodetic mathematics can run for a declared CRS. */
  math: CapabilityState
  /** A tolerance profile reviewed against the cited authority. */
  reviewedTolerance: CapabilityState
  /** Forms/prints reviewed for the jurisdiction. */
  reviewedForms: CapabilityState
  /** External statutory submission is integrated or verified. */
  submission: CapabilityState
  /** A licensed professional has validated the output. */
  professionalValidation: CapabilityState
}

export interface JurisdictionProfile {
  country: SurveyingCountry
  name: string
  packStatus: 'reviewed' | 'criteria_required'
  /** In-repo document that supports the pack status, when one exists. */
  evidence?: string
  capabilities: JurisdictionCapabilities
  /** Conspicuous limitation shown wherever statutory claims could be made. */
  limitation: string
}

/**
 * Documented print-pack scope only (directive §2 and docs/PRINT_JURISDICTION_SCOPE).
 * A documented print pack does NOT establish full jurisdictional compliance.
 */
const DOCUMENTED_PRINT_PACKS: Partial<Record<SurveyingCountry, string>> = {
  kenya: 'docs/PRINT_JURISDICTION_SCOPE_2026-11-25.md',
  bahrain: 'docs/PRINT_JURISDICTION_SCOPE_2026-11-25.md',
  new_zealand: 'docs/PRINT_JURISDICTION_SCOPE_2026-11-25.md',
}

const GENERIC_LIMITATION =
  'No reviewed jurisdiction pack is applied. Results use generic land-surveying mathematics with declared user/project criteria; they are not a statutory determination and require professional review before any legal or official use.'

function capabilitiesFor(country: SurveyingCountry): JurisdictionCapabilities {
  const hasPrintPack = DOCUMENTED_PRINT_PACKS[country] !== undefined
  return {
    reference: 'supported',
    math: 'supported',
    // No tolerance profile has been reviewed against an authoritative source
    // in this repository. A regulation string copied from another country is
    // not a review.
    reviewedTolerance: 'criteria_required',
    reviewedForms: hasPrintPack ? 'reviewed' : 'criteria_required',
    submission: 'not_supported',
    professionalValidation: 'not_supported',
  }
}

export function getJurisdictionProfile(country: SurveyingCountry): JurisdictionProfile {
  const evidence = DOCUMENTED_PRINT_PACKS[country]
  return {
    country,
    name: country === 'other' ? 'International / Other' : country.replace(/_/g, ' '),
    packStatus: evidence ? 'reviewed' : 'criteria_required',
    evidence,
    capabilities: capabilitiesFor(country),
    limitation: GENERIC_LIMITATION,
  }
}

/**
 * What a project may store about its jurisdiction. This is the schema-free
 * contract for `project_reference_systems`: the table has no columns for these
 * fields yet (see the migration note in docs or the task report), so the
 * contract is defined here and validated at the API boundary.
 */
export interface ProjectJurisdictionDeclaration {
  country: SurveyingCountry
  /** e.g. a state, province, emirate, county or registry district. */
  subJurisdiction?: string
  /** Identifier of the rule profile applied, e.g. 'ke-cadastral-2024'. */
  ruleProfileId?: string
  /** Version of that profile, so a later update cannot change a reviewed result. */
  ruleProfileVersion?: string
  /** ISO date the declared rules take effect. */
  effectiveDate?: string
  /** Cited authority for the declared rules (statute, regulation, standard). */
  authorityCitation?: string
  /** ISO date the pack was last reviewed. */
  reviewDate?: string
  capabilities: JurisdictionCapabilities
}

/** Derive a declaration from a country without inventing a reviewed pack. */
export function jurisdictionDeclarationFor(
  country: SurveyingCountry,
  overrides: Partial<Omit<ProjectJurisdictionDeclaration, 'country' | 'capabilities'>> = {},
): ProjectJurisdictionDeclaration {
  const profile = getJurisdictionProfile(country)
  return {
    country,
    ...overrides,
    capabilities: { ...profile.capabilities },
  }
}

/** True when a project has declared enough to make statutory-style claims. */
export function hasReviewedTolerance(
  declaration: Pick<ProjectJurisdictionDeclaration, 'capabilities'>,
): boolean {
  return declaration.capabilities.reviewedTolerance === 'reviewed'
}
