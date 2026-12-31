import {
  centreLimitInset,
  chassisLateralSupport,
  FIRE_TIER_SPEED_MULT,
  FORMULA_DYNAMICS,
  formulaGripLimitMs2,
  formulaDraftActive,
  formulaGripLoad,
  getVehicle,
  stepFormulaDynamics,
  type CircuitDef,
  type CombatEvent,
  type FireTier,
  type RaceMode,
  type RampDef,
  type TrackSpline,
  type Vec3,
  type VehicleId,
  type VehicleInput,
  type VehicleSimState,
  type WeatherId,
} from '@brum/shared';
import type { AudioCueEvent } from '../contracts';
import { RapierWorld, sampleGroundHeight } from './RapierWorld';

export const FIXED_DT = 1 / 60;
const MAX_SPEED_CAP_MS = 68; // ~245 km/h peak burst cap (Blue Fire + Shockwave)
const TWO_PI = Math.PI * 2;

// 5-speed automatic virtual transmission speed bands (normalized to 40 m/s base cruise)
const GEAR_MIN_BASE = [0, 9.0, 17.5, 26.0, 34.5] as const;
const GEAR_MAX_BASE = [10.8, 19.6, 28.5, 36.8, 56.0] as const;
const GEAR_UP_BASE = [10.4, 19.0, 27.8, 35.8, 999] as const;
const GEAR_DOWN_BASE = [-999, 8.2, 16.0, 24.2, 32.0] as const;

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

function approachAngle(current: number, target: number, factor: number): number {
  const diff = wrapAngle(target - current);
  return current + diff * clamp(factor, 0, 1);
}

export interface VehicleAuxState {
  driftBoostChain: number;
  driftGraceMs: number;
  hopBufferMs: number;
  hopCooldownMs: number;
  spin360CooldownMs: number;
  spin360NitroAwarded: boolean;
  lastRamp: RampDef | null;
  lastRampProgress01: number;
  rampLaunchCooldownMs: number;
  activeBarrelRoll: boolean;
  barrelRollDir: 1 | -1;
  barrelRollRevs: number;
  accumulatedStuntPitch: number;
  accumulatedStuntRoll: number;
  stuntTrickCooldownMs: number;
  fountainCountedThisJump: boolean;
  perfectWindowTimerMs: number;
  perfectWindowDelayMs: number;
  nitroMinBurnMs: number;
  lastNitroTapMs: number;
  boostPadCooldowns: Map<string, number>;
  hazardCooldownMs: number;
  wallGrindCooldownMs: number;
  stunInvulnMs: number;
  wrongWayTimerMs: number;
  lastSplineS: number;
  sectorStartMs: number;
  maxStuntCombo: number;
  spin360Takedowns: number;
  itemHits: number;
  /** Subtle spring-damper suspension offset (meters) */
  suspensionY: number;
  suspensionVelY: number;
  /** Smoothed chassis visual lean & spring-damper velocities */
  bodyRoll: number;
  bodyRollVel: number;
  bodyPitch: number;
  bodyPitchVel: number;
  /** Progressive smoothed steering input [-1..1] */
  smoothedSteer: number;
  /** Automatic virtual transmission state (Arcade 1..5, Formula 1..8) */
  gear: number;
  rpm01: number;
  shiftCooldownMs: number;
  shiftNodTimerMs: number;
  /** Smoothed longitudinal acceleration (m/s^2) for squat/dive weight transfer */
  longAccel: number;
  /** Formula dynamic planar yaw rate (-d(yaw)/dt, rad/s) & smoothed lateral acceleration (m/s^2) */
  formulaOmega: number;
  formulaLatAccel: number;
  /** Idle/rev animation phase accumulator (seconds) */
  idleTimeSec: number;
  /** Slipstream charging tracker */
  slipstreamTimerMs: number;
}

export interface VehicleStepContext {
  circuit: CircuitDef;
  spline: TrackSpline;
  weatherId: WeatherId;
  raceTimeMs: number;
  totalLaps: number;
  racingActive: boolean;
  /** Formula switches on the shared tyre and downforce limits (formulaGrip.ts) for player and AI alike. */
  mode: RaceMode;
  /** False in Formula: drift still runs, but its stage boosts and release kick do not. */
  driftBoostAllowed: boolean;
  allRacers: VehicleSimState[];
  emitAudio: (cue: AudioCueEvent) => void;
  emitCallout: (
    text: string,
    subtext?: string,
    color?: string,
    durationMs?: number,
    scale?: number,
  ) => void;
  emitCombatEvent: (event: Omit<CombatEvent, 'id' | 'timeMs'>) => void;
  addShake: (amount: number) => void;
  triggerSlowMo: (scale: number, durationMs: number) => void;
  onShockwaveBlast: (racer: VehicleSimState, radius: number) => void;
  onLapComplete: (racer: VehicleSimState, completedLap: number, lapTimeMs: number) => void;
  onRacerFinish: (racer: VehicleSimState) => void;
}

export function createAuxState(initialS: number, slot: number = 0): VehicleAuxState {
  return {
    driftBoostChain: 0,
    driftGraceMs: 0,
    hopBufferMs: 0,
    hopCooldownMs: 0,
    spin360CooldownMs: 0,
    spin360NitroAwarded: false,
    lastRamp: null,
    lastRampProgress01: 0,
    rampLaunchCooldownMs: 0,
    activeBarrelRoll: false,
    barrelRollDir: 1,
    barrelRollRevs: 0,
    accumulatedStuntPitch: 0,
    accumulatedStuntRoll: 0,
    stuntTrickCooldownMs: 0,
    fountainCountedThisJump: false,
    perfectWindowTimerMs: 0,
    perfectWindowDelayMs: 0,
    nitroMinBurnMs: 0,
    lastNitroTapMs: -10_000,
    boostPadCooldowns: new Map(),
    hazardCooldownMs: 0,
    wallGrindCooldownMs: 0,
    stunInvulnMs: 0,
    wrongWayTimerMs: 0,
    lastSplineS: initialS,
    sectorStartMs: 0,
    maxStuntCombo: 0,
    spin360Takedowns: 0,
    itemHits: 0,
    suspensionY: 0,
    suspensionVelY: 0,
    bodyRoll: 0,
    bodyRollVel: 0,
    bodyPitch: 0,
    bodyPitchVel: 0,
    smoothedSteer: 0,
    gear: 1,
    rpm01: 0.14,
    shiftCooldownMs: 0,
    shiftNodTimerMs: 0,
    longAccel: 0,
    formulaOmega: 0,
    formulaLatAccel: 0,
    idleTimeSec: slot * 0.73,
    slipstreamTimerMs: 0,
  };
}

/**
 * Create an initial racer placed cleanly on the 2-column staggered starting grid behind s = 0.
 */
export function createInitialVehicleState(params: {
  id: string;
  slot: number;
  name: string;
  vehicleId: VehicleId;
  isPlayer: boolean;
  circuit: CircuitDef;
  spline: TrackSpline;
}): { state: VehicleSimState; aux: VehicleAuxState } {
  const { id, slot, name, vehicleId, isPlayer, circuit, spline } = params;
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -1 : 1;
  const behindStartM = 8 + row * 7.2 + (col > 0 ? 2.2 : 0);
  const startS = spline.wrapS(spline.length - behindStartM);
  const lateralX = col * 3.2;

  const smp = spline.sample(startS);
  const ground = sampleGroundHeight(startS, lateralX, circuit, spline);
  const world = spline.worldPos(startS, lateralX, 0);
  const pos: Vec3 = { x: world.x, y: ground.height, z: world.z };

  // Ojol Gacor perk: starts race with 35% Nitro ready!
  const startNitro = vehicleId === 'ojol-gacor' ? 35 : 12;

  const state: VehicleSimState = {
    id,
    slot,
    name,
    vehicleId,
    isPlayer,
    pos,
    vel: { x: 0, y: 0, z: 0 },
    yaw: smp.yaw,
    pitch: smp.pitch,
    roll: smp.bank,
    speedMs: 0,
    splineS: startS,
    lateralX,
    lap: 1,
    lapProgress: -behindStartM,
    sectorIndex: 0,
    rank: slot + 1,
    grounded: true,
    inTunnel: spline.isInTunnel(startS),
    wrongWay: false,
    drifting: false,
    driftDir: 0,
    driftGauge: 0,
    driftStage: 0,
    fireTier: 0,
    reserveTimerMs: 0,
    nitro: startNitro,
    nitroMode: 'none',
    perfectWindowActive: false,
    airborneTimeMs: 0,
    stuntCombo: 0,
    stuntPitchAngle: 0,
    stuntRollAngle: 0,
    spin360TimerMs: 0,
    tokens: 0,
    heldItem: null,
    shieldTimerMs: 0,
    stunTimerMs: 0,
    emakCurseTimerMs: 0,
    jukirTimerMs: 0,
    heatLevel: 0,
    finished: false,
    finishTimeMs: 0,
    currentLapStartMs: 0,
    lapTimesMs: [],
    sectorBestMs: new Array<number>(circuit.sectors.length).fill(0),
    propsSmashed: 0,
    takedowns: 0,
    maxSpeedKmh: 0,
    blueFireTimeMs: 0,
    driftTier3Count: 0,
    buswayTimeMs: 0,
    fountainJumps: 0,
    throttle: 0,
    brake: 0,
    steerVisual: 0,
    gear: 1,
    rpm01: 0.14,
    latSlipMs: 0,
  };

  const aux = createAuxState(startS, slot);
  aux.bodyPitch = smp.pitch;
  aux.bodyRoll = smp.bank;
  return { state, aux };
}

/**
 * Helper to grant Fire Reserve safely while keeping the highest active FireTier alive
 * (authentic CTR Sacred Fire / Blue Fire chaining!).
 */
export function grantFireReserve(
  state: VehicleSimState,
  minTier: FireTier,
  addReserveMs: number,
  speedKickMs: number = 0,
): void {
  const reserveMult = state.vehicleId === 'lcgc-scbd' ? 1.12 : 1.0;
  if (minTier > state.fireTier) {
    state.fireTier = minTier;
  }
  state.reserveTimerMs = Math.min(9500, state.reserveTimerMs + addReserveMs * reserveMult);

  if (speedKickMs > 0) {
    const fwdX = Math.sin(state.yaw);
    const fwdZ = Math.cos(state.yaw);
    state.vel.x += fwdX * speedKickMs;
    state.vel.z += fwdZ * speedKickMs;
    const mag = Math.hypot(state.vel.x, state.vel.z);
    if (mag > MAX_SPEED_CAP_MS) {
      const s = MAX_SPEED_CAP_MS / mag;
      state.vel.x *= s;
      state.vel.z *= s;
    }
  }
}

/**
 * Helper to add Nitro safely respecting vehicle perks (e.g., Angkot Lyn Ngetem Nitro).
 */
export function addNitro(state: VehicleSimState, amount: number, fromPropOrSlipstream = false): void {
  const mult =
    fromPropOrSlipstream && state.vehicleId === 'angkot-lyn' ? 1.25 : 1.0;
  state.nitro = clamp(state.nitro + amount * mult, 0, 100);
}

/**
 * Hybrid Rapier + Rumble Racing × CTR × Asphalt 60 Hz Arcade Vehicle Controller.
 */
export class VehicleController {
  /**
   * Reset vehicle cleanly onto track centerline facing forward.
   */
  public resetToTrack(
    state: VehicleSimState,
    aux: VehicleAuxState,
    circuit: CircuitDef,
    spline: TrackSpline,
  ): void {
    const smp = spline.sample(state.splineS);
    const ground = sampleGroundHeight(state.splineS, 0, circuit, spline);
    const world = spline.worldPos(state.splineS, 0, 0);

    state.pos.x = world.x;
    state.pos.y = ground.height + 0.35;
    state.pos.z = world.z;
    state.vel.x = smp.tangent.x * 12;
    state.vel.y = 0;
    state.vel.z = smp.tangent.z * 12;
    state.yaw = smp.yaw;
    state.pitch = smp.pitch;
    state.roll = smp.bank;
    state.lateralX = 0;
    state.grounded = true;
    state.drifting = false;
    state.driftDir = 0;
    state.driftGauge = 0;
    state.driftStage = 0;
    state.stuntCombo = 0;
    state.stuntPitchAngle = 0;
    state.stuntRollAngle = 0;
    state.airborneTimeMs = 0;
    state.stunTimerMs = 0;
    state.wrongWay = false;
    state.speedMs = 12;
    state.throttle = 0;
    state.brake = 0;
    state.steerVisual = 0;
    state.gear = 2;
    state.rpm01 = 0.45;
    state.latSlipMs = 0;
    aux.activeBarrelRoll = false;
    aux.wrongWayTimerMs = 0;
    aux.suspensionY = 0;
    aux.suspensionVelY = 0;
    aux.smoothedSteer = 0;
    aux.gear = 2;
    aux.rpm01 = 0.45;
    aux.shiftCooldownMs = 200;
    aux.shiftNodTimerMs = 0;
    aux.longAccel = 0;
    aux.formulaOmega = 0;
    aux.formulaLatAccel = 0;
    aux.bodyPitch = smp.pitch;
    aux.bodyPitchVel = 0;
    aux.bodyRoll = smp.bank;
    aux.bodyRollVel = 0;
  }

  /**
   * Apply a CTR Launch Start Boost when player revs at the end of countdown.
   */
  public applyStartBoost(
    state: VehicleSimState,
    ctx: VehicleStepContext,
  ): void {
    grantFireReserve(state, 1, 2200, 8.5);
    addNitro(state, 12);
    if (state.isPlayer) {
      ctx.emitAudio({ kind: 'drift-stage-2', intensity: 0.9, pitch: 1.08 });
      ctx.emitCallout('START GACOR!!', 'API KUNING AKTIF', '#FFC632', 1400, 1.15);
      ctx.addShake(0.24);
    }
  }

  /**
   * Step a single vehicle forward by exactly FIXED_DT (1/60 s).
   */
  public stepVehicle(
    state: VehicleSimState,
    aux: VehicleAuxState,
    input: VehicleInput,
    ctx: VehicleStepContext,
    dt: number = FIXED_DT,
  ): void {
    const safeDt = Math.max(1e-4, dt);
    const dtMs = safeDt * 1000;
    const def = getVehicle(state.vehicleId);
    const tuning = def.physicsTuning;
    const { circuit, spline, weatherId } = ctx;
    const formula = ctx.mode === 'formula';

    // Tick down auxiliary cooldowns
    aux.hopBufferMs = Math.max(0, aux.hopBufferMs - dtMs);
    aux.hopCooldownMs = Math.max(0, aux.hopCooldownMs - dtMs);
    aux.driftGraceMs = Math.max(0, aux.driftGraceMs - dtMs);
    aux.spin360CooldownMs = Math.max(0, aux.spin360CooldownMs - dtMs);
    aux.rampLaunchCooldownMs = Math.max(0, aux.rampLaunchCooldownMs - dtMs);
    aux.stuntTrickCooldownMs = Math.max(0, aux.stuntTrickCooldownMs - dtMs);
    aux.hazardCooldownMs = Math.max(0, aux.hazardCooldownMs - dtMs);
    aux.wallGrindCooldownMs = Math.max(0, aux.wallGrindCooldownMs - dtMs);
    aux.stunInvulnMs = Math.max(0, aux.stunInvulnMs - dtMs);
    aux.nitroMinBurnMs = Math.max(0, aux.nitroMinBurnMs - dtMs);
    aux.shiftCooldownMs = Math.max(0, aux.shiftCooldownMs - dtMs);
    aux.shiftNodTimerMs = Math.max(0, aux.shiftNodTimerMs - dtMs);

    for (const [padId, rem] of aux.boostPadCooldowns) {
      if (rem <= dtMs) aux.boostPadCooldowns.delete(padId);
      else aux.boostPadCooldowns.set(padId, rem - dtMs);
    }

    // Preview & Countdown hold: locked on starting grid, live idle RPM hum & throttle revving!
    if (!ctx.racingActive) {
      state.vel.x = 0;
      state.vel.y = 0;
      state.vel.z = 0;
      state.speedMs = 0;
      aux.formulaOmega = 0;
      aux.formulaLatAccel = 0;

      const throttle = clamp(input.throttle, 0, 1);
      const brake = clamp(input.brake, 0, 1);
      const rawSteer = clamp(input.steer, -1, 1);
      const steerRate = Math.abs(rawSteer) > Math.abs(aux.smoothedSteer) ? 11.5 : 16.5;
      aux.smoothedSteer = lerp(aux.smoothedSteer, rawSteer, 1 - Math.exp(-steerRate * safeDt));

      aux.idleTimeSec += safeDt;
      const idleHum = Math.sin(aux.idleTimeSec * 20) * 0.014;
      const targetRpm = throttle > 0.05 ? lerp(0.16, 0.88, throttle) + idleHum : 0.14 + idleHum;
      const rpmRate = throttle > 0.05 ? 9.5 : 6.2;
      aux.rpm01 = clamp(lerp(aux.rpm01, targetRpm, 1 - Math.exp(-rpmRate * safeDt)), 0.1, 0.94);
      aux.gear = 1;

      // Subtle engine rev torque squat/rock on the grid
      const revSquat = throttle > 0.08 ? 0.016 * throttle + Math.sin(aux.idleTimeSec * 30) * 0.006 * throttle : 0;
      state.pitch = aux.bodyPitch + revSquat;
      state.roll = aux.bodyRoll;

      state.throttle = throttle;
      state.brake = brake;
      state.steerVisual = aux.smoothedSteer;
      state.gear = aux.gear;
      state.rpm01 = aux.rpm01;
      state.latSlipMs = 0;
      return;
    }

    // Reset hotkey (R)
    if (input.resetJustPressed && !state.finished) {
      this.resetToTrack(state, aux, circuit, spline);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'hop', intensity: 0.55 });
        ctx.emitCallout('BALIK KE JALUR!', 'GASPOL LAGI', '#38BDF8', 1000, 0.95);
      }
      return;
    }

    // Decrement status timers (grant post-stun invulnerability cleanly when any stun expires!)
    if (state.shieldTimerMs > 0) state.shieldTimerMs = Math.max(0, state.shieldTimerMs - dtMs);
    const wasStunned = state.stunTimerMs > 0;
    if (state.stunTimerMs > 0) {
      state.stunTimerMs = Math.max(0, state.stunTimerMs - dtMs);
      if (state.stunTimerMs === 0 && wasStunned) {
        aux.stunInvulnMs = Math.max(aux.stunInvulnMs, 2600);
      }
    }
    if (state.emakCurseTimerMs > 0) {
      state.emakCurseTimerMs = Math.max(0, state.emakCurseTimerMs - dtMs);
    }
    if (state.jukirTimerMs > 0) state.jukirTimerMs = Math.max(0, state.jukirTimerMs - dtMs);
    if (state.spin360TimerMs > 0) {
      state.spin360TimerMs = Math.max(0, state.spin360TimerMs - dtMs);
    }

    // Fire reserve timer & Blue Fire telemetry
    if (state.reserveTimerMs > 0) {
      if (state.fireTier === 3) {
        state.blueFireTimeMs += dtMs;
      }
      state.reserveTimerMs -= dtMs;
      if (state.reserveTimerMs <= 0) {
        state.reserveTimerMs = 0;
        state.fireTier = 0;
      }
    } else if (state.fireTier > 0) {
      state.fireTier = 0;
    }

    // Emak Curse reverses steering! (Matic Emak is immune)
    const curseActive = state.emakCurseTimerMs > 0 && state.vehicleId !== 'matic-emak';
    const rawSteer = clamp(input.steer, -1, 1);
    const effectiveSteer = curseActive ? -rawSteer : rawSteer;

    // Input buffer for crisp CTR hops
    if (input.hopJustPressed) {
      aux.hopBufferMs = 150;
    }

    // 360 Flat-Spin (Asphalt double-tap Space)
    if (
      input.spin360JustPressed &&
      state.spin360TimerMs <= 0 &&
      aux.spin360CooldownMs <= 0 &&
      state.stunTimerMs <= 0
    ) {
      state.spin360TimerMs = 650;
      aux.spin360CooldownMs = 1450;
      aux.spin360NitroAwarded = false;
      // Exit drift cleanly if spinning
      state.drifting = false;
      state.driftDir = 0;
      state.driftGauge = 0;
      state.driftStage = 0;
      if (state.speedMs > 16) {
        addNitro(state, 20);
        aux.spin360NitroAwarded = true;
      }
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'stunt-trick', intensity: 0.9, pitch: 1.15 });
        ctx.emitCallout('360 SPIN!!', '+20% NITRO · HANTAM RIVAL!', '#F59E0B', 1050, 1.05);
      }
    }

    // Weather modifiers (Yueling Overland style tactile grip & braking distance!)
    const isRain = weatherId === 'rain';
    const isHeat42 = weatherId === 'heat42';
    const weatherGripMult = isRain ? 0.84 : isHeat42 ? 1.06 : 1.0;
    const weatherBrakeMult = isRain ? 0.78 : isHeat42 ? 1.05 : 1.0;
    const weatherDriftGripMult = isRain ? 0.72 : 1.0;
    const weatherTurnMult = isRain ? 0.9 : isHeat42 ? 1.04 : 1.0;
    const weatherDriftChargeMult = isRain ? 1.18 : 1.0;

    // Progressive steering ramp (fast turn-in, crisp return-to-center, front-wheel weight feel)
    const isTurningFurther =
      Math.abs(effectiveSteer) > Math.abs(aux.smoothedSteer) &&
      (aux.smoothedSteer === 0 || Math.sign(effectiveSteer) === Math.sign(aux.smoothedSteer));
    const steerRate = isTurningFurther ? (isRain ? 10.0 : 11.5) : 16.5;
    aux.smoothedSteer = lerp(aux.smoothedSteer, effectiveSteer, 1 - Math.exp(-steerRate * safeDt));
    if (Math.abs(aux.smoothedSteer) < 0.002 && Math.abs(effectiveSteer) < 0.002) {
      aux.smoothedSteer = 0;
    }

    // Sample track projection & 4-corner ground elevation
    const proj = spline.projectWorldToSpline(state.pos, state.splineS);
    const prevS = aux.lastSplineS;
    const currS = proj.s;
    const smp = proj.sample;
    const groundCenter = sampleGroundHeight(currS, proj.lateralX, circuit, spline);

    // 4-corner height sampling for ultra-smooth pitch & roll transitions
    const halfL = tuning.chassisSize.z * 0.45;
    const halfW = tuning.chassisSize.x * 0.45;
    const groundFront = sampleGroundHeight(spline.wrapS(currS + halfL), proj.lateralX, circuit, spline);
    const groundRear = sampleGroundHeight(spline.wrapS(currS - halfL), proj.lateralX, circuit, spline);
    const groundLeft = sampleGroundHeight(currS, proj.lateralX - halfW, circuit, spline);
    const groundRight = sampleGroundHeight(currS, proj.lateralX + halfW, circuit, spline);

    const fourCornerPitch = Math.atan2(groundFront.height - groundRear.height, halfL * 2);
    const fourCornerBank = Math.atan2(groundRight.height - groundLeft.height, halfW * 2);

    // Check stunned state
    const isStunned = state.stunTimerMs > 0;
    const currentSpeed = Math.max(state.speedMs, Math.hypot(state.vel.x, state.vel.z));

    // ------------------------------------------------------------------
    // 1. INSTANT CTR POWER-SLIDE DRIFT & TACTICAL HOP
    // ------------------------------------------------------------------
    if (state.grounded && !isStunned) {
      const onRampLip = Boolean(groundCenter.onRamp && groundCenter.rampProgress01 >= 0.55);
      const wantsInstantDrift =
        !state.drifting &&
        input.hopHeld &&
        Math.abs(effectiveSteer) > 0.14 &&
        currentSpeed > 10 &&
        state.spin360TimerMs <= 0 &&
        !onRampLip;

      if (wantsInstantDrift) {
        // Enter CTR drift IMMEDIATELY on the first tick without launching airborne!
        state.drifting = true;
        state.driftDir = effectiveSteer > 0 ? 1 : -1;
        state.driftGauge = 0.08;
        state.driftStage = 0;
        aux.driftBoostChain = 0;
        aux.hopBufferMs = 0;
        aux.suspensionVelY = 1.6; // crisp visual suspension pop
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'hop', intensity: 0.55 });
        }
      } else if (
        aux.hopBufferMs > 0 &&
        aux.hopCooldownMs <= 0 &&
        !state.drifting &&
        (Math.abs(effectiveSteer) <= 0.14 || onRampLip)
      ) {
        // Physical Hop (clears polisi tidur, potholes, and grabs ramp Lip Boost!)
        const hopVel = tuning.hopImpulseMs * 0.74;
        state.vel.y = Math.max(state.vel.y, hopVel);
        state.grounded = false;
        aux.hopBufferMs = 0;
        aux.hopCooldownMs = 340;
        aux.driftGraceMs = 450;
        if (onRampLip) {
          state.vel.y += 3.2;
          grantFireReserve(state, 1, 750, 4.5);
          if (state.isPlayer) {
            ctx.emitCallout('LIP BOOST!!', 'LOMPATAN SEMPURNA', '#38BDF8', 1000, 1.05);
          }
        }
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'hop', intensity: 0.75 });
        }
      }
    }

    // Update active CTR drift
    if (state.drifting) {
      const shouldExitDrift =
        !input.hopHeld || !state.grounded || currentSpeed < 8.5 || isStunned;

      if (shouldExitDrift) {
        // Gratifying automatic mini-turbo kick on releasing Space once driftStage >= 1
        if (ctx.driftBoostAllowed && !input.hopHeld && state.grounded && !isStunned && state.driftStage >= 1) {
          this.triggerDriftMiniTurbo(state, aux, ctx, true);
        }
        state.drifting = false;
        state.driftDir = 0;
        state.driftGauge = 0;
        state.driftStage = 0;
        aux.driftBoostChain = 0;
      } else {
        // Charge drift gauge smoothly based on slip & inside steering pressure
        const insidePush = clamp(aux.smoothedSteer * state.driftDir, -0.85, 1.0);
        const chargeSpeed =
          (0.68 + Math.max(0, insidePush) * 0.3) *
          tuning.driftChargeRate *
          weatherDriftChargeMult;
        state.driftGauge = clamp(state.driftGauge + chargeSpeed * safeDt, 0, 1);

        if (state.driftGauge >= 0.88) state.driftStage = 3;
        else if (state.driftGauge >= 0.65) state.driftStage = 2;
        else if (state.driftGauge >= 0.35) state.driftStage = 1;
        else state.driftStage = 0;

        // CTR Mini-Turbo boost trigger (Shift while drifting!)
        if ((input.driftBoostJustPressed || input.nitroJustPressed) && state.driftStage >= 1) {
          this.triggerDriftMiniTurbo(state, aux, ctx, false);
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. ASPHALT 3-TIER NITRO (Yellow -> Perfect Cyan -> Shockwave Ungu)
    // ------------------------------------------------------------------
    if (aux.perfectWindowDelayMs > 0) {
      aux.perfectWindowDelayMs = Math.max(0, aux.perfectWindowDelayMs - dtMs);
      if (aux.perfectWindowDelayMs === 0 && state.nitroMode === 'yellow') {
        state.perfectWindowActive = true;
        // LCGC SCBD perk: +30% wider Perfect Nitro window!
        aux.perfectWindowTimerMs = state.vehicleId === 'lcgc-scbd' ? 860 : 660;
      }
    }
    if (aux.perfectWindowTimerMs > 0) {
      aux.perfectWindowTimerMs = Math.max(0, aux.perfectWindowTimerMs - dtMs);
      if (aux.perfectWindowTimerMs === 0) {
        state.perfectWindowActive = false;
      }
    }

    // Trigger Nitro only when NOT actively power-slide boosting
    const nitroPressedOutsideDrift = input.nitroJustPressed && !state.drifting && !isStunned;
    if (nitroPressedOutsideDrift) {
      const sinceLastTap = ctx.raceTimeMs - aux.lastNitroTapMs;
      aux.lastNitroTapMs = ctx.raceTimeMs;

      if (state.nitro >= 95 && (sinceLastTap <= 420 || state.nitroMode === 'yellow')) {
        // SHOCKWAVE UNGU!!
        state.nitroMode = 'shockwave';
        state.perfectWindowActive = false;
        aux.perfectWindowDelayMs = 0;
        aux.perfectWindowTimerMs = 0;
        aux.nitroMinBurnMs = 1500;
        grantFireReserve(state, 3, 3900, 11.0);

        const blastRadius = state.vehicleId === 'sound-horeg' ? 15.2 : 11.2;
        ctx.onShockwaveBlast(state, blastRadius);
        ctx.emitCombatEvent({
          kind: 'shockwave-blast',
          actorId: state.id,
          pos: { ...state.pos },
          callout: 'SHOCKWAVE UNGU!!',
        });
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'nitro-shockwave', intensity: 1.0 });
          ctx.emitCallout('SHOCKWAVE UNGU!!', 'GASPOL BIRU · ANTI TABRAK!', '#C026D3', 1650, 1.3);
          ctx.addShake(0.65);
        }
      } else if (state.nitroMode === 'yellow' && state.perfectWindowActive) {
        // PERFECT CYAN NITRO!
        state.nitroMode = 'perfect';
        state.perfectWindowActive = false;
        aux.perfectWindowTimerMs = 0;
        aux.nitroMinBurnMs = 1350;
        grantFireReserve(state, 2, 1650, 7.5);
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'nitro-perfect', intensity: 0.95 });
          ctx.emitCallout('PERFECT NITRO!', 'ANTI SELIP · API SAKTI!', '#00E5FF', 1250, 1.15);
          ctx.addShake(0.28);
        }
      } else if (state.nitroMode === 'none' && state.nitro >= 10) {
        // YELLOW NITRO
        state.nitroMode = 'yellow';
        aux.perfectWindowDelayMs = 190;
        aux.nitroMinBurnMs = 750;
        grantFireReserve(state, 1, 800, 4.2);
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'nitro-yellow', intensity: 0.8 });
        }
      }
    }

    // Drain active Nitro
    if (state.nitroMode !== 'none') {
      const eff = Math.max(0.75, tuning.nitroEfficiency);
      const drainRate =
        state.nitroMode === 'shockwave'
          ? 27 / eff
          : state.nitroMode === 'perfect'
            ? 20 / eff
            : 17 / eff;
      state.nitro = Math.max(0, state.nitro - drainRate * dt);

      const keepBurning =
        state.nitro > 0 &&
        !isStunned &&
        (input.nitroHeld || aux.nitroMinBurnMs > 0 || state.nitroMode === 'shockwave') &&
        input.brake < 0.4;

      if (!keepBurning) {
        state.nitroMode = 'none';
        state.perfectWindowActive = false;
        aux.perfectWindowDelayMs = 0;
        aux.perfectWindowTimerMs = 0;
      }
    }

    // ------------------------------------------------------------------
    // 3. WEATHER HEAT42 ENGINE HEAT MANAGEMENT (Surabaya 42°C!)
    // ------------------------------------------------------------------
    state.inTunnel = spline.isInTunnel(currS);
    if (isHeat42) {
      if (state.inTunnel) {
        state.heatLevel = Math.max(0, state.heatLevel - 0.52 * dt);
      } else if (state.nitroMode !== 'none' || state.fireTier === 3) {
        state.heatLevel = Math.min(1, state.heatLevel + 0.145 * dt);
      } else {
        state.heatLevel = Math.max(0, state.heatLevel - 0.055 * dt);
      }
    } else {
      state.heatLevel = Math.max(0, state.heatLevel - 0.6 * dt);
    }

    // ------------------------------------------------------------------
    // 4. STEERING, YAW, TORQUE CURVE & TRANSMISSION
    // ------------------------------------------------------------------
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    const speedFactor = horizSpeed < 0.25 ? 0 : clamp(horizSpeed / 8.5, 0.22, 1.0);
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);

    let fwdX = Math.sin(state.yaw);
    let fwdZ = Math.cos(state.yaw);
    let vFwd = state.vel.x * fwdX + state.vel.z * fwdZ;
    let vLat = state.vel.x * -Math.cos(state.yaw) + state.vel.z * Math.sin(state.yaw);

    if (formula && state.grounded && !isStunned) {
      // Formula dynamic 240 Hz bicycle model (tyre slip angles, combined friction circle, downforce, 8-speed gearbox)
      let inSlipstream = false;
      if (vFwd > 22) {
        for (let i = 0; i < ctx.allRacers.length; i++) {
          const other = ctx.allRacers[i]!;
          if (other.id === state.id) continue;
          const ds = spline.deltaS(state.splineS, other.splineS);
          if (formulaDraftActive(ds, other.lateralX - state.lateralX, state.yaw - other.yaw)) {
            inSlipstream = true;
            break;
          }
        }
      }
      aux.slipstreamTimerMs = inSlipstream ? aux.slipstreamTimerMs + dtMs : 0;

      const edgeOvershoot = Math.abs(proj.lateralX) - (smp.halfWidth - 0.6);
      const dyn = stepFormulaDynamics(
        {
          vx: state.vel.x,
          vz: state.vel.z,
          yaw: state.yaw,
          omega: aux.formulaOmega,
          gear: aux.gear,
          rpm01: aux.rpm01,
          shiftCooldownMs: aux.shiftCooldownMs,
          shiftCutMs: aux.shiftNodTimerMs,
          longAccel: aux.longAccel,
          latAccel: aux.formulaLatAccel,
        },
        {
          throttle,
          brake,
          steer: aux.smoothedSteer,
          drifting: state.drifting,
          massKg: tuning.massKg,
          weatherGripMult,
          offRoadDrag: edgeOvershoot > 0,
          slopePitch: fourCornerPitch,
          inSlipstream,
        },
        safeDt,
      );

      state.vel.x = dyn.vx;
      state.vel.z = dyn.vz;
      state.yaw = dyn.yaw;
      aux.formulaOmega = dyn.omega;
      aux.gear = dyn.gear;
      aux.rpm01 = dyn.rpm01;
      aux.shiftCooldownMs = dyn.shiftCooldownMs;
      aux.shiftNodTimerMs = dyn.shiftCutMs;
      aux.longAccel = dyn.longAccel;
      aux.formulaLatAccel = dyn.latAccel;
      vFwd = dyn.vFwd;
      vLat = dyn.vLat;
      fwdX = Math.sin(state.yaw);
      fwdZ = Math.cos(state.yaw);

      if (dyn.shiftedUp && state.isPlayer) {
        ctx.emitAudio({
          kind: 'gear-shift',
          intensity: 0.7,
          pitch: 0.92 + aux.gear * 0.055,
        });
      }
    } else {
      if (isStunned) {
        // Smoothly realign heading forward along the road tangent so stun NEVER leaves the car backwards!
        state.yaw = approachAngle(state.yaw, smp.yaw, 5.5 * safeDt);
        aux.formulaOmega = 0;
      } else if (state.grounded) {
        if (state.drifting) {
          // Weighty, controllable CTR Power-Slide: inside steer hugs apex, counter-steer widens line cleanly!
          const insideControl = clamp(aux.smoothedSteer * state.driftDir, -0.92, 1.0);
          // Remember: positive steer (right) decreases yaw; negative steer (left) increases yaw
          const driftBase = tuning.turnRateRadS * tuning.driftTurnBoost * 0.45 * weatherTurnMult;
          const turnMagnitude = driftBase * (0.48 + 0.54 * insideControl) * speedFactor;
          state.yaw = wrapAngle(state.yaw - state.driftDir * turnMagnitude * safeDt);
        } else {
          // Grounded progressive street steering (speed-tapered for rock-solid straights & agile city corners)
          const highSpeedDamp = lerp(1.0, 0.46, clamp((horizSpeed - 14) / 42, 0, 1));
          const turnRate = tuning.turnRateRadS * highSpeedDamp * speedFactor * weatherTurnMult;
          state.yaw = wrapAngle(state.yaw - aux.smoothedSteer * turnRate * safeDt);
        }
      } else {
        // Gentle air steering so player can line up landings
        state.yaw = wrapAngle(state.yaw - aux.smoothedSteer * 0.65 * safeDt);
        aux.formulaOmega *= Math.exp(-4 * safeDt);
      }

      fwdX = Math.sin(state.yaw);
      fwdZ = Math.cos(state.yaw);
      const rightX = -Math.cos(state.yaw);
      const rightZ = Math.sin(state.yaw);

      // Project horizontal velocity into car-local forward & lateral components
      vFwd = state.vel.x * fwdX + state.vel.z * fwdZ;
      vLat = state.vel.x * rightX + state.vel.z * rightZ;
      const prevVFwd = vFwd;

      // Compute dynamic top speed ceiling
      const tokenBonus = 1 + Math.min(10, state.tokens) * 0.004; // +4% at 10 ⭐ GACOR
      const fireMult = FIRE_TIER_SPEED_MULT[state.fireTier];
      const nitroTopMult =
        state.nitroMode === 'shockwave'
          ? 1.15
          : state.nitroMode === 'perfect'
            ? 1.1
            : state.nitroMode === 'yellow'
              ? 1.06
              : 1.0;

      let maxSpeed = Math.min(MAX_SPEED_CAP_MS, tuning.baseMaxSpeedMs * tokenBonus * fireMult * nitroTopMult);

      // Debuffs
      if (state.jukirTimerMs > 0) {
        maxSpeed *= 0.45; // PRIIIT! -55% top speed!
      }
      if (curseActive) {
        maxSpeed *= 0.92;
      }
      if (isHeat42 && state.heatLevel >= 0.96) {
        maxSpeed *= 0.93;
      }
      // Slight corner scrub unless in Perfect Nitro / Shockwave / Drifting smoothly
      if (
        state.grounded &&
        !state.drifting &&
        state.nitroMode !== 'perfect' &&
        state.nitroMode !== 'shockwave'
      ) {
        maxSpeed *= 1 - Math.abs(aux.smoothedSteer) * 0.045;
      }

      // Acceleration / Braking with Progressive Automotive Torque Curve + Aero Drag
      if (isStunned) {
        // Brief slowdown (~0.55 speed retention) while straightening forward along road
        vFwd = vFwd >= 0 ? vFwd * Math.pow(0.55, safeDt) : vFwd * Math.pow(0.15, safeDt);
        vLat *= Math.pow(0.25, safeDt);
      } else if (state.grounded) {
        const accelBoostMult =
          state.nitroMode === 'shockwave'
            ? 2.15
            : state.nitroMode === 'perfect'
              ? 1.65
              : state.nitroMode === 'yellow'
                ? 1.42
                : state.fireTier >= 2
                  ? 1.35
                  : state.fireTier === 1
                    ? 1.18
                    : 1.0;

        // Slipstream draft check when close behind a rival
        let inSlipstream = false;
        if (vFwd > 22) {
          for (let i = 0; i < ctx.allRacers.length; i++) {
            const other = ctx.allRacers[i]!;
            if (other.id === state.id) continue;
            const ds = spline.deltaS(state.splineS, other.splineS);
            if (ds > 4.5 && ds < 22 && Math.abs(other.lateralX - state.lateralX) < 3.2) {
              inSlipstream = true;
              break;
            }
          }
        }
        if (inSlipstream) {
          aux.slipstreamTimerMs += dtMs;
          maxSpeed = Math.min(MAX_SPEED_CAP_MS, maxSpeed * 1.05);
          addNitro(state, 5.5 * safeDt, true);
        } else {
          aux.slipstreamTimerMs = 0;
        }

        if (throttle > 0.01) {
          const speedRatio = clamp(vFwd / Math.max(1, maxSpeed), 0, 1.3);
          const torqueCurve =
            speedRatio < 0.22
              ? lerp(1.32, 1.08, speedRatio / 0.22)
              : lerp(1.08, 0.36, clamp((speedRatio - 0.22) / 0.78, 0, 1));
          const shiftTorqueMult = aux.shiftNodTimerMs > 0 ? 0.65 : 1.0;
          // Grounded traction/drivetrain scaling: 0-60 km/h ~1.4-1.8s, 0-100 km/h ~2.8-3.5s, smooth build to 135-145 km/h
          const drivetrainScale = 0.47;
          const driveAccel =
            tuning.accelMs2 * drivetrainScale * torqueCurve * accelBoostMult * shiftTorqueMult * throttle;
          const aeroDrag = vFwd > 0 ? 0.0006 * vFwd * vFwd : 0;
          const slopeDrag =
            !groundCenter.onRamp && vFwd > 0
              ? Math.sin(clamp(fourCornerPitch, -0.22, 0.22)) * 2.2
              : 0;
          const effectiveAccel = Math.max(1.2 * throttle, driveAccel - aeroDrag - slopeDrag);

          if (vFwd < maxSpeed) {
            vFwd = Math.min(maxSpeed, vFwd + effectiveAccel * safeDt);
          } else {
            // Gentle coast down if exceeding new ceiling (keeps Blue Fire momentum feeling lush!)
            vFwd = lerp(vFwd, maxSpeed, 1 - Math.exp(-2.8 * safeDt));
          }
        } else if (vFwd > 0) {
          // Natural coasting rolling + aerodynamic drag
          const coastDrag = 3.8 + 0.0028 * vFwd * vFwd;
          vFwd = Math.max(0, vFwd - coastDrag * safeDt);
        } else if (vFwd < 0) {
          vFwd = Math.min(0, vFwd + 6.5 * safeDt);
        }

        if (brake > 0.01) {
          if (vFwd > 1.5) {
            let decel = tuning.brakeMs2 * weatherBrakeMult * brake;
            // Formula: the brakes cannot stop the car faster than the tyres hold it (downforce included).
            if (formula) decel = Math.min(decel, formulaGripLimitMs2(vFwd, tuning.massKg) * weatherGripMult);
            vFwd = Math.max(0, vFwd - decel * safeDt);
          } else {
            // Reverse
            vFwd = Math.max(-14, vFwd - 14 * brake * safeDt);
          }
        }

        // Off-road shoulder drag (ignored by Perfect Nitro & Shockwave!)
        const edgeOvershoot = Math.abs(proj.lateralX) - (smp.halfWidth - 0.6);
        if (
          edgeOvershoot > 0 &&
          state.nitroMode !== 'perfect' &&
          state.nitroMode !== 'shockwave'
        ) {
          vFwd *= Math.pow(0.84, safeDt);
        }

        // Lateral grip cancellation (crisp street bite normally, silky rear slip while drifting!)
        // Formula: grip rises with downforce load (1 at a standstill). Arcade keeps load 1.
        const gripLoad = formula ? formulaGripLoad(Math.abs(vFwd), tuning.massKg) : 1;
        const grip = state.drifting
          ? clamp(tuning.driftLateralGrip * weatherDriftGripMult * gripLoad, 0.18, 0.6)
          : clamp(tuning.lateralGrip * weatherGripMult * gripLoad, 0.68, 0.98);
        // Frame-rate normalized exponential damping
        const latRetain = Math.pow(1 - grip, safeDt * 12);
        vLat *= latRetain;
        // Progressive rear slip cap (wider silky drift arc in rain, never spins out!)
        const driftMaxLatRatio = isRain ? 0.42 : 0.36;
        const maxLat = state.drifting
          ? Math.max(8, Math.abs(vFwd) * driftMaxLatRatio)
          : Math.abs(vFwd) * 0.22;
        vLat = clamp(vLat, -maxLat, maxLat);

        // Subtle rear-end drift slip feel so sweeping curves feel weighty & rewarding
        if (state.drifting) {
          const driftSlipScale = isRain ? 0.085 : 0.065;
          const driftVisualPush = -state.driftDir * clamp(vFwd * driftSlipScale, 0, 4.4);
          vLat = lerp(vLat, vLat + driftVisualPush * 0.16, 0.26);
        }
      } else {
        // Airborne: preserve horizontal momentum with minimal air drag
        vFwd *= Math.pow(0.985, safeDt);
        vLat *= Math.pow(0.92, safeDt);
        // Allow slight nitro thrust in mid-air for epic mega-jumps!
        if (state.nitroMode !== 'none' && vFwd < maxSpeed) {
          vFwd = Math.min(maxSpeed, vFwd + 8 * safeDt);
        }
      }

      // Smooth longitudinal acceleration for realistic squat/dive weight transfer
      const rawLongAccel = clamp((vFwd - prevVFwd) / safeDt, -42, 42);
      aux.longAccel = lerp(aux.longAccel, rawLongAccel, 1 - Math.exp(-14 * safeDt));

      // 5-Speed Automatic Virtual Transmission & Smooth RPM
      const bandScale = tuning.baseMaxSpeedMs / 40.0;
      const gearSpeed = Math.max(0, vFwd);
      const currGearIdx = aux.gear - 1;
      const upThreshold = GEAR_UP_BASE[currGearIdx]! * bandScale;
      const downThreshold = GEAR_DOWN_BASE[currGearIdx]! * bandScale;

      if (aux.gear < 5 && gearSpeed >= upThreshold && aux.shiftCooldownMs <= 0 && throttle > 0.12 && state.grounded) {
        aux.gear = (aux.gear + 1) as 1 | 2 | 3 | 4 | 5;
        aux.shiftCooldownMs = 260;
        aux.shiftNodTimerMs = 60; // brief 0.06s subtle pitch nod on upshift
        if (state.isPlayer) {
          ctx.emitAudio({
            kind: 'gear-shift',
            intensity: 0.65,
            pitch: 0.9 + aux.gear * 0.06,
          });
        }
      } else if (aux.gear > 1 && gearSpeed < downThreshold && aux.shiftCooldownMs <= 0) {
        aux.gear = (aux.gear - 1) as 1 | 2 | 3 | 4 | 5;
        aux.shiftCooldownMs = 160;
      }

      // Compute smooth RPM within active gear band
      const gIdx = aux.gear - 1;
      const gMin = GEAR_MIN_BASE[gIdx]! * bandScale;
      const gMax = GEAR_MAX_BASE[gIdx]! * bandScale;
      let targetRpm: number;
      if (vFwd < -0.5) {
        aux.gear = 1;
        targetRpm = clamp(0.2 + (Math.abs(vFwd) / 14) * 0.56, 0.16, 0.8);
      } else if (aux.gear === 1) {
        const u = clamp(gearSpeed / Math.max(1, gMax), 0, 1.05);
        targetRpm = 0.16 + u * 0.78;
      } else {
        const u = clamp((gearSpeed - gMin) / Math.max(1, gMax - gMin), 0, 1.12);
        targetRpm = 0.42 + u * 0.52;
      }
      if (throttle > 0.1) targetRpm += 0.04 * throttle;
      if (state.drifting) targetRpm += 0.05;
      if (!state.grounded && throttle > 0.2) targetRpm = Math.max(targetRpm, 0.82);
      aux.rpm01 = clamp(lerp(aux.rpm01, clamp(targetRpm, 0.14, 1.0), 1 - Math.exp(-16 * safeDt)), 0.12, 1.0);

      // Reconstruct world horizontal velocity (strictly bounded within arcade burst cap)
      let wx = fwdX * vFwd + rightX * vLat;
      let wz = fwdZ * vFwd + rightZ * vLat;
      const hMag = Math.hypot(wx, wz);
      const speedCap = formula ? FORMULA_DYNAMICS.maxSpeedCapMs : MAX_SPEED_CAP_MS;
      if (hMag > speedCap) {
        const scale = speedCap / hMag;
        wx *= scale;
        wz *= scale;
      }
      state.vel.x = wx;
      state.vel.z = wz;
    }

    // ------------------------------------------------------------------
    // 5. VERTICAL PHYSICS, 4-CORNER SUSPENSION, RAMP LAUNCHES & STUNTS
    // ------------------------------------------------------------------
    const prevPosY = state.pos.y;
    const prevGrounded = state.grounded;

    // Integrate horizontal position first to sample destination ground height cleanly
    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;

    const nextProj = spline.projectWorldToSpline(state.pos, currS);
    const nextGround = sampleGroundHeight(nextProj.s, nextProj.lateralX, circuit, spline);

    // Detect crossing a ramp lip -> crisp Rumble Racing / Asphalt jump launch!
    const leftRampLip =
      aux.lastRamp !== null &&
      aux.rampLaunchCooldownMs <= 0 &&
      (nextGround.onRamp?.id !== aux.lastRamp.id || nextGround.rampLip) &&
      aux.lastRampProgress01 >= 0.62 &&
      vFwd > 15;

    if (leftRampLip && aux.lastRamp) {
      const ramp = aux.lastRamp;
      const launchSlope = (ramp.height * 1.65) / Math.max(1, ramp.length);
      const kindBonus =
        ramp.kind === 'mega' ? 1.24 : ramp.kind === 'barrel' ? 1.15 : ramp.kind === 'shortcut' ? 1.06 : 1.0;
      const launchVy = clamp(vFwd * launchSlope * kindBonus, 10.5, 22.5);
      state.vel.y = Math.max(state.vel.y, launchVy);
      state.grounded = false;
      aux.rampLaunchCooldownMs = 650;
      aux.fountainCountedThisJump = false;

      // Fountain jump mission telemetry!
      if (ramp.id === 'jkt-ramp-hi-fountain') {
        state.fountainJumps += 1;
        aux.fountainCountedThisJump = true;
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'stunt-trick', intensity: 1.0, pitch: 1.0 });
          ctx.emitCallout('TERBANG DI SCBD!', 'AIRTIME JAKARTA LEGEND!', '#00E5FF', 1750, 1.28);
          ctx.triggerSlowMo(0.62, 220);
        }
      } else if (ramp.kind === 'mega' && state.isPlayer) {
        ctx.emitAudio({ kind: 'stunt-trick', intensity: 0.9, pitch: 0.96 });
        ctx.emitCallout(ramp.label, 'TEKAN SPACE + WASD BUAT STUNT!', '#FFC632', 1400, 1.15);
      }

      // Asphalt Barrel Roll auto-launch!
      if (ramp.kind === 'barrel') {
        aux.activeBarrelRoll = true;
        aux.barrelRollDir = (ramp.bankAngle ?? 0.42) >= 0 ? 1 : -1;
        aux.barrelRollRevs = 0;
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'stunt-trick', intensity: 0.95, pitch: 1.12 });
          ctx.emitCallout('BARREL ROLL!!', ramp.label, '#EC4899', 1400, 1.2);
          ctx.triggerSlowMo(0.68, 190);
        }
      }
    }

    // Apply gravity & integrate Y
    state.vel.y += RapierWorld.GRAVITY_Y * dt;
    state.pos.y += state.vel.y * dt;

    // Ground attachment & spring-damper compression
    const attachTolerance = prevGrounded && state.vel.y <= 3.0 ? 0.42 : 0.08;
    if (state.pos.y <= nextGround.height + attachTolerance && state.vel.y <= 4.0) {
      const impactVy = -state.vel.y;
      state.pos.y = nextGround.height;
      state.vel.y = 0;

      // Landing from meaningful airtime!
      if (!prevGrounded && state.airborneTimeMs >= 260) {
        this.handleAirLanding(state, aux, ctx, impactVy);
      }

      state.grounded = true;
      state.airborneTimeMs = 0;
      aux.activeBarrelRoll = false;

      // Subtle 4-corner spring-damper suspension compression bounce
      if (impactVy > 5) {
        aux.suspensionVelY -= clamp(impactVy * 0.16, 0, 2.2);
      }
      const springForce = -aux.suspensionY * 68 - aux.suspensionVelY * 12;
      aux.suspensionVelY += springForce * dt;
      aux.suspensionY = clamp(aux.suspensionY + aux.suspensionVelY * dt, -0.22, 0.16);

      // Update ramp tracking while grounded
      if (nextGround.onRamp) {
        aux.lastRamp = nextGround.onRamp;
        aux.lastRampProgress01 = nextGround.rampProgress01;
      } else {
        aux.lastRamp = null;
        aux.lastRampProgress01 = 0;
      }
    } else {
      // Airborne!
      state.grounded = false;
      state.airborneTimeMs += dtMs;
      aux.suspensionY = lerp(aux.suspensionY, 0, 8 * dt);
      aux.suspensionVelY = 0;

      // Rumble Racing Air Stunts & Asphalt Barrel Rolls
      this.updateAirStunts(state, aux, input, ctx, dt);

      // Clear lastRamp once airborne well past the lip
      if (nextGround.onRamp === null && state.pos.y > nextGround.height + 0.6) {
        aux.lastRamp = null;
        aux.lastRampProgress01 = 0;
      }
    }

    // ------------------------------------------------------------------
    // 6. SMOOTH GUARDRAIL CONTAINMENT
    // ------------------------------------------------------------------
    const wallLimit = nextProj.sample.halfWidth
      + centreLimitInset(circuit, chassisLateralSupport(tuning.chassisSize, state.yaw - nextProj.sample.yaw, tuning.colliderHalf));
    if (Math.abs(nextProj.lateralX) > wallLimit) {
      const wallSign = Math.sign(nextProj.lateralX);
      const excess = Math.abs(nextProj.lateralX) - wallLimit;

      // Pull car back inside wall face
      state.pos.x -= nextProj.sample.right.x * wallSign * excess;
      state.pos.z -= nextProj.sample.right.z * wallSign * excess;

      if (formula) {
        // Formula: physical normal restitution + Coulomb friction + steady barrier scrape (no 0.96^60 wall glue)
        const preSpeed = Math.hypot(state.vel.x, state.vel.z);
        const nx = nextProj.sample.right.x * wallSign;
        const nz = nextProj.sample.right.z * wallSign;
        const tx = nextProj.sample.tangent.x;
        const tz = nextProj.sample.tangent.z;
        const outVel = state.vel.x * nx + state.vel.z * nz;
        const tanVel = state.vel.x * tx + state.vel.z * tz;

        let newOutVel = outVel;
        let newTanVel = tanVel;
        if (outVel > 0) {
          newOutVel = -outVel * FORMULA_DYNAMICS.wallRestitution;
          const impactFric = Math.min(Math.abs(tanVel), FORMULA_DYNAMICS.wallImpactFriction * outVel);
          newTanVel = Math.sign(tanVel) * Math.max(0, Math.abs(tanVel) - impactFric);
          aux.formulaOmega *= 0.85;
        } else {
          aux.formulaOmega *= 0.92;
        }
        const scrapeLoss = Math.min(Math.abs(newTanVel), FORMULA_DYNAMICS.wallScrapeDecelMs2 * safeDt);
        newTanVel = Math.sign(newTanVel) * Math.max(0, Math.abs(newTanVel) - scrapeLoss);

        let nvx = tx * newTanVel + nx * newOutVel;
        let nvz = tz * newTanVel + nz * newOutVel;
        const postSpeed = Math.hypot(nvx, nvz);
        if (postSpeed > preSpeed && postSpeed > 1e-6) {
          const s = preSpeed / postSpeed;
          nvx *= s;
          nvz *= s;
        }
        state.vel.x = nvx;
        state.vel.z = nvz;
        state.yaw = approachAngle(state.yaw, nextProj.sample.yaw, 5.5 * safeDt);

        // Re-clamp position after yaw/curvature shift so chassis corners never protrude past the unified wall face
        const clampedProj = spline.projectWorldToSpline(state.pos, nextProj.s);
        const finalLimit = clampedProj.sample.halfWidth
          + centreLimitInset(circuit, chassisLateralSupport(tuning.chassisSize, state.yaw - clampedProj.sample.yaw, tuning.colliderHalf));
        if (Math.abs(clampedProj.lateralX) > finalLimit) {
          const cSign = Math.sign(clampedProj.lateralX);
          const cExcess = Math.abs(clampedProj.lateralX) - finalLimit;
          state.pos.x -= clampedProj.sample.right.x * cSign * cExcess;
          state.pos.z -= clampedProj.sample.right.z * cSign * cExcess;
        }

        if (state.isPlayer && aux.wallGrindCooldownMs <= 0 && outVel > 3.5) {
          const severity = clamp(outVel / 18, 0.25, 1.0);
          ctx.emitAudio({ kind: 'bump', intensity: severity });
          ctx.addShake(severity * 0.42);
          aux.wallGrindCooldownMs = 380;
        }
      } else {
        // Arcade: legacy zero-snag wall grind (preserved byte-for-byte for Arcade traces)
        const outVel = state.vel.x * nextProj.sample.right.x * wallSign + state.vel.z * nextProj.sample.right.z * wallSign;
        if (outVel > 0) {
          // Check impact severity (head-on slam vs smooth rail grind)
          const impactRatio = outVel / Math.max(10, Math.hypot(state.vel.x, state.vel.z));
          state.vel.x -= nextProj.sample.right.x * wallSign * outVel * 1.18;
          state.vel.z -= nextProj.sample.right.z * wallSign * outVel * 1.18;

          if (impactRatio > 0.58 && outVel > 12) {
            // Hard head-on wall crash: lose speed & extinguish fire tier (unless Shockwave/Shield!)
            state.vel.x *= 0.72;
            state.vel.z *= 0.72;
            if (state.shieldTimerMs <= 0 && state.nitroMode !== 'shockwave') {
              state.fireTier = 0;
              state.reserveTimerMs = 0;
            }
            if (state.isPlayer && aux.wallGrindCooldownMs <= 0) {
              ctx.emitAudio({ kind: 'bump', intensity: 0.85 });
              ctx.addShake(0.45);
              aux.wallGrindCooldownMs = 450;
            }
          } else {
            // Smooth wall grind: preserve 95% speed, nudge heading softly back toward track tangent!
            state.vel.x *= 0.96;
            state.vel.z *= 0.96;
            state.yaw = approachAngle(state.yaw, nextProj.sample.yaw, 2.2 * dt);
            if (state.isPlayer && aux.wallGrindCooldownMs <= 0 && outVel > 4) {
              ctx.emitAudio({ kind: 'bump', intensity: 0.35 });
              ctx.addShake(0.14);
              aux.wallGrindCooldownMs = 350;
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 7. BOOST PADS (Sacred Fire & Blue Fire Pads!)
    // ------------------------------------------------------------------
    if (state.grounded && !isStunned) {
      for (let i = 0; i < circuit.boostPads.length; i++) {
        const pad = circuit.boostPads[i]!;
        if (aux.boostPadCooldowns.has(pad.id)) continue;
        const ds = Math.abs(spline.deltaS(pad.s, nextProj.s));
        const dx = Math.abs(nextProj.lateralX - pad.x);
        if (ds <= pad.length * 0.5 + 1.2 && dx <= pad.width * 0.5 + 0.9) {
          aux.boostPadCooldowns.set(pad.id, 900);
          if (pad.tier === 'blue') {
            grantFireReserve(state, 3, 3500, 10.5);
            addNitro(state, 20);
            ctx.emitCombatEvent({
              kind: 'boost-pad',
              actorId: state.id,
              pos: { ...state.pos },
              callout: pad.label ?? 'GASPOL BIRU!!',
            });
            if (state.isPlayer) {
              ctx.emitAudio({ kind: 'nitro-perfect', intensity: 1.0, pitch: 1.18 });
              ctx.emitCallout('⚡ GASPOL BIRU!!', pad.label ?? 'BLUE FIRE 140%!', '#00E5FF', 1450, 1.25);
              ctx.addShake(0.32);
            }
          } else {
            grantFireReserve(state, 2, 2400, 7.5);
            addNitro(state, 12);
            ctx.emitCombatEvent({
              kind: 'boost-pad',
              actorId: state.id,
              pos: { ...state.pos },
              callout: pad.label ?? 'API SAKTI!',
            });
            if (state.isPlayer) {
              ctx.emitAudio({ kind: 'drift-stage-2', intensity: 0.9, pitch: 1.12 });
              ctx.emitCallout('🔥 API SAKTI!', pad.label ?? 'SACRED FIRE 125%!', '#FF7A00', 1150, 1.1);
              ctx.addShake(0.2);
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 8. REALISTIC WEIGHT TRANSFER (SQUAT, DIVE, LATERAL ROLL & SPRING DAMPING)
    // ------------------------------------------------------------------
    const pitchScale = formula ? 0.42 : 1.0; // F1 suspension is stiff; street cars pitch deeper
    const squatDivePitch =
      aux.longAccel >= 0
        ? clamp(aux.longAccel * 0.0042 * pitchScale, 0, 0.085 * pitchScale)
        : clamp(aux.longAccel * 0.0038 * pitchScale, -0.095 * pitchScale, 0);
    const shiftNodPitch = !formula && aux.shiftNodTimerMs > 0 ? -0.024 * pitchScale : 0;
    const stunPitchWobble = isStunned ? Math.cos(ctx.raceTimeMs * 0.022) * 0.065 : 0;

    const targetPitch = state.grounded
      ? fourCornerPitch + squatDivePitch + shiftNodPitch + stunPitchWobble
      : clamp(Math.atan2(state.vel.y, Math.max(12, Math.abs(vFwd))) * 0.65, -0.45, 0.55);

    const latSpeedFactor = clamp(horizSpeed / 22, 0, 1.25);
    const chassisLeanScale = clamp(tuning.chassisSize.y / 1.85, 0.82, 1.32);
    const bodyLean = formula
      ? clamp(aux.formulaLatAccel * 0.0022, -0.045, 0.045)
      : state.drifting
        ? state.driftDir * (0.115 + Math.max(0, aux.smoothedSteer * state.driftDir) * 0.055)
        : aux.smoothedSteer * latSpeedFactor * 0.095;
    const stunRollWobble = isStunned ? Math.sin(ctx.raceTimeMs * 0.028) * 0.22 : 0;

    const targetRoll = state.grounded
      ? fourCornerBank + bodyLean * chassisLeanScale + stunRollWobble
      : nextGround.bankAngle * 0.3;

    // Critically damped suspension pitch & roll (zero bouncing overshoot)
    const pitchSpringAcc = (targetPitch - aux.bodyPitch) * 80 - aux.bodyPitchVel * 18;
    aux.bodyPitchVel += pitchSpringAcc * safeDt;
    aux.bodyPitch = clamp(aux.bodyPitch + aux.bodyPitchVel * safeDt, -0.6, 0.65);

    const rollSpringAcc = (targetRoll - aux.bodyRoll) * 80 - aux.bodyRollVel * 18;
    aux.bodyRollVel += rollSpringAcc * safeDt;
    aux.bodyRoll = clamp(aux.bodyRoll + aux.bodyRollVel * safeDt, -0.65, 0.65);

    state.pitch = aux.bodyPitch;
    state.roll = aux.bodyRoll;

    // Populate live driving telemetry for audio, HUD, wheels & brake lights on EVERY step!
    state.throttle = throttle;
    state.brake = brake;
    state.steerVisual = aux.smoothedSteer;
    state.gear = aux.gear;
    state.rpm01 = aux.rpm01;
    state.latSlipMs = Math.abs(vLat);

    // ------------------------------------------------------------------
    // 9. SPLINE PROGRESS, LAPS, SECTORS, BUSWAY & TELEMETRY
    // ------------------------------------------------------------------
    const finalProj = spline.projectWorldToSpline(state.pos, nextProj.s);
    state.splineS = finalProj.s;
    state.lateralX = clamp(finalProj.lateralX, -wallLimit, wallLimit);

    const speedMs = Math.hypot(state.vel.x, state.vel.z);
    state.speedMs = speedMs;
    const speedKmh = speedMs * 3.6;
    if (speedKmh > state.maxSpeedKmh) {
      state.maxSpeedKmh = Number(speedKmh.toFixed(1));
    }

    // Busway telemetry (Jakarta Busway lane mission!)
    if (
      circuit.id === 'jakarta-scbd' &&
      speedMs > 14 &&
      (finalProj.sample.surface === 'busway' ||
        (finalProj.s >= 190 && finalProj.s <= 475 && finalProj.lateralX <= -1.5))
    ) {
      state.buswayTimeMs += dtMs;
    }

    // Signed progress delta along closed spline
    const ds = spline.deltaS(prevS, finalProj.s);
    aux.lastSplineS = finalProj.s;

    if (!state.finished) {
      state.lapProgress += ds;

      // Lap completion detection
      const lapTargetDist = state.lap * spline.length;
      if (state.lapProgress >= lapTargetDist) {
        // Round crossings once so split times telescope to the exact result.
        const crossingMs = Math.round(ctx.raceTimeMs);
        const lapTimeMs = crossingMs - state.currentLapStartMs;
        state.lapTimesMs.push(lapTimeMs);
        state.currentLapStartMs = crossingMs;
        const completedLap = state.lap;
        state.lap += 1;

        if (state.lap > ctx.totalLaps) {
          state.finished = true;
          state.finishTimeMs = crossingMs;
          ctx.onRacerFinish(state);
        } else {
          ctx.onLapComplete(state, completedLap, lapTimeMs);
        }
      }

      // Sector tracking & sector best splits
      const sector = spline.getSectorAt(finalProj.s);
      if (sector.index !== state.sectorIndex) {
        const prevSectorIdx = state.sectorIndex;
        const expectedNext = (prevSectorIdx + 1) % circuit.sectors.length;
        if (sector.index === expectedNext && ctx.raceTimeMs > aux.sectorStartMs + 500) {
          const splitMs = Math.round(ctx.raceTimeMs - aux.sectorStartMs);
          const prevBest = state.sectorBestMs[prevSectorIdx] ?? 0;
          if (prevBest === 0 || splitMs < prevBest) {
            state.sectorBestMs[prevSectorIdx] = splitMs;
          }
          aux.sectorStartMs = ctx.raceTimeMs;
        }
        state.sectorIndex = sector.index;
      }

      // Wrong-way check
      const headingDot = fwdX * finalProj.sample.tangent.x + fwdZ * finalProj.sample.tangent.z;
      if (headingDot < -0.35 && speedMs > 4 && !isStunned) {
        aux.wrongWayTimerMs += dtMs;
        state.wrongWay = aux.wrongWayTimerMs >= 750;
      } else {
        aux.wrongWayTimerMs = Math.max(0, aux.wrongWayTimerMs - dtMs * 2);
        state.wrongWay = false;
      }
    }

    // Avoid unused warning for prevPosY (kept for clean continuity debug)
    void prevPosY;
  }

  private triggerDriftMiniTurbo(
    state: VehicleSimState,
    aux: VehicleAuxState,
    ctx: VehicleStepContext,
    isReleaseBonus: boolean,
  ): void {
    const stage = state.driftStage;
    if (stage <= 0) return;

    const releaseFactor = isReleaseBonus ? 0.85 : 1.0;
    if (stage === 1) {
      grantFireReserve(state, 1, 950 * releaseFactor, 3.6 * releaseFactor);
      addNitro(state, 6 * releaseFactor);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'drift-stage-1', intensity: 0.78 });
        ctx.emitCallout('GESEK ASPAL!', '+API KUNING', '#FACC15', 900, 0.98);
      }
    } else if (stage === 2) {
      grantFireReserve(state, 1, 1500 * releaseFactor, 5.8 * releaseFactor);
      addNitro(state, 10 * releaseFactor);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'drift-stage-2', intensity: 0.9 });
        ctx.emitCallout('BAN GOSONG!', '+RESERVE TURBO!', '#FB923C', 1050, 1.08);
        ctx.addShake(0.16);
      }
    } else {
      // Stage 3 — MENYALA ABANGKUH!!
      grantFireReserve(state, 2, 2150 * releaseFactor, 8.8 * releaseFactor);
      addNitro(state, 16 * releaseFactor);
      state.driftTier3Count += 1;
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'drift-stage-3', intensity: 1.0 });
        ctx.emitCallout('MENYALA ABANGKUH!!', 'PERFECT CTR DRIFT · API SAKTI!', '#FF5C2B', 1300, 1.24);
        ctx.addShake(0.28);
      }
    }

    aux.driftBoostChain += 1;
    state.driftGauge = 0;
    state.driftStage = 0;

    // Max 3 boosts per single power-slide (authentic CTR 3-boost rhythm!)
    if (!isReleaseBonus && aux.driftBoostChain >= 3) {
      state.drifting = false;
      state.driftDir = 0;
      aux.driftBoostChain = 0;
    }
  }

  private updateAirStunts(
    state: VehicleSimState,
    aux: VehicleAuxState,
    input: VehicleInput,
    ctx: VehicleStepContext,
    dt: number,
  ): void {
    // 1. Automatic Asphalt Barrel Roll off barrel ramps
    if (aux.activeBarrelRoll) {
      const rollStep = aux.barrelRollDir * 9.6 * dt;
      state.stuntRollAngle += rollStep;
      const completedRevs = Math.floor(Math.abs(state.stuntRollAngle) / (TWO_PI * 0.88));
      if (completedRevs > aux.barrelRollRevs) {
        aux.barrelRollRevs = completedRevs;
        state.stuntCombo += 1;
        aux.maxStuntCombo = Math.max(aux.maxStuntCombo, state.stuntCombo);
        addNitro(state, 35);
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'stunt-trick', intensity: 1.0, pitch: 1.08 + completedRevs * 0.1 });
          ctx.emitCallout(
            completedRevs >= 2 ? `BARREL ROLL ×${completedRevs}!!` : 'BARREL ROLL!!',
            '+35% NITRO!',
            '#EC4899',
            1250,
            1.2,
          );
        }
      }
      return;
    }

    // 2. Manual Rumble Racing Air Tricks (hold Space + WASD in mid-air!)
    const wantsManualStunt = input.hopHeld && state.airborneTimeMs > 110;
    if (wantsManualStunt) {
      const pitchIn = clamp(input.airPitch, -1, 1);
      const rollIn = clamp(input.airRoll, -1, 1);
      // Default stylish corkscrew if holding Space without directional keys
      const effPitch = Math.abs(pitchIn) > 0.1 ? pitchIn : Math.abs(rollIn) < 0.1 ? 0.85 : 0;
      const effRoll = Math.abs(rollIn) > 0.1 ? rollIn : 0;

      const dPitch = effPitch * 8.4 * dt;
      const dRoll = effRoll * 9.2 * dt;
      state.stuntPitchAngle += dPitch;
      state.stuntRollAngle += dRoll;
      aux.accumulatedStuntPitch += Math.abs(dPitch);
      aux.accumulatedStuntRoll += Math.abs(dRoll);

      const trickThreshold = Math.PI * 1.48; // ~266° forgiving arcade flip!
      if (
        aux.stuntTrickCooldownMs <= 0 &&
        (aux.accumulatedStuntPitch >= trickThreshold || aux.accumulatedStuntRoll >= trickThreshold)
      ) {
        const isRollTrick = aux.accumulatedStuntRoll >= trickThreshold;
        if (isRollTrick) aux.accumulatedStuntRoll -= trickThreshold;
        else aux.accumulatedStuntPitch -= trickThreshold;

        state.stuntCombo += 1;
        aux.maxStuntCombo = Math.max(aux.maxStuntCombo, state.stuntCombo);
        aux.stuntTrickCooldownMs = 260;
        addNitro(state, 20);

        if (state.isPlayer) {
          const trickName =
            state.stuntCombo >= 3
              ? `STUNT ×${state.stuntCombo}!!`
              : isRollTrick
                ? 'OLENG KAPTEN!!'
                : 'SALTO GASPOL!!';
          ctx.emitAudio({
            kind: 'stunt-trick',
            intensity: 0.92,
            pitch: 1.0 + Math.min(0.4, state.stuntCombo * 0.1),
          });
          ctx.emitCallout(trickName, '+20% NITRO', '#FFC632', 1100, 1.15);
        }
      }
    } else {
      // Smooth auto-level toward nearest upright 2*PI multiple when Space released!
      const nearestPitch = Math.round(state.stuntPitchAngle / TWO_PI) * TWO_PI;
      const nearestRoll = Math.round(state.stuntRollAngle / TWO_PI) * TWO_PI;
      const levelLerp = 1 - Math.exp(-11 * dt);
      state.stuntPitchAngle = lerp(state.stuntPitchAngle, nearestPitch, levelLerp);
      state.stuntRollAngle = lerp(state.stuntRollAngle, nearestRoll, levelLerp);
    }
  }

  private handleAirLanding(
    state: VehicleSimState,
    aux: VehicleAuxState,
    ctx: VehicleStepContext,
    impactVy: number,
  ): void {
    // Award big landing boost if player pulled off stunts or a huge airtime jump!
    if (state.stuntCombo > 0) {
      const combo = state.stuntCombo;
      const landingTier: FireTier = combo >= 2 ? 3 : 2;
      const reserveAdd = 1350 + combo * 720;
      const kick = Math.min(11, 5.2 + combo * 2.0);
      grantFireReserve(state, landingTier, reserveAdd, kick);

      ctx.emitCombatEvent({
        kind: 'stunt-landed',
        actorId: state.id,
        pos: { ...state.pos },
        points: combo * 150,
        callout: combo >= 2 ? `STUNT ×${combo} LANDING!` : 'OLENG KAPTEN!',
      });

      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'stunt-land', intensity: 1.0 });
        ctx.emitCallout(
          combo >= 3 ? `STUNT ×${combo}!! MENYALA!` : combo === 2 ? 'DOUBLE STUNT! GASPOL BIRU!' : 'LANDING GACOR!',
          landingTier === 3 ? '⚡ BLUE FIRE AKTIF!' : '🔥 API SAKTI AKTIF!',
          landingTier === 3 ? '#00E5FF' : '#FFC632',
          1450,
          1.22,
        );
        ctx.addShake(0.32);
      }
    } else if (state.airborneTimeMs >= 720) {
      // Clean big-air landing bonus even without flips!
      grantFireReserve(state, 1, 950, 4.2);
      addNitro(state, 8);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'stunt-land', intensity: 0.7 });
        ctx.addShake(clamp(impactVy * 0.015, 0.1, 0.28));
      }
    }

    // Snap stunt rotations cleanly upright on touchdown
    state.stuntCombo = 0;
    state.stuntPitchAngle = 0;
    state.stuntRollAngle = 0;
    aux.activeBarrelRoll = false;
    aux.barrelRollRevs = 0;
    aux.accumulatedStuntPitch = 0;
    aux.accumulatedStuntRoll = 0;
  }
}
