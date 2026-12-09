/**
 * Shared validation for coordinates whose calculation frame is declared by
 * the input itself. The CRS authority owns registration, projected-CRS checks
 * and coordinate-domain validation; these schemas only translate its findings
 * into field-level Zod issues.
 */
import { z } from 'zod'
import {
  assertProjectedCrs,
  validateCoordinateRange,
} from '@/lib/spatial/projectCrs'

/** Required coordinate fields. There is deliberately no SRID default. */
export const projectedCoordinateShape = {
  easting: z.number().finite(),
  northing: z.number().finite(),
  srid: z.number().int().positive(),
}

export interface ProjectedCoordinateValues {
  easting: number
  northing: number
  srid: number
}

export interface ProjectedCoordinatePaths {
  easting: string
  northing: string
  srid: string
}

const DEFAULT_PATHS: ProjectedCoordinatePaths = {
  easting: 'easting',
  northing: 'northing',
  srid: 'srid',
}

/** Add authority findings to the coordinate field that needs correction. */
export function refineProjectedCoordinate(
  value: ProjectedCoordinateValues,
  ctx: z.RefinementCtx,
  paths: ProjectedCoordinatePaths = DEFAULT_PATHS,
): void {
  const crs = String(value.srid)

  try {
    assertProjectedCrs(crs)
    const range = validateCoordinateRange(value.easting, value.northing, crs)

    for (const message of range.errors) {
      const path = message.startsWith('Easting')
        ? [paths.easting]
        : message.startsWith('Northing')
          ? [paths.northing]
          : []
      ctx.addIssue({ code: 'custom', path, message })
    }
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      path: [paths.srid],
      message: error instanceof Error
        ? error.message
        : 'Select a registered projected CRS before entering coordinates',
    })
  }
}
