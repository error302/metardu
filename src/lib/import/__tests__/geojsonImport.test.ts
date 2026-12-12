import { importGeoJSON } from '@/lib/import/geojsonImport'
import { GEOMETRY_IMPORT_LIMITS, previewGeometryImport } from '@/lib/import/geometryImport'

/** A real byte fixture (UTF-8), not a pre-parsed object. */
const FIXTURE = JSON.stringify({
  type: 'FeatureCollection',
  name: 'synthetic-parcels',
  features: [
    {
      type: 'Feature',
      id: 'beacon-1',
      properties: { parcel_no: 'KE-1', owner: 'A. Owner', elevation: 1234.5, unknown_flag: true },
      geometry: { type: 'Point', coordinates: [36.82, -1.28, 1700.25] },
    },
    {
      type: 'Feature',
      properties: { road: 'access', width_m: 6 },
      geometry: { type: 'LineString', coordinates: [[36.82, -1.28], [36.83, -1.29]] },
    },
    {
      type: 'Feature',
      properties: { parcel_no: 'KE-2', ring_label: 'outer' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[36.82, -1.28], [36.83, -1.28], [36.83, -1.29], [36.82, -1.29], [36.82, -1.28]]],
      },
    },
    {
      type: 'Feature',
      properties: { multi: 'two polygons' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[0, 0], [1, 0], [1, 1], [0, 0]]],
          [[[2, 2], [3, 2], [3, 3], [2, 2]]],
        ],
      },
    },
    { type: 'Feature', properties: { empty: 'no geometry' }, geometry: null },
    {
      type: 'Feature',
      properties: { bad: 'unclosed ring' },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
    },
    {
      type: 'Feature',
      properties: { bad: 'unsupported' },
      geometry: { type: 'Surface', coordinates: [] },
    },
  ],
})

const bytes = new TextEncoder().encode(FIXTURE)

describe('GeoJSON import', () => {
  const report = importGeoJSON(bytes)

  it('imports points, lines and polygons from raw bytes', () => {
    const types = report.features.map((f) => f.geometry.type)
    expect(types).toContain('Point')
    expect(types).toContain('LineString')
    expect(types).toContain('Polygon')
    expect(report.truncated).toBe(false)
  })

  it('preserves every unknown attribute verbatim', () => {
    const point = report.features.find((f) => f.id === 'beacon-1')
    expect(point?.properties).toEqual({
      parcel_no: 'KE-1',
      owner: 'A. Owner',
      elevation: 1234.5,
      unknown_flag: true,
    })
  })

  it('keeps a Z ordinate without inventing one', () => {
    const point = report.features.find((f) => f.id === 'beacon-1')
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [36.82, -1.28, 1700.25] })
  })

  it('expands a MultiPolygon into separate features sharing its attributes', () => {
    const multi = report.features.filter((f) => f.properties.multi === 'two polygons')
    expect(multi).toHaveLength(2)
    expect(multi.every((f) => f.geometry.type === 'Polygon')).toBe(true)
  })

  it('reports null and invalid geometry instead of dropping it silently', () => {
    const reasons = report.skipped.map((s) => s.reason).join(' | ')
    expect(reasons).toMatch(/geometry is null/i)
    expect(reasons).toMatch(/not closed/i)
    expect(reasons).toMatch(/Unsupported geometry type/i)
    expect(report.errors.length).toBeGreaterThanOrEqual(2)
  })

  it('rejects invalid JSON and non-GeoJSON roots', () => {
    expect(importGeoJSON('{not json').errors[0]).toMatch(/not valid JSON/i)
    expect(importGeoJSON('{"type":"FeatureCollection"}').errors[0]).toMatch(/no features array/i)
  })

  it('reports a legacy crs member but does not apply it', () => {
    const legacy = importGeoJSON(JSON.stringify({
      type: 'Feature',
      crs: { type: 'name', properties: { name: 'EPSG:4326' } },
      properties: {},
      geometry: { type: 'Point', coordinates: [500000, 9900000] },
    }))
    expect(legacy.metadata.legacyCrs).toBeDefined()
    expect(legacy.warnings.join(' ')).toMatch(/NOT applied/i)
    expect(legacy.features[0].geometry).toEqual({ type: 'Point', coordinates: [500000, 9900000] })
  })

  it('refuses a source above the byte limit before parsing it', () => {
    // Plain ASCII spaces: decoding is cheap and the size check runs before JSON.parse.
    const oversized = new Uint8Array(GEOMETRY_IMPORT_LIMITS.maxBytes + 1).fill(0x20)
    const result = importGeoJSON(oversized)
    expect(result.features).toEqual([])
    expect(result.errors[0]).toMatch(/above the .* import limit/i)
  })

  it('produces a bounded preview with per-type counts', () => {
    const preview = previewGeometryImport(report, 2)
    expect(preview.total).toBe(report.features.length)
    expect(preview.shown).toBe(2)
    expect(preview.features).toHaveLength(2)
    expect(preview.truncated).toBe(true)
    expect(preview.counts.Point).toBeGreaterThan(0)
  })
})
