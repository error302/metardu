/**
 * Convert KML/GPX/GeoPackage geometry import reports into coded field points
 * for the field-to-finish engine.
 *
 * KML/GPX adapters keep WGS 84 longitude/latitude unchanged. GeoPackage
 * features keep the SRS declared by the file (EPSG:4326, EPSG:21036 or
 * EPSG:21037). For linework generation this module either projects
 * EPSG:4326 longitude/latitude to the declared Arc 1960 UTM zone, or uses
 * matching projected easting/northing directly, so lengths and areas are in
 * metres. Other GeoPackage SRS values are rejected with an explicit error
 * instead of being treated as metres silently.
 */

import { transformPoint } from '@/lib/spatial/projectCrs'
import { SRID_21036, SRID_21037 } from '@/lib/map/projectionConstants'
import type { CodedFieldPoint, FieldCodeDefinition } from '@/lib/engine/fieldToFinish'
import type { GeometryImportReport, ImportedFeature } from './geometryImport'

export type FieldImportTargetCrs = 'EPSG:21036' | 'EPSG:21037'
export type FieldImportCrsChoice = FieldImportTargetCrs | 'auto'

export interface KmlGpxFieldImport {
  sourceFormat: GeometryImportReport['sourceFormat']
  points: CodedFieldPoint[]
  featureCount: number
  warnings: string[]
  errors: string[]
  coordinateNote: string
}

type CoordinateMode = 'wgs84' | 'projected'

const ZONE_BOUNDS: Record<FieldImportTargetCrs, { minLon: number; maxLon: number; label: string }> = {
  'EPSG:21036': { minLon: 30, maxLon: 36, label: 'Arc 1960 / UTM Zone 36S (EPSG:21036)' },
  'EPSG:21037': { minLon: 36, maxLon: 42, label: 'Arc 1960 / UTM Zone 37S (EPSG:21037)' },
}

function projectedSrid(crs: FieldImportTargetCrs): string {
  return crs === 'EPSG:21036' ? SRID_21036 : SRID_21037
}

function kmlGpxNote(crs: FieldImportTargetCrs): string {
  return `KML/GPX coordinates are WGS 84 longitude/latitude. Vertices are projected to ${ZONE_BOUNDS[crs].label}. The EPSG:1122 datum operation has 35 m accuracy; verify the regional applicability and control before survey use.`
}

function geopackageWgs84Note(crs: FieldImportTargetCrs): string {
  return `GeoPackage coordinates use EPSG:4326 (WGS 84 longitude/latitude). Vertices are projected to ${ZONE_BOUNDS[crs].label}. The EPSG:1122 datum operation has 35 m accuracy; verify control before survey use.`
}

function geopackageProjectedNote(crs: FieldImportTargetCrs): string {
  return `GeoPackage coordinates use ${ZONE_BOUNDS[crs].label}. Easting/northing values are used directly in metres.`
}

function firstGeographicLongitude(report: GeometryImportReport): number | null {
  for (const feature of report.features) {
    const geometry = feature.geometry
    const positions = geometry.type === 'Point'
      ? [geometry.coordinates]
      : geometry.type === 'LineString'
        ? geometry.coordinates
        : geometry.type === 'Polygon'
          ? (geometry.coordinates[0] ?? [])
          : []
    for (const position of positions) {
      const lon = position[0]
      if (typeof lon === 'number' && Number.isFinite(lon)) return lon
    }
  }
  return null
}

export function resolveFieldImportTargetCrs(
  report: GeometryImportReport,
  choice: FieldImportCrsChoice = 'auto'
): FieldImportTargetCrs {
  if (choice === 'EPSG:21036' || choice === 'EPSG:21037') return choice
  if (report.sourceFormat === 'geopackage') {
    const srsId = typeof report.metadata.srsId === 'number' ? report.metadata.srsId : null
    if (srsId === 21036) return 'EPSG:21036'
    if (srsId === 21037) return 'EPSG:21037'
  }
  const lon = firstGeographicLongitude(report)
  return lon !== null && lon < 36 ? 'EPSG:21036' : 'EPSG:21037'
}

function projectPosition(
  position: number[],
  mode: CoordinateMode,
  targetCrs: FieldImportTargetCrs
): { easting: number; northing: number } | null {
  if (!Array.isArray(position) || position.length < 2) return null
  const x = position[0]
  const y = position[1]
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }
  if (mode === 'projected') return { easting: x, northing: y }
  const bounds = ZONE_BOUNDS[targetCrs]
  if (x < bounds.minLon || x > bounds.maxLon || y < -80 || y > 0) return null
  try {
    const [easting, northing] = transformPoint(x, y, 'EPSG:4326', projectedSrid(targetCrs))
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
  targetCrs: FieldImportTargetCrs,
): number {
  let skipped = 0
  const featurePoints: CodedFieldPoint[] = []
  positions.forEach((position, index) => {
    const projected = projectPosition(position, coordinateMode, targetCrs)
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
  codeTable: FieldCodeDefinition[],
  choice: FieldImportCrsChoice = 'auto'
): KmlGpxFieldImport {
  const warnings = [...report.warnings]
  const errors = [...report.errors]
  const points: CodedFieldPoint[] = []
  let fallbackCount = 0
  const targetCrs = resolveFieldImportTargetCrs(report, choice)

  let coordinateMode: CoordinateMode = 'wgs84'
  let coordinateNote = kmlGpxNote(targetCrs)

  if (report.sourceFormat === 'geopackage') {
    const srsId = typeof report.metadata.srsId === 'number' ? report.metadata.srsId : null
    if (report.features.length > 0 && srsId !== 4326 && srsId !== 21036 && srsId !== 21037) {
      errors.push(
        `GeoPackage SRS srs_id=${srsId === null ? 'unknown' : String(srsId)} is not supported. `
        + 'Only EPSG:4326 (WGS 84), EPSG:21036 (Arc 1960 / UTM Zone 36S) and EPSG:21037 (Arc 1960 / UTM Zone 37S) are supported.'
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
    if (srsId === 21036 || srsId === 21037) {
      const fileCrs: FieldImportTargetCrs = srsId === 21036 ? 'EPSG:21036' : 'EPSG:21037'
      if (choice !== 'auto' && choice !== fileCrs) {
        errors.push(
          `GeoPackage coordinates are ${ZONE_BOUNDS[fileCrs].label}, which does not match the selected working grid ${ZONE_BOUNDS[choice].label}.`
        )
        return {
          sourceFormat: report.sourceFormat,
          points: [],
          featureCount: report.features.length,
          warnings,
          errors,
          coordinateNote: 'GeoPackage coordinates were not converted because the declared grid does not match the file SRS.',
        }
      }
      coordinateMode = 'projected'
      coordinateNote = geopackageProjectedNote(fileCrs)
    } else if (srsId === 4326) {
      coordinateNote = geopackageWgs84Note(targetCrs)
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
      emitPositions([geometry.coordinates], name, resolved.code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'point', targetCrs)
      return
    }

    if (geometry.type === 'LineString') {
      if (geometry.coordinates.length < 2) {
        warnings.push(`Feature "${name}" has fewer than two vertices and was skipped.`)
        return
      }
      const code = `${resolved.code}_${featureIndex + 1}`
      emitPositions(geometry.coordinates, name, code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'line', targetCrs)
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
      emitPositions(vertices, name, code, elevation, points, errors, `Feature "${name}"`, coordinateMode, 'polygon', targetCrs)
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
