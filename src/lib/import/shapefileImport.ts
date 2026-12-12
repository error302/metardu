/**
 * ESRI Shapefile import (.shp + .dbf, optional .prj).
 *
 * Pure TypeScript, bounded, and fail-visible:
 *  - the .shp header is validated (file code 9994, version 1000, declared
 *    length) before any record is read;
 *  - Point/PointZ, PolyLine and Polygon records are imported, including their
 *    Z variants; unsupported or null shapes are reported, never silently lost;
 *  - every .dbf attribute keeps its original field name and value;
 *  - polygon holes are associated with their exterior ring instead of being
 *    emitted as separate parcels;
 *  - the .prj WKT is retained as metadata, never applied or guessed.
 */

import {
  emptyGeometryImportReport,
  GEOMETRY_IMPORT_LIMITS,
  type GeometryImportReport,
  type ImportedGeometry,
} from './geometryImport'

export interface ShapefileParts {
  shp: Uint8Array
  dbf?: Uint8Array
  prj?: string
  /** Base name of the dataset, for metadata only. */
  name?: string
}

type XY = [number, number]

function latin1(bytes: Uint8Array, start: number, length: number): string {
  let out = ''
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(bytes[start + i])
  return out
}

function signedArea(ring: XY[]): number {
  let sum = 0
  for (let i = 0; i < ring.length - 1; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  }
  return sum / 2
}

function containsPoint(ring: XY[], point: XY): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const intersects = yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi || Number.EPSILON) + xi
    if (intersects) inside = !inside
  }
  return inside
}

interface DbfField {
  name: string
  type: string
  length: number
  decimals: number
}

/** Parse a dBASE III table into records, preserving names and values. */
export function parseDbf(bytes: Uint8Array): { fields: DbfField[]; records: Record<string, unknown>[]; warnings: string[] } {
  const warnings: string[] = []
  if (bytes.byteLength < 32) throw new Error('DBF is shorter than its 32-byte header.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const recordCount = view.getUint32(4, true)
  const headerLength = view.getUint16(8, true)
  const recordLength = view.getUint16(10, true)
  if (headerLength < 32 || headerLength > bytes.byteLength) throw new Error('DBF header length is invalid.')
  if (recordLength < 1) throw new Error('DBF record length is invalid.')

  const fields: DbfField[] = []
  let offset = 32
  while (offset + 32 <= headerLength && bytes[offset] !== 0x0d) {
    const nameEnd = (() => {
      let end = offset
      while (end < offset + 11 && bytes[end] !== 0) end += 1
      return end
    })()
    fields.push({
      name: latin1(bytes, offset, nameEnd - offset).trim() || `FIELD_${fields.length + 1}`,
      type: String.fromCharCode(bytes[offset + 11]),
      length: bytes[offset + 16],
      decimals: bytes[offset + 17],
    })
    offset += 32
  }

  const records: Record<string, unknown>[] = []
  const decoder = new TextDecoder('utf-8', { fatal: false })
  let recordOffset = headerLength
  for (let r = 0; r < recordCount; r += 1) {
    if (recordOffset + recordLength > bytes.byteLength) {
      warnings.push(`DBF declares ${recordCount} records but only ${r} are present.`)
      break
    }
    const deleted = bytes[recordOffset] === 0x2a
    recordOffset += 1
    const record: Record<string, unknown> = {}
    for (const field of fields) {
      const raw = bytes.subarray(recordOffset, recordOffset + field.length)
      recordOffset += field.length
      const text = decoder.decode(raw).replace(/\u0000/g, '').trim()
      if (field.type === 'N' || field.type === 'F') {
        record[field.name] = text === '' ? null : Number.isFinite(Number(text)) ? Number(text) : text
      } else if (field.type === 'L') {
        record[field.name] = text === 'Y' || text === 'T' ? true : text === 'N' || text === 'F' ? false : null
      } else {
        record[field.name] = text
      }
    }
    // Keep one entry per record so .dbf row i still aligns with .shp record i;
    // a deleted row contributes no attributes.
    records.push(deleted ? {} : record)
  }

  return { fields, records, warnings }
}

/** Assemble polygon rings into exterior/hole polygons. */
function assemblePolygons(rings: XY[], parts: number[], sourceIndex: number, report: GeometryImportReport): ImportedGeometry[] {
  const polygons: ImportedGeometry[] = []
  const exteriors: Array<{ ring: XY[]; area: number }> = []
  const holes: XY[][] = []

  for (let p = 0; p < parts.length; p += 1) {
    const start = parts[p]
    const end = p + 1 < parts.length ? parts[p + 1] : rings.length
    const ring = rings.slice(start, end)
    if (ring.length < 4) {
      report.skipped.push({ sourceIndex, geometryType: 'Polygon', reason: `Ring ${p} has fewer than four positions.` })
      continue
    }
    const first = ring[0]
    const last = ring[ring.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) {
      report.skipped.push({ sourceIndex, geometryType: 'Polygon', reason: `Ring ${p} is not closed.` })
      continue
    }
    const area = signedArea(ring)
    if (area === 0) {
      report.skipped.push({ sourceIndex, geometryType: 'Polygon', reason: `Ring ${p} has zero area.` })
      continue
    }
    // ESRI: exterior rings are clockwise (negative signed area), holes CCW.
    if (area < 0) exteriors.push({ ring, area: Math.abs(area) })
    else holes.push(ring)
  }

  // If every ring is a hole (all CCW), promote them: a shapefile this malformed
  // must still not lose geometry, but the caller is told.
  if (exteriors.length === 0 && holes.length > 0) {
    report.warnings.push(`Record ${sourceIndex}: polygon has no clockwise exterior ring; counter-clockwise rings were promoted to polygons.`)
    holes.splice(0).forEach((ring) => exteriors.push({ ring, area: Math.abs(signedArea(ring)) }))
  }

  for (const exterior of exteriors) {
    const assignedHoles: XY[][] = []
    for (let i = holes.length - 1; i >= 0; i -= 1) {
      if (containsPoint(exterior.ring, holes[i][0])) {
        assignedHoles.push(holes[i])
        holes.splice(i, 1)
      }
    }
    polygons.push({ type: 'Polygon', coordinates: [exterior.ring, ...assignedHoles] })
  }
  for (const orphan of holes) {
    report.warnings.push(`Record ${sourceIndex}: a hole ring was not inside any exterior ring; it was kept as its own polygon.`)
    polygons.push({ type: 'Polygon', coordinates: [orphan] })
  }

  return polygons
}

/**
 * Import a shapefile from its parts. Returns a report; never throws for
 * malformed bytes (callers get an error list they can display).
 */
export function importShapefile(parts: ShapefileParts): GeometryImportReport {
  const report = emptyGeometryImportReport('shapefile')
  report.metadata.name = parts.name ?? null
  report.metadata.hasDbf = Boolean(parts.dbf)
  report.metadata.prj = parts.prj ?? null
  if (parts.prj) {
    report.warnings.push('The .prj WKT was retained but is not interpreted. Confirm the source CRS before using these coordinates.')
  }

  const shp = parts.shp
  const totalBytes = shp.byteLength + (parts.dbf?.byteLength ?? 0)
  report.metadata.byteLength = totalBytes
  if (totalBytes > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`Shapefile parts are ${totalBytes} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }
  if (shp.byteLength < 100) {
    report.errors.push('.shp is shorter than its 100-byte header.')
    return report
  }

  const view = new DataView(shp.buffer, shp.byteOffset, shp.byteLength)
  if (view.getInt32(0, false) !== 9994) {
    report.errors.push('.shp file code is not 9994; this is not an ESRI shapefile.')
    return report
  }
  const declaredBytes = view.getInt32(24, false) * 2
  if (declaredBytes < 100 || declaredBytes > shp.byteLength) {
    report.errors.push(`.shp declares ${declaredBytes} bytes but only ${shp.byteLength} are present (truncated file).`)
    return report
  }
  if (declaredBytes < shp.byteLength) {
    report.warnings.push(`.shp has ${shp.byteLength - declaredBytes} trailing bytes beyond its declared length; they were ignored.`)
  }
  const version = view.getInt32(28, true)
  if (version !== 1000) {
    report.errors.push(`.shp version is ${version}, expected 1000.`)
    return report
  }
  const headerShapeType = view.getInt32(32, true)
  report.metadata.shapeType = headerShapeType

  let dbfRecords: Record<string, unknown>[] = []
  if (parts.dbf) {
    try {
      const dbf = parseDbf(parts.dbf)
      dbfRecords = dbf.records
      report.warnings.push(...dbf.warnings)
      report.metadata.dbfFields = dbf.fields.map((f) => ({ name: f.name, type: f.type }))
    } catch (error) {
      report.errors.push(`.dbf could not be read: ${error instanceof Error ? error.message : 'invalid table'}. Geometry was imported without attributes.`)
    }
  }

  let offset = 100
  let recordOrdinal = 0
  let vertices = 0

  while (offset + 8 <= declaredBytes) {
    const recordNumber = view.getInt32(offset, false)
    const contentBytes = view.getInt32(offset + 4, false) * 2
    const contentStart = offset + 8
    if (contentBytes < 0 || contentStart + contentBytes > declaredBytes) {
      report.errors.push(`Record ${recordNumber} declares ${contentBytes} content bytes beyond the file end; the remaining records were not read.`)
      break
    }

    const shapeType = view.getInt32(contentStart, true)
    const properties = dbfRecords[recordOrdinal] ?? {}
    const sourceIndex = recordOrdinal
    recordOrdinal += 1
    offset = contentStart + contentBytes

    if (report.features.length >= GEOMETRY_IMPORT_LIMITS.maxFeatures) {
      report.truncated = true
      report.warnings.push(`Stopped at ${GEOMETRY_IMPORT_LIMITS.maxFeatures} features; later records were not imported.`)
      break
    }

    const push = (geometry: ImportedGeometry, member = 0, total = 1) => {
      const count = geometry.type === 'Point' ? 1 : geometry.type === 'LineString'
        ? geometry.coordinates.length
        : geometry.coordinates.reduce((sum, ring) => sum + ring.length, 0)
      if (vertices + count > GEOMETRY_IMPORT_LIMITS.maxVertices) {
        report.truncated = true
        report.warnings.push(`Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; later records were not imported.`)
        return
      }
      vertices += count
      report.features.push({
        id: total > 1 ? `shape-${sourceIndex}-${member + 1}` : `shape-${sourceIndex}`,
        sourceIndex,
        geometry,
        properties: { ...properties },
      })
    }

    if (shapeType === 0) {
      report.skipped.push({ sourceIndex, geometryType: 'Null', reason: 'Null shape (no geometry).' })
      continue
    }

    // Point (1), PointZ (11), PointM (21)
    if (shapeType === 1 || shapeType === 11 || shapeType === 21) {
      if (contentBytes < 20) {
        report.errors.push(`Record ${recordNumber}: Point content is truncated.`)
        continue
      }
      const coordinates = [view.getFloat64(contentStart + 4, true), view.getFloat64(contentStart + 12, true)]
      if (shapeType === 11 && contentBytes >= 28) coordinates.push(view.getFloat64(contentStart + 20, true))
      if (!coordinates.every(Number.isFinite)) {
        report.errors.push(`Record ${recordNumber}: Point has a non-finite coordinate.`)
        continue
      }
      push({ type: 'Point', coordinates })
      continue
    }

    // PolyLine (3/13/23) and Polygon (5/15/25)
    if (shapeType === 3 || shapeType === 13 || shapeType === 23 || shapeType === 5 || shapeType === 15 || shapeType === 25) {
      if (contentBytes < 44) {
        report.errors.push(`Record ${recordNumber}: ${shapeType === 3 || shapeType === 13 || shapeType === 23 ? 'PolyLine' : 'Polygon'} content is truncated.`)
        continue
      }
      const numParts = view.getInt32(contentStart + 36, true)
      const numPoints = view.getInt32(contentStart + 40, true)
      if (numParts < 1 || numPoints < 1) {
        report.skipped.push({ sourceIndex, geometryType: 'Polygon', reason: 'Record has no parts or points.' })
        continue
      }
      const expected = 44 + numParts * 4 + numPoints * 16
      if (contentBytes < expected) {
        report.errors.push(`Record ${recordNumber}: declared ${numParts} parts / ${numPoints} points but content is too short.`)
        continue
      }
      const parts: number[] = []
      for (let p = 0; p < numParts; p += 1) parts.push(view.getInt32(contentStart + 44 + p * 4, true))
      const pointStart = contentStart + 44 + numParts * 4
      const points: XY[] = []
      for (let p = 0; p < numPoints; p += 1) {
        const x = view.getFloat64(pointStart + p * 16, true)
        const y = view.getFloat64(pointStart + p * 16 + 8, true)
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          report.errors.push(`Record ${recordNumber}: point ${p} has a non-finite coordinate.`)
          points.push([0, 0])
        } else {
          points.push([x, y])
        }
      }
      // Parts must be ascending and inside the point range.
      if (parts.some((start, i) => start < 0 || start >= numPoints || (i > 0 && start <= parts[i - 1]))) {
        report.errors.push(`Record ${recordNumber}: part offsets are invalid.`)
        continue
      }

      if (shapeType === 5 || shapeType === 15 || shapeType === 25) {
        const polygons = assemblePolygons(points, parts, sourceIndex, report)
        polygons.forEach((polygon, i) => push(polygon, i, polygons.length))
      } else {
        const lines: number[][][] = []
        for (let p = 0; p < parts.length; p += 1) {
          const start = parts[p]
          const end = p + 1 < parts.length ? parts[p + 1] : points.length
          const line = points.slice(start, end)
          if (line.length < 2) {
            report.skipped.push({ sourceIndex, geometryType: 'LineString', reason: `Part ${p} has fewer than two positions.` })
            continue
          }
          lines.push(line)
        }
        lines.forEach((line, i) => push({ type: 'LineString', coordinates: line }, i, lines.length))
      }
      continue
    }

    report.skipped.push({
      sourceIndex,
      geometryType: `ShapeType ${shapeType}`,
      reason: `Unsupported shape type ${shapeType}; only Point, PolyLine and Polygon records are imported.`,
    })
    report.warnings.push(`Record ${recordNumber}: shape type ${shapeType} is not supported and was skipped.`)
  }

  report.metadata.importedFeatureCount = report.features.length
  report.metadata.vertexCount = vertices
  report.metadata.sourceRecordCount = recordOrdinal
  if (parts.dbf && dbfRecords.length !== recordOrdinal) {
    report.warnings.push(`.shp has ${recordOrdinal} records but .dbf has ${dbfRecords.length}; missing attributes were left empty.`)
  }
  return report
}

/**
 * Import the first shapefile found in a ZIP archive (a .shp with its matching
 * .dbf/.prj/.cpg sidecars). Bounded by the shared byte limit.
 */
export async function importShapefileZip(data: Uint8Array | ArrayBuffer): Promise<GeometryImportReport> {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data
  if (bytes.byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    const report = emptyGeometryImportReport('shapefile')
    report.errors.push(`ZIP is ${bytes.byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(bytes)
  const names = Object.keys(zip.files)
  const shpName = names.find((name) => /\.shp$/i.test(name) && !zip.files[name].dir)
  if (!shpName) {
    const report = emptyGeometryImportReport('shapefile')
    report.errors.push('The ZIP contains no .shp file.')
    return report
  }
  const stem = shpName.replace(/\.shp$/i, '')
  const read = async (candidates: string[]): Promise<Uint8Array | undefined> => {
    const match = names.find((name) => candidates.some((c) => name.toLowerCase() === c.toLowerCase()))
    return match ? new Uint8Array(await zip.files[match].async('arraybuffer')) : undefined
  }
  const shp = await read([`${stem}.shp`])
  if (!shp) {
    const report = emptyGeometryImportReport('shapefile')
    report.errors.push('The ZIP .shp entry could not be read.')
    return report
  }
  const dbf = await read([`${stem}.dbf`])
  const prjEntry = names.find((name) => name.toLowerCase() === `${stem}.prj`.toLowerCase())
  const prj = prjEntry ? await zip.files[prjEntry].async('string') : undefined
  return importShapefile({ shp, dbf, prj, name: stem })
}
