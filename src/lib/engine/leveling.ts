/**
 * Calculation standard: N.N. Basak — Surveying and Levelling
 * Source: N.N. Basak, Surveying and Levelling, Chapters 5-7
 * Source: Ghilani & Wolf, Elementary Surveying 16th Ed., Chapters 5-6
 * Source: RDM 1.1 Kenya 2025, Table 5.1 — Allowable misclosure 10√K mm for direct leveling
 * - No intermediate rounding
 * - Full floating point precision throughout
 * - Round only at final display layer
 * - Bearings: WCB 0-360° clockwise from North
 */

// METARDU Engine - Leveling calculations

import { LevelingResult, LevelingReading } from './types';

export interface LevelingInput {
  readings: Array<{
    station: string;
    bs?: number;
    is?: number;
    fs?: number;
  }>;
  openingRL: number;
  closingRL?: number;
  method: 'rise_and_fall' | 'height_of_collimation';
  distanceKm?: number;
  /**
   * Allowable-misclosure coefficient in mm per √km. Defaults to 10, the value
   * in RDM 1.1 Kenya 2025 Table 5.1 for direct leveling. It is configurable
   * because other specifications and instrument classes use different values;
   * the caller is responsible for confirming the applicable standard.
   */
  misclosureCoefficient?: number;
}

/** Resolve the closure coefficient, falling back to the documented default. */
function closureCoefficient(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 10;
}

/**
 * Explicit closure verdict. Unknown is 'not_evaluated', never a pass:
 * without both a closing RL and a run length there is nothing to compare.
 */
function closureVerdict(
  closingRL: number | undefined,
  allowableMisclosure: number | undefined,
  misclosure: number
): 'acceptable' | 'excessive' | 'not_evaluated' {
  if (closingRL === undefined || allowableMisclosure === undefined) return 'not_evaluated';
  return Math.abs(misclosure) <= allowableMisclosure ? 'acceptable' : 'excessive';
}

export function riseAndFall(input: LevelingInput): LevelingResult {
  const { readings, openingRL, closingRL, distanceKm } = input;

  const results: LevelingReading[] = [{ station: 'BM', reducedLevel: openingRL }];

  let hi: number | null = null;
  let currentRL = openingRL;
  let previousComputedRL = openingRL;
  let lastComputedRL = openingRL;

  const stationRL = new Map<string, number>();
  stationRL.set('BM', openingRL);

  let sumBS = 0;
  let sumFS = 0;
  let sumRise = 0;
  let sumFall = 0;

  for (const reading of readings) {
    const row: LevelingReading = { station: reading.station };

    // 1. Evaluate Foresight first using current setup HI
    if (reading.fs !== undefined && reading.fs !== null) {
      if (hi === null) {
        results.push(row);
        continue;
      }
      row.fs = reading.fs;
      sumFS += reading.fs;

      const rl: number = hi - reading.fs;
      row.reducedLevel = rl;
      stationRL.set(reading.station, rl);

      const diff = rl - previousComputedRL;
      if (diff >= 0) {
        row.rise = diff;
        row.fall = 0;
        sumRise += diff;
      } else {
        row.rise = 0;
        row.fall = Math.abs(diff);
        sumFall += Math.abs(diff);
      }

      previousComputedRL = rl;
      currentRL = rl;
      lastComputedRL = rl;
    }

    // 2. Evaluate Intermediate Sight using current setup HI
    if (reading.is !== undefined && reading.is !== null) {
      if (hi === null) {
        results.push(row);
        continue;
      }
      row.is = reading.is;
      const rl: number = hi - reading.is;
      row.reducedLevel = rl;
      stationRL.set(reading.station, rl);

      const diff = rl - previousComputedRL;
      if (diff >= 0) {
        row.rise = diff;
        row.fall = 0;
        sumRise += diff;
      } else {
        row.rise = 0;
        row.fall = Math.abs(diff);
        sumFall += Math.abs(diff);
      }

      previousComputedRL = rl;
      currentRL = rl;
      lastComputedRL = rl;
    }

    // 3. Evaluate Backsight to establish new setup HI
    if (reading.bs !== undefined && reading.bs !== null) {
      const backsightRL: number = row.reducedLevel ?? stationRL.get(reading.station) ?? currentRL;
      row.bs = reading.bs;
      row.reducedLevel = backsightRL;
      stationRL.set(reading.station, backsightRL);
      sumBS += reading.bs;
      hi = backsightRL + reading.bs;
      currentRL = backsightRL;
      previousComputedRL = backsightRL;
    }

    results.push(row);
  }

  const bsFsDiff = (sumBS - sumFS) - (lastComputedRL - openingRL);
  const riseFallDiff = (sumRise - sumFall) - (lastComputedRL - openingRL);
  const arithmeticCheck = Math.abs(bsFsDiff) < 0.001 && Math.abs(riseFallDiff) < 0.001;

  const misclosure = closingRL !== undefined ? (lastComputedRL - closingRL) : 0;

  const allowableMisclosure = distanceKm !== undefined && distanceKm > 0
    ? closureCoefficient(input.misclosureCoefficient) * Math.sqrt(distanceKm) / 1000
    : undefined;
  const isAcceptable = closingRL !== undefined && allowableMisclosure !== undefined
    ? Math.abs(misclosure) <= allowableMisclosure
    : false;
  const closureStatus = closureVerdict(closingRL, allowableMisclosure, misclosure);

  if (closureStatus === 'acceptable' && misclosure !== 0) {
    const adjustableIndexes: number[] = [];
    for (let i = 1; i < results.length; i++) {
      if (results[i].reducedLevel !== undefined && (results[i].is !== undefined || results[i].fs !== undefined)) {
        adjustableIndexes.push(i);
      }
    }

    const count = adjustableIndexes.length;
    if (count > 0) {
      for (let j = 0; j < adjustableIndexes.length; j++) {
        const i = adjustableIndexes[j];
        const fraction = (j + 1) / count;
        const adjustment = fraction * misclosure;
        const rl = results[i].reducedLevel as number;
        results[i].adjustedRL = rl - adjustment;
      }
    }
  }

  return {
    readings: results,
    misclosure,
    arithmeticCheck,
    ...(allowableMisclosure !== undefined ? { allowableMisclosure } : {}),
    isAcceptable,
    closureStatus,
    closingRLProvided: closingRL !== undefined,
    method: 'rise_and_fall'
  };
}

export function heightOfCollimation(input: LevelingInput): LevelingResult {
  const { readings, openingRL, closingRL, distanceKm } = input;

  const results: LevelingReading[] = [{ station: 'BM', reducedLevel: openingRL }];

  let hi: number | null = null;
  let currentRL = openingRL;
  let lastComputedRL = openingRL;

  const stationRL = new Map<string, number>();
  stationRL.set('BM', openingRL);

  let sumBS = 0;
  let sumFS = 0;

  for (const reading of readings) {
    const row: LevelingReading = { station: reading.station };

    // 1. Evaluate Foresight first using current setup HI
    if (reading.fs !== undefined && reading.fs !== null) {
      if (hi === null) {
        results.push(row);
        continue;
      }
      row.fs = reading.fs;
      sumFS += reading.fs;
      const rl: number = hi - reading.fs;
      row.reducedLevel = rl;
      stationRL.set(reading.station, rl);
      currentRL = rl;
      lastComputedRL = rl;
    }

    // 2. Evaluate Intermediate Sight using current setup HI
    if (reading.is !== undefined && reading.is !== null) {
      if (hi === null) {
        results.push(row);
        continue;
      }
      row.is = reading.is;
      const rl: number = hi - reading.is;
      row.reducedLevel = rl;
      stationRL.set(reading.station, rl);
      currentRL = rl;
      lastComputedRL = rl;
    }

    // 3. Evaluate Backsight to establish new setup HI
    if (reading.bs !== undefined && reading.bs !== null) {
      const backsightRL: number = row.reducedLevel ?? stationRL.get(reading.station) ?? currentRL;
      row.bs = reading.bs;
      row.reducedLevel = backsightRL;
      stationRL.set(reading.station, backsightRL);
      sumBS += reading.bs;
      hi = backsightRL + reading.bs;
      currentRL = backsightRL;
    }

    results.push(row);
  }

  const arithmeticDiff = (sumBS - sumFS) - (lastComputedRL - openingRL);
  const arithmeticCheck = Math.abs(arithmeticDiff) < 0.001;

  const misclosure = closingRL !== undefined ? (lastComputedRL - closingRL) : 0;
  const allowableMisclosure = distanceKm !== undefined && distanceKm > 0
    ? closureCoefficient(input.misclosureCoefficient) * Math.sqrt(distanceKm) / 1000
    : undefined;
  const isAcceptable = closingRL !== undefined && allowableMisclosure !== undefined
    ? Math.abs(misclosure) <= allowableMisclosure
    : false;
  const closureStatus = closureVerdict(closingRL, allowableMisclosure, misclosure);

  return {
    readings: results,
    misclosure,
    arithmeticCheck,
    ...(allowableMisclosure !== undefined ? { allowableMisclosure } : {}),
    isAcceptable,
    closureStatus,
    closingRLProvided: closingRL !== undefined,
    method: 'height_of_collimation'
  };
}
