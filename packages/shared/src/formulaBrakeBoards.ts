import type { CircuitId } from './types.js';
import type { RaceMode } from './raceMode.js';
import type { TrackSpline } from './spline.js';

/**
 * Formula brake boards (P3-09). Distances are the output of scripts/geo/formula-brake-boards.cjs: a full-brake
 * run from 200 km/h, measured headless with the P3-08 model, plus the margin. Re-run the script after any change
 * to the grip, brake or spline; tests/regression.cjs fails when these numbers drift from it.
 */
export const BRAKE_BOARD = {
  /** Corner entry target = sqrt(latMs2 * radius). 12 m/s^2 is the study assumption from P3 (formulaBrakeZones), not measured. */
  latMs2: 12,
  /** Margin left between the full-brake run reaching the corner entry speed and the corner entry, metres. */
  marginM: 10,
  /** Board distances are rounded up to this step, metres. */
  stepM: 5,
  /** The run that sets the board starts at the highest test speed, 200 km/h, which is above the Formula top speed. */
  setSpeedKmh: 200,
} as const;

// cornerS is the corner entry on the spline: the sector start that follows each straight (Kelok Barat, Kelok Selatan).
export const FORMULA_BRAKE_BOARDS: Partial<Record<CircuitId, readonly { cornerS: number; distanceM: number }[]>> = {
  'formula-fiktif': [
    { cornerS: 1200, distanceM: 35 },
    { cornerS: 3952, distanceM: 40 },
  ],
};

/** Tightest curvature radius in the window [fromS, fromS + lengthM]. Same estimate as the tests and computeMetrics. */
export function minRadiusAheadM(spline: TrackSpline, fromS: number, lengthM: number): number {
  const n = spline.sampleCount, ds = spline.length / n, span = 4;
  let best = Infinity;
  for (let d = 0; d <= lengthM; d += ds) {
    const s = ((fromS + d) % spline.length + spline.length) % spline.length;
    const i = Math.round(s / ds) % n;
    const a = spline.samples[(i - span + n) % n]!.tangent, b = spline.samples[(i + span) % n]!.tangent;
    const la = Math.hypot(a.x, a.z), lb = Math.hypot(b.x, b.z);
    const turn = Math.hypot(b.x / lb - a.x / la, b.z / lb - a.z / la);
    if (turn > 1e-4) best = Math.min(best, span * 2 * ds / turn);
  }
  return best;
}

/** Corner entry target speed in m/s: the tightest corner in the 300 m after the entry. */
export function brakeTargetSpeedMs(spline: TrackSpline, cornerS: number): number {
  return Math.sqrt(BRAKE_BOARD.latMs2 * minRadiusAheadM(spline, cornerS, 300));
}

/** Board stations for a race mode. Empty outside Formula, so Arcade builds no boards from this list. */
export function formulaBrakeBoards(circuitId: CircuitId, mode: RaceMode, spline: TrackSpline):
  { cornerS: number; distanceM: number; s: number }[] {
  if (mode !== 'formula') return [];
  return (FORMULA_BRAKE_BOARDS[circuitId] ?? []).map(({ cornerS, distanceM }) => ({
    cornerS, distanceM, s: ((cornerS - distanceM) % spline.length + spline.length) % spline.length,
  }));
}
