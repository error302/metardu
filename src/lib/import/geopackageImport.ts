/**
 * GeoPackage (.gpkg) feature import reader.
 *
 * Dependency choice: sql.js (SQLite compiled to WebAssembly, MIT).
 *  - Browser-safe: no native addon and no Node-only `better-sqlite3` in the
 *    client bundle. `better-sqlite3` stays a dev/test dependency only.
 *  - Lazy: the 61 KB browser wrapper and 672 KB WASM binary load only when a
 *    user selects a `.gpkg` file. The binary is served from
 *    `public/wasm/sql-wasm-browser.wasm`, so it is not part of the initial
 *    route bundle. See `scripts/copy-sql-wasm.mjs`.
 *  - In-memory read-only use fits sql.js directly; worker/VFS libraries such as
 *    `@sqlite.org/sqlite-wasm` or `wa-sqlite` would add more setup for no gain
 *    here, and `@ngageoint/geopackage` pulls a much larger dependency tree.
 *
 * Limits:
 *  - Reads feature tables only (`data_type = 'features'`); tile tables are
 *    ignored and the report says so when no feature tables exist.
 *  - Supported SRS values are EPSG:4326 (WGS 84 lon/lat), EPSG:21036
 *    (Arc 1960 / UTM Zone 36S) and EPSG:21037 (Arc 1960 / UTM Zone 37S).
 *    Other SRS tables are skipped with an explicit error instead of silently
 *    treating coordinates as metres.
 *  - Supports WKB Point, LineString, Polygon and their Multi* / collection
 *    forms (Multi* is flattened into separate features). Geometry Z/M are
 *    parsed but reduced to 2D XY; polygon inner rings are preserved in the
 *    Polygon geometry but the field-to-finish point conversion uses only the
 *    outer ring.
 *  - Applies the same byte, feature and vertex limits as other importers
 *    (`geometryImport.ts`).
 *
 * See https://www.geopackage.org/spec/ (GeoPackage 1.3/1.4).
 */

import {
  emptyGeometryImportReport,
  GEOMETRY_IMPORT_LIMITS,
  type GeometryImportReport,
  type ImportedGeometry,
} from './geometryImport'

const SQLITE_MAGIC = 'SQLite format 3'
const GPKG_MAGIC_0 = 0x47 // 'G'
const GPKG_MAGIC_1 = 0x50 // 'P'
const SUPPORTED_SRS_IDS = new Set([4326, 21036, 21037])

export interface SqlJsStatementLike {
  getColumnNames(): string[]
  step(): boolean
  getAsObject(): Record<string, unknown>
  free(): boolean | void
}

export interface SqlJsDatabaseLike {
  exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>
  run(sql: string, params?: Array<string | number | Uint8Array | null> | null): unknown
  prepare(sql: string): SqlJsStatementLike
  export(): Uint8Array
  close(): void
}

export interface SqlJsStaticLike {
  Database: new (data?: ArrayLike<number> | null) => SqlJsDatabaseLike
}

export interface GeoPackageImportOptions {
  /** Pre-initialised sql.js instance (used by tests or callers sharing one WASM module). */
  sqlJs?: SqlJsStaticLike
  /** Optional override for locating sql-wasm-browser.wasm. */
  locateFile?: (file: string) => string
}

let sqlJsPromise: Promise<SqlJsStaticLike> | null = null

async function getSqlJs(options: GeoPackageImportOptions): Promise<SqlJsStaticLike> {
  if (options.sqlJs) return options.sqlJs
  if (!sqlJsPromise) {
    const locateFile = options.locateFile ?? ((file: string) => {
      if (typeof window === 'undefined' && typeof process !== 'undefined' && typeof process.cwd === 'function') {
        return `${process.cwd()}/node_modules/sql.js/dist/${file}`
      }
      return `/wasm/${file}`
    })
    sqlJsPromise = import('sql.js')
      .then(module => module.default({ locateFile }))
      .catch(error => {
        sqlJsPromise = null
        throw error
      })
  }
  return sqlJsPromise
}

/** Check the SQLite header and the gpkg_contents marker before loading WASM. */
function inspectGeoPackageHeader(bytes: Uint8Array): string | null {
  if (bytes.length < SQLITE_MAGIC.length) {
    return 'File is too small to be a SQLite database (GeoPackage).'
  }
  let magic = ''
  for (let i = 0; i < SQLITE_MAGIC.length; i += 1) {
    magic += String.fromCharCode(bytes[i])
  }
  if (magic !== SQLITE_MAGIC) {
    return 'File is not a SQLite database (missing "SQLite format 3" header). Not a GeoPackage.'
  }

  // Real validation uses SQLite below. This quick check avoids loading the WASM
  // engine for files that are clearly not GeoPackages.
  const headBytes = bytes.subarray(0, Math.min(bytes.length, 64 * 1024))
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes)
  if (!headText.includes('gpkg_contents')) {
    return 'SQLite database does not contain a gpkg_contents table. Not a GeoPackage.'
  }
  return null
}

class WkbParseError extends Error {}

class WkbReader {
  private readonly view: DataView
  offset: number
  private readonly maxVertices: number
  vertexCount = 0

  constructor(bytes: Uint8Array, startOffset: number, maxVertices: number) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.offset = startOffset
    this.maxVertices = maxVertices
  }

  private ensure(length: number): void {
    if (length < 0 || this.offset + length > this.view.byteLength) {
      throw new WkbParseError('Truncated WKB geometry.')
    }
  }

  private readUint8(): number {
    this.ensure(1)
    const value = this.view.getUint8(this.offset)
    this.offset += 1
    return value
  }

  private readUint32(littleEndian: boolean): number {
    this.ensure(4)
    const value = this.view.getUint32(this.offset, littleEndian)
    this.offset += 4
    return value
  }

  private readDouble(littleEndian: boolean): number {
    this.ensure(8)
    const value = this.view.getFloat64(this.offset, littleEndian)
    this.offset += 8
    return value
  }

  private readPoint(littleEndian: boolean, dimensions: number): number[] {
    this.vertexCount += 1
    if (this.vertexCount > this.maxVertices) {
      throw new WkbParseError('GeoPackage geometry exceeds the vertex import limit.')
    }
    const x = this.readDouble(littleEndian)
    const y = this.readDouble(littleEndian)
    for (let i = 2; i < dimensions; i += 1) this.readDouble(littleEndian)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new WkbParseError('WKB geometry contains a non-finite coordinate.')
    }
    return [x, y]
  }

  readGeometry(depth = 0): ImportedGeometry[] {
    if (depth > 16) throw new WkbParseError('WKB geometry nesting is too deep.')
    const byteOrder = this.readUint8()
    if (byteOrder !== 0 && byteOrder !== 1) {
      throw new WkbParseError(`Invalid WKB byte order marker '${byteOrder}'.`)
    }
    const littleEndian = byteOrder === 1
    let rawType = this.readUint32(littleEndian)
    let hasZ = false
    let hasM = false

    // EWKB flags (PostGIS-style) and ISO/OGC 1000-series type offsets.
    if ((rawType & 0x80000000) !== 0) {
      hasZ = true
      rawType &= 0x7fffffff
    }
    if ((rawType & 0x40000000) !== 0) {
      hasM = true
      rawType &= 0x3fffffff
    }
    let baseType = rawType
    if (rawType >= 1000 && rawType < 4000) {
      const iso = Math.floor(rawType / 1000)
      baseType = rawType % 1000
      if (iso === 1 || iso === 3) hasZ = true
      if (iso === 2 || iso === 3) hasM = true
    }
    const dimensions = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0)

    if (baseType === 1) {
      return [{ type: 'Point', coordinates: this.readPoint(littleEndian, dimensions) }]
    }
    if (baseType === 2) {
      const count = this.readUint32(littleEndian)
      if (count < 2) throw new WkbParseError('LineString has fewer than two points.')
      const coordinates: number[][] = []
      for (let i = 0; i < count; i += 1) {
        coordinates.push(this.readPoint(littleEndian, dimensions))
      }
      return [{ type: 'LineString', coordinates }]
    }
    if (baseType === 3) {
      const ringCount = this.readUint32(littleEndian)
      if (ringCount < 1) throw new WkbParseError('Polygon has no rings.')
      const rings: number[][][] = []
      for (let r = 0; r < ringCount; r += 1) {
        const count = this.readUint32(littleEndian)
        if (count < 4) throw new WkbParseError('Polygon ring has fewer than four points.')
        const ring: number[][] = []
        for (let i = 0; i < count; i += 1) {
          ring.push(this.readPoint(littleEndian, dimensions))
        }
        const first = ring[0]
        const last = ring[ring.length - 1]
        if (first[0] !== last[0] || first[1] !== last[1]) {
          throw new WkbParseError('Polygon ring is not closed.')
        }
        rings.push(ring)
      }
      return [{ type: 'Polygon', coordinates: rings }]
    }
    if (baseType === 4 || baseType === 5 || baseType === 6 || baseType === 7) {
      const childCount = this.readUint32(littleEndian)
      if (childCount < 1) throw new WkbParseError('Multi/collection geometry has no parts.')
      const geometries: ImportedGeometry[] = []
      for (let i = 0; i < childCount; i += 1) {
        const children = this.readGeometry(depth + 1)
        if (baseType === 4 && children.some(child => child.type !== 'Point')) {
          throw new WkbParseError('MultiPoint contains a non-Point part.')
        }
        if (baseType === 5 && children.some(child => child.type !== 'LineString')) {
          throw new WkbParseError('MultiLineString contains a non-LineString part.')
        }
        if (baseType === 6 && children.some(child => child.type !== 'Polygon')) {
          throw new WkbParseError('MultiPolygon contains a non-Polygon part.')
        }
        geometries.push(...children)
      }
      return geometries
    }
    throw new WkbParseError(`Unsupported WKB geometry type '${baseType}'.`)
  }
}

function parseGeoPackageGeometry(
  blob: Uint8Array,
  maxVertices: number
): { ok: true; geometries: ImportedGeometry[] } | { ok: false; reason: string } {
  if (blob.byteLength < 8 || blob[0] !== GPKG_MAGIC_0 || blob[1] !== GPKG_MAGIC_1) {
    return { ok: false, reason: 'Geometry blob does not start with the GeoPackage "GP" header.' }
  }
  const flags = blob[3]
  const envelopeIndicator = (flags >> 1) & 0x07
  const emptyFlag = (flags & 0x10) !== 0
  // Envelope sizes: 0 none, 1 XY (32 bytes), 2 XYZ (48), 3 XYM (48), 4 XYZM (64)
  const envelopeSizes = [0, 32, 48, 48, 64]
  const envelopeBytes = envelopeSizes[envelopeIndicator]
  if (envelopeBytes === undefined) {
    return { ok: false, reason: `Unsupported GeoPackage envelope indicator ${envelopeIndicator}.` }
  }
  if (emptyFlag) return { ok: false, reason: 'Geometry is empty.' }
  const wkbOffset = 8 + envelopeBytes
  if (blob.byteLength <= wkbOffset) {
    return { ok: false, reason: 'GeoPackage geometry blob is truncated.' }
  }
  try {
    const reader = new WkbReader(blob, wkbOffset, maxVertices)
    const geometries = reader.readGeometry()
    if (geometries.length === 0) return { ok: false, reason: 'Geometry has no parts.' }
    return { ok: true, geometries }
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : 'Invalid WKB geometry.',
    }
  }
}

function validateGeometry(geometry: ImportedGeometry): { vertices: number } | { reason: string } {
  if (geometry.type === 'Point') {
    if (
      geometry.coordinates.length < 2 ||
      !geometry.coordinates.every(value => typeof value === 'number' && Number.isFinite(value))
    ) {
      return { reason: 'Point has invalid coordinates.' }
    }
    return { vertices: 1 }
  }
  if (geometry.type === 'LineString') {
    if (geometry.coordinates.length < 2) return { reason: 'LineString has fewer than two points.' }
    if (geometry.coordinates.some(point => point.length < 2 || !point.every(value => typeof value === 'number' && Number.isFinite(value)))) {
      return { reason: 'LineString has invalid coordinates.' }
    }
    return { vertices: geometry.coordinates.length }
  }
  if (geometry.coordinates.length < 1) return { reason: 'Polygon has no rings.' }
  let vertices = 0
  for (const ring of geometry.coordinates) {
    if (ring.length < 4) return { reason: 'Polygon ring has fewer than four points.' }
    if (ring.some(point => point.length < 2 || !point.every(value => typeof value === 'number' && Number.isFinite(value)))) {
      return { reason: 'Polygon has invalid coordinates.' }
    }
    const first = ring[0]
    const last = ring[ring.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) {
      return { reason: 'Polygon ring is not closed.' }
    }
    vertices += ring.length
  }
  return { vertices }
}

function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

function tableExists(db: SqlJsDatabaseLike, name: string): boolean {
  const escaped = name.replace(/'/g, "''")
  const result = db.exec(`SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = '${escaped}'`)
  return (result[0]?.values.length ?? 0) > 0
}

function readSrsInfo(
  db: SqlJsDatabaseLike,
  srsId: number
): { organization?: string; organizationCoordsysId?: number } {
  if (!tableExists(db, 'gpkg_spatial_ref_sys')) return {}
  try {
    const result = db.exec(
      `SELECT organization, organization_coordsys_id FROM gpkg_spatial_ref_sys WHERE srs_id = ${Number(srsId)}`
    )
    const row = result[0]?.values[0]
    if (!row) return {}
    return {
      organization: typeof row[0] === 'string' ? row[0] : undefined,
      organizationCoordsysId: typeof row[1] === 'number' ? row[1] : undefined,
    }
  } catch {
    return {}
  }
}

/**
 * Import GeoPackage features from bytes.
 *
 * Loads sql.js lazily, reads `gpkg_contents` and `gpkg_geometry_columns`,
 * converts each feature row's GeoPackage/WKB geometry into `ImportedGeometry`,
 * and preserves all non-geometry attribute columns unchanged in `properties`.
 */
export async function importGeoPackage(
  input: Uint8Array | ArrayBuffer,
  options: GeoPackageImportOptions = {}
): Promise<GeometryImportReport> {
  const report = emptyGeometryImportReport('geopackage')
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  report.metadata.byteLength = bytes.byteLength

  if (bytes.byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`GeoPackage is ${bytes.byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }

  const validationError = inspectGeoPackageHeader(bytes)
  if (validationError) {
    report.errors.push(validationError)
    return report
  }

  let SQL: SqlJsStaticLike
  try {
    SQL = await getSqlJs(options)
  } catch (error) {
    report.errors.push(
      `GeoPackage reader could not load the SQLite/WASM engine: ${error instanceof Error ? error.message : 'unknown error'}.`
    )
    return report
  }

  let db: SqlJsDatabaseLike | null = null
  let parsedGeometryFailedCount = 0
  let vertexCount = 0
  let rowCounter = 0

  try {
    db = new SQL.Database(bytes)

    if (!tableExists(db, 'gpkg_contents')) {
      report.errors.push('SQLite database does not contain a gpkg_contents table. Not a GeoPackage.')
      return report
    }
    if (!tableExists(db, 'gpkg_geometry_columns')) {
      report.errors.push('GeoPackage is missing the gpkg_geometry_columns table.')
      return report
    }

    const contentsResult = db.exec(
      "SELECT table_name, identifier, description, srs_id FROM gpkg_contents WHERE data_type = 'features' ORDER BY table_name"
    )
    const contentRows = contentsResult[0]?.values ?? []
    report.metadata.featureTableCount = contentRows.length
    if (contentRows.length === 0) {
      report.errors.push('GeoPackage contains no feature tables (gpkg_contents has no rows with data_type = "features").')
      return report
    }

    const geometryColumns = new Map<string, { columnName: string; geometryType: string; srsId: number }>()
    const geometryColumnsResult = db.exec(
      'SELECT table_name, column_name, geometry_type_name, srs_id FROM gpkg_geometry_columns'
    )
    for (const row of geometryColumnsResult[0]?.values ?? []) {
      const tableName = typeof row[0] === 'string' ? row[0] : null
      const columnName = typeof row[1] === 'string' ? row[1] : null
      if (!tableName || !columnName) continue
      geometryColumns.set(tableName, {
        columnName,
        geometryType: typeof row[2] === 'string' ? row[2] : '',
        srsId: typeof row[3] === 'number' ? row[3] : Number(row[3]),
      })
    }

    let acceptedSrsId: number | null = null

    tableLoop: for (const contentRow of contentRows) {
      const tableName = typeof contentRow[0] === 'string' ? contentRow[0] : ''
      if (!tableName) continue
      const geometryInfo = geometryColumns.get(tableName)
      if (!geometryInfo) {
        report.errors.push(`Feature table "${tableName}" has no gpkg_geometry_columns entry.`)
        continue
      }
      if (!Number.isFinite(geometryInfo.srsId) || !SUPPORTED_SRS_IDS.has(geometryInfo.srsId)) {
        report.errors.push(
          `Feature table "${tableName}" uses unsupported SRS srs_id=${String(geometryInfo.srsId)}. `
          + 'Only EPSG:4326 (WGS 84), EPSG:21036 (Arc 1960 / UTM Zone 36S) and EPSG:21037 (Arc 1960 / UTM Zone 37S) are supported; this table was skipped.'
        )
        continue
      }
      if (acceptedSrsId === null) {
        acceptedSrsId = geometryInfo.srsId
      } else if (acceptedSrsId !== geometryInfo.srsId) {
        report.errors.push(
          `Feature table "${tableName}" uses srs_id=${geometryInfo.srsId}, but this import already uses srs_id=${acceptedSrsId}. `
          + 'Mixed SRS values in one GeoPackage are not supported; this table was skipped.'
        )
        continue
      }
      if (!tableExists(db, tableName)) {
        report.errors.push(`Feature table "${tableName}" listed in gpkg_contents does not exist.`)
        continue
      }

      const tableInfo = db.exec(`PRAGMA table_info(${quoteIdentifier(tableName)})`)
      const columnNames = (tableInfo[0]?.values ?? []).map(row => (typeof row[1] === 'string' ? row[1] : ''))
      if (!columnNames.includes(geometryInfo.columnName)) {
        report.errors.push(
          `Feature table "${tableName}" has no geometry column "${geometryInfo.columnName}".`
        )
        continue
      }

      const stmt = db.prepare(`SELECT * FROM ${quoteIdentifier(tableName)}`)
      try {
        while (stmt.step()) {
          const sourceIndex = rowCounter
          rowCounter += 1
          if (report.features.length >= GEOMETRY_IMPORT_LIMITS.maxFeatures) {
            report.truncated = true
            report.warnings.push(
              `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxFeatures} features; remaining source features were not imported.`
            )
            break tableLoop
          }

          const row = stmt.getAsObject()
          const properties: Record<string, unknown> = {}
          for (const column of Object.keys(row)) {
            if (column === geometryInfo.columnName) continue
            properties[column] = row[column]
          }
          const fid = properties.fid ?? properties.FID ?? properties.OBJECTID
          const rowId = typeof fid === 'number' || typeof fid === 'string'
            ? String(fid)
            : String(sourceIndex + 1)
          const baseId = `${tableName}-${rowId}`
          const rawGeometry = row[geometryInfo.columnName]
          if (!(rawGeometry instanceof Uint8Array)) {
            report.skipped.push({ sourceIndex, reason: 'Missing or non-blob geometry.' })
            report.errors.push(`Feature ${baseId}: missing or non-blob geometry.`)
            continue
          }

          const remainingVertices = GEOMETRY_IMPORT_LIMITS.maxVertices - vertexCount
          if (remainingVertices <= 0) {
            report.truncated = true
            report.warnings.push(
              `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; the rest of the source was not imported.`
            )
            break tableLoop
          }
          const parsed = parseGeoPackageGeometry(rawGeometry, remainingVertices)
          if (!parsed.ok) {
            parsedGeometryFailedCount += 1
            report.skipped.push({ sourceIndex, reason: parsed.reason })
            report.errors.push(`Feature ${baseId}: ${parsed.reason}`)
            continue
          }

          for (let partIndex = 0; partIndex < parsed.geometries.length; partIndex += 1) {
            const geometry = parsed.geometries[partIndex]
            const validated = validateGeometry(geometry)
            if ('reason' in validated) {
              report.skipped.push({ sourceIndex, geometryType: geometry.type, reason: validated.reason })
              report.errors.push(`Feature ${baseId}: ${validated.reason}`)
              continue
            }
            if (vertexCount + validated.vertices > GEOMETRY_IMPORT_LIMITS.maxVertices) {
              report.truncated = true
              report.warnings.push(
                `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; the rest of the source was not imported.`
              )
              break tableLoop
            }
            vertexCount += validated.vertices
            const id = parsed.geometries.length > 1 ? `${baseId}-${partIndex + 1}` : baseId
            report.features.push({
              id,
              sourceIndex,
              geometry,
              properties: { ...properties },
            })
          }
        }
      } finally {
        stmt.free()
      }
    }

    if (acceptedSrsId !== null) {
      report.metadata.srsId = acceptedSrsId
      report.metadata.crs = acceptedSrsId === 4326
        ? 'EPSG:4326 (WGS 84)'
        : acceptedSrsId === 21036
          ? 'EPSG:21036 (Arc 1960 / UTM Zone 36S)'
          : 'EPSG:21037 (Arc 1960 / UTM Zone 37S)'
      const srsInfo = readSrsInfo(db, acceptedSrsId)
      if (srsInfo.organization) report.metadata.srsOrganization = srsInfo.organization
      if (srsInfo.organizationCoordsysId !== undefined) {
        report.metadata.srsOrganizationCoordsysId = srsInfo.organizationCoordsysId
      }
    }
    report.metadata.importedFeatureCount = report.features.length
    report.metadata.vertexCount = vertexCount
    if (parsedGeometryFailedCount > 0) {
      report.metadata.invalidGeometryCount = parsedGeometryFailedCount
    }
  } catch (error) {
    report.errors.push(
      `Failed to read GeoPackage: ${error instanceof Error ? error.message : 'unknown SQLite error'}.`
    )
  } finally {
    if (db) {
      try {
        db.close()
      } catch {
        // Ignore close errors after a failed open/read.
      }
    }
  }

  return report
}
