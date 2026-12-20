/**
 * Geometry import contract shared by the GeoJSON and Shapefile importers.
 *
 * These importers are deliberately separate from the traverse-oriented point
 * importer (`src/lib/importers`): a GeoJSON/Shapefile carries points, lines and
 * polygons plus arbitrary attributes, not a single measured traverse.
 *
 * Rules (directive §11.1):
 *  - bounded parsing: byte and feature limits are enforced before allocation;
 *  - no silent loss: every skipped entity is reported with a reason;
 *  - unknown attributes are preserved verbatim;
 *  - invalid geometry is rejected, never coerced.
 */

export type ImportedGeometry =
  | { type: 'Point'; coordinates: number[] }
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'Polygon'; coordinates: number[][][] }

export interface ImportedFeature {
  /** Stable id from the source, or a deterministic generated one. */
  id: string
  /** Zero-based position in the source file. */
  sourceIndex: number
  geometry: ImportedGeometry
  /** Every source attribute, unchanged. */
  properties: Record<string, unknown>
}

export interface SkippedEntity {
  sourceIndex: number
  geometryType?: string
  reason: string
}

export interface GeometryImportReport {
  sourceFormat: 'geojson' | 'shapefile' | 'kml' | 'gpx' | 'geopackage'
  features: ImportedFeature[]
  /** Fatal or per-feature errors. A report with errors is never a full import. */
  errors: string[]
  warnings: string[]
  skipped: SkippedEntity[]
  /** True when a limit stopped the import before the end of the source. */
  truncated: boolean
  /** Honest source metadata (declared CRS, units, file parts) for review. */
  metadata: Record<string, unknown>
}

export const GEOMETRY_IMPORT_LIMITS = {
  /** Maximum source bytes accepted by a single import. */
  maxBytes: 50 * 1024 * 1024,
  /** Maximum features retained; the rest are counted and reported. */
  maxFeatures: 100_000,
  /** Maximum nested coordinates (vertices) retained. */
  maxVertices: 5_000_000,
} as const

export interface GeometryPreview {
  counts: Record<ImportedGeometry['type'], number>
  total: number
  shown: number
  /** The first `limit` features, in source order. */
  features: ImportedFeature[]
  truncated: boolean
}

/** Bounded preview of an import report for a mapping/confirmation screen. */
export function previewGeometryImport(report: GeometryImportReport, limit = 50): GeometryPreview {
  const safeLimit = Math.max(0, Math.min(Math.trunc(limit), report.features.length))
  const counts: Record<ImportedGeometry['type'], number> = { Point: 0, LineString: 0, Polygon: 0 }
  for (const feature of report.features) counts[feature.geometry.type] += 1

  return {
    counts,
    total: report.features.length,
    shown: safeLimit,
    features: report.features.slice(0, safeLimit),
    truncated: report.truncated || safeLimit < report.features.length,
  }
}

/** An empty report with the shared shape. */
export function emptyGeometryImportReport(sourceFormat: GeometryImportReport['sourceFormat']): GeometryImportReport {
  return {
    sourceFormat,
    features: [],
    errors: [],
    warnings: [],
    skipped: [],
    truncated: false,
    metadata: {},
  }
}
