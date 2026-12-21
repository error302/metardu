/** @jest-environment node */
import path from 'node:path'
import initSqlJs from 'sql.js'
import { importGeoPackage, type SqlJsStaticLike } from '@/lib/import/geopackageImport'
import { geometryReportToFieldPoints } from '@/lib/import/kmlGpxFieldImport'
import { fieldToFinish, KENYA_FIELD_CODE_TABLE } from '@/lib/engine/fieldToFinish'

let SQL: SqlJsStaticLike

beforeAll(async () => {
  SQL = await initSqlJs({
    locateFile: file => path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
  })
})

function sqliteBytes(extra = ''): Uint8Array {
  const header = 'SQLite format 3\0'
  const body = `${header}${extra}`
  return new TextEncoder().encode(body)
}

function wkbHeader(byteLength: number): DataView {
  return new DataView(new ArrayBuffer(byteLength))
}

function wkbPoint(x: number, y: number): Uint8Array {
  const view = wkbHeader(21)
  view.setUint8(0, 1)
  view.setUint32(1, 1, true)
  view.setFloat64(5, x, true)
  view.setFloat64(13, y, true)
  return new Uint8Array(view.buffer)
}

function wkbLineString(points: Array<[number, number]>): Uint8Array {
  const view = wkbHeader(9 + points.length * 16)
  view.setUint8(0, 1)
  view.setUint32(1, 2, true)
  view.setUint32(5, points.length, true)
  points.forEach(([x, y], i) => {
    view.setFloat64(9 + i * 16, x, true)
    view.setFloat64(17 + i * 16, y, true)
  })
  return new Uint8Array(view.buffer)
}

function wkbPolygon(rings: Array<Array<[number, number]>>): Uint8Array {
  const pointCount = rings.reduce((total, ring) => total + ring.length, 0)
  const view = wkbHeader(9 + rings.length * 4 + pointCount * 16)
  let offset = 0
  view.setUint8(offset, 1); offset += 1
  view.setUint32(offset, 3, true); offset += 4
  view.setUint32(offset, rings.length, true); offset += 4
  for (const ring of rings) {
    view.setUint32(offset, ring.length, true); offset += 4
    for (const [x, y] of ring) {
      view.setFloat64(offset, x, true); offset += 8
      view.setFloat64(offset, y, true); offset += 8
    }
  }
  return new Uint8Array(view.buffer)
}

function gpkgBlob(wkb: Uint8Array, srsId = 4326): Uint8Array {
  const blob = new Uint8Array(8 + wkb.length)
  blob[0] = 0x47
  blob[1] = 0x50
  blob[2] = 0
  blob[3] = 1 // little-endian header, no envelope, not empty
  new DataView(blob.buffer).setInt32(4, srsId, true)
  blob.set(wkb, 8)
  return blob
}

function buildGeoPackage(options: {
  srsId?: number
  rows?: Array<{ geom: Uint8Array; name: string; code: string | null; elevation: number | null }>
  geometryType?: string
} = {}): Uint8Array {
  const srsId = options.srsId ?? 4326
  const db = new SQL.Database()
  db.exec(`CREATE TABLE gpkg_spatial_ref_sys (
    srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
    organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT
  )`)
  db.run('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)', ['WGS 84', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84"]', ''])
  db.run('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)', ['Arc 1960 / UTM 37S', 21037, 'EPSG', 21037, 'PROJCS["Arc 1960 / UTM 37S"]', ''])
  db.run('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)', ['Web Mercator', 3857, 'EPSG', 3857, 'PROJCS["WGS 84 / Pseudo-Mercator"]', ''])
  db.exec(`CREATE TABLE gpkg_contents (
    table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE,
    description TEXT DEFAULT '', last_change DATETIME NOT NULL, min_x DOUBLE, min_y DOUBLE,
    max_x DOUBLE, max_y DOUBLE, srs_id INTEGER
  )`)
  db.exec(`CREATE TABLE gpkg_geometry_columns (
    table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
    srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL
  )`)
  db.exec(`CREATE TABLE features (
    fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, name TEXT, code TEXT, elevation REAL
  )`)
  db.run(
    'INSERT INTO gpkg_contents (table_name, data_type, identifier, last_change, srs_id) VALUES (?,?,?,?,?)',
    ['features', 'features', 'Field Features', '2026-01-01T00:00:00.000Z', srsId]
  )
  db.run(
    'INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,?,?)',
    ['features', 'geom', options.geometryType ?? 'GEOMETRY', srsId, 0, 0]
  )
  const rows = options.rows ?? [
    {
      geom: gpkgBlob(wkbPoint(36.82, -1.28), srsId),
      name: 'Beacon B1',
      code: 'BM',
      elevation: 1700.5,
    },
    {
      geom: gpkgBlob(wkbLineString([[36.84, -1.28], [36.85, -1.29], [36.86, -1.28]]), srsId),
      name: 'Fence Line',
      code: null,
      elevation: null,
    },
    {
      geom: gpkgBlob(wkbPolygon([[[36.82, -1.28], [36.83, -1.28], [36.83, -1.29], [36.82, -1.29], [36.82, -1.28]]]), srsId),
      name: 'Building 1',
      code: null,
      elevation: null,
    },
  ]
  for (const row of rows) {
    db.run('INSERT INTO features (geom, name, code, elevation) VALUES (?,?,?,?)', [row.geom, row.name, row.code, row.elevation])
  }
  const bytes = db.export()
  db.close()
  return bytes
}

describe('GeoPackage import reader', () => {
  it('rejects a file that is not a SQLite database', async () => {
    const report = await importGeoPackage(new TextEncoder().encode('this is not a sqlite database file'))
    expect(report.sourceFormat).toBe('geopackage')
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/Not a GeoPackage/i)
  })

  it('rejects a SQLite database without gpkg_contents', async () => {
    const report = await importGeoPackage(sqliteBytes('some other table'))
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/gpkg_contents/i)
  })

  it('reports an explicit error for a corrupt SQLite file that has gpkg_contents text', async () => {
    const report = await importGeoPackage(sqliteBytes('gpkg_contents'), { sqlJs: SQL })
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/Failed to read GeoPackage|not a database/i)
    expect(report.metadata.byteLength).toBeGreaterThan(0)
  })

  it('reads WGS 84 point, line and polygon features with attributes', async () => {
    const report = await importGeoPackage(buildGeoPackage(), { sqlJs: SQL })

    expect(report.errors).toEqual([])
    expect(report.sourceFormat).toBe('geopackage')
    expect(report.features).toHaveLength(3)
    expect(report.metadata.srsId).toBe(4326)
    expect(report.metadata.srsOrganization).toBe('EPSG')
    expect(report.metadata.featureTableCount).toBe(1)

    const point = report.features.find(feature => feature.properties.name === 'Beacon B1')
    expect(point?.id).toBe('features-1')
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [36.82, -1.28] })
    expect(point?.properties.code).toBe('BM')
    expect(point?.properties.elevation).toBe(1700.5)
    expect(point?.properties.fid).toBe(1)
    expect(point?.properties.geom).toBeUndefined()

    const line = report.features.find(feature => feature.properties.name === 'Fence Line')
    expect(line?.geometry.type).toBe('LineString')
    if (line?.geometry.type === 'LineString') expect(line.geometry.coordinates).toHaveLength(3)

    const polygon = report.features.find(feature => feature.properties.name === 'Building 1')
    expect(polygon?.geometry.type).toBe('Polygon')
    if (polygon?.geometry.type === 'Polygon') {
      expect(polygon.geometry.coordinates).toHaveLength(1)
      expect(polygon.geometry.coordinates[0]).toHaveLength(5)
    }
  })

  it('projects EPSG:4326 features to UTM 37S for field-to-finish linework', async () => {
    const report = await importGeoPackage(buildGeoPackage(), { sqlJs: SQL })
    const converted = geometryReportToFieldPoints(report, KENYA_FIELD_CODE_TABLE)
    expect(converted.errors).toEqual([])
    expect(converted.coordinateNote).toMatch(/EPSG:4326/i)
    const beacon = converted.points.find(point => point.name === 'Beacon B1')
    expect(beacon?.easting).toBeGreaterThan(100000)
    expect(beacon?.northing).toBeGreaterThan(9000000)
    expect(beacon?.elevation).toBe(1700.5)
  })

  it('keeps EPSG:21037 projected coordinates and generates field-to-finish linework', async () => {
    const report = await importGeoPackage(
      buildGeoPackage({
        srsId: 21037,
        rows: [
          { geom: gpkgBlob(wkbPoint(268000, 9858000), 21037), name: 'Beacon', code: 'BM', elevation: null },
          {
            geom: gpkgBlob(wkbPolygon([[[268000, 9858000], [268100, 9858000], [268100, 9858100], [268000, 9858100], [268000, 9858000]]]), 21037),
            name: 'Building 1',
            code: null,
            elevation: null,
          },
        ],
      }),
      { sqlJs: SQL }
    )

    expect(report.errors).toEqual([])
    expect(report.metadata.srsId).toBe(21037)
    const converted = geometryReportToFieldPoints(report, KENYA_FIELD_CODE_TABLE)
    expect(converted.coordinateNote).toMatch(/EPSG:21037/i)
    const beacon = converted.points.find(point => point.name === 'Beacon')
    expect(beacon?.easting).toBe(268000)
    expect(beacon?.northing).toBe(9858000)

    const f2f = fieldToFinish(converted.points, { codeTable: KENYA_FIELD_CODE_TABLE })
    expect(f2f.summary.featuresGenerated).toBe(1)
    expect(f2f.features[0].isClosed).toBe(true)
    expect(f2f.features[0].areaSqm).toBeCloseTo(10000, 3)
  })

  it('skips feature tables with unsupported SRS values and reports the reason', async () => {
    const report = await importGeoPackage(buildGeoPackage({ srsId: 3857 }), { sqlJs: SQL })
    expect(report.features).toEqual([])
    expect(report.errors.join(' ')).toMatch(/unsupported SRS srs_id=3857/i)
  })

  it('reports invalid geometry and keeps valid rows in the same table', async () => {
    const report = await importGeoPackage(
      buildGeoPackage({
        rows: [
          { geom: new Uint8Array([1, 2, 3]), name: 'Broken', code: null, elevation: null },
          { geom: gpkgBlob(wkbPoint(36.82, -1.28)), name: 'Valid point', code: 'BM', elevation: null },
        ],
      }),
      { sqlJs: SQL }
    )
    expect(report.features).toHaveLength(1)
    expect(report.features[0].properties.name).toBe('Valid point')
    expect(report.skipped).toHaveLength(1)
    expect(report.errors.join(' ')).toMatch(/GeoPackage "GP" header/i)
  })
})
