/**
 * GeoPackage import stub.
 *
 * GeoPackage (.gpkg) is an SQLite container format holding tiles, features
 * and metadata. Reading it in the browser requires a SQLite library such as
 * sql.js (WebAssembly). This stub is a placeholder: it validates that the
 * file appears to be a GeoPackage (SQLite header + gpkg_contents table)
 * and returns a clear error message explaining that sqlite/wasm support is
 * required before any import can proceed.
 *
 * Once a SQLite library is available, the implementation should:
 *  1. Open the .gpkg file as a read-only SQLite database.
 *   2. Read gpkg_contents to enumerate feature tables.
 *  3. Read each feature table's geometry column and convert WKB to ImportedGeometry.
 *  4. Preserve all attribute columns as properties.
 *  5. Respect the same bounded parsing and fail-visible rules as the other
 *     importers (see geometryImport.ts).
 *
 * See http://www.geopackage.org/spec13/index.html#_gpkg_contents for the
 * GeoPackage contents table schema.
 */

import {
  emptyGeometryImportReport,
  GEOMETRY_IMPORT_LIMITS,
  type GeometryImportReport,
} from './geometryImport'

/** SQLite magic header: "SQLite format 3\0" */
const SQLITE_MAGIC = 'SQLite format 3'

/** GeoPackage extension name in gpkg_contents. */
const GEOPACKAGE_EXTENSION = 'gpkg'

/**
 * Check whether a byte array looks like a GeoPackage file by inspecting:
 *  - the SQLite magic header at offset 0
 *  - the presence of a gpkg_contents table (GeoPackage marker)
 *
 * Returns null if the file looks like a valid GeoPackage, or an error
 * message explaining what is missing.
 */
function inspectGeoPackage(bytes: Uint8Array): string | null {
  const magicLen = SQLITE_MAGIC.length
  if (bytes.length < magicLen) {
    return 'File is too small to be a SQLite database (GeoPackage).'
  }

  let magic = ''
  for (let i = 0; i < magicLen; i += 1) {
    magic += String.fromCharCode(bytes[i])
  }
  if (magic !== SQLITE_MAGIC) {
    return 'File is not a SQLite database (missing "SQLite format 3" header). Not a GeoPackage.'
  }

  // Look for the gpkg_contents table name anywhere in the first 64 KB as a
  // quick heuristic. A real implementation would parse the SQLite schema
  // properly via a SQL library.
  const headBytes = bytes.subarray(0, Math.min(bytes.length, 64 * 1024))
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes)
  if (!headText.includes('gpkg_contents')) {
    return 'SQLite database does not contain a gpkg_contents table. Not a GeoPackage.'
  }

  return null
}

/**
 * Import GeoPackage from bytes.
 *
 * Currently a stub: it validates that the file appears to be a GeoPackage
 * and returns a clear error message explaining that a SQLite/WASM library
 * (e.g. sql.js) is required before import can proceed.
 *
 * When a SQLite library is available, replace this stub with an
 * implementation that:
 *  - opens the .gpkg as a read-only SQLite database
 *  - reads gpkg_contents to enumerate feature tables
 *  - converts each feature table's WKB geometry to ImportedGeometry
 *  - preserves all attribute columns as properties
 *  - enforces the same bounded parsing limits as other importers
 */
export function importGeoPackage(input: Uint8Array | ArrayBuffer): GeometryImportReport {
  const report = emptyGeometryImportReport('geopackage')

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const byteLength = bytes.byteLength
  report.metadata.byteLength = byteLength
  if (byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`GeoPackage is ${byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }

  const validationError = inspectGeoPackage(bytes)
  if (validationError) {
    report.errors.push(validationError)
    report.warnings.push(
      'GeoPackage import requires a SQLite/WASM library (e.g. sql.js) in the browser bundle. '
      + 'Add sql.js to your dependencies and implement the GeoPackage reader in src/lib/import/geopackageImport.ts.'
    )
    return report
  }

  // At this point the file looks like a GeoPackage but we cannot read it
  // without a SQLite library.
  report.errors.push(
    'GeoPackage import is not yet implemented in this build. '
    + 'Add sql.js (WebAssembly SQLite) to dependencies, then implement reading of '
    + 'gpkg_contents and feature tables in src/lib/import/geopackageImport.ts.'
  )
  report.warnings.push(
    'File passes GeoPackage header validation (SQLite header + gpkg_contents table present).'
  )

  return report
}
