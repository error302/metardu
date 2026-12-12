/**
 * Honest import capability register (directive §11.1: "Only advertise actual
 * tested variants").
 *
 * This is the single statement of what METARDU's importers actually do. A
 * format listed as `unsupported` is refused explicitly; nothing here claims a
 * format merely because a file extension exists.
 */

export type ImportCapabilityStatus = 'supported' | 'unsupported'

export interface ImportCapability {
  format: string
  status: ImportCapabilityStatus
  /** What is actually implemented, including limitations. */
  detail: string
}

export const IMPORT_CAPABILITIES: readonly ImportCapability[] = [
  {
    format: 'geojson',
    status: 'supported',
    detail:
      'Geometry import (points, lines, polygons; Multi* expanded; attributes preserved). ' +
      'Coordinates are not transformed: RFC 7946 positions are lon/lat WGS 84 and a legacy crs member is reported, not applied.',
  },
  {
    format: 'shapefile',
    status: 'supported',
    detail:
      '.shp + .dbf (+ .prj retained as metadata) for Point/PointZ, PolyLine and Polygon records. ' +
      'Unsupported shape types are reported. The .prj WKT is never interpreted or applied.',
  },
  {
    format: 'geopackage',
    status: 'unsupported',
    detail:
      'No GeoPackage reader is implemented. A .gpkg file is refused rather than guessed; use the GeoJSON/Shapefile import or export the layer from a GIS.',
  },
  {
    format: 'geotiff',
    status: 'unsupported',
    detail:
      'Georeferenced TIFF rasters are refused by content detection (GeoTIFF IFD tags), not by file name. No raster georeferencing is read.',
  },
  {
    format: 'tiff',
    status: 'unsupported',
    detail: 'Plain TIFF is not a survey source. JPEG EXIF metadata is the only image input and is not survey control.',
  },
]

export function importCapability(format: string): ImportCapability | undefined {
  const normalized = format.trim().toLowerCase().replace(/^\./, '')
  const alias = normalized === 'tif' ? 'tiff' : normalized === 'gpkg' ? 'geopackage' : normalized === 'shp' ? 'shapefile' : normalized
  return IMPORT_CAPABILITIES.find((capability) => capability.format === alias)
}
