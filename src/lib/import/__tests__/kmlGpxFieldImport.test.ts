/** @jest-environment jsdom */
/* eslint-disable no-restricted-syntax -- Explicit synthetic CRS fixtures for Zone 36S/37S import, never map defaults. */
import { importKml } from '@/lib/import/kmlImport'
import { importGpx } from '@/lib/import/gpxImport'
import { geometryReportToFieldPoints } from '@/lib/import/kmlGpxFieldImport'
import { fieldToFinish, KENYA_FIELD_CODE_TABLE } from '@/lib/engine/fieldToFinish'

const KML_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Survey Points</name>
    <Placemark>
      <name>Beacon B1</name>
      <ExtendedData>
        <Data name="code"><value>BM</value></Data>
        <Data name="elevation"><value>1700.5</value></Data>
      </ExtendedData>
      <Point>
        <coordinates>36.82,-1.28,1700.5</coordinates>
      </Point>
    </Placemark>
    <Placemark>
      <name>Building 1</name>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>
              36.8200,-1.2800,0
              36.8300,-1.2800,0
              36.8300,-1.2900,0
              36.8200,-1.2900,0
              36.8200,-1.2800,0
            </coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>
    <Placemark>
      <name>Fence Line</name>
      <LineString>
        <coordinates>
          36.8400,-1.2800,0
          36.8500,-1.2900,0
          36.8600,-1.2800,0
        </coordinates>
      </LineString>
    </Placemark>
  </Document>
</kml>`

const GPX_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Metardu">
  <wpt lat="-1.2800" lon="36.8200">
    <name>BM1</name>
    <sym>Benchmark</sym>
    <type>monument</type>
  </wpt>
  <wpt lat="-1.2801" lon="36.8201">
    <name>BM2</name>
    <sym>Benchmark</sym>
    <type>monument</type>
  </wpt>
  <rte>
    <name>Fence Route</name>
    <type>boundary</type>
    <rtept lat="-1.2800" lon="36.8200"><name>FP1</name></rtept>
    <rtept lat="-1.2900" lon="36.8300"><name>FP2</name></rtept>
    <rtept lat="-1.2800" lon="36.8400"><name>FP3</name></rtept>
  </rte>
  <trk>
    <name>Road Centreline</name>
    <type>infrastructure</type>
    <trkseg>
      <trkpt lat="-1.2800" lon="36.8200"/>
      <trkpt lat="-1.2900" lon="36.8300"/>
      <trkpt lat="-1.2800" lon="36.8400"/>
    </trkseg>
  </trk>
</gpx>`

describe('KML/GPX to field points', () => {
  it('converts KML points, polygons and lines into projected coded points', () => {
    const result = geometryReportToFieldPoints(importKml(KML_FIXTURE), KENYA_FIELD_CODE_TABLE)

    expect(result.sourceFormat).toBe('kml')
    expect(result.featureCount).toBe(3)
    expect(result.errors).toEqual([])
    // 1 point + 4 polygon vertices (closing duplicate removed) + 3 line vertices
    expect(result.points).toHaveLength(8)

    const beacon = result.points.find(point => point.name === 'Beacon B1')
    expect(beacon?.code).toBe('BM')
    expect(beacon?.elevation).toBe(1700.5)
    // Coordinates are projected to metres, not left as lon/lat degrees.
    expect(beacon?.easting).toBeGreaterThan(100000)
    expect(beacon?.northing).toBeGreaterThan(9000000)

    const buildingPoints = result.points.filter(point => point.name.startsWith('Building 1'))
    expect(buildingPoints).toHaveLength(4)
    expect(buildingPoints.every(point => point.code === 'BDY_2')).toBe(true)
    expect(result.points.filter(point => point.name.startsWith('Fence Line'))).toHaveLength(3)
    expect(result.warnings.join(' ')).toMatch(/default code/i)
    expect(result.coordinateNote).toMatch(/UTM Zone 37S/i)
  })

  it('generates separate linework for the KML polygon and line and keeps the beacon as an isolated symbol', () => {
    const converted = geometryReportToFieldPoints(importKml(KML_FIXTURE), KENYA_FIELD_CODE_TABLE)
    const f2f = fieldToFinish(converted.points, {
      codeTable: KENYA_FIELD_CODE_TABLE,
      enableStartEndCommands: true,
      maxGapM: 50,
    })

    expect(f2f.summary.featuresGenerated).toBe(2)
    expect(f2f.features.some(feature => feature.code === 'BDY' && feature.isClosed)).toBe(true)
    expect(f2f.isolatedSymbols.some(item => item.definition.code === 'BM')).toBe(true)
    expect(f2f.features.every(feature => feature.layer === 'PARCEL_BDY')).toBe(true)
  })

  it('converts GPX waypoints, routes and tracks without merging separate line features', () => {
    const converted = geometryReportToFieldPoints(importGpx(GPX_FIXTURE), KENYA_FIELD_CODE_TABLE)

    expect(converted.sourceFormat).toBe('gpx')
    expect(converted.featureCount).toBe(4)
    expect(converted.points).toHaveLength(8)
    expect(converted.points.filter(point => point.name === 'BM1' || point.name === 'BM2')).toHaveLength(2)
    expect(converted.points.filter(point => point.name.startsWith('Fence Route'))).toHaveLength(3)
    expect(converted.points.filter(point => point.name.startsWith('Road Centreline'))).toHaveLength(3)

    const f2f = fieldToFinish(converted.points, {
      codeTable: KENYA_FIELD_CODE_TABLE,
      enableStartEndCommands: true,
      maxGapM: 50,
    })
    expect(f2f.summary.featuresGenerated).toBe(2)
    expect(f2f.isolatedSymbols).toHaveLength(2)
  })

  it('keeps adapter errors and returns no points for an invalid file', () => {
    const report = importKml('<kml><Document><Placemark><name>Bad</name><Point></Point></Placemark></Document></kml>')
    const converted = geometryReportToFieldPoints(report, KENYA_FIELD_CODE_TABLE)
    expect(converted.points).toEqual([])
    expect(converted.errors.length).toBeGreaterThan(0)
  })

  it('projects western Kenya KML longitudes to UTM Zone 36S instead of dropping them', () => {
    const kisumu = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Placemark><name>Kisumu BM</name><Point><coordinates>34.75,-0.10,1130</coordinates></Point></Placemark>
</Document></kml>`
    const converted = geometryReportToFieldPoints(importKml(kisumu), KENYA_FIELD_CODE_TABLE)
    expect(converted.errors).toEqual([])
    expect(converted.points).toHaveLength(1)
    expect(converted.coordinateNote).toMatch(/UTM Zone 36S/i)
    expect(converted.points[0].easting).toBeGreaterThan(100000)
    expect(converted.points[0].northing).toBeGreaterThan(9000000)
  })

  it('refuses a Zone 36S KML when the working grid is forced to Zone 37S', () => {
    const kisumu = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Placemark><name>Kisumu BM</name><Point><coordinates>34.75,-0.10,1130</coordinates></Point></Placemark>
</Document></kml>`
    const converted = geometryReportToFieldPoints(importKml(kisumu), KENYA_FIELD_CODE_TABLE, 'EPSG:21037')
    expect(converted.points).toEqual([])
    expect(converted.errors.join(' ')).toMatch(/outside the supported grid/i)
  })
})
