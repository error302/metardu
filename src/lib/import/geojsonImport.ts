/**
 * GeoJSON import (RFC 7946) with bounded parsing and explicit rejection.
 *
 * - Points, LineStrings and Polygons are imported. Multi* geometries are
 *   split into their members and GeometryCollections are walked, so a valid
 *   feature is never discarded merely because it is nested.
 * - Every source property is preserved unchanged.
 * - A feature whose geometry is null, malformed or unsupported is recorded in
 *   `skipped` (with a reason) and as an error; it is never silently dropped.
 * - Coordinates are NOT transformed. RFC 7946 positions are longitude,
 *   latitude (WGS 84); a legacy `crs` member is reported, not applied.
 */

import {
  emptyGeometryImportReport,
  GEOMETRY_IMPORT_LIMITS,
  type GeometryImportReport,
  type ImportedGeometry,
} from './geometryImport'

type Position = number[]

function isPosition(value: unknown): value is Position {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.every((ordinate) => typeof ordinate === 'number' && Number.isFinite(ordinate))
  )
}

function samePosition(a: Position, b: Position): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

/** Validate one geometry, returning the importable geometry or a rejection reason. */
function validateGeometry(
  geometry: unknown
): { ok: true; geometry: ImportedGeometry } | { ok: false; type?: string; reason: string } {
  if (!geometry || typeof geometry !== 'object') {
    return { ok: false, reason: 'Feature has no geometry object.' }
  }
  const record = geometry as { type?: unknown; coordinates?: unknown }
  const type = typeof record.type === 'string' ? record.type : undefined
  const coordinates = record.coordinates

  switch (type) {
    case 'Point':
      if (!isPosition(coordinates)) return { ok: false, type, reason: 'Point coordinates are not a finite position.' }
      return { ok: true, geometry: { type: 'Point', coordinates } }
    case 'LineString': {
      if (!Array.isArray(coordinates) || coordinates.length < 2 || !coordinates.every(isPosition)) {
        return { ok: false, type, reason: 'LineString needs at least two finite positions.' }
      }
      return { ok: true, geometry: { type: 'LineString', coordinates: coordinates as Position[] } }
    }
    case 'Polygon': {
      if (!Array.isArray(coordinates) || coordinates.length === 0) {
        return { ok: false, type, reason: 'Polygon has no rings.' }
      }
      const rings: Position[][] = []
      for (let i = 0; i < coordinates.length; i += 1) {
        const ring: unknown = coordinates[i]
        if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPosition)) {
          return { ok: false, type, reason: `Polygon ring ${i} needs at least four finite positions.` }
        }
        const positions = ring as Position[]
        if (!samePosition(positions[0], positions[positions.length - 1])) {
          return { ok: false, type, reason: `Polygon ring ${i} is not closed (first position must equal last).` }
        }
        const distinct = new Set(positions.slice(0, -1).map((p) => `${p[0]},${p[1]}`))
        if (distinct.size < 3) {
          return { ok: false, type, reason: `Polygon ring ${i} has fewer than three distinct vertices.` }
        }
        rings.push(positions)
      }
      return { ok: true, geometry: { type: 'Polygon', coordinates: rings } }
    }
    default:
      return { ok: false, type, reason: `Unsupported geometry type '${type ?? 'unknown'}'.` }
  }
}

/** Expand a feature's geometry into one or more importable geometries. */
function expandGeometry(
  geometry: unknown
): { geometries: ImportedGeometry[]; unsupported: Array<{ type?: string; reason: string }> } {
  const geometries: ImportedGeometry[] = []
  const unsupported: Array<{ type?: string; reason: string }> = []

  const visit = (node: unknown): void => {
    const type = node && typeof node === 'object' ? (node as { type?: unknown }).type : undefined

    if (type === 'GeometryCollection') {
      const members = (node as { geometries?: unknown }).geometries
      if (!Array.isArray(members)) {
        unsupported.push({ type: 'GeometryCollection', reason: 'GeometryCollection has no geometries array.' })
        return
      }
      members.forEach(visit)
      return
    }

    if (type === 'MultiPoint' || type === 'MultiLineString' || type === 'MultiPolygon') {
      const coordinates = (node as { coordinates?: unknown }).coordinates
      if (!Array.isArray(coordinates)) {
        unsupported.push({ type: String(type), reason: `${type} has no coordinates array.` })
        return
      }
      const memberType = type === 'MultiPoint' ? 'Point' : type === 'MultiLineString' ? 'LineString' : 'Polygon'
      coordinates.forEach((member: unknown) => {
        const result = validateGeometry({ type: memberType, coordinates: member })
        if (result.ok) geometries.push(result.geometry)
        else unsupported.push({ type: memberType, reason: result.reason })
      })
      return
    }

    const result = validateGeometry(node)
    if (result.ok) geometries.push(result.geometry)
    else unsupported.push({ type: result.type, reason: result.reason })
  }

  visit(geometry)
  return { geometries, unsupported }
}

function vertexCount(geometry: ImportedGeometry): number {
  if (geometry.type === 'Point') return 1
  if (geometry.type === 'LineString') return geometry.coordinates.length
  return geometry.coordinates.reduce((total, ring) => total + ring.length, 0)
}

/**
 * Import GeoJSON from text or bytes.
 *
 * The function never throws for malformed input: it returns a report whose
 * `errors` explains what failed, so a caller can show a preview instead of a
 * partial import pretending to be complete.
 */
export function importGeoJSON(input: string | Uint8Array | ArrayBuffer): GeometryImportReport {
  const report = emptyGeometryImportReport('geojson')

  const text =
    typeof input === 'string'
      ? input
      : new TextDecoder('utf-8', { fatal: false }).decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input)

  const byteLength = new TextEncoder().encode(text).byteLength
  report.metadata.byteLength = byteLength
  if (byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`GeoJSON is ${byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }

  let root: unknown
  try {
    root = JSON.parse(text)
  } catch (error) {
    report.errors.push(`GeoJSON is not valid JSON: ${error instanceof Error ? error.message : 'parse failed'}.`)
    return report
  }

  if (!root || typeof root !== 'object') {
    report.errors.push('GeoJSON root is not an object.')
    return report
  }

  const rootRecord = root as { type?: unknown; crs?: unknown; name?: unknown; features?: unknown }
  if (rootRecord.name !== undefined) report.metadata.name = rootRecord.name
  if (rootRecord.crs !== undefined) {
    report.metadata.legacyCrs = rootRecord.crs
    report.warnings.push(
      'A legacy GeoJSON "crs" member is present and was NOT applied. RFC 7946 coordinates are longitude/latitude in WGS 84; confirm the source CRS before using these coordinates.',
    )
  }

  let features: unknown[]
  if (rootRecord.type === 'FeatureCollection') {
    if (!Array.isArray(rootRecord.features)) {
      report.errors.push('GeoJSON FeatureCollection has no features array.')
      return report
    }
    features = rootRecord.features
  } else if (rootRecord.type === 'Feature') {
    features = [root]
  } else if (typeof rootRecord.type === 'string') {
    // A bare geometry: import it as a feature with no attributes.
    features = [{ type: 'Feature', geometry: root, properties: {} }]
    report.warnings.push(`Root is a bare ${rootRecord.type} geometry; it was treated as a single feature with no attributes.`)
  } else {
    report.errors.push('GeoJSON root is not a FeatureCollection, Feature or Geometry.')
    return report
  }

  report.metadata.featureCount = features.length
  let vertices = 0

  for (let index = 0; index < features.length; index += 1) {
    if (report.features.length >= GEOMETRY_IMPORT_LIMITS.maxFeatures) {
      report.truncated = true
      report.warnings.push(
        `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxFeatures} features; ${features.length - index} source features were not imported.`,
      )
      break
    }

    const feature = features[index]
    if (!feature || typeof feature !== 'object') {
      report.skipped.push({ sourceIndex: index, reason: 'Feature is not an object.' })
      continue
    }
    const record = feature as { type?: unknown; id?: unknown; geometry?: unknown; properties?: unknown }
    if (record.type !== 'Feature') {
      report.skipped.push({ sourceIndex: index, reason: `Expected a Feature, received '${String(record.type)}'.` })
      continue
    }

    const properties =
      record.properties && typeof record.properties === 'object' && !Array.isArray(record.properties)
        ? (record.properties as Record<string, unknown>)
        : {}
    if (record.properties !== null && record.properties !== undefined && (typeof record.properties !== 'object' || Array.isArray(record.properties))) {
      report.warnings.push(`Feature ${index}: properties were not an object and were imported as empty.`)
    }

    if (record.geometry === null || record.geometry === undefined) {
      report.skipped.push({ sourceIndex: index, geometryType: undefined, reason: 'Feature geometry is null.' })
      continue
    }

    const { geometries, unsupported } = expandGeometry(record.geometry)
    for (const bad of unsupported) {
      report.skipped.push({ sourceIndex: index, geometryType: bad.type, reason: bad.reason })
      report.errors.push(`Feature ${index}: ${bad.reason}`)
    }

    for (let member = 0; member < geometries.length; member += 1) {
      const geometry = geometries[member]
      const count = vertexCount(geometry)
      if (vertices + count > GEOMETRY_IMPORT_LIMITS.maxVertices) {
        report.truncated = true
        report.warnings.push(
          `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; the rest of the source was not imported.`,
        )
        break
      }
      vertices += count
      const baseId = record.id !== undefined && record.id !== null ? String(record.id) : `geojson-${index}`
      report.features.push({
        id: geometries.length > 1 ? `${baseId}-${member + 1}` : baseId,
        sourceIndex: index,
        geometry,
        properties: { ...properties },
      })
    }
    if (report.truncated) break
  }

  report.metadata.importedFeatureCount = report.features.length
  report.metadata.vertexCount = vertices
  return report
}
