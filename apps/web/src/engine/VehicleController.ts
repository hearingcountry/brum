import {
  FIRE_TIER_SPEED_MULT,
  getVehicle,
  type CircuitDef,
  type CombatEvent,
  type FireTier,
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
const MAX_SPEED_CAP_MS = 84; // ~302 km/h peak burst cap (well within anti-cheat ceiling)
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
  /** Smoothed chassis visual lean */
  bodyRoll: number;
  bodyPitch: number;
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

export function createAuxState(initialS: number): VehicleAuxState {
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
    bodyPitch: 0,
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
  };

  return { state, aux: createAuxState(startS) };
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
    state.vel.x = smp.tangent.x * 14;
    state.vel.y = 0;
    state.vel.z = smp.tangent.z * 14;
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
    aux.activeBarrelRoll = false;
    aux.wrongWayTimerMs = 0;
    aux.suspensionY = 0;
    aux.suspensionVelY = 0;
  }

  /**
   * Apply a CTR Launch Start Boost when player revs at the end of countdown.
   */
  public applyStartBoost(
    state: VehicleSimState,
    ctx: VehicleStepContext,
  ): void {
    grantFireReserve(state, 1, 2100, 14);
    addNitro(state, 12);
    if (state.isPlayer) {
      ctx.emitAudio({ kind: 'drift-stage-2', intensity: 0.9, pitch: 1.08 });
      ctx.emitCallout('START GACOR!!', 'API KUNING AKTIF', '#FFC632', 1400, 1.15);
      ctx.addShake(0.28);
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
    const dtMs = dt * 1000;
    const def = getVehicle(state.vehicleId);
    const tuning = def.physicsTuning;
    const { circuit, spline, weatherId } = ctx;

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

    for (const [padId, rem] of aux.boostPadCooldowns) {
      if (rem <= dtMs) aux.boostPadCooldowns.delete(padId);
      else aux.boostPadCooldowns.set(padId, rem - dtMs);
    }

    // Countdown hold: engine idle bounce only, stay locked on starting grid
    if (!ctx.racingActive) {
      state.vel.x = 0;
      state.vel.y = 0;
      state.vel.z = 0;
      state.speedMs = 0;
      return;
    }

    // Reset hotkey (R)
    if (input.resetJustPressed && !state.finished) {
      this.resetToTrack(state, aux, circuit, spline);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'paper-popup', intensity: 0.7 });
        ctx.emitCallout('BALIK KE JALUR!', 'GASPOL LAGI', '#38BDF8', 1000, 0.95);
      }
      return;
    }

    // Decrement status timers
    if (state.shieldTimerMs > 0) state.shieldTimerMs = Math.max(0, state.shieldTimerMs - dtMs);
    if (state.stunTimerMs > 0) state.stunTimerMs = Math.max(0, state.stunTimerMs - dtMs);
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

    // Weather modifiers
    const isRain = weatherId === 'rain';
    const isHeat42 = weatherId === 'heat42';
    const weatherGripMult = isRain ? 0.89 : isHeat42 ? 1.04 : 1.0;
    const weatherDriftGripMult = isRain ? 0.84 : 1.0;
    const weatherDriftChargeMult = isRain ? 1.18 : 1.0;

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

    // ------------------------------------------------------------------
    // 1. CTR HOP & 3-STAGE POWER-SLIDE DRIFT
    // ------------------------------------------------------------------
    if (state.grounded && !isStunned) {
      // Hop execution (clears polisi tidur, potholes, and grants ramp lip-boost!)
      if (aux.hopBufferMs > 0 && aux.hopCooldownMs <= 0) {
        const hopVel = tuning.hopImpulseMs * 0.74;
        state.vel.y = Math.max(state.vel.y, hopVel);
        state.grounded = false;
        aux.hopBufferMs = 0;
        aux.hopCooldownMs = 340;
        aux.driftGraceMs = 450;
        // Hopping off a ramp lip gives instant CTR lip-boost!
        if (groundCenter.onRamp && groundCenter.rampProgress01 >= 0.6) {
          state.vel.y += 3.2;
          grantFireReserve(state, 1, 750, 5.5);
          if (state.isPlayer) {
            ctx.emitCallout('LIP BOOST!!', 'LOMPATAN SEMPURNA', '#38BDF8', 1000, 1.05);
          }
        }
        if (state.isPlayer) {
          ctx.emitAudio({ kind: 'hop', intensity: 0.75 });
        }
      }

      // Enter CTR drift if holding Space + steering (either while grounded or right on hop landing)
      if (
        !state.drifting &&
        state.grounded &&
        input.hopHeld &&
        Math.abs(effectiveSteer) > 0.15 &&
        state.speedMs > 14 &&
        state.spin360TimerMs <= 0
      ) {
        state.drifting = true;
        state.driftDir = effectiveSteer > 0 ? 1 : -1;
        state.driftGauge = 0.08;
        state.driftStage = 0;
        aux.driftBoostChain = 0;
      }
    }

    // Update active CTR drift
    if (state.drifting) {
      const shouldExitDrift =
        !input.hopHeld || !state.grounded || state.speedMs < 10 || isStunned;

      if (shouldExitDrift) {
        // Forgiving casual-friendly release boost if released on ground at Stage 2+
        if (!input.hopHeld && state.grounded && !isStunned && state.driftStage >= 1) {
          this.triggerDriftMiniTurbo(state, aux, ctx, true);
        }
        state.drifting = false;
        state.driftDir = 0;
        state.driftGauge = 0;
        state.driftStage = 0;
        aux.driftBoostChain = 0;
      } else {
        // Charge drift gauge smoothly based on slip & inside steering pressure
        const insidePush = clamp(effectiveSteer * state.driftDir, -0.85, 1.0);
        const chargeSpeed =
          (0.68 + Math.max(0, insidePush) * 0.28) *
          tuning.driftChargeRate *
          weatherDriftChargeMult;
        state.driftGauge = clamp(state.driftGauge + chargeSpeed * dt, 0, 1);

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
        grantFireReserve(state, 3, 3900, 14);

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
        grantFireReserve(state, 2, 1650, 9.5);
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
        grantFireReserve(state, 1, 800, 5.5);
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
    // 4. STEERING, YAW & VELOCITY INTEGRATION
    // ------------------------------------------------------------------
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    const speedFactor = clamp(horizSpeed / 10, 0.25, 1.0);

    if (isStunned) {
      // Controlled arcade spinout
      state.yaw = wrapAngle(state.yaw + 6.5 * dt);
    } else if (state.grounded) {
      if (state.drifting) {
        // CTR Power-Slide: locked drift direction, steer inside to tighten or counter-steer to snake/widen, ZERO spinouts!
        const insideControl = clamp(effectiveSteer * state.driftDir, -0.86, 1.0);
        // Remember: positive steer (right) decreases yaw; negative steer (left) increases yaw
        const driftBase = tuning.turnRateRadS * tuning.driftTurnBoost * 0.44;
        const turnMagnitude = driftBase * (0.48 + 0.52 * insideControl) * speedFactor;
        state.yaw = wrapAngle(state.yaw - state.driftDir * turnMagnitude * dt);
      } else {
        // Crisp arcade grip steering (smoothly speed-tapered at 160-260 km/h for planted highway control)
        const highSpeedDamp = lerp(1.0, 0.52, clamp((horizSpeed - 18) / 48, 0, 1));
        const turnRate = tuning.turnRateRadS * highSpeedDamp * speedFactor;
        state.yaw = wrapAngle(state.yaw - effectiveSteer * turnRate * dt);
      }
    } else {
      // Gentle air steering so player can line up landings
      state.yaw = wrapAngle(state.yaw - effectiveSteer * 0.65 * dt);
    }

    const fwdX = Math.sin(state.yaw);
    const fwdZ = Math.cos(state.yaw);
    const rightX = -Math.cos(state.yaw);
    const rightZ = Math.sin(state.yaw);

    // Project horizontal velocity into car-local forward & lateral components
    let vFwd = state.vel.x * fwdX + state.vel.z * fwdZ;
    let vLat = state.vel.x * rightX + state.vel.z * rightZ;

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
      maxSpeed *= 1 - Math.abs(effectiveSteer) * 0.05;
    }

    // Acceleration / Braking
    if (isStunned) {
      vFwd *= Math.pow(0.28, dt);
      vLat *= Math.pow(0.15, dt);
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

      const throttle = clamp(input.throttle, 0, 1);
      const brake = clamp(input.brake, 0, 1);

      // Slipstream draft check when close behind a rival
      let inSlipstream = false;
      if (vFwd > 28) {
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
        addNitro(state, 5.5 * dt, true);
      } else {
        aux.slipstreamTimerMs = 0;
      }

      if (throttle > 0.01) {
        const effectiveAccel = tuning.accelMs2 * accelBoostMult * throttle;
        if (vFwd < maxSpeed) {
          vFwd = Math.min(maxSpeed, vFwd + effectiveAccel * dt);
        } else {
          // Gentle coast down if exceeding new ceiling (keeps Blue Fire momentum feeling lush!)
          vFwd = lerp(vFwd, maxSpeed, 1 - Math.exp(-2.8 * dt));
        }
      } else if (vFwd > 0) {
        // Gentle coast drag
        vFwd = Math.max(0, vFwd - 9.5 * dt);
      }

      if (brake > 0.01) {
        if (vFwd > 1.5) {
          vFwd = Math.max(0, vFwd - tuning.brakeMs2 * brake * dt);
        } else {
          // Reverse
          vFwd = Math.max(-14, vFwd - 14 * brake * dt);
        }
      }

      // Off-road shoulder drag (ignored by Perfect Nitro & Shockwave!)
      const edgeOvershoot = Math.abs(proj.lateralX) - (smp.halfWidth - 0.6);
      if (
        edgeOvershoot > 0 &&
        state.nitroMode !== 'perfect' &&
        state.nitroMode !== 'shockwave'
      ) {
        vFwd *= Math.pow(0.84, dt);
      }

      // Lateral grip cancellation (high grip normally, lush CTR slide while drifting)
      const grip = state.drifting
        ? clamp(tuning.driftLateralGrip * weatherDriftGripMult, 0.22, 0.6)
        : clamp(tuning.lateralGrip * weatherGripMult, 0.72, 0.98);
      // Frame-rate normalized exponential damping
      const latRetain = Math.pow(1 - grip, dt * 12);
      vLat *= latRetain;
      // Cap extreme drift slip velocity so car NEVER spins out
      const maxLat = state.drifting ? Math.max(8, Math.abs(vFwd) * 0.34) : Math.abs(vFwd) * 0.22;
      vLat = clamp(vLat, -maxLat, maxLat);

      // Subtle track-following assist while drifting so sweeping banked curves feel like CTR magic!
      if (state.drifting) {
        const driftVisualPush = -state.driftDir * clamp(vFwd * 0.06, 0, 3.8);
        vLat = lerp(vLat, vLat + driftVisualPush * 0.15, 0.25);
      }
    } else {
      // Airborne: preserve horizontal momentum with minimal air drag
      vFwd *= Math.pow(0.985, dt);
      vLat *= Math.pow(0.92, dt);
      // Allow slight nitro thrust in mid-air for epic mega-jumps!
      if (state.nitroMode !== 'none' && vFwd < maxSpeed) {
        vFwd = Math.min(maxSpeed, vFwd + 8 * dt);
      }
    }

    // Reconstruct world horizontal velocity (strictly bounded within arcade burst cap)
    let wx = fwdX * vFwd + rightX * vLat;
    let wz = fwdZ * vFwd + rightZ * vLat;
    const hMag = Math.hypot(wx, wz);
    if (hMag > MAX_SPEED_CAP_MS) {
      const scale = MAX_SPEED_CAP_MS / hMag;
      wx *= scale;
      wz *= scale;
    }
    state.vel.x = wx;
    state.vel.z = wz;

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
      vFwd > 18;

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
          ctx.emitCallout('LOMPATI BUNDARAN HI!!', 'AIRTIME JAKARTA LEGEND!', '#00E5FF', 1750, 1.28);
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
    // 6. SMOOTH GUARDRAIL CONTAINMENT (ZERO-SNAG WALL GRINDING!)
    // ------------------------------------------------------------------
    const wallLimit = nextProj.sample.halfWidth + 0.65;
    if (Math.abs(nextProj.lateralX) > wallLimit) {
      const wallSign = Math.sign(nextProj.lateralX);
      const excess = Math.abs(nextProj.lateralX) - wallLimit;

      // Gently pull car back inside smooth rail
      state.pos.x -= nextProj.sample.right.x * wallSign * excess;
      state.pos.z -= nextProj.sample.right.z * wallSign * excess;

      // Reflect outward velocity smoothly along track tangent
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
            grantFireReserve(state, 3, 3500, 14);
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
            grantFireReserve(state, 2, 2400, 9.5);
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
    // 8. VISUAL PITCH / ROLL SMOOTHING
    // ------------------------------------------------------------------
    const targetPitch = state.grounded
      ? fourCornerPitch + clamp((vFwd - state.speedMs) * 0.012, -0.06, 0.06)
      : clamp(Math.atan2(state.vel.y, Math.max(12, Math.abs(vFwd))) * 0.65, -0.45, 0.55);

    const driftLean = state.drifting ? state.driftDir * 0.14 : effectiveSteer * 0.075;
    const targetRoll = state.grounded
      ? fourCornerBank + driftLean
      : nextGround.bankAngle * 0.3;

    aux.bodyPitch = lerp(aux.bodyPitch, targetPitch, 1 - Math.exp(-12 * dt));
    aux.bodyRoll = lerp(aux.bodyRoll, targetRoll, 1 - Math.exp(-10 * dt));
    state.pitch = aux.bodyPitch;
    state.roll = aux.bodyRoll;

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
        const lapTimeMs = Math.max(1000, Math.round(ctx.raceTimeMs - state.currentLapStartMs));
        state.lapTimesMs.push(lapTimeMs);
        state.currentLapStartMs = ctx.raceTimeMs;
        const completedLap = state.lap;
        state.lap += 1;

        if (state.lap > ctx.totalLaps) {
          state.finished = true;
          state.finishTimeMs = Math.round(ctx.raceTimeMs);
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

    const releaseFactor = isReleaseBonus ? 0.72 : 1.0;
    if (stage === 1) {
      grantFireReserve(state, 1, 900 * releaseFactor, 4.8 * releaseFactor);
      addNitro(state, 6 * releaseFactor);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'drift-stage-1', intensity: 0.78 });
        ctx.emitCallout('GESEK ASPAL!', '+API KUNING', '#FACC15', 900, 0.98);
      }
    } else if (stage === 2) {
      grantFireReserve(state, 1, 1450 * releaseFactor, 7.6 * releaseFactor);
      addNitro(state, 10 * releaseFactor);
      if (state.isPlayer) {
        ctx.emitAudio({ kind: 'drift-stage-2', intensity: 0.9 });
        ctx.emitCallout('BAN GOSONG!', '+RESERVE TURBO!', '#FB923C', 1050, 1.08);
        ctx.addShake(0.16);
      }
    } else {
      // Stage 3 — MENYALA ABANGKUH!!
      grantFireReserve(state, 2, 2100 * releaseFactor, 11.2 * releaseFactor);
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
      const kick = Math.min(14, 6.5 + combo * 2.5);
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
      grantFireReserve(state, 1, 950, 5.0);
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
