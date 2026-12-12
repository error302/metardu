import { GEOTIFF_TAGS, inspectTiff, rasterRefusal } from '@/lib/parsers/rasterFormats'
import { IMPORT_CAPABILITIES, importCapability } from '@/lib/importers/capabilities'

/** Little-endian TIFF header + one IFD with the given tags. */
function tiff(tags: number[]): Uint8Array {
  const entryCount = tags.length
  const ifdOffset = 8
  const size = ifdOffset + 2 + entryCount * 12 + 4
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  bytes[0] = 0x49 // 'I'
  bytes[1] = 0x49 // 'I'
  view.setUint16(2, 42, true)
  view.setUint32(4, ifdOffset, true)
  view.setUint16(ifdOffset, entryCount, true)
  tags.forEach((tag, index) => {
    const offset = ifdOffset + 2 + index * 12
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, 3, true) // SHORT
    view.setUint32(offset + 4, 1, true)
    view.setUint16(offset + 8, 1, true)
  })
  return bytes
}

describe('TIFF / GeoTIFF detection', () => {
  it('ignores non-TIFF bytes', () => {
    expect(inspectTiff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).isTiff).toBe(false)
  })

  it('recognises a plain TIFF without georeferencing tags', () => {
    const inspection = inspectTiff(tiff([256, 257]))
    expect(inspection.isTiff).toBe(true)
    expect(inspection.isGeoTiff).toBe(false)
    expect(inspection.byteOrder).toBe('II')
  })

  it('recognises a GeoTIFF from its IFD tags, not its file name', () => {
    const inspection = inspectTiff(tiff([256, 33550, 34735]))
    expect(inspection.isGeoTiff).toBe(true)
    expect(inspection.geoTiffTags).toEqual([33550, 34735])
    expect(Object.keys(GEOTIFF_TAGS)).toEqual(expect.arrayContaining(['33550', '34735']))
  })

  it('refuses GeoTIFF and plain TIFF explicitly', () => {
    const geotiff = rasterRefusal(inspectTiff(tiff([33550])), 'ortho.tif')
    expect(geotiff).toMatch(/GeoTIFF/)
    expect(geotiff).toMatch(/not supported/i)

    const plain = rasterRefusal(inspectTiff(tiff([256])), 'scan.tif')
    expect(plain).toMatch(/TIFF/)
    expect(plain).toMatch(/not supported/i)

    expect(rasterRefusal(inspectTiff(new Uint8Array([1, 2, 3])), 'photo.jpg')).toBeNull()
  })

  it('honestly states GeoPackage and GeoTIFF capability', () => {
    expect(importCapability('geotiff')?.status).toBe('unsupported')
    expect(importCapability('.tif')?.format).toBe('tiff')
    expect(importCapability('gpkg')?.format).toBe('geopackage')
    expect(importCapability('geopackage')?.status).toBe('unsupported')
    expect(importCapability('shapefile')?.status).toBe('supported')
    expect(importCapability('geojson')?.status).toBe('supported')
    expect(IMPORT_CAPABILITIES.some((c) => c.format === 'geotiff' && c.status === 'unsupported')).toBe(true)
  })
})
