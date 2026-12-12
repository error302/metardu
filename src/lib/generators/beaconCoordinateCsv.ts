import { csvField } from '@/lib/export/csvSafety'

/** The beacon fields the coordinate schedule CSV needs from the deed-plan geometry. */
export interface BeaconCoordinateRow {
  station: string
  easting: number
  northing: number
  elevation?: number | null
  monument?: string | null
  markStatus?: string | null
}

function coordinate(value: number): string {
  if (!Number.isFinite(value)) throw new Error('A beacon has a non-finite coordinate; the coordinate CSV was not written.')
  return value.toFixed(3)
}

/**
 * Beacon coordinate schedule CSV.
 *
 * Text fields (beacon id, monument, status) pass through the shared CSV
 * formula-injection defence; coordinates are numeric and keep their sign.
 */
export function buildBeaconCoordinatesCsv(rows: BeaconCoordinateRow[]): string {
  const lines = [
    'Beacon_ID,Easting,Northing,Elevation,Beacon_Type,Status',
    ...rows.map((row) => [
      csvField(row.station),
      coordinate(row.easting),
      coordinate(row.northing),
      typeof row.elevation === 'number' && Number.isFinite(row.elevation) ? row.elevation.toFixed(3) : '',
      csvField(row.monument ?? ''),
      csvField(row.markStatus ?? ''),
    ].join(',')),
  ]
  return lines.join('\r\n')
}
