import { importGeoJSON } from '@/lib/import/geojsonImport'
import type { ImportedGeometry } from '@/lib/import/geometryImport'

export const MARKUP_CATEGORIES = ['Missing beacon', 'Disputed boundary', 'Proposed access', 'Parcel issue', 'Field note'] as const
export type MarkupCategory = typeof MARKUP_CATEGORIES[number]
export type SurveyMarkup = {
  id: string
  geometry: ImportedGeometry
  category: MarkupCategory
  description: string
  status: 'open' | 'reviewed'
  authorId: string
  createdAt: string
  reviewedAt?: string
}

export function isMarkupGeometryInBounds(geometry: ImportedGeometry): boolean {
  const positions = geometry.type === 'Point' ? [geometry.coordinates] : geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat()
  return positions.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 85.05112878)
}

export function markupGeoJSON(rows: SurveyMarkup[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: rows.map(({ geometry, id, ...properties }) => ({
    type: 'Feature', id, geometry, properties: { ...properties, recordType: 'survey-markup', authoritative: false },
  })) }
}

export function decodeMarkup(raw: string | null, authorId: string): SurveyMarkup[] {
  if (!raw) return []
  const report = importGeoJSON(raw)
  if (report.errors.length || report.skipped.length || report.truncated || report.metadata.legacyCrs) {
    throw new Error('The saved survey markup collection is unreadable.')
  }
  const seen = new Set<string>()
  return report.features.map(({ id, geometry, properties }) => {
    const { category, description, status, createdAt, reviewedAt } = properties
    if (seen.has(id) || !isMarkupGeometryInBounds(geometry) || properties.authorId !== authorId || properties.recordType !== 'survey-markup' || properties.authoritative !== false ||
      !MARKUP_CATEGORIES.includes(category as MarkupCategory) || typeof description !== 'string' || !description.trim() ||
      (status !== 'open' && status !== 'reviewed') || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      (status === 'reviewed' && (typeof reviewedAt !== 'string' || !Number.isFinite(Date.parse(reviewedAt))))) {
      throw new Error('The saved markup metadata is invalid. The source was retained.')
    }
    seen.add(id)
    return { id, geometry, category: category as MarkupCategory, description, status, authorId, createdAt,
      ...(typeof reviewedAt === 'string' ? { reviewedAt } : {}) }
  })
}
