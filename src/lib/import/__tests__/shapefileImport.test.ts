import JSZip from 'jszip'
import { importShapefile, importShapefileZip, parseDbf } from '@/lib/import/shapefileImport'
import { generateShapefilePackage } from '@/lib/export/shapefile'
import type { ShapefileData } from '@/types/submission'

const data: ShapefileData = {
  beacons: [
    { station: 'BM1', easting: 500000.25, northing: 9840000.5, elevation: 1700.125, beacon_class: 'CONTROL', description: 'Bench mark' },
    { station: 'BM2', easting: 500200.75, northing: 9840200.25, elevation: 1701.5, beacon_class: 'CONTROL' },
  ],
  boundaries: [
    {
      from: 'BM1', to: 'BM2',
      from_easting: 500000.25, from_northing: 9840000.5,
      to_easting: 500200.75, to_northing: 9840200.25,
      bearing: "045°00'00.00\"", distance: 282.84,
    },
  ],
  parcels: [
    {
      id: 'PARCEL_1', lr_number: 'LR-1', area_sqm: 1000.5, area_ha: 0.1001,
      coordinates: [[500000, 9840000], [500200, 9840000], [500200, 9840200], [500000, 9840200]],
    },
  ],
  projection: { zone: 37, hemisphere: 'S', datum: 'WGS 84', ellipsoid: 'WGS 84' },
}

/** Build a minimal valid .shp from record contents (mirrors the ESRI layout). */
function buildShp(shapeType: number, contents: ArrayBuffer[]): Uint8Array {
  const total = 100 + contents.reduce((sum, c) => sum + 8 + c.byteLength, 0)
  const buffer = new ArrayBuffer(total)
  const view = new DataView(buffer)
  view.setInt32(0, 9994, false)
  view.setInt32(24, total / 2, false)
  view.setInt32(28, 1000, true)
  view.setInt32(32, shapeType, true)
  let offset = 100
  contents.forEach((content, index) => {
    view.setInt32(offset, index + 1, false)
    view.setInt32(offset + 4, content.byteLength / 2, false)
    new Uint8Array(buffer, offset + 8, content.byteLength).set(new Uint8Array(content))
    offset += 8 + content.byteLength
  })
  return new Uint8Array(buffer)
}

/** Polygon record with the given rings (already oriented by the caller). */
function polygonContent(rings: number[][][]): ArrayBuffer {
  const numPoints = rings.reduce((sum, ring) => sum + ring.length, 0)
  const buffer = new ArrayBuffer(44 + rings.length * 4 + numPoints * 16)
  const view = new DataView(buffer)
  view.setInt32(0, 5, true)
  for (let i = 0; i < 4; i += 1) view.setFloat64(4 + i * 8, 0, true) // bbox (unused by the importer)
  view.setInt32(36, rings.length, true)
  view.setInt32(40, numPoints, true)
  let partStart = 0
  rings.forEach((ring, index) => {
    view.setInt32(44 + index * 4, partStart, true)
    partStart += ring.length
  })
  let pointOffset = 44 + rings.length * 4
  for (const ring of rings) {
    for (const [x, y] of ring) {
      view.setFloat64(pointOffset, x, true)
      view.setFloat64(pointOffset + 8, y, true)
      pointOffset += 16
    }
  }
  return buffer
}

/** dBASE III table fixture with arbitrary field names. */
function buildDbf(fields: Array<{ name: string; type: string; length: number }>, rows: string[][]): Uint8Array {
  const headerSize = 32 + fields.length * 32 + 1
  const recordSize = 1 + fields.reduce((sum, f) => sum + f.length, 0)
  const buffer = new ArrayBuffer(headerSize + rows.length * recordSize + 1)
  const view = new DataView(buffer)
  view.setUint8(0, 0x03)
  view.setUint32(4, rows.length, true)
  view.setUint16(8, headerSize, true)
  view.setUint16(10, recordSize, true)
  fields.forEach((field, index) => {
    const offset = 32 + index * 32
    for (let i = 0; i < field.name.length; i += 1) view.setUint8(offset + i, field.name.charCodeAt(i))
    view.setUint8(offset + 11, field.type.charCodeAt(0))
    view.setUint8(offset + 16, field.length)
  })
  view.setUint8(headerSize - 1, 0x0d)
  let offset = headerSize
  for (const row of rows) {
    view.setUint8(offset, 0x20)
    offset += 1
    fields.forEach((field, index) => {
      const text = (row[index] ?? '').padEnd(field.length, ' ').slice(0, field.length)
      for (let i = 0; i < field.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
      offset += field.length
    })
  }
  view.setUint8(offset, 0x1a)
  return new Uint8Array(buffer)
}

describe('Shapefile import round-trips the exporter', () => {
  const pkg = generateShapefilePackage(data)

  it('re-reads exported beacon points with their attributes', () => {
    const report = importShapefile({ shp: new Uint8Array(pkg.beacons.shp), dbf: new Uint8Array(pkg.beacons.dbf), prj: pkg.prj })
    expect(report.errors).toEqual([])
    expect(report.features).toHaveLength(2)
    expect(report.features[0].geometry).toEqual({ type: 'Point', coordinates: [500000.25, 9840000.5] })
    expect(report.features[0].properties).toMatchObject({
      STATION: 'BM1',
      CLASS: 'CONTROL',
      ELEV: 1700.125,
      DESC: 'Bench mark',
    })
    expect(report.metadata.prj).toContain('PROJCS')
  })

  it('re-reads exported boundary lines', () => {
    const report = importShapefile({ shp: new Uint8Array(pkg.boundaries.shp), dbf: new Uint8Array(pkg.boundaries.dbf) })
    expect(report.errors).toEqual([])
    expect(report.features).toHaveLength(1)
    expect(report.features[0].geometry.type).toBe('LineString')
    expect(report.features[0].properties).toMatchObject({ FROM: 'BM1', TO: 'BM2', DIST: 282.84 })
  })

  it('re-reads exported parcels as closed polygons', () => {
    const report = importShapefile({ shp: new Uint8Array(pkg.parcels.shp), dbf: new Uint8Array(pkg.parcels.dbf) })
    expect(report.errors).toEqual([])
    expect(report.features).toHaveLength(1)
    const geometry = report.features[0].geometry
    expect(geometry.type).toBe('Polygon')
    if (geometry.type === 'Polygon') {
      const ring = geometry.coordinates[0]
      expect(ring.length).toBe(5)
      expect(ring[0]).toEqual(ring[ring.length - 1])
    }
    expect(report.features[0].properties).toMatchObject({ PARCEL_ID: 'PARCEL_1', LR_NO: 'LR-1' })
  })
})

describe('Shapefile ZIP import', () => {
  it('reads the .shp/.dbf/.prj sidecars from a ZIP', async () => {
    const pkg = generateShapefilePackage(data)
    const zip = new JSZip()
    zip.file('survey/beacons.shp', new Uint8Array(pkg.beacons.shp))
    zip.file('survey/beacons.dbf', new Uint8Array(pkg.beacons.dbf))
    zip.file('survey/beacons.prj', pkg.prj)
    const bytes = await zip.generateAsync({ type: 'uint8array' })

    const report = await importShapefileZip(bytes)
    expect(report.errors).toEqual([])
    expect(report.features).toHaveLength(2)
    expect(report.metadata.prj).toContain('PROJCS')
  })

  it('reports a ZIP that contains no shapefile', async () => {
    const zip = new JSZip()
    zip.file('readme.txt', 'nothing here')
    const report = await importShapefileZip(await zip.generateAsync({ type: 'uint8array' }))
    expect(report.errors.join(' ')).toMatch(/no \.shp/i)
  })
})

describe('Shapefile polygon holes and attribute preservation', () => {
  it('associates a counter-clockwise hole with its clockwise exterior', () => {
    const exterior = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]
    const hole = [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]
    const shp = buildShp(5, [polygonContent([exterior, hole])])
    const dbf = buildDbf(
      [{ name: 'NAME', type: 'C', length: 10 }, { name: 'CUSTOM_ATTR', type: 'C', length: 20 }],
      [['PARCEL-A', 'kept-verbatim']],
    )
    const report = importShapefile({ shp, dbf })
    expect(report.errors).toEqual([])
    expect(report.features).toHaveLength(1)
    const geometry = report.features[0].geometry
    expect(geometry.type).toBe('Polygon')
    if (geometry.type === 'Polygon') expect(geometry.coordinates).toHaveLength(2)
    expect(report.features[0].properties).toEqual({ NAME: 'PARCEL-A', CUSTOM_ATTR: 'kept-verbatim' })
  })

  it('reads every dBASE field, including unknown ones', () => {
    const dbf = buildDbf(
      [{ name: 'OWNER', type: 'C', length: 12 }, { name: 'AREA', type: 'N', length: 10 }],
      [['Co-owner', '  42.500']],
    )
    const parsed = parseDbf(dbf)
    expect(parsed.fields.map((f) => f.name)).toEqual(['OWNER', 'AREA'])
    expect(parsed.records[0]).toEqual({ OWNER: 'Co-owner', AREA: 42.5 })
  })
})

describe('Shapefile import rejects malformed input', () => {
  it('rejects a file without the ESRI file code', () => {
    const report = importShapefile({ shp: new Uint8Array(120) })
    expect(report.errors.join(' ')).toMatch(/file code is not 9994/i)
  })

  it('rejects a truncated record instead of reading past the file end', () => {
    const shp = buildShp(1, [(() => {
      const content = new ArrayBuffer(20)
      const view = new DataView(content)
      view.setInt32(0, 1, true)
      view.setFloat64(4, 1, true)
      view.setFloat64(12, 2, true)
      return content
    })()])
    const truncated = shp.slice(0, shp.byteLength - 5)
    // Patch the declared file length to the truncated size so the header passes.
    new DataView(truncated.buffer).setInt32(24, truncated.byteLength / 2, false)
    const report = importShapefile({ shp: truncated })
    expect(report.errors.join(' ')).toMatch(/beyond the file end|truncated/i)
  })

  it('reports an unsupported shape type instead of dropping it', () => {
    const content = new ArrayBuffer(8)
    new DataView(content).setInt32(0, 31, true) // MultiPatch
    const report = importShapefile({ shp: buildShp(31, [content]) })
    expect(report.skipped[0].reason).toMatch(/Unsupported shape type 31/)
    expect(report.warnings.join(' ')).toMatch(/shape type 31 is not supported/i)
  })
})
