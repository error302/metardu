/**
 * Content-based TIFF / GeoTIFF inspection (directive §11.1).
 *
 * A GeoTIFF is a TIFF whose IFD carries georeferencing tags. METARDU does not
 * read georeferenced rasters, so the honest behaviour is to detect one from its
 * bytes and refuse it explicitly — never to accept a `.tif` because of its file
 * name and then treat it as an ordinary photo.
 *
 * This reads only the header and the first IFD, bounded to the supplied bytes.
 */

/** GeoTIFF tags that indicate a georeferenced raster. */
export const GEOTIFF_TAGS: Record<number, string> = {
  33550: 'ModelPixelScale',
  33922: 'ModelTiepoint',
  34264: 'ModelTransformation',
  34735: 'GeoKeyDirectory',
  34736: 'GeoDoubleParams',
  34737: 'GeoAsciiParams',
  33920: 'GDAL_METADATA',
}

export interface TiffInspection {
  isTiff: boolean
  isGeoTiff: boolean
  byteOrder?: 'II' | 'MM'
  geoTiffTags: number[]
  /** Human-readable reason when the bytes look like a TIFF but cannot be read. */
  reason?: string
}

const MAX_IFD_ENTRIES = 4096

export function inspectTiff(bytes: Uint8Array): TiffInspection {
  const result: TiffInspection = { isTiff: false, isGeoTiff: false, geoTiffTags: [] }
  if (bytes.byteLength < 8) return result

  const order = bytes[0] === 0x49 && bytes[1] === 0x49 ? 'II' : bytes[0] === 0x4d && bytes[1] === 0x4d ? 'MM' : null
  if (!order) return result
  const little = order === 'II'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(2, little) !== 42) return result

  result.isTiff = true
  result.byteOrder = order

  const ifdOffset = view.getUint32(4, little)
  if (ifdOffset < 8 || ifdOffset + 2 > bytes.byteLength) {
    result.reason = 'TIFF header points to an IFD outside the supplied bytes.'
    return result
  }
  const entryCount = view.getUint16(ifdOffset, little)
  if (entryCount > MAX_IFD_ENTRIES) {
    result.reason = `TIFF IFD declares ${entryCount} entries; refusing to read an implausible table.`
    return result
  }
  for (let i = 0; i < entryCount; i += 1) {
    const offset = ifdOffset + 2 + i * 12
    if (offset + 12 > bytes.byteLength) {
      result.reason = 'TIFF IFD is truncated.'
      break
    }
    const tag = view.getUint16(offset, little)
    if (GEOTIFF_TAGS[tag]) result.geoTiffTags.push(tag)
  }
  result.isGeoTiff = result.geoTiffTags.length > 0
  return result
}

/** Explicit refusal text shared by import surfaces. */
export function rasterRefusal(inspection: TiffInspection, fileName: string): string | null {
  if (inspection.isGeoTiff) {
    const tags = inspection.geoTiffTags.map((tag) => GEOTIFF_TAGS[tag]).join(', ')
    return (
      `${fileName} is a GeoTIFF (georeferencing tags: ${tags}). Georeferenced TIFF rasters are not supported: ` +
      'METARDU does not read raster georeferencing, and treating one as a plain photo would discard its CRS. ' +
      'Convert it to an explicit elevation grid or a vector format before importing.'
    )
  }
  if (inspection.isTiff) {
    return (
      `${fileName} is a TIFF image. TIFF is not supported as a survey source; ` +
      'JPEG EXIF metadata is the only image input, and it is never treated as survey control.'
    )
  }
  return null
}
