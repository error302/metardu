/**
 * Project Reference System — persistence mapping.
 *
 * Turns the settings-form declaration (datum selection + UTM zone +
 * hemisphere + vertical/calibration/grid-ground fields) into a validated
 * ProjectReferenceSystem (src/lib/spatial/projectCrs.ts), and maps the
 * stored `project_reference_systems` row (migration 065) back.
 *
 * PURE: no database imports — the API route owns the SQL, this module owns
 * the derivation and validation, so both sides of the wire are unit-tested.
 *
 * BLUEPRINT §4.2: "No exporter may hard-code a project CRS." Everything
 * downstream must take its CRS from here.
 * BLUEPRINT §2.4: no silent defaults. An unknown datum selection, an
 * unregistered zone, a geographic CRS, or a hemisphere that contradicts the
 * authority all throw CrsError instead of being coerced.
 */

import type { ProjectJurisdictionDeclaration } from '@/lib/country/jurisdiction'
import {
  CrsError,
  WGS84_CRS,
  createProjectReferenceSystem,
  describeCrs,
  transformPoint,
  type AxisOrder,
  type CrsUnit,
  type LinearUnit,
  type ProjectReferenceSystem,
} from './projectCrs'

// ─── Form input ─────────────────────────────────────────────────────────────

/**
 * The datum selector values used by the project settings UI, plus the
 * legacy spellings that already exist in `projects.datum` rows
 * ('Arc 1960', 'WGS 84', ...).
 */
export type DatumSelection = 'ARC1960' | 'WGS84' | 'WGS84Geographic'

/** How a horizontal EPSG code relates to the declared reference system. */
export interface EpsgDescription {
  /** The EPSG code, normalized (e.g. 'EPSG:21037'). */
  code: string;
  /** Human-readable datum name for certificates and title blocks. */
  datum: string;
  /** Projection family name, e.g. 'UTM Zone 37S'. */
  projection: string;
  /** Grid units of the CRS; 'unknown' when the code is not registered. */
  units: CrsUnit | 'unknown';
  /** Authority axis order; never inferred from coordinate magnitude. */
  axisOrder: AxisOrder;
}

/**
 * Describe a horizontal EPSG code so deliverables can state the reference
 * system they were computed in instead of printing a remembered constant
 * (blueprint §2.4, §4.2: no exporter may hard-code a project CRS).
 *
 * Only the Kenyan/African codes this platform actually uses are named
 * explicitly; anything else is reported by code so an unknown CRS is never
 * mislabelled as Arc 1960.
 */
export function describeEpsg(epsgCode: string): EpsgDescription {
  const raw = String(epsgCode ?? '').trim();
  const info = describeCrs(raw);
  if (info) {
    return {
      code: info.code,
      datum: info.datum,
      projection:
        info.zone !== undefined
          ? `UTM Zone ${info.zone}${info.hemisphere ?? ''}`
          : info.name,
      units: info.units,
      axisOrder: info.axisOrder ?? (info.projected ? 'easting_northing' : 'lon_lat'),
    };
  }
  // Unregistered: state the code and nothing else. Never guess a datum, a
  // projection or a unit from the number.
  if (!/^EPSG:\d{4,5}$/i.test(raw)) {
    throw new CrsError('CRS_INVALID', `Unrecognized EPSG code: ${epsgCode}`);
  }
  const code = raw.toUpperCase();
  return { code, datum: `${code} (not registered)`, projection: code, units: 'unknown', axisOrder: 'easting_northing' };
}

export interface ProjectReferenceSystemForm {
  /**
   * Explicit authority code (any CRS registered in the CRS authority).
   * When supplied it takes precedence over the legacy datum/zone/hemisphere
   * selector; the legacy triple is kept for existing callers and stored rows.
   */
  horizontalCrs?: string
  /** Datum selector value (any historical spelling is normalised). */
  datum?: string
  /** UTM zone 1-60 (ignored for the geographic selection). */
  utmZone?: number
  hemisphere?: 'N' | 'S'
  verticalDatum?: string
  verticalReference?: 'orthometric' | 'ellipsoidal' | 'trig' | 'local'
  geoidModel?: string
  benchmarkBasis?: string
  calibrationVersion?: string
  calibrationNotes?: string
  /** Visible default: 'grid'. */
  distanceMode?: 'grid' | 'ground'
  /** Adopted combined scale factor; omit to compute per point. */
  combinedScaleFactor?: number
  csfProvenance?: 'computed' | 'surveyor'
  csfReference?: { easting: number; northing: number; height?: number }
  /** Visible default: 3 decimals. */
  coordinatePrecision?: number
  notes?: string
}

/** The stored declaration (PRS + the fields outside the core interface). */
export interface ProjectReferenceSystemRecord {
  prs: ProjectReferenceSystem
  geoidModel?: string
  benchmarkBasis?: string
  calibrationVersion?: string
  calibrationNotes?: string
  csfProvenance?: 'computed' | 'surveyor'
  csfReference?: { easting: number; northing: number; height?: number }
  /**
   * Jurisdiction declaration (country, sub-jurisdiction, rule profile
   * id/version, effective date, cited authority and capability states).
   *
   * CONTRACT ONLY: project_reference_systems has no columns for these fields
   * yet. Supplying one is refused rather than silently dropped; the required
   * additive migration is reported with the refusal.
   */
  jurisdiction?: ProjectJurisdictionDeclaration
  declaredBy?: string | null
  declaredAt?: string | null
}

// ─── Derivation ─────────────────────────────────────────────────────────────

/** Normalise any historical `projects.datum` spelling to a selector value. */
export function normalizeDatumSelection(raw: string): DatumSelection {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
  if (key === 'arc1960') return 'ARC1960'
  if (key === 'wgs84' || key === 'wgs84utm' || key === 'wgs84/utm') return 'WGS84'
  if (key === 'wgs84geographic' || key === 'wgs84geodetic' || key === 'geographic') {
    return 'WGS84Geographic'
  }
  throw new CrsError(
    'CRS_UNREGISTERED',
    `Unknown datum selection "${raw}". METARDU supports Arc 1960, WGS 84 (UTM), and WGS 84 geographic — register anything else explicitly before declaring it.`,
  )
}

/**
 * Derive the authority code for a settings declaration.
 *
 *  - Arc 1960 → the Kenyan national zones only (EPSG:21036 / 21037, both
 *    southern hemisphere). Any other Arc 1960 zone/hemisphere is unregistered
 *    and throws — the registry never guesses transformation parameters.
 *  - WGS 84 UTM → the 326xx / 327xx family (registered on demand).
 *  - WGS 84 geographic → EPSG:4326, which the PRS then REJECTS as not
 *    projected (plane survey mathematics is undefined in degrees).
 */
export function horizontalCrsFor(
  datum: string,
  utmZone: number,
  hemisphere: 'N' | 'S',
): string {
  const selection = normalizeDatumSelection(datum)
  if (!Number.isInteger(utmZone) || utmZone < 1 || utmZone > 60) {
    throw new CrsError('CRS_INVALID', `UTM zone must be an integer 1-60 (received: ${utmZone}).`)
  }
  if (hemisphere !== 'N' && hemisphere !== 'S') {
    throw new CrsError('CRS_INVALID', `Hemisphere must be N or S (received: ${String(hemisphere)}).`)
  }
  switch (selection) {
    case 'ARC1960':
      if (hemisphere !== 'S') {
        throw new CrsError(
          'CRS_UNREGISTERED',
          `Arc 1960 / UTM zone ${utmZone}${hemisphere} is not registered. The Arc 1960 national zones in METARDU are 36S and 37S — southern hemisphere only; any other zone or hemisphere needs an explicit registerCrs() declaration with verified transformation parameters.`,
        )
      }
      if (utmZone !== 36 && utmZone !== 37) {
        throw new CrsError(
          'CRS_UNREGISTERED',
          `Arc 1960 / UTM zone ${utmZone}S is not registered. The Arc 1960 national zones available in METARDU are 36S and 37S; register any other Arc 1960 zone with its verified transformation parameters first.`,
        )
      }
      return `EPSG:210${utmZone}`
    case 'WGS84':
      return `EPSG:${(hemisphere === 'S' ? 32700 : 32600) + utmZone}`
    case 'WGS84Geographic':
      return WGS84_CRS
  }
}

/**
 * UTM grid → geographic WGS84 (EPSG:4326, [lat, lon]), applying the CRS's
 * registered datum transformation — for Arc 1960 the EPSG-registered
 * EPSG:1122 geocentric translation, which shifts coordinates by ~300 m in
 * East Africa (the ellipsoid-only inverse would mislabel them by that much).
 *
 * The ONE conversion path for any output labelled "WGS84 lat/lon": RFC 7946
 * GeoJSON, KML, GCP files, CSV handoffs. The inverse-UTM-only shortcut
 * (`utmToGeographic`) is ellipsoid-only and must not be used where the
 * result is presented as WGS84 — that mislabels Arc 1960 coordinates by
 * 30–60 m in Kenya.
 *
 * Throws CrsError when the datum is unknown or the zone is outside the
 * registered Arc 1960 zones (fail closed — never guess a transformation).
 */
export function utmToWgs84(
  easting: number,
  northing: number,
  utmZone: number,
  hemisphere: 'N' | 'S',
  datum: string,
): { lat: number; lon: number } {
  const code = horizontalCrsFor(datum, utmZone, hemisphere)
  const [lon, lat] = transformPoint(easting, northing, code, WGS84_CRS)
  return { lat, lon }
}

function requireFinitePositive(value: number | undefined, label: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new CrsError(
      'CRS_INVALID',
      `${label} must be a positive, finite number (received: ${String(value)}). Leave it unset to compute factors per point.`,
    )
  }
  return value
}

// ─── Validation / construction ──────────────────────────────────────────────

/**
 * Build the validated project reference system for a declaration.
 *
 * Throws CrsError when the declaration is incomplete, unregistered, not
 * projected, or internally contradictory (e.g. a zone whose authority
 * hemisphere differs from the one the surveyor picked).
 */
export function buildProjectReferenceSystem(
  form: ProjectReferenceSystemForm,
): ProjectReferenceSystem {
  const explicit = form.horizontalCrs?.trim()
  let horizontalCrs: string
  if (explicit) {
    // Any CRS registered in the authority is admissible; createProjectReferenceSystem
    // performs the registration, projection and unit checks.
    horizontalCrs = explicit
  } else {
    if (form.datum === undefined || form.utmZone === undefined || form.hemisphere === undefined) {
      throw new CrsError(
        'PRS_INCOMPLETE',
        'Declare the horizontal CRS explicitly, or supply the datum, UTM zone and hemisphere.',
      )
    }
    horizontalCrs = horizontalCrsFor(form.datum, form.utmZone, form.hemisphere)
  }

  const precision =
    form.coordinatePrecision === undefined || form.coordinatePrecision === null
      ? undefined
      : form.coordinatePrecision
  if (
    precision !== undefined &&
    (!Number.isInteger(precision) || precision < 0 || precision > 6)
  ) {
    throw new CrsError(
      'CRS_INVALID',
      `Coordinate precision must be a whole number of decimals between 0 and 6 (received: ${String(form.coordinatePrecision)}).`,
    )
  }

  const prs = createProjectReferenceSystem({
    horizontalCrs,
    verticalDatum: form.verticalDatum?.trim() || undefined,
    verticalReference: form.verticalReference,
    distanceMode: form.distanceMode ?? 'grid',
    combinedScaleFactor: requireFinitePositive(form.combinedScaleFactor, 'Combined scale factor'),
    coordinatePrecision: precision,
    notes: form.notes?.trim() || undefined,
  })

  // The authority's hemisphere comes from the CRS itself. If it contradicts
  // the surveyor's legacy selection, refuse rather than silently keep one.
  if (form.hemisphere && prs.hemisphere && prs.hemisphere !== form.hemisphere) {
    throw new CrsError(
      'CRS_INVALID',
      `${prs.horizontalCrs} (${prs.horizontalName}) is a ${prs.hemisphere}ern-hemisphere CRS — the project was declared as zone ${form.utmZone ?? '?'}${form.hemisphere}. Change the hemisphere, or declare the matching WGS 84 zone.`,
    )
  }

  return prs
}

// ─── Row mapping (migration 065 columns) ────────────────────────────────────

function optionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  // postgres returns timestamptz as a Date — keep the wire format ISO-8601.
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value.toISOString()
  }
  const str = String(value).trim()
  return str === '' ? undefined : str
}

function optionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const num = Number(value)
  return Number.isFinite(num) ? num : undefined
}

function readDistanceMode(raw: unknown): 'grid' | 'ground' {
  if (raw === 'grid' || raw === 'ground') return raw
  throw new CrsError(
    'CRS_INVALID',
    `Stored reference system has no valid distance mode (received: ${String(raw)}). Re-declare the project reference system.`,
  )
}

/**
 * Read the stored linear unit. Rows written before the unit metadata existed
 * were metres by construction (migration 065 only allowed 'metres'), so an
 * absent value is read as metres. Any other unknown value is a corrupt
 * declaration and is never coerced.
 */
function readLinearUnit(raw: unknown): LinearUnit {
  if (raw === undefined || raw === null || raw === '') return 'metres'
  if (raw === 'metres' || raw === 'international_feet' || raw === 'us_survey_feet') return raw
  throw new CrsError(
    'CRS_INVALID',
    `Stored reference system has an invalid linear unit (received: ${String(raw)}). Re-declare the project reference system.`,
  )
}

function readCoordinatePrecision(raw: unknown): number {
  const precision = Number(raw)
  if (!Number.isInteger(precision) || precision < 0 || precision > 6) {
    throw new CrsError(
      'CRS_INVALID',
      `Stored reference system has an invalid coordinate precision (received: ${String(raw)}). Re-declare the project reference system.`,
    )
  }
  return precision
}

function readVerticalReference(
  raw: unknown,
): 'orthometric' | 'ellipsoidal' | 'trig' | 'local' | undefined {
  if (raw === null || raw === undefined || optionalString(raw) === undefined) return undefined
  if (raw === 'orthometric' || raw === 'ellipsoidal' || raw === 'trig' || raw === 'local') {
    return raw
  }
  throw new CrsError(
    'CRS_INVALID',
    `Stored vertical reference is invalid (received: ${String(raw)}). Re-declare the project reference system.`,
  )
}

/** Build the `project_reference_systems` row for an UPSERT. */
export function toReferenceSystemRow(
  projectId: string,
  record: ProjectReferenceSystemRecord,
  declaredBy: string | null,
): Record<string, unknown> {
  const { prs } = record
  if (record.jurisdiction) {
    throw new CrsError(
      'PRS_INCOMPLETE',
      'Jurisdiction metadata cannot be persisted yet: project_reference_systems has no jurisdiction columns. Apply an additive migration (jurisdiction_country, sub_jurisdiction, rule_profile_id, rule_profile_version, jurisdiction_effective_date, authority_citation, review_date, capability_states JSONB) before declaring it.',
    )
  }
  return {
    project_id: projectId,
    horizontal_crs: prs.horizontalCrs,
    horizontal_name: prs.horizontalName,
    datum_name: prs.datum,
    units: prs.units,
    zone: prs.zone ?? null,
    hemisphere: prs.hemisphere ?? null,
    vertical_datum: prs.verticalDatum ?? null,
    vertical_reference: prs.verticalReference ?? null,
    geoid_model: record.geoidModel ?? null,
    benchmark_basis: record.benchmarkBasis ?? null,
    calibration_version: record.calibrationVersion ?? null,
    calibration_notes: record.calibrationNotes ?? null,
    distance_mode: prs.distanceMode,
    combined_scale_factor: prs.combinedScaleFactor ?? null,
    csf_provenance: record.csfProvenance ?? null,
    csf_reference_easting: record.csfReference?.easting ?? null,
    csf_reference_northing: record.csfReference?.northing ?? null,
    csf_reference_height: record.csfReference?.height ?? null,
    coordinate_precision: prs.coordinatePrecision,
    notes: prs.notes ?? null,
    declared_by: declaredBy,
    declared_at: record.declaredAt ?? new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
}

/**
 * Read a stored row back. Returns null when no row exists — a project with
 * no declaration has NO reference system, and callers must say so rather
 * than substitute a default.
 *
 * A row whose required fields are missing or corrupt throws instead of being
 * coerced: a mis-stated distance mode or precision would silently change
 * what deliverables claim.
 */
export function fromReferenceSystemRow(
  row: Record<string, unknown> | null | undefined,
): ProjectReferenceSystemRecord | null {
  if (!row) return null
  const crs = optionalString(row.horizontal_crs)
  if (!crs) return null

  const distanceMode = readDistanceMode(row.distance_mode)
  const precision = readCoordinatePrecision(row.coordinate_precision)
  const units = readLinearUnit(row.units)
  // Axis order is authority metadata for the code, not a property of the
  // stored numbers; reconstruct it from the registry rather than guessing.
  const axisOrder: AxisOrder = describeCrs(crs)?.axisOrder ?? 'easting_northing'

  const datumName = optionalString(row.datum_name)
  if (!datumName) {
    throw new CrsError(
      'PRS_INCOMPLETE',
      'Stored reference system has no datum name. Re-declare the project reference system.',
    )
  }

  const provenanceRaw = optionalString(row.csf_provenance)
  let provenance: 'computed' | 'surveyor' | undefined
  if (provenanceRaw !== undefined) {
    if (provenanceRaw !== 'computed' && provenanceRaw !== 'surveyor') {
      throw new CrsError(
        'CRS_INVALID',
        `Stored combined scale factor has invalid provenance (received: ${provenanceRaw}). Re-declare the project reference system.`,
      )
    }
    provenance = provenanceRaw
  }

  const csfRaw = row.combined_scale_factor
  let csf: number | undefined
  if (csfRaw !== null && csfRaw !== undefined) {
    csf = Number(csfRaw)
    if (!Number.isFinite(csf) || csf <= 0) {
      throw new CrsError(
        'CRS_INVALID',
        `Stored combined scale factor is not a positive number (received: ${String(csfRaw)}). Re-declare the project reference system.`,
      )
    }
  }

  const easting = optionalNumber(row.csf_reference_easting)
  const northing = optionalNumber(row.csf_reference_northing)
  const height = optionalNumber(row.csf_reference_height)
  if ((easting === undefined) !== (northing === undefined)) {
    throw new CrsError(
      'CRS_INVALID',
      'Stored scale-factor reference point is incomplete (eastings and northings must both be present). Re-declare the project reference system.',
    )
  }

  const verticalReference = readVerticalReference(row.vertical_reference)

  const hemisphereRaw = row.hemisphere
  if (hemisphereRaw !== null && hemisphereRaw !== undefined && hemisphereRaw !== 'N' && hemisphereRaw !== 'S') {
    throw new CrsError(
      'CRS_INVALID',
      `Stored hemisphere is invalid (received: ${String(hemisphereRaw)}). Re-declare the project reference system.`,
    )
  }
  const hemisphere = hemisphereRaw === 'N' || hemisphereRaw === 'S' ? hemisphereRaw : undefined

  const prs: ProjectReferenceSystem = {
    horizontalCrs: crs,
    horizontalName: optionalString(row.horizontal_name) ?? crs,
    datum: datumName,
    units,
    axisOrder,
    zone: optionalNumber(row.zone),
    hemisphere,
    verticalDatum: optionalString(row.vertical_datum),
    verticalReference,
    distanceMode,
    combinedScaleFactor: csf,
    coordinatePrecision: precision,
    angularUnit: 'degrees',
    notes: optionalString(row.notes),
  }

  const record: ProjectReferenceSystemRecord = {
    prs,
    geoidModel: optionalString(row.geoid_model),
    benchmarkBasis: optionalString(row.benchmark_basis),
    calibrationVersion: optionalString(row.calibration_version),
    calibrationNotes: optionalString(row.calibration_notes),
    csfProvenance: provenance,
    declaredBy:
      row.declared_by === null || row.declared_by === undefined
        ? null
        : String(row.declared_by),
    declaredAt: optionalString(row.declared_at),
  }
  if (easting !== undefined && northing !== undefined) {
    record.csfReference = { easting, northing, height }
  }
  return record
}

// ─── Declared reference for deliverables ─────────────────────────────────────

/**
 * What a deliverable may state about the project's coordinate reference.
 * Every field comes from the CRS registry, never from a remembered constant.
 */
export interface DeclaredCoordinateReference {
  /** Authority code exactly as declared, e.g. 'EPSG:21037'. */
  horizontalCrs: string
  /** Registry datum name, e.g. 'Arc 1960' or 'WGS 84'. */
  datum: string
  /** Registry display name, e.g. 'Arc 1960 / UTM zone 37S'. */
  name: string
  /** Datum selector value used by the settings form. */
  datumSelection: DatumSelection
  zone: number
  hemisphere: 'N' | 'S'
  units: 'metres'
  /** Printable statement, e.g. 'Arc 1960 / UTM Zone 37S (EPSG:21037)'. */
  label: string
}

export type DeclaredReferenceResult =
  | { ok: true; reference: DeclaredCoordinateReference }
  | { ok: false; message: string }

/**
 * Resolve the ONE coordinate reference a project may print on a deliverable.
 *
 * Input is the declared `project_reference_systems.horizontal_crs` value.
 * There is deliberately no fallback: a project that never declared a
 * reference system has no correct CRS to print, and inventing a national
 * default would put a false datum on a signed document (blueprint 2.4).
 */
export function resolveDeclaredReference(
  horizontalCrs: string | null | undefined,
): DeclaredReferenceResult {
  const code = (horizontalCrs ?? '').trim()
  if (!code) {
    return {
      ok: false,
      message:
        'This project has no declared reference system. Declare the horizontal CRS in Project Settings before issuing this deliverable.',
    }
  }

  const info = describeCrs(code)
  if (!info) {
    return {
      ok: false,
      message: `The declared reference system "${code}" is not in the CRS registry. Re-declare the project reference system.`,
    }
  }
  if (info.displayOnly) {
    return {
      ok: false,
      message: `The declared reference system "${info.code}" is display-only and may never be used for survey mathematics. Declare a projected survey CRS.`,
    }
  }
  if (info.units !== 'metres') {
    return {
      ok: false,
      message: `The declared reference system "${info.code}" is measured in ${info.units}. Survey mathematics and deliverables require a projected CRS in metres.`,
    }
  }
  if (!info.projected || info.zone === undefined || info.hemisphere === undefined) {
    return {
      ok: false,
      message: `The declared reference system "${info.code}" is not a projected UTM CRS in metres. Survey mathematics and deliverables require a projected CRS.`,
    }
  }

  let datumSelection: DatumSelection
  try {
    datumSelection = normalizeDatumSelection(info.datum)
  } catch {
    return {
      ok: false,
      message: `The datum "${info.datum}" of the declared reference system "${info.code}" has no settings selector. Register the datum before issuing this deliverable.`,
    }
  }

  return {
    ok: true,
    reference: {
      horizontalCrs: info.code,
      datum: info.datum,
      name: info.name,
      datumSelection,
      zone: info.zone,
      hemisphere: info.hemisphere,
      units: 'metres',
      label: `${info.datum} / UTM Zone ${info.zone}${info.hemisphere} (${info.code})`,
    },
  }
}

/**
 * A CRS resolved for a deliverable that is NOT tied to a stored project row —
 * a standalone tool, a one-off certificate. The surveyor selected it from the
 * registry, so the label is the registry's own metadata.
 */
export interface PrintableCrs {
  /** Canonical registry code, e.g. 'EPSG:21037'. */
  code: string
  /** Printable statement, e.g. 'Arc 1960 / UTM Zone 37S (EPSG:21037)'. */
  label: string
  /** Registry display name, e.g. 'Arc 1960 / UTM zone 37S'. */
  name: string
  /** Registry datum name, e.g. 'Arc 1960'. */
  datum: string
  units: 'metres'
  zone?: number
  hemisphere?: 'N' | 'S'
}

export type PrintableCrsResult =
  | { ok: true; crs: PrintableCrs }
  | { ok: false; message: string }

/**
 * Resolve the coordinate reference a standalone deliverable may print.
 *
 * Selection only: the code must already be in the registry. A geographic or
 * display-only CRS is refused because a survey certificate states plane
 * coordinates, and an unregistered code is refused because METARDU never
 * guesses a datum (blueprint §2.4).
 */
export function resolvePrintableCrs(code: string | null | undefined): PrintableCrsResult {
  const trimmed = (code ?? '').trim()
  if (!trimmed) {
    return {
      ok: false,
      message:
        'Select a coordinate reference from the CRS registry before issuing this deliverable. METARDU never assumes a datum, zone, or projection.',
    }
  }

  const info = describeCrs(trimmed)
  if (!info) {
    return {
      ok: false,
      message: `"${trimmed}" is not in the CRS registry. Register it explicitly with verified parameters, or select a registered CRS.`,
    }
  }
  if (info.displayOnly) {
    return {
      ok: false,
      message: `${info.code} (${info.name}) is display-only and may never be printed as a survey coordinate reference.`,
    }
  }
  if (!info.projected) {
    return {
      ok: false,
      message: `${info.code} is geographic. A survey deliverable must state a projected CRS measured in metres.`,
    }
  }
  if (info.units !== 'metres') {
    return {
      ok: false,
      message: `${info.code} is measured in ${info.units}. A survey deliverable must state a projected CRS measured in metres.`,
    }
  }

  const label =
    info.zone !== undefined && info.hemisphere !== undefined
      ? `${info.datum} / UTM Zone ${info.zone}${info.hemisphere} (${info.code})`
      : `${info.name} (${info.code})`

  return {
    ok: true,
    crs: {
      code: info.code,
      label,
      name: info.name,
      datum: info.datum,
      units: 'metres',
      zone: info.zone,
      hemisphere: info.hemisphere,
    },
  }
}

/** Where a resolved reference came from, so the UI can state its provenance. */
export type ProjectReferenceSource = 'project-reference-system' | 'project-settings'

export interface ProjectReferenceDeclaration {
  /** `project_reference_systems.horizontal_crs`, when the project has declared one. */
  declaredCrs?: string | null
  /** Project-level zone (projects.utm_zone) - the creation-time declaration. */
  zone?: number | null
  hemisphere?: string | null
  /** Project-level datum spelling (projects.datum). */
  datum?: string | null
}

export type ProjectReferenceResolution =
  | { ok: true; reference: DeclaredCoordinateReference; source: ProjectReferenceSource }
  | { ok: false; message: string }

/**
 * Recognise the project's reference system the way a surveyor expects: take
 * the declared project reference system when it exists, otherwise derive it
 * from the project's own stored zone/datum declaration. Both are declarations
 * the surveyor made; neither is inferred from geography.
 *
 * Only a project that declared nothing at all fails, and then the message
 * tells the surveyor where to declare it. An explicit but invalid declaration
 * is reported as invalid - it is never masked by falling back to the legacy
 * fields, which could silently change the datum on a signed document.
 */
export function resolveProjectReference(
  declaration: ProjectReferenceDeclaration,
): ProjectReferenceResolution {
  const declared = (declaration.declaredCrs ?? '').trim()
  if (declared) {
    const resolved = resolveDeclaredReference(declared)
    if (!resolved.ok) return resolved
    return { ok: true, reference: resolved.reference, source: 'project-reference-system' }
  }

  const zone = declaration.zone
  const hemisphere = declaration.hemisphere
  const datum = (declaration.datum ?? '').trim()

  if (zone === null || zone === undefined || !hemisphere || !datum) {
    return {
      ok: false,
      message:
        'This project has no reference system yet. Choose the horizontal CRS in Project Settings; METARDU fills it from the declared datum and UTM zone.',
    }
  }
  if (hemisphere !== 'N' && hemisphere !== 'S') {
    return {
      ok: false,
      message: `The project's stored hemisphere "${hemisphere}" is not N or S. Re-declare the reference system in Project Settings.`,
    }
  }

  let code: string
  try {
    code = horizontalCrsFor(datum, zone, hemisphere)
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }
  }

  const resolved = resolveDeclaredReference(code)
  if (!resolved.ok) return resolved
  return { ok: true, reference: resolved.reference, source: 'project-settings' }
}
