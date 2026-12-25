/**
 * Deterministic deed-text extraction.
 *
 * This module extracts bearings, distances, parcel references and area
 * mentions from deed or mutation text. It does not decide ownership, rights,
 * boundaries on the ground, or whether a deed is valid. Results must be
 * checked against the original deed by a qualified surveyor.
 */

import { reconstructBoundary, type DeedLeg } from '@/lib/compute/cogoReconstruct'

export interface DeedBearing {
  raw: string
  format: 'quadrant' | 'wcb'
  degrees: number
  minutes: number
  seconds: number
  quadrant?: 'NE' | 'NW' | 'SE' | 'SW'
  azimuthDeg: number
}

export interface DeedCall {
  index: number
  raw: string
  bearing: DeedBearing
  distance: number | null
  distanceUnit: 'm' | 'ft' | null
  distanceM: number | null
}

export interface AreaMention {
  raw: string
  value: number
  unit: string
  squareMetres: number | null
}

export interface CandidateReconstruction {
  method: 'unadjusted_departure_latitude_from_start_0_0'
  pointCount: number
  perimeterM: number
  miscloseDistanceM: number
  miscloseRatio: number
  isClosedWithinOneCentimetre: boolean
  areaM2: number
  notice: string
}

export interface DeedInterpretation {
  extractedAt: string
  inputLength: number
  calls: DeedCall[]
  parcelReferences: string[]
  areaMentions: AreaMention[]
  boundaryWordsFound: string[]
  candidateReconstruction: CandidateReconstruction | null
  warnings: string[]
  uncertainties: string[]
  confidence: 'low' | 'medium' | 'high'
  legalNotice: string
}

interface RawBearing {
  index: number
  raw: string
  format: 'quadrant' | 'wcb'
  degrees: number
  minutes: number
  seconds: number
  quadrant?: 'NE' | 'NW' | 'SE' | 'SW'
  azimuthDeg: number
  end: number
}

const LEGAL_NOTICE =
  'This is a deterministic extraction of bearings, distances and references from the supplied text. ' +
  'It is not a legal interpretation, title opinion, ownership finding or boundary determination. ' +
  'Verify the original deed, units, datum, beacons and any later mutations with a licensed surveyor before use.'

const QUADRANT_RE =
  /\b([NS])\s*(\d{1,3})\s*(?:°|º|deg)?\s*(?:(\d{1,2})\s*(?:'|′|min)?)?\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|sec)?)?\s*([EW])\b/gi
const WCB_RE =
  /\b(\d{1,3})\s*[°º]\s*(\d{1,2})\s*(?:'|′|min)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|sec)?)?/gi
const DISTANCE_RE =
  /(\d+(?:\.\d+)?)\s*(m\b|metres?\b|meters?\b|ft\b|feet\b)/i
const PARCEL_RE =
  /\b(?:L\.?\s?R\.?\s*(?:No\.?|Number)?\s*[\d]+(?:\/[\d]+)*|Title\s*(?:No\.?|Number)?\s*[\d]+(?:\/[\d]+)*|Parcel\s*(?:No\.?|Number)?\s*[\d]+(?:\/[\d]+)*)\b/gi
const AREA_RE =
  /(\d+(?:\.\d+)?)\s*(hectares?|ha\b|acres?|square\s+metres?|sq\.?\s*m\b|m2\b|m²)/gi

function dmsToDecimal(degrees: number, minutes: number, seconds: number): number {
  return degrees + minutes / 60 + seconds / 3600
}

function quadrantAzimuth(prefix: string, suffix: string, decimalDeg: number): number {
  const quadrant = `${prefix.toUpperCase()}${suffix.toUpperCase()}` as 'NE' | 'NW' | 'SE' | 'SW'
  if (quadrant === 'NE') return decimalDeg
  if (quadrant === 'SE') return 180 - decimalDeg
  if (quadrant === 'SW') return 180 + decimalDeg
  return 360 - decimalDeg
}

function collectBearings(text: string): RawBearing[] {
  const found: RawBearing[] = []

  for (const match of text.matchAll(QUADRANT_RE)) {
    const index = match.index ?? 0
    const prefix = match[1]
    const suffix = match[5]
    const degrees = Number(match[2])
    const minutes = match[3] ? Number(match[3]) : 0
    const seconds = match[4] ? Number(match[4]) : 0
    if (degrees > 90 || minutes > 59 || seconds >= 60) continue
    const decimalDeg = dmsToDecimal(degrees, minutes, seconds)
    found.push({
      index,
      raw: match[0].trim(),
      format: 'quadrant',
      degrees,
      minutes,
      seconds,
      quadrant: `${prefix.toUpperCase()}${suffix.toUpperCase()}` as 'NE' | 'NW' | 'SE' | 'SW',
      azimuthDeg: quadrantAzimuth(prefix, suffix, decimalDeg),
      end: index + match[0].length,
    })
  }

  for (const match of text.matchAll(WCB_RE)) {
    const index = match.index ?? 0
    // Skip a whole-circle reading that sits inside a quadrant reading.
    if (found.some((entry) => index >= entry.index && index < entry.end)) continue
    const degrees = Number(match[1])
    const minutes = Number(match[2])
    const seconds = match[3] ? Number(match[3]) : 0
    if (degrees > 360 || minutes > 59 || seconds >= 60) continue
    const azimuthDeg = dmsToDecimal(degrees, minutes, seconds) % 360
    found.push({
      index,
      raw: match[0].trim(),
      format: 'wcb',
      degrees,
      minutes,
      seconds,
      azimuthDeg,
      end: index + match[0].length,
    })
  }

  return found.sort((a, b) => a.index - b.index)
}

function unitLabel(unit: string): 'm' | 'ft' {
  // DISTANCE_RE captures the whole unit token: ft, feet, m, metre(s), meter(s).
  return /^(?:ft|feet)$/i.test(unit) ? 'ft' : 'm'
}

export function interpretDeed(text: string, now: Date = new Date()): DeedInterpretation {
  const source = text.trim()
  const warnings: string[] = []
  const uncertainties: string[] = []
  const bearings = collectBearings(source)
  const calls: DeedCall[] = []

  bearings.forEach((bearing, index) => {
    const nextIndex = bearings[index + 1]?.index ?? source.length
    const segment = source.slice(bearing.end, Math.min(nextIndex, bearing.end + 180))
    const distanceMatch = segment.match(DISTANCE_RE)
    const unit = distanceMatch ? unitLabel(distanceMatch[2]) : null
    const distance = distanceMatch ? Number(distanceMatch[1]) : null
    const distanceM =
      distance == null ? null : unit === 'ft' ? distance * 0.3048 : distance
    calls.push({
      index: index + 1,
      raw: `${bearing.raw}${distanceMatch ? ` ${distanceMatch[0]}` : ''}`,
      bearing: {
        raw: bearing.raw,
        format: bearing.format,
        degrees: bearing.degrees,
        minutes: bearing.minutes,
        seconds: bearing.seconds,
        ...(bearing.quadrant ? { quadrant: bearing.quadrant } : {}),
        azimuthDeg: bearing.azimuthDeg,
      },
      distance,
      distanceUnit: unit,
      distanceM,
    })
  })

  if (calls.length === 0) {
    warnings.push('No quadrant or whole-circle bearings were found in the supplied text.')
  }
  if (calls.some((call) => call.distance == null)) {
    warnings.push('At least one bearing has no distance with a stated unit in the following text.')
  }
  if (calls.some((call) => call.distanceUnit === 'ft')) {
    uncertainties.push('Feet were converted to metres at 0.3048 m per foot; confirm the deed unit.')
  }
  if (calls.some((call) => call.distanceUnit == null)) {
    uncertainties.push('Some distances are missing or have no unit and were not used for reconstruction.')
  }

  const parcelReferences = Array.from(
    new Set(Array.from(source.matchAll(PARCEL_RE), (match) => match[0].replace(/\s+/g, ' ').trim())),
  )

  const areaMentions: AreaMention[] = Array.from(source.matchAll(AREA_RE), (match) => {
    const value = Number(match[1])
    const rawUnit = match[2].toLowerCase()
    const squareMetres = /hectare|ha\b/.test(rawUnit)
      ? value * 10000
      : /acre/.test(rawUnit)
        ? value * 4046.8564224
        : /square|sq|m2|m²/.test(rawUnit)
          ? value
          : null
    return {
      raw: match[0].trim(),
      value,
      unit: rawUnit,
      squareMetres,
    }
  })

  const boundaryWordsFound = ['thence', 'along', 'boundary', 'beacon', 'mutation', 'parcel']
    .filter((word) => new RegExp(`\\b${word}`, 'i').test(source))

  const reconstructable = calls.filter(
    (call) => call.distanceM != null && call.distanceM > 0 && call.distanceUnit === 'm',
  )
  let candidateReconstruction: CandidateReconstruction | null = null
  if (reconstructable.length >= 3) {
    const legs: DeedLeg[] = reconstructable.map((call, index) => ({
      id: `deed-leg-${index + 1}`,
      bearingDeg: String(call.bearing.azimuthDeg),
      bearingMin: '0',
      bearingSec: '0',
      distance: String(call.distanceM),
    }))
    const result = reconstructBoundary(legs, 0, 0, 'WCB')
    candidateReconstruction = {
      method: 'unadjusted_departure_latitude_from_start_0_0',
      pointCount: result.points.length,
      perimeterM: result.perimeter,
      miscloseDistanceM: result.miscloseDistance,
      miscloseRatio: result.miscloseRatio,
      isClosedWithinOneCentimetre: result.isClosed,
      areaM2: result.area,
      notice:
        'Local relative geometry only, starting at (0, 0) with no adjustment and no georeferencing. ' +
        'A non-closure can come from omitted calls, rounding, units or transcription errors.',
    }
    if (!result.isClosed) {
      uncertainties.push(
        `The extracted calls do not close within 0.01 m (misclose ${result.miscloseDistance.toFixed(3)} m). ` +
          'Check for missing calls, boundary words, units or road reserves in the deed.',
      )
    }
  } else {
    warnings.push('Fewer than three complete metre calls were found, so no candidate geometry was reconstructed.')
  }

  uncertainties.push('Geodetic datum, projection, grid convergence and starting coordinates are not inferred from deed text.')
  uncertainties.push('Boundary descriptions can include references to roads, rivers, beacons or adjoining parcels that this extractor does not resolve.')

  const confidence: DeedInterpretation['confidence'] =
    calls.length >= 3 && reconstructable.length >= 3 && parcelReferences.length > 0
      ? 'high'
      : calls.length > 0
        ? 'medium'
        : 'low'

  return {
    extractedAt: now.toISOString(),
    inputLength: source.length,
    calls,
    parcelReferences,
    areaMentions,
    boundaryWordsFound,
    candidateReconstruction,
    warnings,
    uncertainties,
    confidence,
    legalNotice: LEGAL_NOTICE,
  }
}
