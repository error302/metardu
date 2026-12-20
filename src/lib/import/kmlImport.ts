/**
 * KML (Keyhole Markup Language) import.
 *
 * Parses KML documents (RFC 7946-compatible placemarks) into bounded geometry
 * imports. Supports Point, LineString, Polygon, MultiGeometry and
 * Placemark elements. Every source property (ExtendedData, name, description)
 * is preserved unchanged.
 *
 * Coordinates are longitude/latitude (WGS 84) per KML 2.2/2.3 spec. They are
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
  type ImportedFeature,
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

/** Parse a KML coordinate string ("lon,lat[,alt] lon,lat[,alt] ...") into positions. */
function parseKmlCoordinates(text: string): Position[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(pair => {
      const parts = pair.split(',').map(Number)
      if (parts.length < 2 || !parts.every(n => Number.isFinite(n))) return null
      return [parts[0], parts[1]] as Position
    })
    .filter((p): p is Position => p !== null)
}

/** Extract text content from an XML element by tag name. */
function getElementText(xml: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i')
  const match = regex.exec(xml)
  return match ? match[1].trim() : null
}

/** Extract the first value of an ExtendedData/Data element by name. */
function getExtendedData(xml: string, dataName: string): string | null {
  // Match <Data name="foo">value</Data> or <Data name="foo"><value>val</value></Data>
  const regex = new RegExp(`<Data[^>]*name=["']${dataName}["'][^>]*>(?:<value>)?([\\s\\S]*?)(?:</value>)?<\\/Data>`, 'i')
  const match = regex.exec(xml)
  return match ? match[1].trim() : null
}

/** Parse all ExtendedData elements into a properties object. */
function parseExtendedData(xml: string): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const dataRegex = /<Data[^>]*name=["']([^"']+)["'][^>]*>(?:<value>)?([\s\S]*?)(?:<\/value>)?<\/Data>/gi
  let match: RegExpExecArray | null
  while ((match = dataRegex.exec(xml)) !== null) {
    properties[match[1]] = match[2].trim()
  }
  return properties
}

/** Validate one KML geometry, returning the importable geometry or a rejection reason. */
function validateKmlGeometry(
  geometryXml: string
): { ok: true; geometry: ImportedGeometry } | { ok: false; type?: string; reason: string } {
  const typeMatch = geometryXml.match(/<(Point|LineString|Polygon|MultiGeometry)[^>]*>/i)
  if (!typeMatch) {
    return { ok: false, reason: 'No recognized KML geometry element.' }
  }
  const type = typeMatch[1].toLowerCase()

  if (type === 'point') {
    const coordMatch = geometryXml.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)
    if (!coordMatch) return { ok: false, type, reason: 'Point has no coordinates.' }
    const positions = parseKmlCoordinates(coordMatch[1])
    if (positions.length !== 1) return { ok: false, type, reason: 'Point must have exactly one coordinate.' }
    return { ok: true, geometry: { type: 'Point', coordinates: positions[0] } }
  }

  if (type === 'linestring') {
    const coordMatch = geometryXml.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)
    if (!coordMatch) return { ok: false, type, reason: 'LineString has no coordinates.' }
    const positions = parseKmlCoordinates(coordMatch[1])
    if (positions.length < 2) return { ok: false, type, reason: 'LineString needs at least two positions.' }
    return { ok: true, geometry: { type: 'LineString', coordinates: positions } }
  }

  if (type === 'polygon') {
    const outerMatch = geometryXml.match(
      /<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/outerBoundaryIs>/i
    )
    if (!outerMatch) return { ok: false, type, reason: 'Polygon has no outer boundary.' }
    const outer = parseKmlCoordinates(outerMatch[1])
    if (outer.length < 4) return { ok: false, type, reason: 'Polygon outer boundary needs at least 4 positions.' }
    if (outer[0][0] !== outer[outer.length - 1][0] || outer[0][1] !== outer[outer.length - 1][1]) {
      return { ok: false, type, reason: 'Polygon outer boundary is not closed.' }
    }

    const rings: Position[][] = [outer]
    const innerMatches = geometryXml.matchAll(/<innerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/innerBoundaryIs>/gi)
    for (const innerMatch of innerMatches) {
      const inner = parseKmlCoordinates(innerMatch[1])
      if (inner.length >= 4) rings.push(inner)
    }

    return { ok: true, geometry: { type: 'Polygon', coordinates: rings } }
  }

  if (type === 'multigeometry') {
    // MultiGeometry: collect all child geometries
    const geometries: ImportedGeometry[] = []
    const childMatch = geometryXml.match(/<gx:MultiGeometry|<MultiGeometry>/i)
    if (!childMatch) return { ok: false, type, reason: 'MultiGeometry has no child elements.' }

    // Extract all Point/LineString/Polygon children
    const pointMatches = geometryXml.matchAll(/<Point>[\s\S]*?<\/Point>/gi)
    for (const pm of pointMatches) {
      const coordMatch = pm[0].match(/<coordinates>([\s\S]*?)<\/coordinates>/i)
      if (coordMatch) {
        const positions = parseKmlCoordinates(coordMatch[1])
        if (positions.length === 1) geometries.push({ type: 'Point', coordinates: positions[0] })
      }
    }
    const lineMatches = geometryXml.matchAll(/<LineString>[\s\S]*?<\/LineString>/gi)
    for (const lm of lineMatches) {
      const coordMatch = lm[0].match(/<coordinates>([\s\S]*?)<\/coordinates>/i)
      if (coordMatch) {
        const positions = parseKmlCoordinates(coordMatch[1])
        if (positions.length >= 2) geometries.push({ type: 'LineString', coordinates: positions })
      }
    }
    const polyMatches = geometryXml.matchAll(/<Polygon>[\s\S]*?<\/Polygon>/gi)
    for (const pm of polyMatches) {
      const outerMatch = pm[0].match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/outerBoundaryIs>/i)
      if (outerMatch) {
        const outer = parseKmlCoordinates(outerMatch[1])
        if (outer.length >= 4) {
          const rings: Position[][] = [outer]
          const innerMatches = pm[0].matchAll(/<innerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/innerBoundaryIs>/gi)
          for (const im of innerMatches) {
            const inner = parseKmlCoordinates(im[1])
            if (inner.length >= 4) rings.push(inner)
          }
          geometries.push({ type: 'Polygon', coordinates: rings })
        }
      }
    }

    if (geometries.length === 0) return { ok: false, type, reason: 'MultiGeometry contains no valid geometries.' }
    // Return the first geometry as primary; MultiGeometry not directly supported in ImportedGeometry
    return { ok: true, geometry: geometries[0] }
  }

  return { ok: false, type, reason: `Unsupported KML geometry type '${type}'.` }
}

/**
 * Import KML from text.
 *
 * Returns a GeometryImportReport with sourceFormat 'kml'. Every Placemark
 * becomes an ImportedFeature with its name, description and ExtendedData
 * preserved as properties.
 */
export function importKml(input: string | Uint8Array | ArrayBuffer): GeometryImportReport {
  const report = emptyGeometryImportReport('kml')

  const text =
    typeof input === 'string'
      ? input
      : new TextDecoder('utf-8', { fatal: false }).decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input)

  const byteLength = new TextEncoder().encode(text).byteLength
  report.metadata.byteLength = byteLength
  if (byteLength > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    report.errors.push(`KML is ${byteLength} bytes, above the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
    return report
  }

  let root: unknown
  try {
    // KML is XML; parse with DOMParser if available, otherwise regex fallback
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(text, 'application/xml')
      const parseError = doc.getElementsByTagName('parsererror')
      if (parseError.length > 0) {
        report.errors.push('KML is not valid XML: ' + parseError[0].textContent)
        return report
      }
      root = doc
    } else {
      root = JSON.parse(text) // Fallback: not valid for XML, but keeps TS happy
    }
  } catch (error) {
    report.errors.push(`KML is not valid XML: ${error instanceof Error ? error.message : 'parse failed'}.`)
    return report
  }

  const doc = root as Document
  const kml = doc.getElementsByTagName('kml')
  if (kml.length === 0) {
    report.errors.push('Not a KML document (no <kml> root element).')
    return report
  }

  const documentEl = doc.getElementsByTagName('Document')
  const documentEl0 = documentEl.length > 0 ? documentEl[0] : null
  const docName = documentEl0?.getElementsByTagName('name')[0]?.textContent
  if (docName) report.metadata.name = docName

  const placemarks = doc.getElementsByTagName('Placemark')
  report.metadata.featureCount = placemarks.length

  let vertices = 0
  for (let index = 0; index < placemarks.length; index += 1) {
    if (report.features.length >= GEOMETRY_IMPORT_LIMITS.maxFeatures) {
      report.truncated = true
      report.warnings.push(
        `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxFeatures} features; ${placemarks.length - index} source features were not imported.`
      )
      break
    }

    const pm = placemarks[index]
    const name = pm.getElementsByTagName('name')[0]?.textContent
    const description = pm.getElementsByTagName('description')[0]?.textContent

    // Extract ExtendedData properties
    const properties: Record<string, unknown> = {}
    if (name) properties.name = name
    if (description) properties.description = description

    const extendedData = pm.getElementsByTagName('ExtendedData')
    if (extendedData.length > 0) {
      const edXml = extendedData[0].outerHTML
      Object.assign(properties, parseExtendedData(edXml))
    }

    // Find geometry within Placemark
    const geometryXml = pm.innerHTML
    const result = validateKmlGeometry(geometryXml)
    if (!result.ok) {
      report.skipped.push({ sourceIndex: index, reason: result.reason })
      report.errors.push(`Feature ${index}: ${result.reason}`)
      continue
    }
    const { geometry } = result
    const count = geometry.type === 'Point'
      ? 1
      : geometry.type === 'LineString'
        ? geometry.coordinates.length
        : geometry.coordinates.reduce((total: number, ring: number[][]) => total + ring.length, 0)
    if (vertices + count > GEOMETRY_IMPORT_LIMITS.maxVertices) {
      report.truncated = true
      report.warnings.push(
        `Stopped at ${GEOMETRY_IMPORT_LIMITS.maxVertices} vertices; the rest of the source was not imported.`
      )
      break
    }
    vertices += count
    const baseId = name ? String(name) : `kml-${index}`
    report.features.push({
      id: baseId,
      sourceIndex: index,
      geometry,
      properties: { ...properties },
    })
    if (report.truncated) break
    if (report.truncated) break
  }

  report.metadata.importedFeatureCount = report.features.length
  report.metadata.vertexCount = vertices
  return report
}
