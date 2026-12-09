/**
 * SW-007: GeoJSON sidecars in the shapefile package must carry WGS84
 * longitude/latitude (RFC 7946), never projected metres dressed as degrees.
 * Projected values remain in feature properties.
 */
import { generateShapefileZip } from '../generateShapefile'

test('GeoJSON sidecars emit WGS84 lon/lat and keep projected values in properties', async () => {
  const blob = await generateShapefileZip(
    [{ id: 'b1', name: 'BM1', type: 'control', easting: 500000, northing: 9840000, height: 1700 }],
    [{ id: 'l1', from: 'BM1', to: 'BM2', fromEasting: 500000, fromNorthing: 9840000, toEasting: 501000, toNorthing: 9841000, bearing: 45, distance: 1414.214 }],
    [{
      id: 'p1',
      lrNumber: 'LR-1',
      boundaryPoints: [
        { easting: 500000, northing: 9840000 },
        { easting: 501000, northing: 9840000 },
        { easting: 501000, northing: 9841000 },
      ],
      area_sqm: 500000,
    }],
    'LR-1',
    37,
    'S',
    'Arc 1960',
  )

  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })

  // Projected metres must not appear as geometry coordinates.
  expect(text).not.toContain('"coordinates":[500000,9840000]')
  expect(text).not.toContain('[500000,9840000]')
  // WGS84 degrees instead: 500000 E sits on the zone-37 central meridian
  // (39°E) and 9840000 N is ≈1.45°S in Arc 1960 — forward-known control.
  const coordinatesMatch = text.match(/"coordinates":\[(-?\d+\.\d+),(-?\d+\.\d+)\]/)
  expect(coordinatesMatch).not.toBeNull()
  expect(Number(coordinatesMatch?.[1])).toBeCloseTo(39.0, 2)
  expect(Number(coordinatesMatch?.[2])).toBeCloseTo(-1.45, 2)
  // Projected values retained as properties.
  expect(text).toContain('"EASTING":"500000.000"')
  expect(text).toContain('"NORTHING":"9840000.000"')
  // The .prj declaration is still present for the projected package.
  expect(text).toContain('Arc 1960')
})

test('an unregistered grid refuses instead of mislabelling coordinates', async () => {
  await expect(generateShapefileZip(
    [{ id: 'b1', name: 'BM1', type: 'control', easting: 500000, northing: 9840000 }],
    [],
    [],
    'LR-1',
    35,
    'S',
    'Arc 1960',
  )).rejects.toThrow()
})
