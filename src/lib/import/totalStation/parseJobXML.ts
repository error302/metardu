import { XMLParser } from 'fast-xml-parser'
import { coordinateNumber } from './coordinateNumber'

export interface JobXMLRecord {
  pointId: string
  easting?: number
  northing?: number
  elevation?: number
  code?: string
  note?: string
}

/** Maximum accepted document length in UTF-16 code units (~100 MB at worst case). */
export const MAX_JOBXML_CONTENT_LENGTH = 50 * 1024 * 1024
export interface JobXmlLimits {
  /** Maximum document length. May only tighten the default. */
  maxContentLength?: number
}
/**
 * Entity budget for untrusted XML. Standard entities (&amp;, &lt;, ...) still
 * resolve, while DOCTYPE-injected entities are capped. DOCTYPE/ENTITY
 * declarations are rejected outright below, so this is defence in depth.
 */
const JOBXML_ENTITY_LIMITS = {
  enabled: true,
  maxEntitySize: 1024,
  maxEntityCount: 16,
  maxTotalExpansions: 64,
  maxExpandedLength: 8 * 1024,
  maxExpansionDepth: 4,
  // Only DOCTYPE-injected entities count against the budget; the predefined
  // XML entities used by legitimate exports (&amp;, &quot;, ...) stay unlimited.
  appliesTo: 'external',
}

export function parseJobXML(content: string, limits: JobXmlLimits = {}): {
  ok: boolean
  records: JobXMLRecord[]
  warnings: string[]
  jobName?: string
} {
  const warnings: string[] = []
  const records: JobXMLRecord[] = []

  try {
    const maxContentLength = Math.max(1, Math.min(limits.maxContentLength ?? MAX_JOBXML_CONTENT_LENGTH, MAX_JOBXML_CONTENT_LENGTH))
    if (content.length > maxContentLength) throw new Error('JobXML document exceeds the maximum supported size')
    if (/<!DOCTYPE|<!ENTITY/i.test(content)) throw new Error('External XML declarations are not allowed')
    const doc: unknown = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, processEntities: JOBXML_ENTITY_LIMITS }).parse(content, true)
    let jobName: string | undefined
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) { node.forEach(visit); return }
      const object = node as Record<string, unknown>
      for (const [key, value] of Object.entries(object)) {
        const items = Array.isArray(value) ? value : [value]
        if (key === 'JOBFile' && value && typeof value === 'object') jobName = String((value as Record<string,unknown>)['@_JobName'] ?? '') || undefined
        if (key === 'PointRecord') for (const item of items) {
          const point = item as Record<string, unknown>
          const grid = point.Grid && typeof point.Grid === 'object' ? point.Grid as Record<string,unknown> : {}
          records.push({ pointId:String(point.Name ?? '').trim(), easting:coordinateNumber(grid.East), northing:coordinateNumber(grid.North), elevation:coordinateNumber(grid.Elev), code:typeof point.Code==='string'?point.Code.trim():undefined })
        }
        if (key === 'RawObservation') for (const item of items) warnings.push(`Raw observation for ${String((item as Record<string,unknown>).TargetID ?? 'unknown target')} — no coordinates computed`)
        visit(value)
      }
    }
    visit(doc)
    return { ok: records.length > 0, records, warnings, jobName }

  } catch {
    return { 
      ok: false, 
      records: [], 
      warnings: ['Failed to parse JobXML file — check file format'] 
    }
  }
}
