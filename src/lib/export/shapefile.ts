/**
 * Shapefile Export Module
 * Generates ESRI Shapefile format (.shp, .shx, .dbf, .prj) for GIS import
 * Pure TypeScript implementation - no external dependencies required
 *
 * Layout follows the ESRI Shapefile Technical Description (July 1998):
 *  - .shp: big-endian header/file-length and record headers, little-endian
 *    shape content (shape type, bounding box, parts, points)
 *  - .shx: one offset/content-length pair per record, in 16-bit words
 *  - .dbf: dBASE III table with real field descriptors and fixed-width records
 *
 * Coordinates are written as given (projected metres); the .prj declares the
 * CRS and generatePRJ() fails closed when the datum is undeclared.
 */

import type { ShapefileData, ShapefileBeacon, ShapefileBoundary, ShapefileParcel } from '@/types/submission'

export interface ShapefileBuffers {
  shp: ArrayBuffer
  shx: ArrayBuffer
  dbf: ArrayBuffer
  prj: string
  cpg: string
}

export interface ShapefilePackage {
  beacons: ShapefileBuffers
  boundaries: ShapefileBuffers
  parcels: ShapefileBuffers
  prj: string
}

interface BBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

type XY = [number, number]

const EMPTY_BBOX: BBox = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
const textEncoder = new TextEncoder()

/**
 * Generate the shapefile buffers for every geometry type plus the shared .prj.
 * Exposed for structural tests; generateShapefileZip() packages the result.
 */
export function generateShapefilePackage(data: ShapefileData): ShapefilePackage {
  return {
    beacons: generatePointShapefile(data.beacons),
    boundaries: generatePolylineShapefile(data.boundaries),
    parcels: generatePolygonShapefile(data.parcels),
    prj: generatePRJ(data.projection),
  }
}

/**
 * Generate complete shapefile package from survey data
 */
export async function generateShapefileZip(
  data: ShapefileData
): Promise<Blob> {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()

  const submissionName = `survey_${Date.now()}`
  const folder = zip.folder(submissionName)
  if (!folder) throw new Error('Failed to create zip folder')

  const pkg = generateShapefilePackage(data)

  const add = (buffers: ShapefileBuffers, suffix: string) => {
    folder.file(`${submissionName}_${suffix}.shp`, new Uint8Array(buffers.shp))
    folder.file(`${submissionName}_${suffix}.shx`, new Uint8Array(buffers.shx))
    folder.file(`${submissionName}_${suffix}.dbf`, new Uint8Array(buffers.dbf))
  }

  add(pkg.beacons, 'Beacons')
  add(pkg.boundaries, 'Boundaries')
  add(pkg.parcels, 'Parcels')

  // Projection file (common for all)
  folder.file(`${submissionName}.prj`, pkg.prj)
  folder.file(`${submissionName}.cpg`, 'UTF-8')

  return zip.generateAsync({ type: 'blob' })
}

/**
 * Generate Point Shapefile (for beacons/control points)
 */
function generatePointShapefile(points: ShapefileBeacon[]): ShapefileBuffers {
  const contents = points.map((pt) => {
    const buffer = new ArrayBuffer(20) // shape type + X + Y
    const view = new DataView(buffer)
    view.setInt32(0, 1, true) // Shape type: Point
    view.setFloat64(4, pt.easting, true)
    view.setFloat64(12, pt.northing, true)
    return buffer
  })

  const { shp, shx } = assembleShapefile(
    1,
    contents,
    bboxOfPoints(points.map((pt): XY => [pt.easting, pt.northing]))
  )

  const dbf = createDbf(
    [
      { name: 'STATION', type: 'C', length: 50 },
      { name: 'CLASS', type: 'C', length: 20 },
      { name: 'ELEV', type: 'N', length: 12, decimals: 3 },
      { name: 'DESC', type: 'C', length: 50 },
    ],
    points.map((pt) => ({
      STATION: pt.station,
      CLASS: pt.beacon_class,
      ELEV: formatNumber(pt.elevation, 3),
      DESC: pt.description ?? '',
    }))
  )

  return { shp, shx, dbf, prj: '', cpg: 'UTF-8' }
}

/**
 * Generate Polyline Shapefile (for boundary lines)
 */
function generatePolylineShapefile(lines: ShapefileBoundary[]): ShapefileBuffers {
  const contents = lines.map((line) =>
    polyContent(3, [[
      [line.from_easting, line.from_northing],
      [line.to_easting, line.to_northing],
    ]])
  )

  const allPoints: XY[] = lines.flatMap((line): XY[] => [
    [line.from_easting, line.from_northing],
    [line.to_easting, line.to_northing],
  ])

  const { shp, shx } = assembleShapefile(3, contents, bboxOfPoints(allPoints))

  const dbf = createDbf(
    [
      { name: 'FROM', type: 'C', length: 50 },
      { name: 'TO', type: 'C', length: 50 },
      { name: 'BEARING', type: 'C', length: 20 },
      { name: 'DIST', type: 'N', length: 14, decimals: 3 },
    ],
    lines.map((line) => ({
      FROM: line.from,
      TO: line.to,
      BEARING: line.bearing,
      DIST: formatNumber(line.distance, 3),
    }))
  )

  return { shp, shx, dbf, prj: '', cpg: 'UTF-8' }
}

/**
 * Generate Polygon Shapefile (for parcels)
 */
function generatePolygonShapefile(parcels: ShapefileParcel[]): ShapefileBuffers {
  const contents = parcels.map((parcel) => {
    if (parcel.coordinates.length < 3) {
      throw new Error(
        `Parcel ${parcel.id || parcel.lr_number || '(unnamed)'} has fewer than 3 boundary coordinates; ` +
        'a polygon ring needs at least 3 distinct vertices. Refusing to write an invalid shape.'
      )
    }
    return polyContent(5, [closedRing(parcel.coordinates)])
  })

  const allPoints: XY[] = parcels.flatMap((parcel) => parcel.coordinates)

  const { shp, shx } = assembleShapefile(5, contents, bboxOfPoints(allPoints))

  const dbf = createDbf(
    [
      { name: 'PARCEL_ID', type: 'C', length: 50 },
      { name: 'LR_NO', type: 'C', length: 20 },
      { name: 'AREA_SQM', type: 'N', length: 18, decimals: 3 },
      { name: 'AREA_HA', type: 'N', length: 14, decimals: 4 },
    ],
    parcels.map((parcel) => ({
      PARCEL_ID: parcel.id,
      LR_NO: parcel.lr_number ?? '',
      AREA_SQM: formatNumber(parcel.area_sqm, 3),
      AREA_HA: formatNumber(parcel.area_ha, 4),
    }))
  )

  return { shp, shx, dbf, prj: '', cpg: 'UTF-8' }
}

// ─── Geometry ────────────────────────────────────────────────────────────────

/**
 * Close a polygon ring and orient it clockwise (ESRI exterior-ring order).
 */
function closedRing(coordinates: XY[]): XY[] {
  const ring = coordinates.map(([x, y]): XY => [x, y])

  // Signed area > 0 means counter-clockwise in a X-east/Y-north plane.
  let signedArea = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    signedArea += x1 * y2 - x2 * y1
  }
  if (signedArea > 0) ring.reverse()

  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]])
  return ring
}

/**
 * Build the content of a PolyLine (3) or Polygon (5) record.
 */
function polyContent(shapeType: 3 | 5, parts: XY[][]): ArrayBuffer {
  const numParts = parts.length
  const numPoints = parts.reduce((total, part) => total + part.length, 0)
  const byteLength = 4 + 32 + 4 + 4 + numParts * 4 + numPoints * 16

  const buffer = new ArrayBuffer(byteLength)
  const view = new DataView(buffer)
  let offset = 0

  view.setInt32(offset, shapeType, true); offset += 4

  const box = bboxOfPoints(parts.flat())
  view.setFloat64(offset, box.minX, true); offset += 8
  view.setFloat64(offset, box.minY, true); offset += 8
  view.setFloat64(offset, box.maxX, true); offset += 8
  view.setFloat64(offset, box.maxY, true); offset += 8

  view.setInt32(offset, numParts, true); offset += 4
  view.setInt32(offset, numPoints, true); offset += 4

  let partStart = 0
  for (const part of parts) {
    view.setInt32(offset, partStart, true); offset += 4
    partStart += part.length
  }

  for (const part of parts) {
    for (const [x, y] of part) {
      view.setFloat64(offset, x, true); offset += 8
      view.setFloat64(offset, y, true); offset += 8
    }
  }

  return buffer
}

function bboxOfPoints(points: XY[]): BBox {
  if (!points.length) return { ...EMPTY_BBOX }

  let minX = points[0][0]
  let minY = points[0][1]
  let maxX = points[0][0]
  let maxY = points[0][1]

  for (const [x, y] of points) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  return { minX, minY, maxX, maxY }
}

// ─── SHP / SHX assembly ──────────────────────────────────────────────────────

/**
 * Assemble matching .shp and .shx buffers from prepared record contents.
 */
function assembleShapefile(
  shapeType: number,
  contents: ArrayBuffer[],
  bbox: BBox
): { shp: ArrayBuffer; shx: ArrayBuffer } {
  const shpByteLength = 100 + contents.reduce((total, content) => total + 8 + content.byteLength, 0)
  const shp = new ArrayBuffer(shpByteLength)
  const shpView = new DataView(shp)
  writeHeader(shpView, shapeType, shpByteLength, bbox)

  const shx = new ArrayBuffer(100 + contents.length * 8)
  const shxView = new DataView(shx)
  writeHeader(shxView, shapeType, shx.byteLength, bbox)

  let offset = 100
  contents.forEach((content, index) => {
    // Record header: 1-based record number and content length in 16-bit words.
    shpView.setInt32(offset, index + 1, false)
    shpView.setInt32(offset + 4, content.byteLength / 2, false)
    new Uint8Array(shp, offset + 8, content.byteLength).set(new Uint8Array(content))

    // SHX entry: offset from file start and content length, both in words.
    shxView.setInt32(100 + index * 8, offset / 2, false)
    shxView.setInt32(104 + index * 8, content.byteLength / 2, false)

    offset += 8 + content.byteLength
  })

  return { shp, shx }
}

function writeHeader(view: DataView, shapeType: number, fileByteLength: number, bbox: BBox) {
  view.setInt32(0, 9994, false) // File code
  // Bytes 4..23 are five unused big-endian int32 zeros (buffer starts zeroed).
  view.setInt32(24, fileByteLength / 2, false) // File length in 16-bit words
  view.setInt32(28, 1000, true) // Version
  view.setInt32(32, shapeType, true) // Shape type

  view.setFloat64(36, bbox.minX, true)
  view.setFloat64(44, bbox.minY, true)
  view.setFloat64(52, bbox.maxX, true)
  view.setFloat64(60, bbox.maxY, true)
  view.setFloat64(68, 0, true) // Z min
  view.setFloat64(76, 0, true) // Z max
  view.setFloat64(84, 0, true) // M min
  view.setFloat64(92, 0, true) // M max
}

// ─── DBF ────────────────────────────────────────────────────────────────────

interface DbfField {
  name: string
  type: 'C' | 'N'
  length: number
  decimals?: number
}

type DbfRecord = Record<string, string>

function formatNumber(value: number | undefined, decimals: number): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return ''
  return value.toFixed(decimals)
}

/**
 * Write a dBASE III table: header, field descriptors, terminator, fixed-width
 * records and the 0x1A end-of-file marker.
 */
function createDbf(fields: DbfField[], records: DbfRecord[]): ArrayBuffer {
  const headerSize = 32 + fields.length * 32 + 1
  const recordSize = 1 + fields.reduce((total, field) => total + field.length, 0)
  const buffer = new ArrayBuffer(headerSize + records.length * recordSize + 1)
  const view = new DataView(buffer)

  const now = new Date()
  view.setUint8(0, 0x03) // dBASE III, no memo
  view.setUint8(1, now.getFullYear() - 1900)
  view.setUint8(2, now.getMonth() + 1)
  view.setUint8(3, now.getDate())
  view.setUint32(4, records.length, true)
  view.setUint16(8, headerSize, true)
  view.setUint16(10, recordSize, true)

  let offset = 32
  for (const field of fields) {
    const name = field.name.toUpperCase().slice(0, 10)
    for (let i = 0; i < name.length; i++) view.setUint8(offset + i, name.charCodeAt(i))
    view.setUint8(offset + 11, field.type.charCodeAt(0))
    view.setUint8(offset + 16, field.length)
    view.setUint8(offset + 17, field.decimals ?? 0)
    offset += 32
  }
  view.setUint8(offset, 0x0d) // Field descriptor terminator
  offset += 1

  for (const record of records) {
    view.setUint8(offset, 0x20) // Not deleted
    offset += 1
    for (const field of fields) {
      writeDbfField(view, offset, field, record[field.name] ?? '')
      offset += field.length
    }
  }

  view.setUint8(offset, 0x1a) // End of file
  return buffer
}

function writeDbfField(view: DataView, offset: number, field: DbfField, value: string) {
  const width = field.length

  if (field.type === 'N') {
    const num = Number(value)
    let text = value === '' || !Number.isFinite(num) ? '' : num.toFixed(field.decimals ?? 0)
    if (text.length > width) {
      // dBASE overflow convention: a field of asterisks instead of silent truncation.
      text = '*'.repeat(width)
    } else {
      text = text.padStart(width, ' ')
    }
    for (let i = 0; i < width; i++) view.setUint8(offset + i, text.charCodeAt(i))
    return
  }

  // Character field: UTF-8 bytes, truncated on a code-point boundary, space padded.
  const encoded = textEncoder.encode(value)
  let length = Math.min(encoded.length, width)
  while (length > 0 && length < encoded.length && (encoded[length] & 0xc0) === 0x80) length -= 1

  for (let i = 0; i < width; i++) view.setUint8(offset + i, i < length ? encoded[i] : 0x20)
}

// ─── Projection ─────────────────────────────────────────────────────────────

/**
 * Generate WKT projection file.
 *
 * Fails closed: an undeclared or unrecognised datum throws instead of
 * silently labelling coordinates as WGS 84 — a mislabelled .prj would make
 * every coordinate in the package land ~300 m off in a GIS.
 */
export function generatePRJ(projection: { zone: number; hemisphere: 'N' | 'S'; datum: string; ellipsoid: string }): string {

  const falseNorthing = projection.hemisphere === 'S' ? 10000000 : 0
  const centralMeridian = -183 + projection.zone * 6
  const datumUpper = (projection.datum ?? '').replace(/[\s_-]/g, '').toUpperCase()

  // Arc 1960 / Clarke 1880 (RGS) — standard for Kenya cadastral work (EPSG:21037)
  if (datumUpper === 'ARC1960') {
    return 'PROJCS["Arc 1960 / UTM Zone ' + projection.zone + projection.hemisphere + '",' +
      'GEOGCS["Arc 1960",' +
      'DATUM["Arc_1960",' +
      'SPHEROID["Clarke 1880 (RGS)",6378249.145,293.466307656]],' +
      'PRIMEM["Greenwich",0],' +
      'UNIT["degree",0.0174532925199433]],' +
      'PROJECTION["Transverse_Mercator"],' +
      'PARAMETER["latitude_of_origin",0],' +
      'PARAMETER["central_meridian",' + centralMeridian + '],' +
      'PARAMETER["scale_factor",0.9996],' +
      'PARAMETER["false_easting",500000],' +
      'PARAMETER["false_northing",' + falseNorthing + '],' +
      'UNIT["metre",1]]'
  }

  if (datumUpper === 'WGS84' || datumUpper === 'WGS1984') {
    return 'PROJCS["WGS 84 / UTM zone ' + projection.zone + projection.hemisphere + '",' +
      'GEOGCS["WGS 84",' +
      'DATUM["WGS_1984",' +
      'SPHEROID["WGS 84",6378137,298.257223563]],' +
      'PRIMEM["Greenwich",0],' +
      'UNIT["degree",0.0174532925199433]],' +
      'PROJECTION["Transverse_Mercator"],' +
      'PARAMETER["latitude_of_origin",0],' +
      'PARAMETER["central_meridian",' + centralMeridian + '],' +
      'PARAMETER["scale_factor",0.9996],' +
      'PARAMETER["false_easting",500000],' +
      'PARAMETER["false_northing",' + falseNorthing + '],' +
      'UNIT["metre",1]]'
  }

  throw new Error(
    `Shapefile .prj requires a declared project datum (received: ${projection.datum || 'none'}). ` +
    'Set the datum in Project Settings — METARDU never guesses a CRS.'
  )
}

export default generateShapefileZip
