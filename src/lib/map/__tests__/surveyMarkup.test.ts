import { decodeMarkup, isMarkupGeometryInBounds, markupGeoJSON, type SurveyMarkup } from '../surveyMarkup'

const markup: SurveyMarkup = { id: 'issue-1', category: 'Missing beacon', description: 'Locate monument in the field', status: 'open',
  geometry: { type: 'Point', coordinates: [39.1, -4.2] }, authorId: 'surveyor-1', createdAt: '2026-12-21T08:00:00.000Z' }

test('markup export is spatial, explicitly non-authoritative and round trips issue attribution', () => {
  const reviewed: SurveyMarkup = { ...markup, id: 'issue-2', status: 'reviewed', reviewedAt: '2026-12-21T09:00:00.000Z' }
  const collection = markupGeoJSON([markup, reviewed])
  expect(collection.features.every(feature => feature.properties?.authoritative === false)).toBe(true)
  expect(decodeMarkup(JSON.stringify(collection), markup.authorId)).toEqual([markup, reviewed])
  expect(() => decodeMarkup(JSON.stringify(collection), 'other-user')).toThrow()
  expect(() => decodeMarkup(JSON.stringify(markupGeoJSON([markup, markup])), markup.authorId)).toThrow()
  expect(isMarkupGeometryInBounds({ type: 'Point', coordinates: [250000, 9800000] })).toBe(false)
})
