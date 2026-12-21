import { importGeoPackage } from '@/lib/import/geopackageImport'

function sqliteBytes(extra = ''): Uint8Array {
  const header = 'SQLite format 3\0'
  const body = `${header}${extra}`
  return new TextEncoder().encode(body)
}

describe('GeoPackage import adapter', () => {
  it('rejects a file that is not a SQLite database', () => {
    const report = importGeoPackage(new TextEncoder().encode('this is not a sqlite database file'))
    expect(report.sourceFormat).toBe('geopackage')
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/Not a GeoPackage/i)
  })

  it('rejects a SQLite database without gpkg_contents', () => {
    const report = importGeoPackage(sqliteBytes('some other table'))
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/gpkg_contents/i)
  })

  it('reports an explicit unsupported error for a valid GeoPackage header', () => {
    const report = importGeoPackage(sqliteBytes('gpkg_contents'))
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/not yet implemented/i)
    expect(report.warnings.join(' ')).toMatch(/passes GeoPackage header validation/i)
    expect(report.metadata.byteLength).toBeGreaterThan(0)
  })
})
