/**
 * METARDU Web Worker — Survey Data Computation Engine
 * ====================================================
 * Runs heavy computation off the main thread to prevent UI freezing.
 * Handles: CSV parsing, coordinate transformations, bulk operations.
 *
 * Communication protocol:
 *   Main → Worker: { type: string, payload: any, id: string }
 *   Worker → Main: { type: string, payload: any, id: string, error?: string }
 */

// ─── Message Types ────────────────────────────────────────────────────────

export type WorkerRequestType =
  | 'PARSE_CSV_POINTS'
  | 'PARSE_CSV_OBSERVATIONS'
  | 'PARSE_CSV_LEVELING'
  | 'TRANSFORM_COORDINATES'
  | 'COMPUTE_BEARING_DISTANCE'
  | 'COMPUTE_AREA'
  | 'COMPUTE_TRAVERSE_ADJUSTMENT'
  | 'COMPUTE_LEVEL_NETWORK'
  | 'VALIDATE_FIELD_BOOK'
  | 'GENERATE_IDW_GRID'
  | 'PING'

export type WorkerResponseType =
  | 'PARSE_COMPLETE'
  | 'TRANSFORM_COMPLETE'
  | 'COMPUTE_COMPLETE'
  | 'VALIDATION_COMPLETE'
  | 'PROGRESS'
  | 'PONG'
  | 'ERROR'

export interface WorkerMessage<T = unknown> {
  type: WorkerRequestType | WorkerResponseType
  payload: T
  id: string
}

import { validateFieldBook } from '@/lib/workflows/autoCalculate'
import type { FieldBookRow } from '@/types/fieldbook'
import type { SurveyType } from '@/types/project'
import { adjustLevelNetwork } from '@/lib/survey/digitalLevel/levelNetworkAdjustment'
import type { LevelObservation, LevelControlPoint } from '@/lib/survey/digitalLevel/digitalLevelTypes'
import {
  getRegisteredCrsDefinition,
  resolveEpsg,
  transformPoint,
} from '@/lib/spatial/projectCrs'


// ─── Coordinate Transform ───────────────────────────────────────────────
// Every transform goes through the project CRS authority
// (src/lib/spatial/projectCrs) — the same proj4 registry the API, exporters
// and the map use. A datum change can therefore never be silently ignored:
// each registered CRS carries its own datum parameters (Arc 1960 → WGS 84 is
// the EPSG:1122 3-parameter translation +towgs84=-160,-6,-302).

const PI = Math.PI
const DEG2RAD = PI / 180
const RAD2DEG = 180 / PI

/** A coordinate in geographic (lat/lng) or projected (northing/easting) form. */
export interface TransformCoordinate {
  latitude?: number
  longitude?: number
  /** WorkerBridge sends geographic coordinates as lat/lng. */
  lat?: number
  lng?: number
  northing?: number
  easting?: number
}

export interface CoordTransformParams {
  fromEpsg: number | string
  toEpsg: number | string
  coordinates: TransformCoordinate[]
}

function epsgCode(code: number | string | undefined, role: 'fromEpsg' | 'toEpsg'): string {
  if (code === undefined || code === null || (typeof code === 'string' && code.trim() === '')) {
    throw new Error(
      `TRANSFORM_COORDINATES requires an explicit ${role}: METARDU never assumes a datum or projection.`,
    )
  }
  return typeof code === 'number' ? `EPSG:${code}` : code.trim()
}

/**
 * Refuse pairs that need a datum/grid shift this runtime cannot apply.
 *
 * proj4js has no NTv2 grid support, so a `+nadgrids=` definition (other than
 * the `@null` sphere marker used by Web Mercator) would transform as if no
 * shift existed. A CRS on one datum with no shift parameters at all is
 * equally unsafe when the other side is on a different datum. Both cases are
 * refused with a clear error instead of being approximated silently.
 */
function assertTransformSupported(fromCode: string, toCode: string): void {
  const from = getRegisteredCrsDefinition(fromCode)
  const to = getRegisteredCrsDefinition(toCode)

  for (const { info, def } of [from, to]) {
    const grid = /\+nadgrids=([^\s]+)/.exec(def)?.[1]
    if (grid && grid !== '@null') {
      throw new Error(
        `Cannot transform ${info.code} (${info.name}): it requires the '${grid}' grid shift, which is not available in this runtime. Register it with an equivalent 3/7-parameter +towgs84 transformation instead.`,
      )
    }
  }

  if (from.info.datum !== to.info.datum) {
    for (const { info, def } of [from, to]) {
      const hasShift = /\+towgs84=/.test(def) || /\+nadgrids=/.test(def) || /\+datum=/.test(def)
      if (!hasShift) {
        throw new Error(
          `Cannot transform from ${from.info.code} to ${to.info.code}: ${info.code} is on datum '${info.datum}' but declares no datum-shift parameters. Register it with an explicit +towgs84 or +nadgrids definition.`,
        )
      }
    }
  }
}

function round(value: number, decimals: number): number {
  const scale = 10 ** decimals
  return Math.round(value * scale) / scale
}

/**
 * Transform coordinates between two declared EPSG codes.
 *
 * Input axes follow the SOURCE CRS: easting/northing for a projected CRS,
 * latitude/longitude (or lat/lng) for a geographic one. Output axes follow
 * the TARGET CRS. Unknown CRS codes and unavailable datum/grid shifts throw.
 */
export function transformCoordinates(
  params: CoordTransformParams,
): Array<{ northing: number; easting: number } | { latitude: number; longitude: number }> {
  const fromCode = epsgCode(params.fromEpsg, 'fromEpsg')
  const toCode = epsgCode(params.toEpsg, 'toEpsg')
  assertTransformSupported(fromCode, toCode)

  const fromInfo = resolveEpsg(fromCode)
  const toInfo = resolveEpsg(toCode)
  const coordinates = params.coordinates ?? []

  return coordinates.map((coord) => {
    let x: number
    let y: number
    if (fromInfo.projected) {
      x = coord.easting as number
      y = coord.northing as number
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(
          `Coordinate is missing easting/northing, but source CRS ${fromInfo.code} (${fromInfo.name}) is projected.`,
        )
      }
    } else {
      const lat = coord.latitude ?? coord.lat
      const lon = coord.longitude ?? coord.lng
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        throw new Error(
          `Coordinate is missing latitude/longitude, but source CRS ${fromInfo.code} (${fromInfo.name}) is geographic.`,
        )
      }
      x = lon as number
      y = lat as number
    }

    const [tx, ty] = transformPoint(x, y, fromInfo.code, toInfo.code)

    if (toInfo.projected) {
      return { northing: round(ty, 3), easting: round(tx, 3) }
    }
    return { latitude: round(ty, 8), longitude: round(tx, 8) }
  })
}

/**
 * WGS 84 geographic → Arc 1960 / UTM zone 37S (EPSG:4326 → EPSG:21037).
 * Includes the registered Arc 1960 datum shift (EPSG:1122) — this is NOT a
 * pure WGS84 UTM projection.
 */
export function wgs84ToArc1960UTM37S(lat: number, lng: number): { northing: number; easting: number } {
  const [result] = transformCoordinates({
    fromEpsg: 4326,
    toEpsg: 21037,
    coordinates: [{ latitude: lat, longitude: lng }],
  }) as Array<{ northing: number; easting: number }>
  return result
}

/** Arc 1960 / UTM zone 37S → WGS 84 geographic (EPSG:21037 → EPSG:4326). */
export function arc1960UTM37SToWGS84(northing: number, easting: number): { lat: number; lng: number } {
  const [result] = transformCoordinates({
    fromEpsg: 21037,
    toEpsg: 4326,
    coordinates: [{ northing, easting }],
  }) as Array<{ latitude: number; longitude: number }>
  return { lat: result.latitude, lng: result.longitude }
}

// ─── CSV Parsing ─────────────────────────────────────────────────────────

interface CSVPoint {
  pointName: string
  northing: number
  easting: number
  elevation: number | null
  code: string
  latitude: number
  longitude: number
}

export function parseCSVPoints(csvText: string, delimiter = ','): CSVPoint[] {
  const lines = csvText.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const headers = lines[0].toLowerCase().split(delimiter).map(h => h.trim().replace(/"/g, ''))
  const points: CSVPoint[] = []

  // Column detection
  const colMap: Record<string, number> = {}
  const aliasMap: Record<string, string[]> = {
    pointName: ['point', 'name', 'point_name', 'station', 'id', 'pt'],
    northing: ['north', 'northing', 'y', 'n', 'lat_north', 'n_coord'],
    easting: ['east', 'easting', 'x', 'e', 'lng_east', 'e_coord'],
    elevation: ['elev', 'elevation', 'rl', 'z', 'height', 'level', 'h'],
    code: ['code', 'type', 'beacon', 'mark', 'description'],
    latitude: ['lat', 'latitude', 'φ'],
    longitude: ['lng', 'lon', 'longitude', 'long', 'λ'],
  }

  for (const [key, aliases] of Object.entries(aliasMap)) {
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i]
      // Exact alias match, or substring match only for multi-char aliases.
      // Single-letter aliases (n/e/x/y/h/z) must never match inside an
      // unrelated header ('point' contains 'n'; 'north' contains 'h').
      if (aliases.some(a => h === a || (a.length >= 3 && h.includes(a)))) {
        colMap[key] = i
        break
      }
    }
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    const values = line.split(delimiter).map(v => v.trim().replace(/"/g, ''))
    const pointName = colMap.pointName !== undefined ? values[colMap.pointName] || `PT${i}` : `PT${i}`
    const northing = colMap.northing !== undefined ? parseFloat(values[colMap.northing]) : NaN
    const easting = colMap.easting !== undefined ? parseFloat(values[colMap.easting]) : NaN
    const elevStr = colMap.elevation !== undefined ? values[colMap.elevation] : ''
    const elevation = elevStr && elevStr !== '' && !isNaN(parseFloat(elevStr)) ? parseFloat(elevStr) : null
    const code = colMap.code !== undefined ? values[colMap.code] || 'PT' : 'PT'

    if (isNaN(northing) || isNaN(easting)) continue

    // If lat/lng provided, use them; otherwise compute from UTM
    let latitude: number
    let longitude: number
    if (colMap.latitude !== undefined && colMap.longitude !== undefined) {
      latitude = parseFloat(values[colMap.latitude]) || 0
      longitude = parseFloat(values[colMap.longitude]) || 0
    } else {
      // Assume Arc1960 UTM 37S, convert to WGS84 for storage
      const wgs = arc1960UTM37SToWGS84(northing, easting)
      latitude = wgs.lat
      longitude = wgs.lng
    }

    points.push({ pointName, northing, easting, elevation, code, latitude, longitude })
  }

  return points
}

// ─── CSV Observations & Leveling ─────────────────────────────────────────

interface CSVObservation {
  pointName: string
  northing: number
  easting: number
  elevation: number | null
  code: string
}

/**
 * Parse a CSV of total-station observations. Observations are points, so this
 * reuses the point parser and drops the derived WGS84 coords.
 */
function parseCSVObservations(csvText: string, delimiter = ','): CSVObservation[] {
  return parseCSVPoints(csvText, delimiter).map(p => ({
    pointName: p.pointName,
    northing: p.northing,
    easting: p.easting,
    elevation: p.elevation,
    code: p.code,
  }))
}

interface CSVLevelReading {
  pointName: string
  bs: number | null
  is: number | null
  fs: number | null
  elevation: number | null
}

/**
 * Parse a CSV of leveling staff readings (BS/IS/FS + optional RL).
 */
function parseCSVLeveling(csvText: string, delimiter = ','): CSVLevelReading[] {
  const lines = csvText.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const headers = lines[0].toLowerCase().split(delimiter).map(h => h.trim().replace(/"/g, ''))
  const colMap: Record<string, number> = {}
  const aliasMap: Record<string, string[]> = {
    pointName: ['point', 'name', 'point_name', 'station', 'id', 'pt'],
    bs: ['bs', 'backsight', 'back_sight', 'back'],
    is: ['is', 'intermediate', 'intermediate_sight'],
    fs: ['fs', 'foresight', 'fore_sight', 'fore'],
    elevation: ['elev', 'elevation', 'rl', 'z', 'height', 'level', 'h'],
  }

  for (const [key, aliases] of Object.entries(aliasMap)) {
    for (let hi = 0; hi < headers.length; hi++) {
      const h = headers[hi]
      // Same single-letter guard as parseCSVPoints.
      if (aliases.some(alias => h === alias || (alias.length >= 3 && h.includes(alias)))) {
        colMap[key] = hi
        break
      }
    }
  }

  const readings: CSVLevelReading[] = []
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li].trim()
    if (!line) continue

    const values = line.split(delimiter).map(v => v.trim().replace(/"/g, ''))
    const readNumber = (col: number | undefined): number | null => {
      if (col === undefined) return null
      const v = values[col]
      if (v === undefined || v === '') return null
      const n = parseFloat(v)
      return isNaN(n) ? null : n
    }

    const pointName = colMap.pointName !== undefined ? values[colMap.pointName] || `PT${li}` : `PT${li}`
    readings.push({
      pointName,
      bs: readNumber(colMap.bs),
      is: readNumber(colMap.is),
      fs: readNumber(colMap.fs),
      elevation: readNumber(colMap.elevation),
    })
  }

  return readings
}

// ─── Bearing & Distance ─────────────────────────────────────────────────

export function computeBearingDistance(from: { northing: number; easting: number }, to: { northing: number; easting: number }) {
  const dE = to.easting - from.easting
  const dN = to.northing - from.northing
  const distance = Math.sqrt(dE * dE + dN * dN)

  let bearing: number
  if (dE === 0 && dN === 0) {
    bearing = 0
  } else {
    bearing = (Math.atan2(dE, dN) * RAD2DEG + 360) % 360
  }

  return {
    bearing: Math.round(bearing * 10000) / 10000,
    distance: Math.round(distance * 10000) / 10000,
    dEasting: Math.round(dE * 10000) / 10000,
    dNorthing: Math.round(dN * 10000) / 10000,
  }
}

// ─── Area Computation (Shoelace Formula) ─────────────────────────────────

function computeArea(coordinates: Array<{ northing: number; easting: number }>) {
  let area = 0
  const n = coordinates.length
  if (n < 3) return { areaSqM: 0, areaHa: 0, areaAc: 0 }

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    area += coordinates[i].easting * coordinates[j].northing
    area -= coordinates[j].easting * coordinates[i].northing
  }

  area = Math.abs(area) / 2

  return {
    areaSqM: Math.round(area * 100) / 100,
    areaHa: Math.round(area / 10000 * 100) / 100,
    areaAc: Math.round(area / 4046.8564224 * 100) / 100,
  }
}

// ─── Traverse Adjustment (Bowditch) ─────────────────────────────────────

interface TraverseAdjustInput {
  legs: Array<{
    fromStation: string
    toStation: string
    angle: number      // decimal degrees
    distance: number
  }>
  startCoordinates: { northing: number; easting: number }
  startBearing: number  // decimal degrees
  closed: boolean
  endCoordinates?: { northing: number; easting: number }
}

function computeTraverseAdjustment(input: TraverseAdjustInput) {
  const { legs, startCoordinates, startBearing, closed } = input

  if (legs.length === 0) return { adjustedLegs: [], misclosure: { linear: 0, angular: 0, bearing: 0, ratio: '0:1' } }

  let currentBearing = startBearing
  let totalLatitude = 0
  let totalDeparture = 0

  // Compute bearings with correct back-bearing propagation.
  // FIXED: Previous version was missing the +180° back-bearing in WCB propagation.
  // Source: Basak, Chapter 10 — WCB(forward) = back_bearing(previous line) + observed angle
  // back_bearing(x) = x + 180°
  // DO NOT round intermediate values — this loses precision on long traverses.
  const computedLegs = legs.map((leg: { fromStation: string; toStation: string; angle: number; distance: number }) => {
    // Forward bearing = back bearing of previous + observed angle
    currentBearing = (currentBearing + leg.angle) % 360
    if (currentBearing < 0) currentBearing += 360

    const bearingRad = currentBearing * DEG2RAD
    const dLatitude = leg.distance * Math.cos(bearingRad)
    const dDeparture = leg.distance * Math.sin(bearingRad)

    totalLatitude += dLatitude
    totalDeparture += dDeparture

    const forwardBearing = currentBearing

    // Update currentBearing to BACK BEARING for next iteration
    // This was the critical bug: the old code didn't add 180° here,
    // causing all subsequent bearings to be wrong by 180°.
    currentBearing = (currentBearing + 180) % 360

    return {
      ...leg,
      computedBearing: forwardBearing,
      dLatitude,
      dDeparture,
    }
  })

  // Compute misclosure
  let errorNorthing: number
  let errorEasting: number

  if (closed && input.endCoordinates) {
    errorNorthing = input.endCoordinates.northing - (startCoordinates.northing + totalLatitude)
    errorEasting = input.endCoordinates.easting - (startCoordinates.easting + totalDeparture)
  } else {
    errorNorthing = 0
    errorEasting = 0
  }

  const linearMisclosure = Math.sqrt(errorNorthing * errorNorthing + errorEasting * errorEasting)
  const totalDistance = legs.reduce((sum: number, leg: { distance: number }) => sum + leg.distance, 0)
  const ratio = linearMisclosure > 0 && totalDistance > 0
    ? `1:${Math.round(totalDistance / linearMisclosure)}`
    : 'Perfect'

  // Apply Bowditch adjustment
  const adjustedLegs = computedLegs.map((leg) => {
    const correctionN = totalDistance > 0 ? (leg.distance / totalDistance) * (-errorNorthing) : 0
    const correctionE = totalDistance > 0 ? (leg.distance / totalDistance) * (-errorEasting) : 0

    const adjN = leg.dLatitude + correctionN
    const adjE = leg.dDeparture + correctionE
    const adjDist = Math.sqrt(adjN * adjN + adjE * adjE)
    const adjBearing = (Math.atan2(adjE, adjN) * RAD2DEG + 360) % 360

    return {
      ...leg,
      adjustedBearing: Math.round(adjBearing * 10000) / 10000,
      adjustedDistance: Math.round(adjDist * 1000) / 1000,
      adjustedDLatitude: Math.round(adjN * 1000) / 1000,
      adjustedDDeparture: Math.round(adjE * 1000) / 1000,
    }
  })

  return {
    adjustedLegs,
    misclosure: {
      linear: Math.round(linearMisclosure * 1000) / 1000,
      angular: 0,
      bearing: 0,
      ratio,
    }
  }
}

// ─── IDW Interpolation Grid ─────────────────────────────────────────────

export interface IDWParams {
  points: Array<{ x: number; y: number; value: number }>
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  resolution: number // grid cell size
  power?: number // IDW power (default 2)
}

export function generateIDWGrid(params: IDWParams): { grid: number[][], rows: number, cols: number, bounds: typeof params.bounds } {
  const { points, bounds, resolution, power = 2 } = params
  const cols = Math.ceil((bounds.maxX - bounds.minX) / resolution) + 1
  const rows = Math.ceil((bounds.maxY - bounds.minY) / resolution) + 1

  const grid: number[][] = []

  for (let r = 0; r < rows; r++) {
    const row: number[] = []
    const y = bounds.minY + r * resolution

    for (let c = 0; c < cols; c++) {
      const x = bounds.minX + c * resolution

      let weightedSum = 0
      let weightSum = 0

      for (const pt of points) {
        const dx = x - pt.x
        const dy = y - pt.y
        const dist = Math.sqrt(dx * dx + dy * dy)

        if (dist < 0.0001) {
          weightedSum = pt.value
          weightSum = 1
          break
        }

        const w = 1 / Math.pow(dist, power)
        weightedSum += w * pt.value
        weightSum += w
      }

      row.push(weightedSum / weightSum)
    }
    grid.push(row)
  }

  return { grid, rows, cols, bounds }
}

// ─── Message Handler ────────────────────────────────────────────────────

self.onmessage = function (event: MessageEvent) {
  const { type, payload, id } = event.data as WorkerMessage

  try {
    switch (type) {
      case 'PING':
        self.postMessage({ type: 'PONG', payload: null, id })
        break

      case 'PARSE_CSV_POINTS': {
        const { csvText, delimiter } = payload as { csvText: string; delimiter?: string }
        const points = parseCSVPoints(csvText, delimiter || ',')
        self.postMessage({ type: 'PARSE_COMPLETE', payload: { points, count: points.length }, id })
        break
      }

      case 'PARSE_CSV_OBSERVATIONS': {
        const { csvText, delimiter } = payload as { csvText: string; delimiter?: string }
        const observations = parseCSVObservations(csvText, delimiter || ',')
        self.postMessage({ type: 'PARSE_COMPLETE', payload: { observations, count: observations.length }, id })
        break
      }

      case 'PARSE_CSV_LEVELING': {
        const { csvText, delimiter } = payload as { csvText: string; delimiter?: string }
        const readings = parseCSVLeveling(csvText, delimiter || ',')
        self.postMessage({ type: 'PARSE_COMPLETE', payload: { readings, count: readings.length }, id })
        break
      }

      case 'VALIDATE_FIELD_BOOK': {
        const { entries, surveyType } = payload as { entries: FieldBookRow[]; surveyType?: SurveyType }
        const warnings = validateFieldBook(surveyType || 'cadastral', entries || [])
        const errors = warnings.filter(w => w.severity === 'error')
        self.postMessage({ type: 'VALIDATION_COMPLETE', payload: { errors, warnings }, id })
        break
      }

      case 'COMPUTE_LEVEL_NETWORK': {
        const { observations, controlPoints, order } = payload as {
          observations: LevelObservation[]
          controlPoints: LevelControlPoint[]
          order?: string
        }
        const result = adjustLevelNetwork(observations, controlPoints, order)
        self.postMessage({ type: 'COMPUTE_COMPLETE', payload: result, id })
        break
      }

      case 'TRANSFORM_COORDINATES': {
        const { fromEpsg, toEpsg, coordinates } = payload as CoordTransformParams
        const results = transformCoordinates({ fromEpsg, toEpsg, coordinates })
        self.postMessage({ type: 'TRANSFORM_COMPLETE', payload: { coordinates: results, count: results.length }, id })
        break
      }

      case 'COMPUTE_BEARING_DISTANCE': {
        const { from, to } = payload as { from: { northing: number; easting: number }; to: { northing: number; easting: number } }
        const result = computeBearingDistance(from, to)
        self.postMessage({ type: 'COMPUTE_COMPLETE', payload: result, id })
        break
      }

      case 'COMPUTE_AREA': {
        const { coordinates } = payload as { coordinates: Array<{ northing: number; easting: number }> }
        const result = computeArea(coordinates)
        self.postMessage({ type: 'COMPUTE_COMPLETE', payload: result, id })
        break
      }

      case 'COMPUTE_TRAVERSE_ADJUSTMENT': {
        const result = computeTraverseAdjustment(payload as TraverseAdjustInput)
        self.postMessage({ type: 'COMPUTE_COMPLETE', payload: result, id })
        break
      }

      case 'GENERATE_IDW_GRID': {
        const result = generateIDWGrid(payload as IDWParams)
        self.postMessage({ type: 'COMPUTE_COMPLETE', payload: result, id })
        break
      }

      default:
        self.postMessage({ type: 'ERROR', payload: `Unknown message type: ${type}`, id })
    }
  } catch (error) {
    self.postMessage({
      type: 'ERROR',
      payload: error instanceof Error ? error.message : String(error),
      id
    })
  }
}
