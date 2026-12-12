/**
 * International reference declaration.
 *
 * Pins the directive §4.1 / §18-B invariants:
 *  - any CRS registered in the authority can be declared, not only the
 *    Kenyan Arc 1960 zones and WGS 84 UTM;
 *  - axis order and linear unit are explicit metadata, never inferred from
 *    coordinate magnitude;
 *  - a transform that needs an unavailable grid shift is refused instead of
 *    silently falling back to a Helmert approximation.
 */

import {
  CrsError,
  convertLinearLength,
  fromInternalPosition,
  linearUnitToMetres,
  registerCrs,
  registerGridShift,
  toInternalPosition,
  transformPoint,
} from '../projectCrs'
import {
  buildProjectReferenceSystem,
  describeEpsg,
  fromReferenceSystemRow,
  toReferenceSystemRow,
} from '../projectReferenceSystem'
import { jurisdictionDeclarationFor } from '@/lib/country/jurisdiction'
import { readJurisdictionDeclaration } from '../referenceDeclaration'

const UK =
  '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +units=m +no_defs'
const NZTM =
  '+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'

describe('any registered CRS may be declared', () => {
  beforeAll(() => {
    registerCrs(
      {
        code: 'EPSG:27700',
        name: 'OSGB36 / British National Grid',
        datum: 'OSGB36',
        units: 'metres',
        axisOrder: 'easting_northing',
        projected: true,
        gridShift: { grid: 'OSTN15' },
      },
      UK,
    )
    registerCrs(
      {
        code: 'EPSG:2193',
        name: 'NZGD2000 / New Zealand Transverse Mercator 2000',
        datum: 'NZGD2000',
        units: 'metres',
        axisOrder: 'easting_northing',
        projected: true,
      },
      NZTM,
    )
  })

  it('declares a UK national grid instead of forcing Arc 1960 / WGS84 UTM', () => {
    const prs = buildProjectReferenceSystem({ horizontalCrs: 'EPSG:27700' })
    expect(prs.horizontalCrs).toBe('EPSG:27700')
    expect(prs.datum).toBe('OSGB36')
    expect(prs.units).toBe('metres')
    expect(prs.axisOrder).toBe('easting_northing')
    expect(prs.zone).toBeUndefined()
    expect(prs.hemisphere).toBeUndefined()
  })

  it('declares a New Zealand grid and describes it from the registry', () => {
    const prs = buildProjectReferenceSystem({ horizontalCrs: 'EPSG:2193' })
    expect(prs.horizontalName).toMatch(/New Zealand Transverse Mercator/i)
    const description = describeEpsg('EPSG:2193')
    expect(description.datum).toBe('NZGD2000')
    expect(description.units).toBe('metres')
  })

  it('does not infer a CRS from coordinate magnitude', () => {
    // A declaration carries no CRS but looks like a UTM coordinate in notes:
    // magnitude is not evidence, so the declaration is refused.
    expect(() =>
      buildProjectReferenceSystem({ notes: '500000 9950000' }),
    ).toThrow(/Declare the horizontal CRS explicitly/)
    expect(() => buildProjectReferenceSystem({ notes: '500000 9950000' })).toThrow(CrsError)
  })

  it('round-trips a non-Kenyan declaration through the row mapping', () => {
    const record = { prs: buildProjectReferenceSystem({ horizontalCrs: 'EPSG:2193' }) }
    const back = fromReferenceSystemRow(toReferenceSystemRow('project-nz', record, null))
    expect(back?.prs).toEqual(record.prs)
  })
})

describe('axis order metadata', () => {
  it('records that a geographic CRS is latitude-first at the authority', () => {
    expect(describeEpsg('EPSG:4326').axisOrder).toBe('lat_lon')
    expect(toInternalPosition([51.5, -0.1278], 'EPSG:4326')).toEqual([-0.1278, 51.5])
    expect(fromInternalPosition([-0.1278, 51.5], 'EPSG:4326')).toEqual([51.5, -0.1278])
  })

  it('converts a northing/easting authority pair to internal easting/northing', () => {
    registerCrs(
      {
        code: 'TEST:NE-AXIS',
        name: 'Northing-easting test grid',
        datum: 'Synthetic',
        units: 'metres',
        axisOrder: 'northing_easting',
        projected: true,
      },
      '+proj=utm +zone=37 +south +ellps=WGS84 +units=m +no_defs',
    )
    expect(toInternalPosition([1000, 2000], 'TEST:NE-AXIS')).toEqual([2000, 1000])
  })
})

describe('linear units', () => {
  it('converts international and US survey feet exactly', () => {
    expect(convertLinearLength(1, 'international_feet', 'metres')).toBeCloseTo(0.3048, 12)
    expect(convertLinearLength(1, 'us_survey_feet', 'metres')).toBeCloseTo(0.3048006096012192, 12)
    // 3937 US survey feet are exactly 1200 metres.
    expect(linearUnitToMetres(3937, 'us_survey_feet')).toBeCloseTo(1200, 9)
    expect(convertLinearLength(1, 'metres', 'international_feet')).toBeCloseTo(1 / 0.3048, 12)
  })

  it('declares a feet-based CRS with its explicit unit', () => {
    registerCrs(
      {
        code: 'TEST:US-FT',
        name: 'Synthetic US survey foot grid',
        datum: 'NAD83',
        units: 'us_survey_feet',
        axisOrder: 'easting_northing',
        projected: true,
      },
      '+proj=utm +zone=15 +ellps=GRS80 +units=us-ft +no_defs',
    )
    const prs = buildProjectReferenceSystem({ horizontalCrs: 'TEST:US-FT' })
    expect(prs.units).toBe('us_survey_feet')
    const row = toReferenceSystemRow('p', { prs }, null)
    expect(row.units).toBe('us_survey_feet')
  })
})

describe('unavailable grid shift', () => {
  it('refuses a transform that needs OSTN15 rather than using Helmert', () => {
    registerCrs(
      {
        code: 'TEST:OSGB36-OSTN15',
        name: 'OSGB36 with declared OSTN15 requirement',
        datum: 'OSGB36',
        units: 'metres',
        projected: true,
        gridShift: { grid: 'OSTN15' },
      },
      // The definition carries a Helmert fallback: exactly what must never run
      // silently when the grid is unavailable.
      '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy '
        + '+towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs',
    )
    expect(() => transformPoint(400000, -100000, 'TEST:OSGB36-OSTN15', 'EPSG:4326')).toThrow(
      CrsError,
    )
    expect(() => transformPoint(400000, -100000, 'TEST:OSGB36-OSTN15', 'EPSG:4326')).toThrow(
      /OSTN15/,
    )
    expect(() => transformPoint(400000, -100000, 'TEST:OSGB36-OSTN15', 'EPSG:4326')).toThrow(
      /Helmert/,
    )
  })

  it('refuses a nadgrids definition whose grid is not installed', () => {
    registerCrs(
      {
        code: 'TEST:NADGRID-MISSING',
        name: 'Missing NTv2 grid',
        datum: 'Synthetic',
        units: 'metres',
        projected: true,
      },
      '+proj=utm +zone=37 +south +ellps=clrk80 +nadgrids=OSTN15_NTv2_GEOGRAPHIC_GRID +units=m +no_defs',
    )
    expect(() => transformPoint(500000, 9900000, 'TEST:NADGRID-MISSING', 'EPSG:4326')).toThrow(
      /OSTN15_NTv2_GEOGRAPHIC_GRID/,
    )
  })

  it('allows a declared grid once it is registered as installed', () => {
    registerCrs(
      {
        code: 'TEST:GRID-INSTALLED',
        name: 'Grid installed test CRS',
        datum: 'Synthetic',
        units: 'metres',
        projected: true,
        gridShift: { grid: 'TEST-GRID' },
      },
      '+proj=utm +zone=37 +south +ellps=WGS84 +units=m +no_defs',
    )
    registerGridShift('TEST-GRID')
    expect(() => transformPoint(500000, 9900000, 'TEST:GRID-INSTALLED', 'EPSG:4326')).not.toThrow()
  })
})

describe('project jurisdiction differs from account location', () => {
  it('keeps the project reference independent of the account country', () => {
    const accountJurisdiction = jurisdictionDeclarationFor('uk', {
      authorityCitation: 'Account-location example only',
    })
    const projectReference = buildProjectReferenceSystem({ horizontalCrs: 'EPSG:21037' })
    expect(accountJurisdiction.country).toBe('uk')
    expect(projectReference.horizontalCrs).toBe('EPSG:21037')
    expect(projectReference.datum).toBe('Arc 1960')
    // The account location never rewrites the project reference.
    expect(accountJurisdiction.capabilities.reviewedTolerance).toBe('criteria_required')
  })
})

describe('jurisdiction declaration contract', () => {
  const valid = {
    country: 'kenya',
    subJurisdiction: 'Nairobi',
    ruleProfileId: 'ke-cadastral',
    ruleProfileVersion: '2024.1',
    effectiveDate: '2024-01-01',
    authorityCitation: 'Legal Notice 168 of 1994 (Revised 2024)',
    reviewDate: '2026-12-01',
    capabilities: {
      reference: 'supported',
      math: 'supported',
      reviewedTolerance: 'criteria_required',
      reviewedForms: 'reviewed',
      submission: 'not_supported',
      professionalValidation: 'not_supported',
    },
  }

  it('validates a complete declaration and preserves the capability states', () => {
    const parsed = readJurisdictionDeclaration(valid)
    expect(parsed.subJurisdiction).toBe('Nairobi')
    expect(parsed.ruleProfileVersion).toBe('2024.1')
    expect(parsed.capabilities.reviewedForms).toBe('reviewed')
    expect(parsed.capabilities.submission).toBe('not_supported')
  })

  it('rejects an unknown capability state and a malformed date', () => {
    expect(() =>
      readJurisdictionDeclaration({
        ...valid,
        capabilities: { ...valid.capabilities, math: 'approved' },
      }),
    ).toThrow(/capabilities\.math/)
    expect(() =>
      readJurisdictionDeclaration({ ...valid, effectiveDate: '01/01/2024' }),
    ).toThrow(/effectiveDate/)
  })

  it('refuses to accept jurisdiction metadata that has nowhere to persist', () => {
    const prs = buildProjectReferenceSystem({ horizontalCrs: 'EPSG:21037' })
    expect(() =>
      toReferenceSystemRow('p', { prs, jurisdiction: readJurisdictionDeclaration(valid) }, null),
    ).toThrow(/additive migration/)
  })
})
