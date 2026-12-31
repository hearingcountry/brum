import { FORMULA_GRIP, formulaDownforceN, formulaGripLimitMs2 } from './formulaGrip.js';
import { FORMULA_WHEELS } from './vehicles.js';

/**
 * First-principles dynamic planar vehicle physics for Formula mode (SI units).
 *
 * Replaces the Arcade kinematic yaw-teleport model with a 240 Hz substepped dynamic bicycle model:
 * - Tyre slip angles (front & rear) with Pacejka-style saturation curve
 * - Combined longitudinal + lateral friction circle (braking/traction share grip with cornering)
 * - Speed-squared aerodynamic downforce (from formulaGrip.ts) + longitudinal weight transfer
 * - Real 8-speed sequential gearbox + engine power curve + aerodynamic drag + rolling resistance
 * - Yaw angular momentum integration (no instant kinematic heading turns)
 *
 * Arcade never imports or executes this module.
 */
export const FORMULA_DYNAMICS = {
  substeps: 4,
  wheelbaseM: FORMULA_WHEELS.wheelbaseM, // 3.60 m
  cgFrontFrac: 0.46,                     // 46% front / 54% rear static weight distribution
  cgHeightM: 0.30,                       // low open-wheel CG height, metres
  aeroFrontFrac: 0.44,                   // 44% front / 56% rear downforce balance
  yawInertiaKgM2: 960,                   // planar yaw moment of inertia (kg*m^2)
  cdA: 1.15,                             // aerodynamic drag area Cd*A (m^2)
  rollingCoeff: 0.015,                   // tyre rolling resistance coefficient
  enginePowerW: 540_000,                 // effective peak wheel power (~724 hp -> ~305-315 km/h)
  engineBrakeForceN: 420,                // lift-off engine braking at high RPM (N)
  brakeBiasFront: 0.56,                  // 56% front / 44% rear braking split
  peakSlipRad: 0.118,                    // peak slick lateral slip angle (~6.76 deg)
  pacejkaC: 1.32,                        // smooth saturation shape factor
  maxSteerLowRad: (22 * Math.PI) / 180,  // full lock at hairpin speeds
  maxSteerHighRad: (5.2 * Math.PI) / 180,// speed-tapered lock at 300 km/h for clean control
  rearWheelRadiusM: FORMULA_WHEELS.rear.radiusM, // 0.36 m
  idleRpm: 3600,
  maxRpm: 12500,
  shiftUpRpm: 11900,
  shiftDownRpm: 8400,
  /** Overall ratios (gear * final drive) for gears 1..8 -> ~97..343 km/h redline progression. */
  gearRatios: [17.5, 13.2, 10.3, 8.4, 7.1, 6.15, 5.45, 4.95] as readonly number[],
  maxSpeedCapMs: 95,                     // 342 km/h physical safety cap
  maxReverseMs: 14,
  /** Coulomb friction ratio on wall impact normal impulse + steady scrape drag (smooth Astra-style barrier glide). */
  wallRestitution: 0.04,
  wallImpactFriction: 0.06,
  wallScrapeDecelMs2: 0.8,
} as const;

const PACEJKA_B = Math.tan(Math.PI / (2 * FORMULA_DYNAMICS.pacejkaC));
const TWO_PI = Math.PI * 2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  if (r < -Math.PI) r += TWO_PI;
  return r;
}

/** Normalized Pacejka-style tyre force curve in [-1, 1] for normalized slip `u = slip / peakSlip`. */
export function formulaTyreCurve(normalizedSlip: number): number {
  return Math.sin(FORMULA_DYNAMICS.pacejkaC * Math.atan(PACEJKA_B * normalizedSlip));
}

/** Normalized open-wheel engine power curve [0.22..1.0] across RPM [0..maxRpm]. */
export function formulaEnginePowerFrac(rpm: number): number {
  const x = clamp(rpm / 1000, 0, 13);
  if (x < 4) return 0.22 + (x / 4) * 0.10;
  if (x < 8) return 0.32 + ((x - 4) / 4) * 0.42;
  if (x < 10.5) return 0.74 + ((x - 8) / 2.5) * 0.26;
  if (x < 12.2) return 1.0;
  return Math.max(0.25, 1.0 - (x - 12.2) * 0.8);
}

/** Speed-sensitive front wheel steering lock (radians). Keeps hairpins nimble and 300 km/h straights composed. */
export function formulaMaxSteerRad(speedMs: number): number {
  const t = clamp((Math.abs(speedMs) - 18) / 68, 0, 1);
  // Smooth ease-out curve so steering precision increases rapidly above 100 km/h
  const ease = 1 - (1 - t) * (1 - t);
  return lerp(FORMULA_DYNAMICS.maxSteerLowRad, FORMULA_DYNAMICS.maxSteerHighRad, ease);
}

/**
 * Physical maximum steady-state cornering speed (m/s) for a given curvature radius R, accounting for
 * speed-squared aerodynamic downforce. Solves v^2 / R = muEff * (g + 0.5 * rho * clA * v^2 / m).
 */
/** Formula draft: rival 4.5-28 m ahead, same lane, same heading (cos > 0.9 ~ 25 deg). A spun or crossed car gives none. */
export function formulaDraftActive(aheadM: number, lateralGapM: number, headingDiffRad: number): boolean {
  return aheadM > 4.5 && aheadM < 28 && Math.abs(lateralGapM) < 3.2 && Math.cos(headingDiffRad) > 0.9;
}

export function formulaCornerSpeedLimitMs(
  radiusM: number,
  massKg: number,
  weatherGripMult: number = 1,
  safetyMargin: number = 1,
): number {
  if (!Number.isFinite(radiusM) || radiusM <= 0) return FORMULA_DYNAMICS.maxSpeedCapMs;
  const muEff = FORMULA_GRIP.peakFriction * weatherGripMult * safetyMargin;
  const kDf = (0.5 * FORMULA_GRIP.airDensityKgM3 * FORMULA_GRIP.clA) / Math.max(1, massKg);
  const denom = 1 / radiusM - muEff * kDf;
  if (denom <= 1e-5) return FORMULA_DYNAMICS.maxSpeedCapMs;
  return Math.min(FORMULA_DYNAMICS.maxSpeedCapMs, Math.sqrt((muEff * FORMULA_GRIP.gravityMs2) / denom));
}

export interface FormulaDynamicsState {
  vx: number;           // world velocity X (m/s)
  vz: number;           // world velocity Z (m/s)
  yaw: number;          // heading angle atan2(fwdX, fwdZ) (rad)
  /** Right-positive yaw angular velocity = -d(yaw)/dt (rad/s). */
  omega: number;
  gear: number;         // 1..8
  rpm01: number;        // 0..1 normalized RPM
  shiftCooldownMs: number;
  shiftCutMs: number;
  longAccel: number;    // smoothed longitudinal acceleration (m/s^2)
  latAccel: number;     // smoothed lateral acceleration (m/s^2)
}

export interface FormulaDynamicsInput {
  throttle: number;     // 0..1
  brake: number;        // 0..1
  steer: number;        // -1..1 (+right)
  drifting: boolean;    // Formula trail-slide hold (no arcade boost)
  massKg: number;
  weatherGripMult: number;
  offRoadDrag: boolean;
  slopePitch: number;
  inSlipstream: boolean;
}

export interface FormulaDynamicsStepResult extends FormulaDynamicsState {
  vFwd: number;
  vLat: number;
  shiftedUp: boolean;
  shiftedDown: boolean;
}

/**
 * Advance Formula vehicle planar dynamics by `dt` seconds using `FORMULA_DYNAMICS.substeps` internal steps.
 * Both player and AI execute this exact function.
 */
export function stepFormulaDynamics(
  state: FormulaDynamicsState,
  input: FormulaDynamicsInput,
  dt: number,
): FormulaDynamicsStepResult {
  const {
    substeps,
    wheelbaseM,
    cgFrontFrac,
    cgHeightM,
    aeroFrontFrac,
    yawInertiaKgM2,
    cdA,
    rollingCoeff,
    enginePowerW,
    engineBrakeForceN,
    brakeBiasFront,
    peakSlipRad,
    rearWheelRadiusM,
    idleRpm,
    maxRpm,
    shiftUpRpm,
    shiftDownRpm,
    gearRatios,
    maxSpeedCapMs,
    maxReverseMs,
  } = FORMULA_DYNAMICS;

  const mass = Math.max(100, input.massKg);
  const a = wheelbaseM * (1 - cgFrontFrac); // CG to front axle (1.944 m)
  const b = wheelbaseM * cgFrontFrac;       // CG to rear axle (1.656 m)
  const muBase = FORMULA_GRIP.peakFriction * input.weatherGripMult;
  const subDt = Math.max(1e-4, dt) / substeps;
  const subDtMs = subDt * 1000;

  let vx = state.vx;
  let vz = state.vz;
  let yaw = state.yaw;
  let omega = state.omega;
  let gear = clamp(Math.round(state.gear || 1), 1, gearRatios.length);
  let shiftCooldownMs = Math.max(0, state.shiftCooldownMs);
  let shiftCutMs = Math.max(0, state.shiftCutMs);
  let longAccel = state.longAccel;
  let latAccel = state.latAccel;
  let shiftedUp = false;
  let shiftedDown = false;

  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steer = clamp(input.steer, -1, 1);

  let vFwd = 0;
  let vLat = 0;
  let rpm = idleRpm + clamp(state.rpm01, 0, 1) * (maxRpm - idleRpm);

  for (let step = 0; step < substeps; step++) {
    shiftCooldownMs = Math.max(0, shiftCooldownMs - subDtMs);
    shiftCutMs = Math.max(0, shiftCutMs - subDtMs);

    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = -Math.cos(yaw);
    const rightZ = Math.sin(yaw);

    vFwd = vx * fwdX + vz * fwdZ;
    vLat = vx * rightX + vz * rightZ;
    const speed = Math.hypot(vFwd, vLat);

    // 1. Sequential 8-speed automatic shifting driven by real rear wheel angular velocity
    const wheelOmega = Math.max(0, vFwd) / rearWheelRadiusM;
    const ratio = gearRatios[gear - 1]!;
    const wheelRpmInGear = (wheelOmega * ratio * 60) / TWO_PI;

    if (shiftCooldownMs <= 0 && vFwd > 2) {
      if (gear < gearRatios.length && wheelRpmInGear >= shiftUpRpm && throttle > 0.15) {
        gear += 1;
        shiftCooldownMs = 190;
        shiftCutMs = 40;
        shiftedUp = true;
      } else if (gear > 1) {
        const lowerRatio = gearRatios[gear - 2]!;
        const lowerRpm = (wheelOmega * lowerRatio * 60) / TWO_PI;
        const downThresh = brake > 0.1 ? 10200 : shiftDownRpm;
        if (lowerRpm < downThresh && wheelRpmInGear < downThresh) {
          gear -= 1;
          shiftCooldownMs = 140;
          shiftCutMs = 30;
          shiftedDown = true;
        }
      }
    } else if (vFwd <= 2 && gear > 1) {
      gear = 1;
    }

    const activeRatio = gearRatios[gear - 1]!;
    const drivenRpm = (wheelOmega * activeRatio * 60) / TWO_PI;
    const targetRpm = clamp(Math.max(drivenRpm, idleRpm + throttle * 2400), idleRpm, maxRpm);
    rpm = lerp(rpm, targetRpm, 1 - Math.exp(-26 * subDt));

    // 2. Vertical loads: static weight + aerodynamic downforce + longitudinal weight transfer
    const weightN = mass * FORMULA_GRIP.gravityMs2;
    const downforceN = formulaDownforceN(Math.max(0, vFwd));
    const loadTransferN = clamp((mass * longAccel * cgHeightM) / wheelbaseM, -weightN * 0.34, weightN * 0.34);
    const totalLoadN = weightN + downforceN;
    const fzFront = clamp(weightN * cgFrontFrac + downforceN * aeroFrontFrac - loadTransferN, weightN * 0.15, totalLoadN * 0.82);
    const fzRear = Math.max(weightN * 0.15, totalLoadN - fzFront);

    const maxGripFront = muBase * fzFront;
    // Trail-slide hold (hopHeld in Formula) slightly trims rear peak grip for rotation without any boost
    const rearGripScale = input.drifting ? 0.88 : 1.0;
    const maxGripRear = muBase * fzRear * rearGripScale;

    // 3. Longitudinal tyre force demands (Engine drive on rear axle, Brakes split 56/44)
    let fxFrontReq = 0;
    let fxRearReq = 0;

    if (brake > 0.01 && vFwd > 0.04) {
      // ABS-modulated hydraulic brakes: up to each axle's full tyre grip limit (matches formulaGripLimitMs2)
      const totalBrakeCapN = mass * formulaGripLimitMs2(vFwd, mass) * input.weatherGripMult;
      const brakeDemandN = totalBrakeCapN * brake;
      fxFrontReq -= Math.min(maxGripFront, brakeDemandN * brakeBiasFront);
      fxRearReq -= Math.min(maxGripRear, brakeDemandN * (1 - brakeBiasFront));
      // If one axle saturated first while total demand remains below total grip, shift remaining force to the other axle
      const shortfall = brakeDemandN - (-fxFrontReq - fxRearReq);
      if (shortfall > 0) {
        const frontRoom = Math.max(0, maxGripFront + fxFrontReq);
        const rearRoom = Math.max(0, maxGripRear + fxRearReq);
        const addF = Math.min(frontRoom, shortfall);
        fxFrontReq -= addF;
        fxRearReq -= Math.min(rearRoom, shortfall - addF);
      }
    } else if (brake > 0.05 && vFwd <= 0.04 && throttle < 0.05) {
      // Clean reverse only once fully stopped
      if (vFwd > -maxReverseMs) {
        fxRearReq -= Math.min(maxGripRear * 0.45, mass * 7.5 * brake);
      }
    }

    if (throttle > 0.01 && brake <= 0.05) {
      const shiftCut = shiftCutMs > 0 ? 0.35 : 1.0;
      const powerFrac = formulaEnginePowerFrac(rpm);
      // Convert engine power to rear wheel force via active gear ratio & angular speed
      const engineOmega = Math.max((idleRpm * TWO_PI) / 60, (rpm * TWO_PI) / 60);
      const engineTorque = (enginePowerW * powerFrac * throttle * shiftCut) / engineOmega;
      const wheelForce = (engineTorque * activeRatio * 0.93) / rearWheelRadiusM;
      // Soft traction control prevents violent wheelspin on digital keyboard throttle
      const maxTractionN = maxGripRear * 0.97;
      fxRearReq += Math.min(wheelForce, maxTractionN);
    } else if (vFwd > 0.04 && brake <= 0.01) {
      // Smooth engine braking when off throttle
      const rpmFrac = clamp((rpm - idleRpm) / (maxRpm - idleRpm), 0, 1);
      fxRearReq -= engineBrakeForceN * (0.25 + 0.75 * rpmFrac);
    }

    // 4. Lateral tyre slip angles & Pacejka saturation
    const delta = steer * formulaMaxSteerRad(vFwd);
    const vDen = Math.max(Math.abs(vFwd), 3.0);
    const vLatFront = vLat + a * omega;
    const vLatRear = vLat - b * omega;

    const slipFront = vFwd >= -0.5 ? delta - Math.atan2(vLatFront, vDen) : Math.atan2(vLatFront, vDen);
    const slipRear = vFwd >= -0.5 ? -Math.atan2(vLatRear, vDen) : Math.atan2(vLatRear, vDen);

    let fyFrontReq = maxGripFront * formulaTyreCurve(slipFront / peakSlipRad);
    let fyRearReq = maxGripRear * formulaTyreCurve(slipRear / peakSlipRad);

    // Smooth low-speed tyre scrub damping so car settles completely without micro-oscillation near 0 m/s
    if (speed < 2.5) {
      const lowScale = clamp(speed / 2.5, 0, 1);
      fyFrontReq *= lowScale;
      fyRearReq *= lowScale;
    }

    // 5. Combined Friction Circle per axle: sqrt(Fx^2 + Fy^2) <= mu * Fz
    const frontMag = Math.hypot(fxFrontReq, fyFrontReq);
    let fxFront = fxFrontReq;
    let fyFront = fyFrontReq;
    if (frontMag > maxGripFront && frontMag > 1e-6) {
      const s = maxGripFront / frontMag;
      fxFront *= s;
      fyFront *= s;
    }

    const rearMag = Math.hypot(fxRearReq, fyRearReq);
    let fxRear = fxRearReq;
    let fyRear = fyRearReq;
    if (rearMag > maxGripRear && rearMag > 1e-6) {
      const s = maxGripRear / rearMag;
      fxRear *= s;
      fyRear *= s;
    }

    // 6. Aerodynamic drag, rolling resistance, slope gravity & off-road shoulder drag
    const slipstreamDragMult = input.inSlipstream ? 0.84 : 1.0;
    const dragSign = vFwd >= 0 ? 1 : -1;
    const aeroDragN =
      0.5 * FORMULA_GRIP.airDensityKgM3 * cdA * slipstreamDragMult * vFwd * vFwd * dragSign;
    const rollingN = speed > 0.05 ? rollingCoeff * totalLoadN * dragSign : 0;
    const slopeN = mass * FORMULA_GRIP.gravityMs2 * Math.sin(clamp(input.slopePitch, -0.25, 0.25));
    const offRoadN = input.offRoadDrag && speed > 1 ? mass * 3.2 * dragSign : 0;

    // 7. Newton-Euler rigid body acceleration in rotating car frame
    // Front wheel is steered by delta: project front tyre force into body axes
    const cosD = Math.cos(delta);
    const sinD = Math.sin(delta);
    const fxBodyFront = fxFront * cosD - fyFront * sinD;
    const fyBodyFront = fxFront * sinD + fyFront * cosD;

    const totalFx = fxBodyFront + fxRear - aeroDragN - rollingN - slopeN - offRoadN;
    const totalFy = fyBodyFront + fyRear;
    const yawTorque = a * fyBodyFront - b * fyRear;

    const aFwd = totalFx / mass;
    const aLat = totalFy / mass;

    // Integrate local velocities (including rotating-frame centripetal coupling)
    const nextVFwd = vFwd + (aFwd + vLat * omega) * subDt;
    let nextVLat = vLat + (aLat - vFwd * omega) * subDt;
    let nextOmega = omega + (yawTorque / yawInertiaKgM2) * subDt;

    // Prevent braking from reversing direction inside the same substep when stopping from forward motion
    if (vFwd > 0 && nextVFwd < 0 && brake > 0.01) {
      vFwd = 0;
      nextVLat = 0;
      nextOmega = 0;
    } else {
      vFwd = clamp(nextVFwd, -maxReverseMs, maxSpeedCapMs);
    }

    // Extra low-speed standstill damping so stopped cars stay rock-solid
    if (Math.abs(vFwd) < 0.8 && brake > 0.05) {
      const stopDamp = Math.exp(-14 * subDt);
      nextVLat *= stopDamp;
      nextOmega *= stopDamp;
    }

    vLat = nextVLat;
    omega = clamp(nextOmega, -3.5, 3.5);
    // Remember: positive omega = turning RIGHT = decreasing yaw
    yaw = wrapAngle(yaw - omega * subDt);

    // Reconstruct world velocity using updated heading (midpoint yaw for second-order accuracy)
    const nFwdX = Math.sin(yaw);
    const nFwdZ = Math.cos(yaw);
    const nRightX = -Math.cos(yaw);
    const nRightZ = Math.sin(yaw);
    vx = nFwdX * vFwd + nRightX * vLat;
    vz = nFwdZ * vFwd + nRightZ * vLat;

    const mag = Math.hypot(vx, vz);
    if (mag > maxSpeedCapMs) {
      const cap = maxSpeedCapMs / mag;
      vx *= cap;
      vz *= cap;
    }

    longAccel = lerp(longAccel, clamp(aFwd, -55, 45), 1 - Math.exp(-18 * subDt));
    latAccel = lerp(latAccel, clamp(aLat, -55, 55), 1 - Math.exp(-18 * subDt));
  }

  return {
    vx,
    vz,
    yaw,
    omega,
    gear,
    rpm01: clamp((rpm - idleRpm) / (maxRpm - idleRpm), 0.08, 1),
    shiftCooldownMs,
    shiftCutMs,
    longAccel,
    latAccel,
    vFwd,
    vLat,
    shiftedUp,
    shiftedDown,
  };
}
