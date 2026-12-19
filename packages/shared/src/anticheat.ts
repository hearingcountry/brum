import type { CircuitDef } from './types.js';
import type { TrackSpline } from './spline.js';

/**
 * Theoretical upper limits for anti-cheat sanity checks on Cloudflare Workers (/api/runs/finish)
 * and Durable Object live rooms. Generous enough to never false-positive on Blue Fire + Shockwave
 * + Barrel-Roll shortcuts, strict enough to reject timer tampering or speed hacks.
 */
export const MAX_PLAUSIBLE_PEAK_SPEED_KMH = 330; // ~91.7 m/s instantaneous ramp/shockwave burst
export const MAX_PLAUSIBLE_AVG_LAP_SPEED_MS = 74; // ~266.4 km/h average over an entire lap
export const MAX_PLAUSIBLE_SECTOR_SPEED_MS = 86; // ~309.6 km/h average over a single short sector
export const MIN_PLAUSIBLE_PEAK_SPEED_KMH = 25;
export const MAX_PLAUSIBLE_LAP_MS = 600_000; // 10 minutes max per lap

export interface TimeTrialValidationResult {
  valid: boolean;
  reasons: string[];
  computedTotalMs: number;
  computedAvgSpeedKmh: number;
  suspectedCheatScore: number;
}

/**
 * Sanity validator for `/api/runs/finish` leaderboard submissions.
 * Accepts either a single total/lap time in milliseconds OR an array of per-lap times in milliseconds.
 */
export function validateTimeTrialRun(
  circuit: CircuitDef,
  lapMs: number | readonly number[],
  sectorMs?: readonly number[],
  maxSpeedKmh?: number,
): TimeTrialValidationResult {
  const reasons: string[] = [];
  let cheatScore = 0;

  const lapsArray: number[] = Array.isArray(lapMs) ? [...lapMs] : [lapMs as number];

  if (lapsArray.length === 0) {
    reasons.push('Empty lap times array.');
    return {
      valid: false,
      reasons,
      computedTotalMs: 0,
      computedAvgSpeedKmh: 0,
      suspectedCheatScore: 100,
    };
  }

  for (let i = 0; i < lapsArray.length; i++) {
    const t = lapsArray[i]!;
    if (!Number.isFinite(t) || t <= 0) {
      reasons.push(`Lap ${i + 1} time is non-positive or non-finite (${t}).`);
      cheatScore += 50;
    } else if (t > MAX_PLAUSIBLE_LAP_MS) {
      reasons.push(`Lap ${i + 1} exceeded maximum allowed duration (${t}ms).`);
      cheatScore += 20;
    }
  }

  const isMultiLapTotalScalar = !Array.isArray(lapMs) && circuit.laps > 1;
  const computedTotalMs = lapsArray.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);

  // If a scalar time is passed for a multi-lap race, infer whether it represents 1 lap or full race
  // by checking against minimum full-race threshold vs 1-lap threshold.
  const effectiveLapCount = Array.isArray(lapMs)
    ? lapsArray.length
    : isMultiLapTotalScalar && computedTotalMs > (circuit.lengthMeters / MAX_PLAUSIBLE_AVG_LAP_SPEED_MS) * 1000 * 1.45
      ? circuit.laps
      : 1;

  const totalDistanceM = circuit.lengthMeters * effectiveLapCount;
  const minLapMs = Math.floor((circuit.lengthMeters / MAX_PLAUSIBLE_AVG_LAP_SPEED_MS) * 1000);
  const minTotalMs = minLapMs * effectiveLapCount;

  if (Array.isArray(lapMs)) {
    for (let i = 0; i < lapsArray.length; i++) {
      const t = lapsArray[i]!;
      if (Number.isFinite(t) && t < minLapMs) {
        reasons.push(
          `Lap ${i + 1} (${Math.round(t)}ms) is faster than physical minimum (${minLapMs}ms).`,
        );
        cheatScore += 60;
      }
    }
  } else if (computedTotalMs < minTotalMs) {
    reasons.push(
      `Run duration (${Math.round(computedTotalMs)}ms) is faster than physical minimum (${minTotalMs}ms).`,
    );
    cheatScore += 60;
  }

  const computedAvgSpeedKmh =
    computedTotalMs > 0 ? Number(((totalDistanceM / (computedTotalMs / 1000)) * 3.6).toFixed(2)) : 0;

  if (computedAvgSpeedKmh > MAX_PLAUSIBLE_AVG_LAP_SPEED_MS * 3.6) {
    reasons.push(
      `Average speed (${computedAvgSpeedKmh} km/h) exceeds physical ceiling (${(MAX_PLAUSIBLE_AVG_LAP_SPEED_MS * 3.6).toFixed(0)} km/h).`,
    );
    cheatScore += 55;
  }

  // Validate optional sector splits
  if (sectorMs && sectorMs.length > 0) {
    let sectorSum = 0;
    for (let i = 0; i < sectorMs.length; i++) {
      const st = sectorMs[i]!;
      if (!Number.isFinite(st) || st <= 0) {
        reasons.push(`Sector ${i + 1} split is invalid (${st}).`);
        cheatScore += 35;
        continue;
      }
      sectorSum += st;
      const sectorDef = circuit.sectors[i % circuit.sectors.length];
      if (sectorDef) {
        const sectorLen = Math.max(50, sectorDef.sEnd - sectorDef.sStart);
        const minSectorMs = Math.floor((sectorLen / MAX_PLAUSIBLE_SECTOR_SPEED_MS) * 1000);
        if (st < minSectorMs) {
          reasons.push(
            `Sector ${i + 1} (${Math.round(st)}ms) faster than physical minimum (${minSectorMs}ms).`,
          );
          cheatScore += 45;
        }
      }
    }

    // When sector count matches full run sectors or 1-lap sectors, check sum consistency (±18%)
    const expectedSingleLap = circuit.sectors.length;
    const expectedAllLaps = circuit.sectors.length * effectiveLapCount;
    if (sectorMs.length === expectedAllLaps && computedTotalMs > 0) {
      const ratio = sectorSum / computedTotalMs;
      if (ratio < 0.82 || ratio > 1.18) {
        reasons.push(
          `Sector split sum (${Math.round(sectorSum)}ms) disagrees with total time (${Math.round(computedTotalMs)}ms).`,
        );
        cheatScore += 40;
      }
    } else if (sectorMs.length === expectedSingleLap && lapsArray[0] && lapsArray[0] > 0) {
      const targetLap = Array.isArray(lapMs) ? Math.min(...lapsArray) : computedTotalMs / effectiveLapCount;
      const ratio = sectorSum / targetLap;
      if (ratio < 0.72 || ratio > 1.35) {
        reasons.push(
          `Best-lap sector sum (${Math.round(sectorSum)}ms) inconsistent with lap time (${Math.round(targetLap)}ms).`,
        );
        cheatScore += 25;
      }
    }
  }

  // Validate optional telemetry peak speed
  if (maxSpeedKmh !== undefined) {
    if (!Number.isFinite(maxSpeedKmh)) {
      reasons.push('Telemetry maxSpeedKmh is non-finite.');
      cheatScore += 30;
    } else if (maxSpeedKmh > MAX_PLAUSIBLE_PEAK_SPEED_KMH) {
      reasons.push(
        `Peak speed (${maxSpeedKmh.toFixed(1)} km/h) exceeds allowed maximum (${MAX_PLAUSIBLE_PEAK_SPEED_KMH} km/h).`,
      );
      cheatScore += 65;
    } else if (maxSpeedKmh < MIN_PLAUSIBLE_PEAK_SPEED_KMH) {
      reasons.push(`Peak speed (${maxSpeedKmh.toFixed(1)} km/h) is suspiciously low for a finished run.`);
      cheatScore += 25;
    } else if (computedAvgSpeedKmh > maxSpeedKmh * 1.08) {
      reasons.push(
        `Average speed (${computedAvgSpeedKmh} km/h) exceeds reported peak speed (${maxSpeedKmh.toFixed(1)} km/h).`,
      );
      cheatScore += 45;
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    computedTotalMs: Math.round(computedTotalMs),
    computedAvgSpeedKmh,
    suspectedCheatScore: Math.min(100, cheatScore),
  };
}

export interface SplineDeltaValidation {
  valid: boolean;
  deltaS: number;
  impliedSpeedMs: number;
}

/**
 * Fast live tick sanity check for Cloudflare Durable Object multiplayer rooms:
 * ensures a racer did not teleport forward along the track spline between two ticks.
 */
export function validateSplineDelta(
  spline: TrackSpline,
  prevS: number,
  nextS: number,
  dtSeconds: number,
  maxAllowedSpeedMs: number = 105, // ~378 km/h burst allowance incl. network jitter
): SplineDeltaValidation {
  const safeDt = Math.max(0.016, dtSeconds);
  const ds = spline.deltaS(prevS, nextS);
  const impliedSpeedMs = Math.abs(ds) / safeDt;
  return {
    valid: impliedSpeedMs <= maxAllowedSpeedMs,
    deltaS: ds,
    impliedSpeedMs,
  };
}
