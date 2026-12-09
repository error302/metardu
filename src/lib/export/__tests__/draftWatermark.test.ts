// SW-006 — draft artifacts must state their status inside the file.
//
// A draft that only says so in a filename or an HTTP header loses its warning
// the moment it is copied or emailed. These tests pin the in-file watermark
// for every format that can carry one, and the refusal for the one that
// cannot.

import { XMLValidator } from 'fast-xml-parser'
import {
  DRAFT_EXPORT_NOTICE,
  DRAFT_UNSUPPORTED_MESSAGE,
  supportsDraftWatermark,
  watermarkGeoJSONDraft,
  watermarkLandXMLDraft,
} from '../draftWatermark'
import { generateDXF } from '../generateDXF'

test('a GeoJSON draft carries the notice and stays valid JSON', () => {
  const source = JSON.stringify({
    type: 'FeatureCollection',
    name: 'Synthetic survey',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [36.8, -1.2] }, properties: { name: 'SYN-1' } }],
  })
  const watermarked = watermarkGeoJSONDraft(source)
  const parsed = JSON.parse(watermarked) as Record<string, unknown>
  expect(parsed.type).toBe('FeatureCollection')
  expect(parsed.features).toHaveLength(1)
  expect(parsed.metardu_draft).toEqual({ status: 'DRAFT', notice: DRAFT_EXPORT_NOTICE })
  expect(watermarked).toContain('not valid for submission')
})

test('a GeoJSON draft refuses a document it cannot watermark', () => {
  expect(() => watermarkGeoJSONDraft('not json')).toThrow(/not valid JSON/)
  expect(() => watermarkGeoJSONDraft('[]')).toThrow(/not a GeoJSON object/)
})

test('a LandXML draft carries the notice inside the root element and stays valid XML', () => {
  const source = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">',
    '  <Units><Metric><Area unit="squareMeter"/><Linear unit="meter"/></Metric></Units>',
    '</LandXML>',
  ].join('\n')
  const watermarked = watermarkLandXMLDraft(source)
  expect(watermarked).toContain(`<!-- ${DRAFT_EXPORT_NOTICE} -->`)
  expect(watermarked.indexOf('<LandXML')).toBeLessThan(watermarked.indexOf('<!--'))
  expect(watermarked.indexOf('<!--')).toBeLessThan(watermarked.indexOf('</LandXML>'))
  expect(XMLValidator.validate(watermarked)).toBe(true)
})

test('a LandXML draft keeps the XML declaration first', () => {
  const watermarked = watermarkLandXMLDraft('<?xml version="1.0"?>\n<LandXML/>')
  expect(watermarked.startsWith('<?xml version="1.0"?>')).toBe(true)
  expect(watermarked).toContain(DRAFT_EXPORT_NOTICE)
})

test('a DXF draft carries the notice as a drawing entity', () => {
  const dxf = generateDXF({
    projectName: 'Synthetic survey',
    points: [{ name: 'SYN-1', easting: 500000, northing: 100, is_control: false }],
    notes: [DRAFT_EXPORT_NOTICE],
  })
  expect(dxf).toContain('DRAFT_REFERENCE')
  expect(dxf).toContain('not valid for submission')
})

test('only formats that can carry an in-file notice offer a draft', () => {
  expect(supportsDraftWatermark('dxf')).toBe(true)
  expect(supportsDraftWatermark('geojson')).toBe(true)
  expect(supportsDraftWatermark('landxml')).toBe(true)
  expect(supportsDraftWatermark('csv')).toBe(false)
  expect(DRAFT_UNSUPPORTED_MESSAGE).toContain('LandXML or DXF')
})
