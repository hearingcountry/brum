/**
 * Formula tyre and downforce model. The only source for grip, downforce and braking limits: the controller reads
 * these for the player and for AI, and Arcade never reads them. Values are estimates, not measured, so the
 * comments give the arithmetic. Check them against real data before using the numbers for anything else.
 */
export const FORMULA_GRIP = {
  gravityMs2: 9.81,
  airDensityKgM3: 1.225,
  /** Downforce coefficient times frontal area, m^2. Estimate: about 1.7 x car weight at 300 km/h for 768 kg. */
  clA: 3.0,
  /** Peak friction of a dry slick on asphalt. Estimate from typical racing tyres, not a measured value. */
  peakFriction: 1.8,
} as const;

/** Downforce in newtons at a speed. Scales with speed squared, so doubling speed quadruples the load. */
export function formulaDownforceN(speedMs: number): number {
  const v = Math.max(0, speedMs);
  return 0.5 * FORMULA_GRIP.airDensityKgM3 * FORMULA_GRIP.clA * v * v;
}

/**
 * Most the tyres can give before they slide, in m/s^2. Lateral turning and braking both use it. Downforce adds to the
 * tyre load, so the limit rises with speed.
 */
export function formulaGripLimitMs2(speedMs: number, massKg: number): number {
  return FORMULA_GRIP.peakFriction * (FORMULA_GRIP.gravityMs2 + formulaDownforceN(speedMs) / massKg);
}

/** Grip limit relative to a standstill (always >= 1). Scales the lateral grip coefficient at speed. */
export function formulaGripLoad(speedMs: number, massKg: number): number {
  return formulaGripLimitMs2(speedMs, massKg) / formulaGripLimitMs2(0, massKg);
}
