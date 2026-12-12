/**
 * Conversion report (directive §11.1: no silent entity loss).
 *
 * An exporter that cannot represent an entity must say so. The report travels
 * with the export result so a caller can show what was omitted and why,
 * instead of handing the user a file that quietly lost data.
 */

export interface ConversionOmission {
  /** Stable description of the omitted entity (record number, id, geometry). */
  entity: string
  /** Why it could not be represented. */
  reason: string
}

export interface ConversionReport {
  omissions: ConversionOmission[]
  omittedCount: number
}

export function createConversionReport(): ConversionReport {
  return { omissions: [], omittedCount: 0 }
}

export function recordOmission(report: ConversionReport, entity: string, reason: string): void {
  report.omissions.push({ entity, reason })
  report.omittedCount = report.omissions.length
}

/** Human-readable report; empty string when nothing was omitted. */
export function formatConversionReport(report: ConversionReport): string {
  if (report.omittedCount === 0) return ''
  return [
    `${report.omittedCount} entit${report.omittedCount === 1 ? 'y was' : 'ies were'} not converted:`,
    ...report.omissions.map((omission) => `  - ${omission.entity}: ${omission.reason}`),
  ].join('\n')
}
