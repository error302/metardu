/**
 * Calculation standard: N.N. Basak — Surveying and Levelling
 * Source: N.N. Basak, Surveying and Levelling, Chapters 10-11
 * Source: Ghilani & Wolf, Elementary Surveying 16th Ed., Chapters 10, 12
 * Precision defaults below are screening targets, not statutory minima.
 * - No intermediate rounding
 * - Full floating point precision throughout
 * - Round only at final display layer
 * - Bearings: WCB 0-360° clockwise from North
 */

// METARDU Engine - Traverse calculations

import { NamedPoint2D, TraverseResult, TraverseLeg } from './types';
import { toRadians, bearingToString } from './angles';

// Screening defaults only. A project must declare its applicable tolerance.
export const TRAVERSE_PRECISION_STANDARDS = {
  cadastral: 5000,      // 1:5000 screening target; not a universal legal minimum
  engineering: 3000,    // 1:3000 minimum
  topographic: 1000,   // 1:1000 minimum
  geodetic: 10000,     // 1:10000 minimum
  mining: 5000,
  hydrographic: 1000,
  drone: 1000,
  deformation: 10000,
} as const;

export type SurveyTypeKey = keyof typeof TRAVERSE_PRECISION_STANDARDS;

/**
 * Angular misclosure tolerance in seconds of arc.
 * Kenya Survey Regulations 1994.
 * @param stationCount - Number of angles observed in the traverse
 */
export function angularClosureTolerance(stationCount: number): number {
  return 60 * Math.sqrt(stationCount); // seconds
}

/**
 * Evaluates whether a traverse meets the configured screening target.
 * @param linearMisclosure - Total linear misclosure in metres
 * @param perimeter - Total traverse perimeter in metres
 * @param surveyType - Must match one of the 8 locked survey types
 * @returns precision ratio (e.g. 5000 means 1:5000), and whether it meets the screening target.
 *   When the closure cannot be evaluated (non-finite misclosure or zero perimeter)
 *   `ratio` is `NaN`, `passes` is `false` and `status` is `'not_evaluated'` — never a pass.
 */
export function evaluateTraverseClosure(
  linearMisclosure: number,
  perimeter: number,
  surveyType: SurveyTypeKey
): { ratio: number; passes: boolean; minimum: number; status: 'evaluated' | 'not_evaluated' } {
  const minimum = TRAVERSE_PRECISION_STANDARDS[surveyType];
  if (!Number.isFinite(linearMisclosure) || linearMisclosure < 0 || !Number.isFinite(perimeter) || perimeter <= 0) {
    return { ratio: Number.NaN, passes: false, minimum, status: 'not_evaluated' };
  }
  if (linearMisclosure === 0) {
    return { ratio: Infinity, passes: true, minimum, status: 'evaluated' };
  }
  const ratio = perimeter / linearMisclosure;
  return { ratio: Math.round(ratio), passes: ratio >= minimum, minimum, status: 'evaluated' };
}

export interface TraverseInput {
  points: NamedPoint2D[];
  distances: number[];
  bearings: number[];
  closingPoint?: { easting: number; northing: number };
}

export interface ForwardTraverseInput {
  start: NamedPoint2D;
  stations: string[]; // next stations (length = legs)
  distances: number[];
  bearings: number[]; // WCB degrees (length = legs)
}

export interface ForwardTraverseResult {
  legs: Array<{
    from: string;
    to: string;
    distance: number;
    bearing: number;
    bearingDMS: string;
    deltaE: number;
    deltaN: number;
    easting: number;
    northing: number;
  }>;
  totalDistance: number;
  end: NamedPoint2D;
}

/**
 * Classifies traverse precision based on the precision ratio.
 * ratio = perimeter / linearMisclosure (e.g. 5000 means 1:5000)
 * Grade bands are presentation guides, not jurisdiction-specific acceptance.
 * FIXED: Previous version incorrectly compared ratio against 1/N (reciprocals),
 * causing ALL traverses to be graded 'excellent'. The ratio is already a large
 * number (e.g. 5000 for 1:5000), not a small fraction.
 */
function calculatePrecisionGrade(ratio: number): 'excellent' | 'good' | 'acceptable' | 'poor' {
  // ratio >= 1:10000 → excellent (geodetic/deformation quality)
  if (ratio >= 10000) return 'excellent';
  // ratio >= 1:5000 → good (cadastral/mining quality)
  if (ratio >= 5000) return 'good';
  // ratio >= 1:3000 → acceptable (engineering quality)
  if (ratio >= 3000) return 'acceptable';
  // ratio >= 1:1000 → poor but usable (topographic)
  if (ratio >= 1000) return 'poor';
  // Below 1:1000 → unacceptable
  return 'poor';
}

/**
 * Forward (unadjusted) traverse coordinate propagation.
 * Derived from standard traverse computation:
 *  ΔN = D·cos(WCB), ΔE = D·sin(WCB)
 */
export function forwardTraverse(input: ForwardTraverseInput): ForwardTraverseResult {
  const { start, stations, distances, bearings } = input
  const legs: ForwardTraverseResult['legs'] = []

  let totalDistance = 0
  let currentE = start.easting
  let currentN = start.northing

  const startName = start.name || 'START'

  for (let i = 0; i < bearings.length; i++) {
    const bearing = bearings[i]
    const distance = distances[i]
    const rad = toRadians(bearing)

    const deltaN = distance * Math.cos(rad)
    const deltaE = distance * Math.sin(rad)

    currentN += deltaN
    currentE += deltaE
    totalDistance += distance

    legs.push({
      from: i === 0 ? startName : stations[i - 1] || `P${i + 1}`,
      to: stations[i] || `P${i + 2}`,
      distance,
      bearing,
      bearingDMS: bearingToString(bearing),
      deltaE,
      deltaN,
      easting: currentE,
      northing: currentN,
    })
  }

  return {
    legs,
    totalDistance,
    end: { name: stations[stations.length - 1] || 'END', easting: currentE, northing: currentN },
  }
}

/**
 * Bowditch (Compass) Rule — shared correction kernel.
 *
 * This is THE single implementation of the rule in METARDU. Both
 * `bowditchAdjustment` (below) and `computations/traverseEngine.ts`
 * (`computeTraverse` + `computeBowditchAdjustment`) delegate here.
 *
 *   correction_i = −(misclosure / ΣD) × D_i
 *
 * Source: Basak, Chapter 11 — corrections proportional to leg distance.
 * Source: Ghilani & Wolf, Chapter 12 — Bowditch adjustment formula.
 *
 * @param distances horizontal leg distances (ΣD is computed internally)
 * @param misclosureE departure misclosure (Σdep − ΔE_target)
 * @param misclosureN latitude misclosure (Σlat − ΔN_target)
 */
export function bowditchCorrections(
  distances: number[],
  misclosureE: number,
  misclosureN: number
): { correctionE: number[]; correctionN: number[] } {
  const totalDistance = distances.reduce((s, d) => s + d, 0);
  if (totalDistance === 0) {
    return {
      correctionE: distances.map(() => 0),
      correctionN: distances.map(() => 0),
    };
  }
  return {
    correctionE: distances.map((d) => -(misclosureE * (d / totalDistance))),
    correctionN: distances.map((d) => -(misclosureN * (d / totalDistance))),
  };
}

export function bowditchAdjustment(input: TraverseInput): TraverseResult {
  const { points, distances, bearings, closingPoint } = input;
  
  // Source: Basak, Chapter 11 — Bowditch (Compass) Rule: corrections proportional to leg distance
  // Source: Ghilani & Wolf, Chapter 12 — Bowditch adjustment formula
  let sumLat = 0;
  let sumDep = 0;
  let totalDistance = 0;
  
  const legs: TraverseLeg[] = [];
  
  for (let i = 0; i < bearings.length; i++) {
    const bearing = bearings[i];
    const distance = distances[i];
    const rad = toRadians(bearing);
    
    const deltaN = distance * Math.cos(rad);
    const deltaE = distance * Math.sin(rad);
    
    sumLat += deltaN;
    sumDep += deltaE;
    totalDistance += distance;
    
    // Raw deltas
    const rawDeltaN = deltaN;
    const rawDeltaE = deltaE;
    
    legs.push({
      from: points[i]?.name || (i === 0 ? points[0]?.name || 'P1' : `P${i + 1}`),
      to: points[i + 1]?.name || `P${i + 2}`,
      distance,
      bearing,
      bearingDMS: bearingToString(bearing),
      rawDeltaE: rawDeltaE,
      rawDeltaN,
      correctionE: 0,
      correctionN: 0,
      adjDeltaE: rawDeltaE,
      adjDeltaN: rawDeltaN,
      adjEasting: 0,
      adjNorthing: 0
    });
  }
  
  // Calculate closing error
  const start = points[0]
  const computedEndNorthing = start.northing + sumLat
  const computedEndEasting = start.easting + sumDep

  const closingErrorN = closingPoint
    ? (closingPoint.northing - computedEndNorthing)
    : -sumLat
  const closingErrorE = closingPoint
    ? (closingPoint.easting - computedEndEasting)
    : -sumDep
  const linearError = Math.sqrt(closingErrorN * closingErrorN + closingErrorE * closingErrorE);
  // precisionRatio = perimeter / linearMisclosure (large number, e.g. 5000 means 1:5000)
  const precisionRatio = totalDistance > 0 ? totalDistance / linearError : Infinity;
  
  // Apply Bowditch corrections via the shared kernel.
  // The kernel takes the misclosure (Σ − target); closingError here is
  // (target − computed end) = −misclosure, hence the negation.
  const { correctionE, correctionN } = bowditchCorrections(
    distances,
    -closingErrorE,
    -closingErrorN
  );

  let currentEasting = points[0].easting;
  let currentNorthing = points[0].northing;
  
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    leg.correctionN = correctionN[i];
    leg.correctionE = correctionE[i];
    
    leg.adjDeltaN = leg.rawDeltaN + correctionN[i];
    leg.adjDeltaE = leg.rawDeltaE + correctionE[i];
    
    currentNorthing += leg.adjDeltaN;
    currentEasting += leg.adjDeltaE;
    
    leg.adjNorthing = currentNorthing;
    leg.adjEasting = currentEasting;
  }
  
  return {
    legs,
    closingErrorE,
    closingErrorN,
    linearError,
    precisionRatio,
    precisionGrade: calculatePrecisionGrade(precisionRatio),
    totalDistance,
    isClosed: legs.length > 0 && totalDistance > 0 && precisionRatio >= 1000, // 1:1000 or better
    closureStatus: legs.length === 0 || totalDistance === 0 ? 'not_evaluated' : precisionRatio >= 1000 ? 'acceptable' : 'excessive',
  };
}

export function transitAdjustment(input: TraverseInput): TraverseResult {
  const { points, distances, bearings, closingPoint } = input;
  
  // Source: Basak, Chapter 11 — Transit Rule: corrections proportional to |Δ| of each leg
  // Source: Ghilani & Wolf, Chapter 12 — Transit adjustment
  let sumLat = 0;
  let sumDep = 0;
  let absSumLat = 0;
  let absSumDep = 0;
  let totalDistance = 0;
  
  const legs: TraverseLeg[] = [];
  
  for (let i = 0; i < bearings.length; i++) {
    const bearing = bearings[i];
    const distance = distances[i];
    const rad = toRadians(bearing);
    
    const deltaN = distance * Math.cos(rad);
    const deltaE = distance * Math.sin(rad);
    
    sumLat += deltaN;
    sumDep += deltaE;
    absSumLat += Math.abs(deltaN);
    absSumDep += Math.abs(deltaE);
    totalDistance += distance;
    
    legs.push({
      from: points[i]?.name || (i === 0 ? points[0]?.name || 'P1' : `P${i + 1}`),
      to: points[i + 1]?.name || `P${i + 2}`,
      distance,
      bearing,
      bearingDMS: bearingToString(bearing),
      rawDeltaE: deltaE,
      rawDeltaN: deltaN,
      correctionE: 0,
      correctionN: 0,
      adjDeltaE: deltaE,
      adjDeltaN: deltaN,
      adjEasting: 0,
      adjNorthing: 0
    });
  }
  
  // Closing error — support link traverse (closing to a different known point)
  // Source: Basak Ch.11, Ghilani & Wolf Ch.12
  const start = points[0]
  const computedEndNorthing = start.northing + sumLat
  const computedEndEasting = start.easting + sumDep

  const closingErrorN = closingPoint
    ? (closingPoint.northing - computedEndNorthing)
    : -sumLat
  const closingErrorE = closingPoint
    ? (closingPoint.easting - computedEndEasting)
    : -sumDep
  const linearError = Math.sqrt(closingErrorN * closingErrorN + closingErrorE * closingErrorE);
  // precisionRatio = perimeter / linearMisclosure (large number, e.g. 5000 means 1:5000)
  const precisionRatio = totalDistance > 0 ? totalDistance / linearError : Infinity;
  
  // Apply Transit rule corrections
  let currentEasting = points[0].easting;
  let currentNorthing = points[0].northing;
  
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    
    let correctionN = 0;
    let correctionE = 0;
    
    // FIXED: Removed spurious negative sign. Transit rule correction = (|Δ|/Σ|Δ|) × closingError.
    // The closingError already carries the correct sign.
    // Source: Basak Ch.11; Ghilani & Wolf Ch.12.
    if (absSumLat > 0) {
      correctionN = (Math.abs(leg.rawDeltaN) / absSumLat) * closingErrorN;
    }
    if (absSumDep > 0) {
      correctionE = (Math.abs(leg.rawDeltaE) / absSumDep) * closingErrorE;
    }
    
    leg.correctionN = correctionN;
    leg.correctionE = correctionE;
    
    leg.adjDeltaN = leg.rawDeltaN + correctionN;
    leg.adjDeltaE = leg.rawDeltaE + correctionE;
    
    currentNorthing += leg.adjDeltaN;
    currentEasting += leg.adjDeltaE;
    
    leg.adjNorthing = currentNorthing;
    leg.adjEasting = currentEasting;
  }
  
  return {
    legs,
    closingErrorE,
    closingErrorN,
    linearError,
    precisionRatio,
    precisionGrade: calculatePrecisionGrade(precisionRatio),
    totalDistance,
    isClosed: legs.length > 0 && totalDistance > 0 && precisionRatio >= 1000, // 1:1000 or better
    closureStatus: legs.length === 0 || totalDistance === 0 ? 'not_evaluated' : precisionRatio >= 1000 ? 'acceptable' : 'excessive',
  };
}

/**
 * Raised when a traverse adjustment cannot produce a unique solution (for
 * example a singular normal-equation matrix). Callers must surface this as a
 * failure; it is never replaced by a different adjustment method.
 */
export class TraverseAdjustmentError extends Error {
  constructor(readonly code: 'singular_normal_equations', message: string) {
    super(message);
    this.name = 'TraverseAdjustmentError';
  }
}

/**
 * Crandall's least-squares distance adjustment.
 *
 * @throws {TraverseAdjustmentError} with code `singular_normal_equations` if
 *   the normal-equation matrix is singular (e.g. a straight-line traverse has
 *   no unique 2D adjustment). It deliberately does NOT fall back to Bowditch.
 */
export function crandallAdjustment(input: TraverseInput): TraverseResult {
  const { points, distances, bearings, closingPoint } = input;

  // Source: N.N. Basak — Surveying and Levelling, Chapter 11
  // Source: Ghilani & Wolf, Elementary Surveying 16th Ed., Chapter 12
  // Crandall's Method: distributes angular misclosure first (assumed done),
  // then adjusts distances minimizing Σ(correction²/distance²)
  let sumLat = 0;
  let sumDep = 0;
  let totalDistance = 0;
  
  const legs: TraverseLeg[] = [];
  
  for (let i = 0; i < bearings.length; i++) {
    const bearing = bearings[i];
    const distance = distances[i];
    const rad = toRadians(bearing);
    
    const deltaN = distance * Math.cos(rad);
    const deltaE = distance * Math.sin(rad);
    
    sumLat += deltaN;
    sumDep += deltaE;
    totalDistance += distance;
    
    legs.push({
      from: points[i]?.name || (i === 0 ? points[0]?.name || 'P1' : `P${i + 1}`),
      to: points[i + 1]?.name || `P${i + 2}`,
      distance,
      bearing,
      bearingDMS: bearingToString(bearing),
      rawDeltaE: deltaE,
      rawDeltaN: deltaN,
      correctionE: 0,
      correctionN: 0,
      adjDeltaE: deltaE,
      adjDeltaN: deltaN,
      adjEasting: 0,
      adjNorthing: 0
    });
  }
  
  const start = points[0];
  const computedEndNorthing = start.northing + sumLat;
  const computedEndEasting = start.easting + sumDep;

  const closingErrorN = closingPoint
    ? (closingPoint.northing - computedEndNorthing)
    : -sumLat;
  const closingErrorE = closingPoint
    ? (closingPoint.easting - computedEndEasting)
    : -sumDep;
  const linearError = Math.sqrt(closingErrorN * closingErrorN + closingErrorE * closingErrorE);
  const precisionRatio = totalDistance > 0 ? totalDistance / linearError : Infinity;
  
  // Crandall's Least Squares System
  // [A B] [λ₁] = [closingErrorE]
  // [B C] [λ₂] = [closingErrorN]
  let A = 0;
  let B = 0;
  let C = 0;
  
  for (const leg of legs) {
    A += leg.rawDeltaE * leg.rawDeltaE;
    B += leg.rawDeltaE * leg.rawDeltaN;
    C += leg.rawDeltaN * leg.rawDeltaN;
  }
  
  const det = A * C - B * B;
  // Relative singularity test: the normal matrix scales with distance².
  const detScale = Math.max(Math.abs(A * C), Math.abs(B * B), 1);
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * detScale) {
    throw new TraverseAdjustmentError(
      'singular_normal_equations',
      'Crandall adjustment failed: the normal-equation matrix is singular (the traverse geometry does not define a unique 2D adjustment). No fallback method was applied.'
    );
  }

  const lambda1 = (closingErrorE * C - closingErrorN * B) / det;
  const lambda2 = (A * closingErrorN - B * closingErrorE) / det;

  let currentEasting = start.easting;
  let currentNorthing = start.northing;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];

    const correctionE = lambda1 * leg.rawDeltaE * leg.rawDeltaE + lambda2 * leg.rawDeltaE * leg.rawDeltaN;
    const correctionN = lambda1 * leg.rawDeltaE * leg.rawDeltaN + lambda2 * leg.rawDeltaN * leg.rawDeltaN;
    
    leg.correctionE = correctionE;
    leg.correctionN = correctionN;
    
    leg.adjDeltaE = leg.rawDeltaE + correctionE;
    leg.adjDeltaN = leg.rawDeltaN + correctionN;
    
    currentEasting += leg.adjDeltaE;
    currentNorthing += leg.adjDeltaN;
    
    leg.adjEasting = currentEasting;
    leg.adjNorthing = currentNorthing;
  }
  
  return {
    legs,
    closingErrorE,
    closingErrorN,
    linearError,
    precisionRatio,
    precisionGrade: calculatePrecisionGrade(precisionRatio),
    totalDistance,
    isClosed: legs.length > 0 && totalDistance > 0 && precisionRatio >= 1000,
    closureStatus: legs.length === 0 || totalDistance === 0 ? 'not_evaluated' : precisionRatio >= 1000 ? 'acceptable' : 'excessive',
  };
}

