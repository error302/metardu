/**
 * Convert KML/GPX/GeoPackage geometry import reports into coded field points
 * for the field-to-finish engine.
 *
 * KML/GPX adapters keep WGS 84 longitude/latitude unchanged. GeoPackage
 * features keep the SRS declared by the file (EPSG:4326 or EPSG:21037).
 * For linework generation this module either projects EPSG:4326 longitude/
 * latitude to Arc 1960 / UTM Zone 37S (EPSG:21037) with the existing GNSS
 * datum transformer, or uses EPSG:21037 easting/northing directly, so lengths
 * and areas are in metres. Other GeoPackage SRS values are rejected with an
 * explicit error instead of being treated as metres silently.
 */

import { transformPoint } from '@/lib/spatial/projectCrs'
import { SRID_21037 } from '@/lib/map/projectionConstants'
import type { CodedFieldPoint, FieldCodeDefinition } from '@/lib/engine/fieldToFinish'
import type { GeometryImportReport, ImportedFeature } from './geometryImport'

export interface KmlGpxFieldImport {
  sourceFormat: GeometryImportReport['sourceFormat']
  points: CodedFieldPoint[]
  featureCount: number
  warnings: string[]
  errors: string[]
  coordinateNote: string
}

type CoordinateMode = 'wgs84' | 'utm37s'

const KML_GPX_COORDINATE_NOTE =
  'KML/GPX coordinates are WGS 84 longitude/latitude. Vertices are projected to Arc 1960 / UTM Zone 37S (EPSG:21037). The EPSG:1122 datum operation has 35 m accuracy; verify the regional applicability and control before survey use.'
const GEOPACKAGE_WGS84_COORDINATE_NOTE =
  'GeoPackage coordinates use EPSG:4326 (WGS 84 longitude/latitude). Vertices are projected to Arc 1960 / UTM Zone 37S (EPSG:21037). The EPSG:1122 datum operation has 35 m accuracy; verify control before survey use.'
const GEOPACKAGE_UTM37S_COORDINATE_NOTE =
  'GeoPackage coordinates use EPSG:21037 (Arc 1960 / UTM Zone 37S). Easting/northing values are used directly in metres.'

function projectPosition(
  position: number[],
  mode: CoordinateMode
): { easting: number; northing: number } | null {
  if (!Array.isArray(position) || position.length < 2) return null
  const x = position[0]
  const y = position[1]
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }
  if (mode === 'utm37s') return { easting: x, northing: y }
  if (x < 36 || x > 42 || y < -80 || y > 0) return null
  try {
    const [easting, northing] = transformPoint(x, y, 'EPSG:4326', SRID_21037)
    if (!Number.isFinite(easting) || !Number.isFinite(northing)) return null
    return { easting, northing }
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
  featureLabel: string,
  coordinateMode: CoordinateMode,
  sourceShape: NonNullable<CodedFieldPoint['sourceShape']>,
): number {
  let skipped = 0
  const featurePoints: CodedFieldPoint[] = []
  positions.forEach((position, index) => {
    const projected = projectPosition(position, coordinateMode)
    if (!projected) {
      skipped += 1
      return
    }
    const vertexElevation = Number.isFinite(position[2]) ? position[2] : elevation
    featurePoints.push({
      name: positions.length > 1 ? `${baseName} #${index + 1}` : baseName,
      easting: projected.easting,
      northing: projected.northing,
      code,
      sourceShape,
      ...(vertexElevation !== undefined ? { elevation: vertexElevation } : {}),
    })
  })
  if (skipped > 0) {
    warnings.push(`${featureLabel}: ${skipped} vertex/vertices were invalid or outside the supported grid. The complete feature was skipped.`)
  } else {
    points.push(...featurePoints)
  }
  return skipped
}

/**
 * Convert every valid feature in a KML/GPX/GeoPackage import report into coded
 * points. Line and polygon features keep separate sequence suffixes so the
 * engine does not join separate source features into one polyline.
 */
export function geometryReportToFieldPoints(
  report: GeometryImportReport,
  codeTable: FieldCodeDefinition[]
): KmlGpxFieldImport {
  const warnings = [...report.warnings]
  const errors = [...report.errors]
  const points: CodedFieldPoint[] = []
  let fallbackCount = 0

  let coordinateMode: CoordinateMode = 'wgs84'
  let coordinateNote = KML_GPX_COORDINATE_NOTE

  if (report.sourceFormat === 'geopackage') {
    const srsId = typeof report.metadata.srsId === 'number' ? report.metadata.srsId : null
    if (report.features.length > 0 && srsId !== 4326 && srsId !== 21037) {
      errors.push(
        `GeoPackage SRS srs_id=${srsId === null ? 'unknown' : String(srsId)} is not supported. `
        + 'Only EPSG:4326 (WGS 84) and EPSG:21037 (Arc 1960 / UTM Zone 37S) are supported.'
      )
      return {
        sourceFormat: report.sourceFormat,
        points: [],
        featureCount: report.features.length,
        warnings,
        errors,
        coordinateNote: 'GeoPackage coordinates were not converted because the SRS is not supported.',
      }
    }
    if (srsId === 21037) {
      coordinateMode = 'utm37s'
      coordinateNote = GEOPACKAGE_UTM37S_COORDINATE_NOTE
    } else if (srsId === 4326) {
      coordinateNote = GEOPACKAGE_WGS84_COORDINATE_NOTE
    }
  }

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
      emitPositions([geometry.coordinates], name, resolved.code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'point')
      return
    }

    if (geometry.type === 'LineString') {
      if (geometry.coordinates.length < 2) {
        warnings.push(`Feature "${name}" has fewer than two vertices and was skipped.`)
        return
      }
      const code = `${resolved.code}_${featureIndex + 1}`
      emitPositions(geometry.coordinates, name, code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'line')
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
        errors.push(`Feature "${name}" has inner rings, which cannot be represented by a single coded field string.`)
        return
      }
      const code = `${resolved.code}_${featureIndex + 1}`
      emitPositions(vertices, name, code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'polygon')
    }
  })

  if (fallbackCount > 0) {
    warnings.push(
      `${fallbackCount} feature(s) had no code in the active library and used the default code (BDY for lines/polygons, CP for points).`
    )
  }

  return {
    sourceFormat: report.sourceFormat,
    points,
    featureCount: report.features.length,
    warnings,
    errors,
    coordinateNote,
  }
}
