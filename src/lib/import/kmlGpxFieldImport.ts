/**
 * Convert KML/GPX geometry import reports into coded field points for the
 * field-to-finish engine.
 *
 * The KML/GPX adapters keep WGS 84 longitude/latitude unchanged. For linework
 * generation this module projects every vertex to Arc 1960 / UTM Zone 37S
 * (EPSG:21037) using the existing GNSS datum transformer, so lengths and areas
 * are in metres. The source features and properties remain available on the
 * import report for review.
 */

import { DatumTransformer } from '@/lib/gnss/datumTransformer'
import type { CodedFieldPoint, FieldCodeDefinition } from '@/lib/engine/fieldToFinish'
import type { GeometryImportReport, ImportedFeature } from './geometryImport'

export interface KmlGpxFieldImport {
  sourceFormat: 'kml' | 'gpx'
  points: CodedFieldPoint[]
  featureCount: number
  warnings: string[]
  errors: string[]
  coordinateNote: string
}

const COORDINATE_NOTE =
  'KML/GPX coordinates are WGS 84 longitude/latitude. Vertices are projected to Arc 1960 / UTM Zone 37S (EPSG:21037) so linework lengths and areas are in metres.'

function projectPosition(position: number[]): { easting: number; northing: number } | null {
  if (!Array.isArray(position) || position.length < 2) return null
  const lon = position[0]
  const lat = position[1]
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return null
  }
  try {
    const projected = new DatumTransformer().wgs84ToUTM37S(lat, lon)
    if (!Number.isFinite(projected.easting) || !Number.isFinite(projected.northing)) return null
    return { easting: projected.easting, northing: projected.northing }
  } catch {
    return null
  }
}

function readElevation(properties: Record<string, unknown>): number | undefined {
  for (const key of ['elevation', 'elev', 'ele', 'z']) {
    const value = properties[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return undefined
}

function resolveFeatureCode(
  feature: ImportedFeature,
  codeTable: FieldCodeDefinition[]
): { code: string; usedFallback: boolean } | null {
  if (codeTable.length === 0) return null
  const byCode = new Map(codeTable.map(def => [def.code.toUpperCase(), def.code]))

  const explicit = feature.properties.code
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    const upper = explicit.trim().toUpperCase()
    return { code: byCode.get(upper) ?? upper, usedFallback: false }
  }

  for (const key of ['type', 'sym', 'category', 'description', 'name']) {
    const value = feature.properties[key]
    if (typeof value !== 'string') continue
    const upper = value.trim().toUpperCase()
    const matched = byCode.get(upper)
    if (matched) return { code: matched, usedFallback: false }
  }

  const preferred = feature.geometry.type === 'Point'
    ? ['CP', 'BM', 'SH', 'TR']
    : ['BDY', 'FNC', 'WL', 'BLD', 'RD']
  for (const candidate of preferred) {
    const matched = byCode.get(candidate)
    if (matched) return { code: matched, usedFallback: true }
  }

  const fallback = feature.geometry.type === 'Point'
    ? codeTable.find(def => def.connectMode === 'none') ?? codeTable[0]
    : codeTable.find(def => def.connectMode === 'sequential') ?? codeTable[0]
  return { code: fallback.code, usedFallback: true }
}

function featureName(feature: ImportedFeature): string {
  const name = feature.properties.name
  if (typeof name === 'string' && name.trim() !== '') return name.trim()
  return feature.id
}

function emitPositions(
  positions: number[][],
  baseName: string,
  code: string,
  elevation: number | undefined,
  points: CodedFieldPoint[],
  warnings: string[],
  featureLabel: string
): number {
  let skipped = 0
  positions.forEach((position, index) => {
    const projected = projectPosition(position)
    if (!projected) {
      skipped += 1
      return
    }
    points.push({
      name: positions.length > 1 ? `${baseName} #${index + 1}` : baseName,
      easting: projected.easting,
      northing: projected.northing,
      code,
      ...(elevation !== undefined ? { elevation } : {}),
    })
  })
  if (skipped > 0) {
    warnings.push(`${featureLabel}: ${skipped} vertex/vertices had invalid coordinates and were skipped.`)
  }
  return skipped
}

/**
 * Convert every valid feature in a KML/GPX import report into coded points.
 * Line and polygon features keep separate sequence suffixes so the engine
 * does not join separate source features into one polyline.
 */
export function geometryReportToFieldPoints(
  report: GeometryImportReport,
  codeTable: FieldCodeDefinition[]
): KmlGpxFieldImport {
  const warnings = [...report.warnings]
  const points: CodedFieldPoint[] = []
  let fallbackCount = 0

  report.features.forEach((feature, featureIndex) => {
    const resolved = resolveFeatureCode(feature, codeTable)
    if (!resolved) {
      warnings.push(`Feature "${featureName(feature)}" was skipped because the active code library is empty.`)
      return
    }
    if (resolved.usedFallback) fallbackCount += 1

    const name = featureName(feature)
    const elevation = readElevation(feature.properties)
    const geometry = feature.geometry

    if (geometry.type === 'Point') {
      emitPositions([geometry.coordinates], name, resolved.code, elevation, points, warnings, `Feature "${name}"`)
      return
    }

    if (geometry.type === 'LineString') {
      if (geometry.coordinates.length < 2) {
        warnings.push(`Feature "${name}" has fewer than two vertices and was skipped.`)
        return
      }
      const code = `${resolved.code}_${featureIndex + 1}`
      emitPositions(geometry.coordinates, name, code, elevation, points, warnings, `Feature "${name}"`)
      return
    }

    if (geometry.type === 'Polygon') {
      const rings = geometry.coordinates
      const outer = rings[0] ?? []
      let vertices = outer
      if (vertices.length > 1) {
        const first = vertices[0]
        const last = vertices[vertices.length - 1]
        if (first[0] === last[0] && first[1] === last[1]) vertices = vertices.slice(0, -1)
      }
      if (vertices.length < 3) {
        warnings.push(`Feature "${name}" has fewer than three outer vertices and was skipped.`)
        return
      }
      if (rings.length > 1) {
        warnings.push(`Feature "${name}" has inner rings; only the outer ring was imported.`)
      }
      const code = `${resolved.code}_${featureIndex + 1}`
      emitPositions(vertices, name, code, elevation, points, warnings, `Feature "${name}"`)
    }
  })

  if (fallbackCount > 0) {
    warnings.push(
      `${fallbackCount} feature(s) had no code in the active library and used the default code (BDY for lines/polygons, CP for points).`
    )
  }

  return {
    sourceFormat: report.sourceFormat === 'gpx' ? 'gpx' : 'kml',
    points,
    featureCount: report.features.length,
    warnings,
    errors: [...report.errors],
    coordinateNote: COORDINATE_NOTE,
  }
}
