/**
 * Traverse Computation Engine
 * 
 * Computes adjusted coordinates for a traverse (open or closed)
 * using either the Bowditch/Compass rule or Least Squares adjustment.
 * 
 * For 3rd/4th order: Bowditch adjustment (proportional distribution)
 * For 1st/2nd order: Least Squares adjustment (statistically optimal)
 * 
 * References:
 * - Schofield, W. (2001) "Engineering Surveying"
 * - Anderson & Mikhail (1998) "Surveying: Theory and Practice"
 */

// ─── Types ───────────────────────────────────────────────────────

import { distanceBearing } from '@/lib/engine/distance';
import { bowditchCorrections } from '@/lib/engine/traverse';

export interface TraverseStation {
  name: string;
  easting?: number;    // Known for control points
  northing?: number;   // Known for control points
  isFixed: boolean;    // Control/fixed point
}

export interface TraverseLeg {
  fromStation: string;
  toStation: string;
  bearing: number;       // Decimal degrees (0-360)
  distance: number;      // Meters (already corrected through pipeline)
  stdDevBearing?: number; // Standard deviation of bearing (seconds)
  stdDevDistance?: number; // Standard deviation of distance (meters)
}

export type TraverseClosureStatus = 'acceptable' | 'excessive' | 'not_evaluated'

export interface TraverseResult {
  stations: AdjustedStation[];
  misclosure: {
    easting: number | null;       // meters (null when closure could not be evaluated)
    northing: number | null;      // meters
    linear: number | null;        // meters (total linear misclosure)
    angular: number | null; // seconds (null when independent angle observations are unavailable)
    ratio: string | null;         // e.g., "1:25000"; null when not evaluated or exactly closed
    ratioValue: number | null;    // numeric ratio denominator
  };
  adjustmentMethod: 'bowditch' | 'least_squares';
  order: number;           // 1st, 2nd, 3rd, 4th
  /**
   * Whether misclosure meets the order requirement. `null` when the closure
   * could not be evaluated (for example the closing station is not fixed
   * control) — never treat `null` as a pass.
   */
  passesOrder: boolean | null;
  /** Explicit closure verdict so an unevaluated closure is never reported as acceptable. */
  closureStatus: TraverseClosureStatus;
  totalDistance: number;   // meters
  warnings: string[];
}

export interface AdjustedStation {
  name: string;
  easting: number;
  northing: number;
  correctionE: number;     // Correction applied (meters)
  correctionN: number;     // Correction applied (meters)
  isFixed: boolean;
  stdDevE?: number;        // From least squares
  stdDevN?: number;        // From least squares
}

// ─── Accuracy Order Requirements ─────────────────────────────────

/** Minimum misclosure ratio for each survey order */
export const ORDER_REQUIREMENTS: Record<number, number> = {
  1: 100000,   // 1st order: 1:100,000
  2: 20000,    // 2nd order: 1:20,000
  3: 10000,    // 3rd order: 1:10,000 (Kenya cadastral minimum)
  4: 5000,     // 4th order: 1:5,000 (topographic)
};

/**
 * Linear misclosure below this (metres) is floating-point noise, not a measured
 * closure. Reporting a ratio for it would print a meaningless 1:10¹⁶ precision.
 */
const EXACT_CLOSURE_EPSILON_M = 1e-9;

/** Default standard deviations for each order */
export const ORDER_STDS: Record<number, { angle: number; distPPM: number }> = {
  1: { angle: 1.0, distPPM: 5 },       // 1", 5 ppm
  2: { angle: 2.0, distPPM: 10 },       // 2", 10 ppm
  3: { angle: 5.0, distPPM: 20 },       // 5", 20 ppm
  4: { angle: 10.0, distPPM: 50 },      // 10", 50 ppm
};

// ─── Bowditch (Compass Rule) Adjustment ──────────────────────────

/**
 * Apply Bowditch/Compass rule adjustment to a closed traverse.
 * 
 * The Bowditch rule distributes the misclosure proportionally
 * to the cumulative distance from the start:
 * 
 *   Correction_E(i) = -misclosure_E × (Σd₀→i / Σd_total)
 *   Correction_N(i) = -misclosure_N × (Σd₀→i / Σd_total)
 * 
 * This is the standard method for 3rd and 4th order traverses
 * and is accepted by Kenya Survey Department for cadastral work.
 * 
 * @param stations - Traverse stations (with fixed coordinates for control points)
 * @param legs - Traverse legs with bearings and distances
 * @param order - Required accuracy order (1-4)
 * @returns Traverse result with adjusted coordinates
 */
export function bowditchAdjustment(
  stations: TraverseStation[],
  legs: TraverseLeg[],
  order: number = 3
): TraverseResult {
  const warnings: string[] = [];
  
  // Validate: need at least 2 fixed stations
  const fixedStations = stations.filter(s => s.isFixed && s.easting !== undefined && s.northing !== undefined);
  if (fixedStations.length < 2) {
    throw new Error('Need at least 2 fixed control stations for traverse');
  }
  
  // Compute preliminary coordinates
  const preliminary = computePreliminaryCoordinates(stations, legs);
  
  // Compute misclosure
  const misclosure = computeMisclosure(preliminary, stations, legs);
  
  // This leg model contains bearings and distances, not independent angle observations
  // or a closing azimuth check. Do not report an invented zero angular misclosure.
  warnings.push('Angular closure not assessed: provide independent angle observations or a closing azimuth check.');
  
  // Compute total traverse distance
  const totalDistance = legs.reduce((sum, leg) => sum + leg.distance, 0);
  const requiredRatio = ORDER_REQUIREMENTS[order] ?? ORDER_REQUIREMENTS[3];

  // Compute misclosure ratio only when the closing station is fixed control
  // with coordinates. An unevaluated closure is reported explicitly instead of
  // a fabricated 1:Infinity precision.
  let ratioValue: number | null = null;
  let ratio: string | null = null;
  let passesOrder: boolean | null = null;
  let closureStatus: TraverseClosureStatus = 'not_evaluated';

  if (misclosure.linear !== null) {
    if (misclosure.linear > EXACT_CLOSURE_EPSILON_M) {
      ratioValue = totalDistance / misclosure.linear;
      ratio = `1:${Math.round(ratioValue)}`;
      passesOrder = ratioValue >= requiredRatio;
      closureStatus = passesOrder ? 'acceptable' : 'excessive';
    } else {
      // Exact closure: the ratio is infinite, so report no finite ratio but
      // record that the closure meets every order requirement.
      passesOrder = true;
      closureStatus = 'acceptable';
    }
  } else {
    warnings.push(
      'Closure not assessed: the closing station is not fixed control with known coordinates.'
    );
  }

  misclosure.ratioValue = ratioValue;
  misclosure.ratio = ratio;

  if (passesOrder === false) {
    warnings.push(
      `Traverse closure ${ratio ?? 'unknown'} does NOT meet ${order} order requirement (1:${requiredRatio})`
    );
  }
  
  // Apply Bowditch corrections. The correction kernel is canonical in
  // @/lib/engine/traverse (bowditchCorrections), so this module and the
  // engine traverse cannot drift apart.
  const legDistances = legs.map(l => l.distance)
  const { correctionE, correctionN } =
    misclosure.easting === null || misclosure.northing === null
      ? { correctionE: legDistances.map(() => 0), correctionN: legDistances.map(() => 0) }
      : bowditchCorrections(legDistances, misclosure.easting, misclosure.northing)

  const adjusted: AdjustedStation[] = [];
  let cumulativeCorrectionE = 0;
  let cumulativeCorrectionN = 0;

  for (let i = 0; i < preliminary.length; i++) {
    const station = preliminary[i];

    if (station.isFixed) {
      const fixedStation = stations.find(s => s.name === station.name)
      if (!fixedStation || fixedStation.easting === undefined || fixedStation.northing === undefined) continue
      adjusted.push({
        name: station.name,
        easting: fixedStation.easting,
        northing: fixedStation.northing,
        correctionE: 0,
        correctionN: 0,
        isFixed: true,
      });
    } else {
      // Cumulative correction up to this station. Without an evaluated
      // closure the corrections are zero, never a fabricated adjustment.
      adjusted.push({
        name: station.name,
        easting: (station.easting ?? 0) + cumulativeCorrectionE,
        northing: (station.northing ?? 0) + cumulativeCorrectionN,
        correctionE: cumulativeCorrectionE,
        correctionN: cumulativeCorrectionN,
        isFixed: false,
      });
    }

    // Add this leg's correction before moving to the next station.
    const legIndex = legs.findIndex(l => l.fromStation === station.name);
    if (legIndex >= 0) {
      cumulativeCorrectionE += correctionE[legIndex];
      cumulativeCorrectionN += correctionN[legIndex];
    }
  }
  
  return {
    stations: adjusted,
    misclosure,
    adjustmentMethod: 'bowditch',
    order,
    passesOrder,
    closureStatus,
    totalDistance,
    warnings,
  };
}

// ─── Helper Functions ────────────────────────────────────────────

/**
 * Compute preliminary (unadjusted) traverse coordinates.
 */
function computePreliminaryCoordinates(
  stations: TraverseStation[],
  legs: TraverseLeg[]
): TraverseStation[] {
  const result: TraverseStation[] = [];
  const coordMap = new Map<string, { easting: number; northing: number }>();
  
  // Initialize with fixed station coordinates
  for (const station of stations) {
    if (station.isFixed && station.easting !== undefined && station.northing !== undefined) {
      coordMap.set(station.name, { easting: station.easting, northing: station.northing });
    }
  }
  
  // Compute coordinates along each leg
  for (const leg of legs) {
    const from = coordMap.get(leg.fromStation);
    if (!from) {
      throw new Error(`No coordinates for station ${leg.fromStation}`);
    }
    
    const bearingRad = leg.bearing * Math.PI / 180;
    const dE = leg.distance * Math.sin(bearingRad);
    const dN = leg.distance * Math.cos(bearingRad);
    
    const toCoord = {
      easting: from.easting + dE,
      northing: from.northing + dN,
    };
    
    coordMap.set(leg.toStation, toCoord);
  }
  
  // Build result preserving order
  for (const station of stations) {
    const coord = coordMap.get(station.name);
    result.push({
      name: station.name,
      easting: coord?.easting,
      northing: coord?.northing,
      isFixed: station.isFixed,
    });
  }
  
  return result;
}

/**
 * Compute linear misclosure of a closed traverse.
 */
function computeMisclosure(
  preliminary: TraverseStation[],
  original: TraverseStation[],
  legs: TraverseLeg[]
): TraverseResult['misclosure'] {
  const unevaluated: TraverseResult['misclosure'] = {
    easting: null,
    northing: null,
    linear: null,
    angular: null,
    ratio: null,
    ratioValue: null,
  };

  // For a closed traverse, the last computed position should
  // match the closing fixed point
  const lastLeg = legs[legs.length - 1];
  if (!lastLeg) return unevaluated;

  // Find the last computed position
  const lastComputed = preliminary.find(s => s.name === lastLeg.toStation);
  const closingPoint = original.find(s => s.name === lastLeg.toStation && s.isFixed);

  // Without fixed control coordinates there is no closure to measure. Returning
  // zeros here would be reported as a perfect (1:Infinity) closure.
  if (!closingPoint || closingPoint.easting === undefined || closingPoint.northing === undefined) {
    return unevaluated;
  }
  if (!lastComputed || lastComputed.easting === undefined || lastComputed.northing === undefined) {
    return unevaluated;
  }

  const dE = lastComputed.easting - closingPoint.easting;
  const dN = lastComputed.northing - closingPoint.northing;
  const linear = Math.sqrt(dE * dE + dN * dN);

  return {
    easting: dE,
    northing: dN,
    linear,
    angular: null,
    ratio: null,
    ratioValue: null,
  };
}

/**
 * Compute forward bearing from two coordinate pairs.
 *
 * Delegates to the canonical inverse in `@/lib/engine/distance`. Returns
 * `NaN` when the points coincide (direction is indeterminate), never a
 * silent 0°.
 */
export function computeBearing(
  fromE: number,
  fromN: number,
  toE: number,
  toN: number
): number {
  return distanceBearing(
    { easting: fromE, northing: fromN },
    { easting: toE, northing: toN },
  ).bearing;
}

/**
 * Compute distance between two coordinate pairs.
 * Delegates to the canonical inverse in `@/lib/engine/distance`.
 */
export function computeDistance(
  fromE: number,
  fromN: number,
  toE: number,
  toN: number
): number {
  return distanceBearing(
    { easting: fromE, northing: fromN },
    { easting: toE, northing: toN },
  ).distance;
}
