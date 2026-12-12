import { csvTextCell } from './csvSafety'

export interface CoordinateScheduleRow {
  name: string
  easting: number
  northing: number
  elevation?: number | null
  is_control?: boolean
}

/**
 * Coordinate schedule CSV — the portable interchange every office accepts.
 *
 * Point names are operator-supplied text and go through the shared
 * formula-injection defence; coordinates stay numeric (a signed coordinate is
 * data, not a formula).
 */
export function buildCoordinateScheduleCsv(points: CoordinateScheduleRow[]): string {
  const header = 'point_name,easting,northing,elevation,type'
  const rows = points.map((p) => {
    if (!Number.isFinite(p.easting) || !Number.isFinite(p.northing)) {
      throw new Error(`Point ${p.name || '(unnamed)'} has a non-finite coordinate; the coordinate schedule was not written.`)
    }
    return [
      csvTextCell(p.name),
      p.easting.toFixed(4),
      p.northing.toFixed(4),
      p.elevation == null ? '' : Number(p.elevation).toFixed(4),
      p.is_control ? 'control' : 'survey',
    ].join(',')
  })
  return [header, ...rows].join('\r\n')
}
