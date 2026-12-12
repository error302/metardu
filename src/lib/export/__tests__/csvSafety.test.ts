import { csvField, csvTextCell, neutralizeCsvFormula } from '@/lib/export/csvSafety'
import { toCSV } from '@/lib/export/helpers'
import { exportGenericCSV, exportTopconCSV, exportTrimbleCSV } from '@/lib/export/machineControlExport'
import { buildBeaconCoordinatesCsv } from '@/lib/generators/beaconCoordinateCsv'
import { buildCoordinateScheduleCsv } from '@/lib/export/coordinateScheduleCsv'
import { buildPhotoIndexCsv } from '@/lib/generators/clientPackageExtras'
import { exportShapefileCSV } from '@/lib/export/civilHandoff'

describe('CSV formula-injection defence', () => {
  it('prefixes every formula trigger with an explicit text marker', () => {
    expect(neutralizeCsvFormula('=1+1')).toBe("'=1+1")
    expect(neutralizeCsvFormula('+SUM(A1)')).toBe("'+SUM(A1)")
    expect(neutralizeCsvFormula('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(neutralizeCsvFormula('-1+2')).toBe("'-1+2")
    expect(neutralizeCsvFormula('\tcmd')).toBe("'\tcmd")
  })

  it('keeps ordinary text and signed numbers unchanged', () => {
    expect(neutralizeCsvFormula('Beacon 1')).toBe('Beacon 1')
    expect(neutralizeCsvFormula('-12.5')).toBe('-12.5')
    expect(neutralizeCsvFormula('')).toBe('')
  })

  it('quotes a neutralised text cell and doubles embedded quotes', () => {
    expect(csvTextCell('=cmd|"x"')).toBe(`"'=cmd|""x"""`)
    expect(csvField('=cmd')).toBe("'=cmd")
    expect(csvField('plain')).toBe('plain')
  })

  it('neutralises every cell produced by the shared toCSV helper', () => {
    const csv = toCSV(['name', 'value'], [['=HYPERLINK("http://evil")', '-3.5']])
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`)
    expect(csv).toContain('-3.5')
  })
})

describe('machine-control CSV exporters', () => {
  const points = [{
    name: '=cmd|calc',
    easting: 500000.1234,
    northing: 9900000.5678,
    elevation: 1200.5,
    code: '@SUM(1)',
    description: '-2+3',
  }]

  it.each([
    ['Trimble', exportTrimbleCSV],
    ['Topcon', exportTopconCSV],
    ['Generic', exportGenericCSV],
  ])('%s CSV neutralises formula cells and keeps coordinates', (_label, exporter) => {
    const csv = exporter(points)
    expect(csv).not.toMatch(/(^|,)=cmd/m)
    expect(csv).toContain("'=cmd|calc")
    expect(csv).toContain("'@SUM(1)")
    expect(csv).toContain('500000.1234')
    expect(csv).toContain('9900000.5678')
  })

  it('neutralises a description in the formats that carry one', () => {
    expect(exportTrimbleCSV(points)).toContain("'-2+3")
    expect(exportGenericCSV(points)).toContain("'-2+3")
  })
})

describe('beacon coordinate CSV', () => {
  it('neutralises beacon, monument and status text without touching coordinates', () => {
    const csv = buildBeaconCoordinatesCsv([{
      station: '=BP1',
      easting: -1234.5,
      northing: 9900000,
      elevation: 1200,
      monument: '+CONCRETE',
      markStatus: '@FOUND',
    }])
    const [header, row] = csv.split('\r\n')
    expect(header).toBe('Beacon_ID,Easting,Northing,Elevation,Beacon_Type,Status')
    expect(row).toContain("'=BP1")
    expect(row).toContain("-1234.500")
    expect(row).toContain("'+CONCRETE")
    expect(row).toContain("'@FOUND")
  })

  it('fails closed on a non-finite coordinate', () => {
    expect(() => buildBeaconCoordinatesCsv([{ station: 'B1', easting: NaN, northing: 1 }]))
      .toThrow(/non-finite coordinate/)
  })
})

describe('coordinate schedule CSV', () => {
  it('neutralises a point name but preserves signed coordinates', () => {
    const csv = buildCoordinateScheduleCsv([
      { name: '=cmd', easting: -500000.25, northing: 9900000, elevation: null, is_control: true },
    ])
    const [, row] = csv.split('\r\n')
    expect(row.startsWith(`"'=cmd"`)).toBe(true)
    expect(row).toContain('-500000.2500')
    expect(row).toContain('control')
  })

  it('fails closed on a non-finite coordinate', () => {
    expect(() => buildCoordinateScheduleCsv([{ name: 'P1', easting: Infinity, northing: 0 }]))
      .toThrow(/non-finite coordinate/)
  })
})

describe('civil handoff CSV', () => {
  it('neutralises a point name that starts with a formula trigger', () => {
    const csv = exportShapefileCSV(
      [{ name: '=cmd', easting: 500000, northing: 9900000, elevation: 1200, is_control: false }],
      37,
      'S',
      'Arc 1960',
    )
    expect(csv).toContain("'=cmd")
    expect(csv).not.toMatch(/,=cmd/)
  })
})

describe('photo index CSV', () => {
  it('neutralises a caption that starts with a formula trigger', () => {
    const csv = buildPhotoIndexCsv([{
      originalName: '=photo.jpg',
      description: '@danger',
      included: false,
      reason: '+no file',
    }])
    expect(csv).toContain(`"'=photo.jpg"`)
    expect(csv).toContain(`"'@danger"`)
    expect(csv).toContain(`"'+no file"`)
  })
})
