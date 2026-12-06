import { assertProjectedCrs } from '@/lib/spatial/projectCrs'

/**
 * Resolve the grid used by survey calculations without conflating it with the
 * map's display projection. Linked projects must use their persisted CRS. An
 * unlinked map may use a projected grid only after the user explicitly picks
 * one in the projection control.
 */
export function resolveMapSurveyCrs(input: {
  projectId: string | null
  declaredProjectCrs: string | null
  selectedUnlinkedSurveyCrs: string
}): string | null {
  if (input.projectId) {
    if (!input.declaredProjectCrs) return null
    return assertProjectedCrs(input.declaredProjectCrs).code
  }

  if (!input.selectedUnlinkedSurveyCrs || input.selectedUnlinkedSurveyCrs === 'EPSG:3857') return null
  return assertProjectedCrs(input.selectedUnlinkedSurveyCrs).code
}

/**
 * Infer the survey calculation grid from a geographic position.
 *
 * Kenya's national grids are Arc 1960 UTM 36S/37S and are used across the
 * whole country, including the area north of the equator. Elsewhere we only
 * offer the southern WGS 84 UTM 36S/37S grids that the switcher supports;
 * a position outside those zones yields no suggestion rather than a guess.
 *
 * This is a display/calculation convenience: it never rewrites observations
 * and it is never applied to a linked project, whose saved CRS is authoritative.
 */
export function suggestSurveyCrsForLocation(location: { lat: number; lon: number } | null): string | null {
  if (!location) return null
  const { lat, lon } = location
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null

  const zone = Math.floor((lon + 180) / 6) + 1
  if (zone !== 36 && zone !== 37) return null

  const kenya = lon >= 33.5 && lon <= 42.5 && lat >= -5.5 && lat <= 6.5
  if (kenya) return `EPSG:210${zone}`
  if (lat < 0) return `EPSG:327${zone}`
  return null
}

/**
 * Decide whether an inferred grid should be applied automatically.
 * A manual choice wins forever; a linked project always keeps its saved CRS.
 */
export function resolveAutoSurveyCrs(input: {
  projectId: string | null
  manuallySelected: boolean
  currentCrs: string
  location: { lat: number; lon: number } | null
}): string | null {
  if (input.projectId || input.manuallySelected) return null
  const suggested = suggestSurveyCrsForLocation(input.location)
  if (!suggested || suggested === input.currentCrs) return null
  return suggested
}
