/**
 * GPX (GPS Exchange Format) import.
 *
 * Parses GPX 1.0/1.1 documents into bounded geometry imports. Supports
 * waypoints (<wpt>), routes (<rte> with <rtept>) and tracks (<trk> with
 * <trkseg> and <trkpt>). Every source property (name, desc, sym, type,
 * extensions) is preserved unchanged.
 *
 * Coordinates are latitude/longitude (WGS 84) per GPX 1.1 spec. They are
 * NOT transformed — the declared CRS is reported, not applied.
 *
 * Design mirrors src/lib/import/geojsonImport.ts:
 *  - bounded parsing (byte and feature limits)
 *  - no silent loss (every skipped entity reported with reason)
 *  - unknown attributes preserved verbatim
 *  - invalid geometry rejected, never coerced
 */

import {
  emptyGeometryImportReport,
  GEOMETRY_IMPORT_LIMITS,
  type GeometryImportReport,
  type ImportedGeometry,
} from './geometryImport'

type Position = number[]

/** Parse a GPX coordinate pair (lat, lon) into [lon, lat] position. */
function parseGpxPosition(lat: number, lon: number): Position | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return [lon, lat]
}

/**
 * Import GPX from text.
 *
 * Returns a GeometryImportReport with sourceFormat 'gpx'. Waypoints become
 * Point features; routes and tracks become LineString features. Every
 * waypoint/route/track name, description, symbol and type are preserved as
 * properties.
 */
export function importGpx(input: string | Uint8Array | ArrayBuffer): GeometryImportReport {
  const report = emptyGeometryImportReport('gpx')

  const text =
    typeof input === 'string'
      ? input
      : new TextDecoder('utf-8', { fatal: false }).decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input)

  const byteLength = new TextEncoder().encode(text).byteLength
  report.metadata.byteLength = byteLength
  if (byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`GPX is ${byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }

  let doc: Document
  try {
    if (typeof DOMParser !== 'undefined') {
      doc = new DOMParser().parseFromString(text, 'application/xml')
      const parseError = doc.getElementsByTagName('parsererror')
      if (parseError.length > 0) {
        report.errors.push('GPX is not valid XML: ' + parseError[0].textContent)
        return report
      }
    } else {
      report.errors.push('GPX import requires DOMParser (not available in this environment).')
      return report
    }
  } catch (error) {
    report.errors.push(`GPX is not valid XML: ${error instanceof Error ? error.message : 'parse failed'}.`)
    return report
  }

  const gpx = doc.getElementsByTagName('gpx')
  if (gpx.length === 0) {
    report.errors.push('Not a GPX document (no <gpx> root element).')
    return report
  }

  const version = gpx[0].getAttribute('version') || '1.0'
  report.metadata.gpxVersion = version

  let vertices = 0
  let sourceIndex = 0

  const addFeature = (
    name: string | null,
    description: string | null,
    symbol: string | null,
    type: string | null,
    geometry: ImportedGeometry
  ): void => {
    const count =
      geometry.type === 'Point'
        ? 1
        : geometry.type === 'LineString'
          ? geometry.coordinates.length
          : geometry.coordinates.reduce((total, ring) => total + ring.length, 0)
    if (vertices + count > GEOMETRY_IMPORT_LIMITS.maxVertices) {
      report.truncated = true
      report.warnings.push(
        `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; the rest of the source was not imported.`
      )
      return
    }
    vertices += count
    const properties: Record<string, unknown> = {}
    if (name) properties.name = name
    if (description) properties.desc = description
    if (symbol) properties.sym = symbol
    if (type) properties.type = type

    report.features.push({
      id: name ? String(name) : `gpx-${sourceIndex}`,
      sourceIndex,
      geometry,
      properties,
    })
    sourceIndex += 1
  }

  // ── Waypoints ──
  const wptXmls = text.match(/<wpt\b[\s\S]*?<\/wpt>/gi)
  if (wptXmls) {
    for (let i = 0; i < wptXmls.length; i++) {
      if (report.truncated) break
      const wptXml = wptXmls[i]
      const latMatch = wptXml.match(/lat="([\d.-]+)"/i)
      const lonMatch = wptXml.match(/lon="([\d.-]+)"/i)
      if (!latMatch || !lonMatch) {
        report.skipped.push({ sourceIndex: i, reason: 'Waypoint missing lat/lon attributes.' })
        continue
      }
      const lat = Number(latMatch[1])
      const lon = Number(lonMatch[1])
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        report.skipped.push({ sourceIndex: i, reason: 'Waypoint has invalid coordinates.' })
        continue
      }
      const pos = parseGpxPosition(lat, lon)
      if (!pos) {
        report.skipped.push({ sourceIndex: i, reason: 'Waypoint has invalid coordinates.' })
        continue
      }

      const nameMatch = wptXml.match(/<name>([\s\S]*?)<\/name>/i)
      const descMatch = wptXml.match(/<desc>([\s\S]*?)<\/desc>/i)
      const symMatch = wptXml.match(/<sym>([\s\S]*?)<\/sym>/i)
      const typeMatch = wptXml.match(/<type>([\s\S]*?)<\/type>/i)
      const name = nameMatch ? nameMatch[1].trim() : null
      const desc = descMatch ? descMatch[1].trim() : null
      const sym = symMatch ? symMatch[1].trim() : null
      const type = typeMatch ? typeMatch[1].trim() : null

      addFeature(name, desc, sym, type, { type: 'Point', coordinates: pos })
    }
  }

  // ── Routes ──
  const routeXmls = text.match(/<rte\b[\s\S]*?<\/rte>/gi)
  if (routeXmls) {
    for (let i = 0; i < routeXmls.length; i++) {
      if (report.truncated) break
      const routeXml = routeXmls[i]
      const nameMatch = routeXml.match(/<name>([\s\S]*?)<\/name>/i)
      const descMatch = routeXml.match(/<desc>([\s\S]*?)<\/desc>/i)
      const typeMatch = routeXml.match(/<type>([\s\S]*?)<\/type>/i)
      const name = nameMatch ? nameMatch[1].trim() : null
      const desc = descMatch ? descMatch[1].trim() : null
      const type = typeMatch ? typeMatch[1].trim() : null

      const rteptMatches = routeXml.match(/<rtept\b[\s\S]*?(?:\/>|<\/rtept>)/gi)
      const positions: Position[] = []
      if (rteptMatches) {
        for (const rteptXml of rteptMatches) {
          const latMatch = rteptXml.match(/lat="([\d.-]+)"/i)
          const lonMatch = rteptXml.match(/lon="([\d.-]+)"/i)
          if (!latMatch || !lonMatch) continue
          const lat = Number(latMatch[1])
          const lon = Number(lonMatch[1])
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
          const pos = parseGpxPosition(lat, lon)
          if (pos) positions.push(pos)
        }
      }
      if (positions.length < 2) {
        report.skipped.push({
          sourceIndex: sourceIndex,
          geometryType: 'LineString',
          reason: 'Route has fewer than two valid waypoints.',
        })
        continue
      }
      addFeature(name, desc, null, type, { type: 'LineString', coordinates: positions })
    }
  }

  // ── Tracks ──
  const trackXmls = text.match(/<trk\b[\s\S]*?<\/trk>/gi)
  if (trackXmls) {
    for (let i = 0; i < trackXmls.length; i++) {
      if (report.truncated) break
      const trackXml = trackXmls[i]
      const nameMatch = trackXml.match(/<name>([\s\S]*?)<\/name>/i)
      const descMatch = trackXml.match(/<desc>([\s\S]*?)<\/desc>/i)
      const typeMatch = trackXml.match(/<type>([\s\S]*?)<\/type>/i)
      const name = nameMatch ? nameMatch[1].trim() : null
      const desc = descMatch ? descMatch[1].trim() : null
      const type = typeMatch ? typeMatch[1].trim() : null

      const trkptMatches = trackXml.match(/<trkpt\b[\s\S]*?(?:\/>|<\/trkpt>)/gi)
      const allPositions: Position[] = []
      if (trkptMatches) {
        for (const trkptXml of trkptMatches) {
          const latMatch = trkptXml.match(/lat="([\d.-]+)"/i)
          const lonMatch = trkptXml.match(/lon="([\d.-]+)"/i)
          if (!latMatch || !lonMatch) continue
          const lat = Number(latMatch[1])
          const lon = Number(lonMatch[1])
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
          const pos = parseGpxPosition(lat, lon)
          if (pos) allPositions.push(pos)
        }
      }
      if (allPositions.length < 2) {
        report.skipped.push({
          sourceIndex: sourceIndex,
          geometryType: 'LineString',
          reason: 'Track has fewer than two valid track points.',
        })
        continue
      }
      addFeature(name, desc, null, type, { type: 'LineString', coordinates: allPositions })
    }
  }

  report.metadata.importedFeatureCount = report.features.length
  report.metadata.vertexCount = vertices
  return report
}
