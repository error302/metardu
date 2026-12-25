import { importKml } from '@/lib/import/kmlImport'
import { importGpx } from '@/lib/import/gpxImport'

const KML_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Survey Points</name>
    <Placemark>
      <name>Beacon B1</name>
      <description>Control point B1</description>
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
    <desc>Control point BM1</desc>
    <sym>Benchmark</sym>
    <type>monument</type>
    <extensions>
      <elevation>1700.5</elevation>
    </extensions>
  </wpt>
  <wpt lat="-1.2801" lon="36.8201">
    <name>BM2</name>
    <desc>Control point BM2</desc>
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

describe('KML import', () => {
  const report = importKml(KML_FIXTURE)

  it('parses KML features', () => {
    expect(report.features.length).toBeGreaterThanOrEqual(3)
    expect(report.truncated).toBe(false)
  })

  it('imports point features with properties', () => {
    const point = report.features.find((f) => f.geometry.type === 'Point')
    expect(point).toBeDefined()
    expect(point?.properties.name).toBe('Beacon B1')
    expect(point?.properties.description).toBe('Control point B1')
    expect(point?.properties.code).toBe('BM')
    expect(point?.properties.elevation).toBe('1700.5')
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [36.82, -1.28] })
  })

  it('imports polygon features', () => {
    const polygon = report.features.find((f) => f.geometry.type === 'Polygon')
    expect(polygon).toBeDefined()
    expect(polygon?.properties.name).toBe('Building 1')
    const polygonRings = polygon?.geometry.type === 'Polygon' ? polygon.geometry.coordinates : []
    expect(polygonRings.length).toBeGreaterThanOrEqual(1)
    expect(polygonRings[0].length).toBeGreaterThanOrEqual(4)
  })

  it('imports linestring features', () => {
    const line = report.features.find((f) => f.geometry.type === 'LineString')
    expect(line).toBeDefined()
    expect(line?.properties.name).toBe('Fence Line')
    const lineCoords = line?.geometry.type === 'LineString' ? line.geometry.coordinates : []
    expect(lineCoords.length).toBe(3)
  })
})

describe('GPX import', () => {
  const report = importGpx(GPX_FIXTURE)

  it('parses GPX features', () => {
    expect(report.features.length).toBeGreaterThanOrEqual(4)
    expect(report.truncated).toBe(false)
  })

  it('imports waypoint features', () => {
    const point = report.features.find((f) => f.geometry.type === 'Point' && f.properties.name === 'BM1')
    expect(point).toBeDefined()
    expect(point?.properties.desc).toBe('Control point BM1')
    expect(point?.properties.sym).toBe('Benchmark')
    expect(point?.properties.type).toBe('monument')
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [36.82, -1.28] })
  })

  it('imports route features', () => {
    const route = report.features.find((f) => f.geometry.type === 'LineString' && f.properties.name === 'Fence Route')
    expect(route).toBeDefined()
    expect(route?.geometry.coordinates.length).toBe(3)
  })

  it('imports track features', () => {
    const track = report.features.find((f) => f.geometry.type === 'LineString' && f.properties.name === 'Road Centreline')
    expect(track).toBeDefined()
    expect(track?.geometry.coordinates.length).toBe(3)
  })
})
