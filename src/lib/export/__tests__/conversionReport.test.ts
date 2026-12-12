import { generateIFC4, generateIFC4WithReport } from '@/lib/export/generateIFC'
import { createConversionReport, formatConversionReport, recordOmission } from '@/lib/export/conversionReport'
import type { IFCExportOptions } from '@/types/ifc'

const base: IFCExportOptions = {
  projectName: 'Synthetic Parcel',
  coordinateSystem: 'UTM_37S',
  epsgCode: 21037,
  datum: 'Arc 1960',
  controlPoints: [
    { id: 'cp1', label: 'BP1', easting: 500000, northing: 9900000 },
    { id: 'cp2', label: 'BP2', easting: 500100, northing: 9900000 },
  ],
  parcels: [
    {
      id: 'parcel-1',
      label: 'Plot 1',
      vertices: [
        { easting: 500000, northing: 9900000 },
        { easting: 500100, northing: 9900000 },
        { easting: 500100, northing: 9900100 },
      ],
    },
  ],
}

describe('conversion report', () => {
  it('is empty and formats to nothing when every entity converts', () => {
    const { conversionReport } = generateIFC4WithReport({
      ...base,
      traverseLines: [{ fromPoint: 'BP1', toPoint: 'BP2' }],
    })
    expect(conversionReport.omittedCount).toBe(0)
    expect(formatConversionReport(conversionReport)).toBe('')
  })

  it('reports a traverse line whose endpoint is missing instead of dropping it', () => {
    const { content, conversionReport } = generateIFC4WithReport({
      ...base,
      traverseLines: [
        { fromPoint: 'BP1', toPoint: 'BP2' },
        { fromPoint: 'BP1', toPoint: 'UNKNOWN' },
      ],
    })
    expect(content).toContain('END-ISO-10303-21;')
    expect(conversionReport.omittedCount).toBe(1)
    expect(conversionReport.omissions[0].entity).toBe('traverse line BP1 → UNKNOWN')
    expect(conversionReport.omissions[0].reason).toMatch(/UNKNOWN/)
  })

  it('reports a degenerate parcel', () => {
    const { conversionReport } = generateIFC4WithReport({
      ...base,
      parcels: [{ id: 'bad', label: 'Bad', vertices: [{ easting: 0, northing: 0 }, { easting: 1, northing: 1 }] }],
    })
    expect(conversionReport.omissions[0].entity).toBe('parcel bad')
    expect(conversionReport.omissions[0].reason).toMatch(/at least 3/)
  })

  it('keeps generateIFC4 returning only the string', () => {
    expect(typeof generateIFC4(base)).toBe('string')
  })

  it('accumulates multiple omissions with a stable count', () => {
    const report = createConversionReport()
    recordOmission(report, 'a', 'first')
    recordOmission(report, 'b', 'second')
    expect(report.omittedCount).toBe(2)
    expect(formatConversionReport(report)).toMatch(/2 entities were not converted/)
  })
})
