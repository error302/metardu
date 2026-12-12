/**
 * Structural round-trip tests for the hand-rolled shapefile writer.
 *
 * These re-read the bytes that generateShapefilePackage() writes instead of
 * snapshotting: SHP/SHX headers and record contents, plus the DBF header,
 * field descriptors and record values.
 */
import { generateShapefilePackage, generatePRJ } from '@/lib/export/shapefile'
import type { ShapefileData } from '@/types/submission'

const data: ShapefileData = {
  beacons: [
    {
      station: 'BM1',
      easting: 500000.25,
      northing: 9840000.5,
      elevation: 1700.125,
      beacon_class: 'CONTROL',
      description: 'Bench mark',
    },
    {
      station: 'BM2',
      easting: 500200.75,
      northing: 9840200.25,
      elevation: 1701.5,
      beacon_class: 'CONTROL',
    },
  ],
  boundaries: [
    {
      from: 'BM1',
      to: 'BM2',
      from_easting: 500000.25,
      from_northing: 9840000.5,
      to_easting: 500200.75,
      to_northing: 9840200.25,
      bearing: "045°00'00.00\"",
      distance: 282.84,
    },
  ],
  parcels: [
    {
      id: 'PARCEL_1',
      lr_number: 'LR-1',
      area_sqm: 1000.5,
      area_ha: 0.1001,
      // Counter-clockwise on purpose: the writer must orient the ring clockwise.
      coordinates: [
        [500000, 9840000],
        [500200, 9840000],
        [500200, 9840200],
        [500000, 9840200],
      ],
    },
  ],
  projection: { zone: 37, hemisphere: 'S', datum: 'WGS 84', ellipsoid: 'WGS 84' },
}

function readHeader(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  return {
    fileCode: view.getInt32(0, false),
    fileLengthWords: view.getInt32(24, false),
    version: view.getInt32(28, true),
    shapeType: view.getInt32(32, true),
    bbox: [
      view.getFloat64(36, true),
      view.getFloat64(44, true),
      view.getFloat64(52, true),
      view.getFloat64(60, true),
    ] as [number, number, number, number],
    byteLength: buffer.byteLength,
  }
}

function readRecord(buffer: ArrayBuffer, recordOffset: number) {
  const view = new DataView(buffer)
  const recordNumber = view.getInt32(recordOffset, false)
  const contentLengthWords = view.getInt32(recordOffset + 4, false)
  return {
    recordNumber,
    contentLengthWords,
    contentOffset: recordOffset + 8,
    view,
  }
}

function readDbf(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const recordCount = view.getUint32(4, true)
  const headerSize = view.getUint16(8, true)
  const recordSize = view.getUint16(10, true)

  const fields: Array<{ name: string; type: string; length: number; decimals: number }> = []
  const fieldCount = (headerSize - 32 - 1) / 32
  for (let index = 0; index < fieldCount; index++) {
    const offset = 32 + index * 32
    let name = ''
    for (let i = 0; i < 11; i++) {
      const code = view.getUint8(offset + i)
      if (code === 0) break
      name += String.fromCharCode(code)
    }
    fields.push({
      name,
      type: String.fromCharCode(view.getUint8(offset + 11)),
      length: view.getUint8(offset + 16),
      decimals: view.getUint8(offset + 17),
    })
  }

  const records: Array<Record<string, string>> = []
  for (let record = 0; record < recordCount; record++) {
    let offset = headerSize + record * recordSize
    expect(view.getUint8(offset)).toBe(0x20) // not deleted
    offset += 1
    const values: Record<string, string> = {}
    for (const field of fields) {
      let value = ''
      for (let i = 0; i < field.length; i++) value += String.fromCharCode(view.getUint8(offset + i))
      values[field.name] = value.trim()
      offset += field.length
    }
    records.push(values)
  }

  return { recordCount, headerSize, recordSize, fields, records }
}

describe('shapefile writer structure', () => {
  const pkg = generateShapefilePackage(data)

  it('writes a WGS 84 UTM .prj and fails closed on an undeclared datum', () => {
    expect(pkg.prj).toContain('PROJCS["WGS 84 / UTM zone 37S"')
    expect(pkg.prj).toContain('PARAMETER["central_meridian",39]')
    expect(() =>
      generatePRJ({ zone: 37, hemisphere: 'S', datum: '', ellipsoid: 'WGS 84' })
    ).toThrow(/datum/i)
  })

  describe('point layer', () => {
    const header = readHeader(pkg.beacons.shp)

    it('has a valid main header with the real bounding box', () => {
      expect(header.fileCode).toBe(9994)
      expect(header.version).toBe(1000)
      expect(header.shapeType).toBe(1)
      expect(header.fileLengthWords * 2).toBe(header.byteLength)
      expect(header.bbox).toEqual([500000.25, 9840000.5, 500200.75, 9840200.25])
    })

    it('has matching SHX entries and point record contents', () => {
      const shxHeader = readHeader(pkg.beacons.shx)
      expect(shxHeader.fileLengthWords * 2).toBe(pkg.beacons.shx.byteLength)
      expect(shxHeader.shapeType).toBe(1)

      const shxView = new DataView(pkg.beacons.shx)
      const expected = [
        [500000.25, 9840000.5],
        [500200.75, 9840200.25],
      ]

      expected.forEach(([x, y], index) => {
        const record = readRecord(pkg.beacons.shp, 100 + index * 28)
        expect(record.recordNumber).toBe(index + 1)
        expect(record.contentLengthWords).toBe(10)
        expect(record.view.getInt32(record.contentOffset, true)).toBe(1)
        expect(record.view.getFloat64(record.contentOffset + 4, true)).toBeCloseTo(x, 9)
        expect(record.view.getFloat64(record.contentOffset + 12, true)).toBeCloseTo(y, 9)

        expect(shxView.getInt32(100 + index * 8, false)).toBe((100 + index * 28) / 2)
        expect(shxView.getInt32(104 + index * 8, false)).toBe(10)
      })
    })

    it('writes DBF field descriptors and all record values', () => {
      const dbf = readDbf(pkg.beacons.dbf)
      expect(dbf.recordCount).toBe(2)
      expect(dbf.fields.map((field) => [field.name, field.type])).toEqual([
        ['STATION', 'C'],
        ['CLASS', 'C'],
        ['ELEV', 'N'],
        ['DESC', 'C'],
      ])
      expect(dbf.headerSize).toBe(32 + 4 * 32 + 1)
      expect(dbf.recordSize).toBe(1 + 50 + 20 + 12 + 50)
      expect(dbf.records[0]).toEqual({
        STATION: 'BM1',
        CLASS: 'CONTROL',
        ELEV: '1700.125',
        DESC: 'Bench mark',
      })
      expect(dbf.records[1].STATION).toBe('BM2')
      expect(dbf.records[1].ELEV).toBe('1701.500')
    })
  })

  describe('polyline layer', () => {
    const header = readHeader(pkg.boundaries.shp)

    it('has a valid header and a complete PolyLine record', () => {
      expect(header.shapeType).toBe(3)
      expect(header.fileLengthWords * 2).toBe(header.byteLength)
      expect(header.bbox).toEqual([500000.25, 9840000.5, 500200.75, 9840200.25])

      const record = readRecord(pkg.boundaries.shp, 100)
      const at = record.contentOffset
      expect(record.view.getInt32(at, true)).toBe(3) // PolyLine
      expect(record.view.getInt32(at + 36, true)).toBe(1) // numParts
      expect(record.view.getInt32(at + 40, true)).toBe(2) // numPoints
      expect(record.view.getInt32(at + 44, true)).toBe(0) // part start
      expect(record.view.getFloat64(at + 48, true)).toBeCloseTo(500000.25, 9)
      expect(record.view.getFloat64(at + 56, true)).toBeCloseTo(9840000.5, 9)
      expect(record.view.getFloat64(at + 64, true)).toBeCloseTo(500200.75, 9)
      expect(record.view.getFloat64(at + 72, true)).toBeCloseTo(9840200.25, 9)

      // content: 4 + 32 + 4 + 4 + 1*4 + 2*16 = 80 bytes = 40 words
      expect(record.contentLengthWords).toBe(40)
      expect(readHeader(pkg.boundaries.shx).shapeType).toBe(3)
    })

    it('writes the boundary DBF', () => {
      const dbf = readDbf(pkg.boundaries.dbf)
      expect(dbf.recordCount).toBe(1)
      expect(dbf.fields.map((field) => field.name)).toEqual(['FROM', 'TO', 'BEARING', 'DIST'])
      expect(dbf.records[0].FROM).toBe('BM1')
      expect(dbf.records[0].TO).toBe('BM2')
      expect(dbf.records[0].DIST).toBe('282.840')
    })
  })

  describe('polygon layer', () => {
    const header = readHeader(pkg.parcels.shp)

    it('has a valid header and a closed, clockwise exterior ring', () => {
      expect(header.shapeType).toBe(5)
      expect(header.fileLengthWords * 2).toBe(header.byteLength)

      const record = readRecord(pkg.parcels.shp, 100)
      const at = record.contentOffset
      expect(record.view.getInt32(at, true)).toBe(5) // Polygon
      expect(record.view.getInt32(at + 36, true)).toBe(1) // numParts
      const numPoints = record.view.getInt32(at + 40, true)
      expect(numPoints).toBe(5) // 4 vertices + closing point
      expect(record.view.getInt32(at + 44, true)).toBe(0) // part start

      const points: Array<[number, number]> = []
      for (let i = 0; i < numPoints; i++) {
        points.push([
          record.view.getFloat64(at + 48 + i * 16, true),
          record.view.getFloat64(at + 56 + i * 16, true),
        ])
      }
      expect(points[0]).toEqual(points[numPoints - 1])

      let signedArea = 0
      for (let i = 0; i < points.length - 1; i++) {
        signedArea += points[i][0] * points[i + 1][1] - points[i + 1][0] * points[i][1]
      }
      expect(signedArea).toBeLessThan(0) // clockwise exterior ring
    })

    it('writes the parcel DBF', () => {
      const dbf = readDbf(pkg.parcels.dbf)
      expect(dbf.recordCount).toBe(1)
      expect(dbf.fields.map((field) => field.name)).toEqual(['PARCEL_ID', 'LR_NO', 'AREA_SQM', 'AREA_HA'])
      expect(dbf.records[0]).toEqual({
        PARCEL_ID: 'PARCEL_1',
        LR_NO: 'LR-1',
        AREA_SQM: '1000.500',
        AREA_HA: '0.1001',
      })
    })

    it('refuses a polygon with fewer than 3 vertices instead of writing an empty record', () => {
      expect(() =>
        generateShapefilePackage({
          ...data,
          parcels: [{ id: 'BAD', area_sqm: 0, area_ha: 0, coordinates: [[0, 0], [1, 1]] }],
        })
      ).toThrow(/fewer than 3/i)
    })
  })
})
