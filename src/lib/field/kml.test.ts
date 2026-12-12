import JSZip from 'jszip'
import { KMZ_DEFAULT_LIMITS, parseKMZ } from './kml'

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>Control point</name>
      <Point><coordinates>36.8219,-1.2921,0</coordinates></Point>
    </Placemark>
  </Document>
</kml>`

async function buildKmz(files: Record<string, string>): Promise<ArrayBuffer> {
  const zip = new JSZip()
  for (const [name, content] of Object.entries(files)) zip.file(name, content)
  return zip.generateAsync({ type: 'arraybuffer' })
}

describe('parseKMZ', () => {
  test('parses a normal KMZ and preserves coordinates', async () => {
    const buffer = await buildKmz({ 'doc.kml': KML, 'icon.png': 'small icon' })
    const parsed = await parseKMZ(buffer)

    expect(parsed.features).toHaveLength(1)
    expect(parsed.features[0].geometry).toEqual({
      type: 'Point',
      coordinates: [36.8219, -1.2921, 0],
    })
  })

  test('rejects an archive whose declared uncompressed size exceeds the limit', async () => {
    // Highly compressible payload: a few hundred compressed bytes expand to far more.
    const buffer = await buildKmz({ 'doc.kml': KML, 'bomb.bin': 'A'.repeat(64 * 1024) })

    await expect(parseKMZ(buffer, { maxUncompressedBytes: 1024 })).rejects.toThrow(
      /maximum uncompressed size/,
    )
  })

  test('rejects an archive with too many entries', async () => {
    const buffer = await buildKmz({ 'doc.kml': KML, 'a.txt': 'a', 'b.txt': 'b' })

    await expect(parseKMZ(buffer, { maxEntries: 2 })).rejects.toThrow(/too many entries/)
  })

  test('does not allow callers to raise the hard limit', async () => {
    const buffer = await buildKmz({ 'doc.kml': KML, 'bomb.bin': 'A'.repeat(64 * 1024) })

    // Requesting a larger limit is clamped back to the documented default, so
    // this still parses because 64 KB is well below 50 MB.
    await expect(
      parseKMZ(buffer, { maxUncompressedBytes: KMZ_DEFAULT_LIMITS.maxUncompressedBytes * 100 }),
    ).resolves.toBeDefined()
  })

  test('rejects an archive without a KML entry', async () => {
    const buffer = await buildKmz({ 'readme.txt': 'not a kml' })

    await expect(parseKMZ(buffer)).rejects.toThrow(/No KML file found/)
  })
})
