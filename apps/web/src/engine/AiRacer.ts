import {
  formulaCornerSpeedLimitMs,
  formulaGripLimitMs2,
  getVehicle,
  isActionAllowed,
  type CircuitDef,
  type RaceMode,
  type TrackSpline,
  type VehicleId,
  type VehicleInput,
  type VehicleSimState,
} from '@brum/shared';
import type {
  ActiveHazard,
  ActiveItemBox,
  ActiveNpcVehicle,
  ActiveTrap,
  RivalToast,
} from '../contracts';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

interface AiPersonality {
  preferredLane: number;
  skillPace: number;
  aggression: number;
  driftSkill: number;
  rampAffinity: number;
  overtakeQuotes: readonly string[];
}

const AI_PERSONALITIES: Record<VehicleId, AiPersonality> = {
  'bajaj-turbo': {
    preferredLane: -2.6,
    skillPace: 0.99,
    aggression: 0.55,
    driftSkill: 0.92,
    rampAffinity: 0.72,
    overtakeQuotes: [
      'Kanan kosong, kiri gaspol bang!',
      'Tiga roda bukan kaleng-kaleng!',
      'Selap-selip gang sempit, minggir!',
    ],
  },
  'angkot-lyn': {
    preferredLane: 2.8,
    skillPace: 0.96,
    aggression: 0.65,
    driftSkill: 0.85,
    rampAffinity: 0.65,
    overtakeQuotes: [
      'Minggir rek, panas iki!',
      'Gak bahaya ta nyalip mepet ngono?!',
      'Kiri bos! Ongkos pas ya!',
    ],
  },
  'ojol-gacor': {
    preferredLane: -1.2,
    skillPace: 1.01,
    aggression: 0.5,
    driftSkill: 0.84,
    rampAffinity: 0.92,
    overtakeQuotes: [
      'Sesuai titik ya kak, saya duluan!',
      'Rating 5.00 nggak boleh telat!',
      'Orderan prioritas, permisi bang!',
    ],
  },
  'matic-emak': {
    preferredLane: 1.4,
    skillPace: 0.97,
    aggression: 0.78,
    driftSkill: 0.88,
    rampAffinity: 0.6,
    overtakeQuotes: [
      'Sein kiri belok kanan, minggir!',
      'Ibu mau ke pasar, jangan halangin!',
      'Hati-hati ya dek, sein ibu nyala terus!',
    ],
  },
  'tahu-bulat': {
    preferredLane: 3.4,
    skillPace: 0.95,
    aggression: 0.6,
    driftSkill: 0.74,
    rampAffinity: 0.7,
    overtakeQuotes: [
      'Tahu bulat digoreng dadakan, awas panas!',
      'Lima ratusan anget, minggir dulu!',
      'Wajan masih ngebul nih bos!',
    ],
  },
  // Formula rivals share this profile; no ramps or traffic reach them in Formula, so rampAffinity is inert.
  'formula-openwheel': {
    preferredLane: 0,
    skillPace: 1.0,
    aggression: 0.6,
    driftSkill: 0.5,
    rampAffinity: 0,
    overtakeQuotes: [
      'Tikungan kami, minggir!',
      'Ini bukan jalan tol, ini lintasan!',
    ],
  },
  'lcgc-scbd': {
    preferredLane: -0.6,
    skillPace: 1.02,
    aggression: 0.52,
    driftSkill: 0.86,
    rampAffinity: 0.82,
    overtakeQuotes: [
      'Permisi bos, meeting jam 9!',
      'Lanyard gue ketinggalan di belakang!',
      'OTW Pacific Place, kopi belum habis!',
    ],
  },
  'pajeroner-strobo': {
    preferredLane: -4.6,
    skillPace: 1.03,
    aggression: 0.92,
    driftSkill: 0.78,
    rampAffinity: 0.78,
    overtakeQuotes: [
      'Tot-tot wuk-wuk! Buka jalur kanan!',
      'Minggir! Mau lewat jalur Busway!',
      'B 1 BOS lewat, jangan mepet!',
    ],
  },
  'sound-horeg': {
    preferredLane: 0.0,
    skillPace: 0.98,
    aggression: 0.88,
    driftSkill: 0.72,
    rampAffinity: 0.75,
    overtakeQuotes: [
      'Kaca pecah bukan tanggung jawab kami!',
      'Bass 100.000 Watt Jawa Timur lewat rek!',
      'Minggir rek, subwoofer lagi check sound!',
    ],
  },
};

interface AiSlotRuntime {
  id: string;
  personality: AiPersonality;
  laneNoisePhase: number;
  targetLane: number;
  retargetTimerMs: number;
  itemDecisionCooldownMs: number;
  nitroCooldownMs: number;
  spinCooldownMs: number;
  wasAheadOfPlayer: boolean;
  quoteCursor: number;
  seq: number;
}

export interface AiStepContext {
  circuit: CircuitDef;
  mode: RaceMode;
  spline: TrackSpline;
  raceTimeMs: number;
  racers: VehicleSimState[];
  player: VehicleSimState;
  itemBoxes: ActiveItemBox[];
  hazards: ActiveHazard[];
  traps: ActiveTrap[];
  npcTraffic: ActiveNpcVehicle[];
  onEmitToast: (toast: Omit<RivalToast, 'id' | 'createdAtMs'>) => void;
}

/**
 * Manages the 7 distinct Indonesian AI rival drivers with CTR corner drifting,
 * ramp/boost-pad aiming, hazard avoidance, tactical item usage, fair rubber-banding,
 * and hilarious Indonesian overtake toasts.
 */
export class AiRacerManager {
  private slots = new Map<string, AiSlotRuntime>();
  private globalToastCooldownMs = 0;

  public reset(racers: VehicleSimState[], player: VehicleSimState): void {
    this.slots.clear();
    this.globalToastCooldownMs = 4500; // Wait a few seconds after GO before first toast

    for (const r of racers) {
      // The player needs a steering slot for the post-finish camera cruise too.
      const base = AI_PERSONALITIES[r.vehicleId];
      // Spread skill across slots so there is a genuine lead pack, mid-pack, and rear pack
      const slotSkillJitter = ((r.slot % 5) - 2) * 0.022;
      const personality: AiPersonality = {
        ...base,
        skillPace: clamp(base.skillPace + slotSkillJitter, 0.91, 1.05),
      };
      this.slots.set(r.id, {
        id: r.id,
        personality,
        laneNoisePhase: r.slot * 1.73,
        // Hold starting grid lane cleanly on launch to avoid start-line swerving pileups
        targetLane: r.lateralX,
        retargetTimerMs: 1500 + r.slot * 180,
        itemDecisionCooldownMs: 5200 + r.slot * 300,
        nitroCooldownMs: 3200 + r.slot * 400,
        spinCooldownMs: 5500 + r.slot * 250,
        wasAheadOfPlayer: r.lapProgress > player.lapProgress,
        quoteCursor: r.slot % base.overtakeQuotes.length,
        seq: 0,
      });
    }
  }

  public computeInput(
    racer: VehicleSimState,
    ctx: AiStepContext,
    dt: number,
  ): VehicleInput {
    const dtMs = dt * 1000;
    const rt = this.slots.get(racer.id);
    if (!rt) {
      return this.emptyInput(0);
    }

    rt.seq += 1;
    rt.retargetTimerMs = Math.max(0, rt.retargetTimerMs - dtMs);
    rt.itemDecisionCooldownMs = Math.max(0, rt.itemDecisionCooldownMs - dtMs);
    rt.nitroCooldownMs = Math.max(0, rt.nitroCooldownMs - dtMs);
    rt.spinCooldownMs = Math.max(0, rt.spinCooldownMs - dtMs);

    // Check overtake toast against player (only once per tick cycle via global cooldown)
    if (racer.slot === 0 || this.globalToastCooldownMs > 0) {
      // decrement gently scaled per AI count so it ticks roughly once per dtMs
      this.globalToastCooldownMs = Math.max(0, this.globalToastCooldownMs - dtMs / Math.max(1, this.slots.size - 1));
    }

    const isAheadNow = racer.lapProgress > ctx.player.lapProgress;
    if (
      !racer.finished &&
      !ctx.player.finished &&
      ctx.raceTimeMs > 4000 &&
      isAheadNow &&
      !rt.wasAheadOfPlayer
    ) {
      const distSq =
        (racer.pos.x - ctx.player.pos.x) ** 2 + (racer.pos.z - ctx.player.pos.z) ** 2;
      if (distSq < 26 * 26 && this.globalToastCooldownMs <= 0) {
        const def = getVehicle(racer.vehicleId);
        const quotes = rt.personality.overtakeQuotes;
        const quote = quotes[rt.quoteCursor % quotes.length] ?? def.bumperQuote;
        rt.quoteCursor += 1;
        ctx.onEmitToast({
          driverName: def.driverName,
          portraitIndex: def.portraitIndex,
          quote,
          durationMs: 3200,
        });
        this.globalToastCooldownMs = 8500;
      }
    }
    rt.wasAheadOfPlayer = isAheadNow;

    const { circuit, spline } = ctx;
    const smpNow = spline.sample(racer.splineS);
    const maxSafeLane = Math.max(3.0, smpNow.halfWidth - 2.1);

    // ------------------------------------------------------------------
    // 1. TARGET LANE SELECTION (boost pads, ramps, item boxes, dodging)
    // ------------------------------------------------------------------
    if (rt.retargetTimerMs <= 0) {
      rt.retargetTimerMs = 280;
      const wander = Math.sin(ctx.raceTimeMs * 0.00055 + rt.laneNoisePhase) * (ctx.mode === 'formula' ? 1.4 : 2.4);
      // Blend smoothly from starting grid column into preferred racing line after the first 2.5s
      const launchBlend = clamp((ctx.raceTimeMs - 1400) / 1800, 0, 1);
      const slotSpread = ctx.mode === 'formula' ? ((racer.slot % 4) - 1.5) * 1.45 : 0;
      const baseLane =
        racer.lateralX * (1 - launchBlend) + (rt.personality.preferredLane + slotSpread + wander) * launchBlend;
      let desired = clamp(baseLane, -maxSafeLane, maxSafeLane);

      // Aim for upcoming Boost Pad within 12..58m
      let foundFeature = false;
      for (const pad of circuit.boostPads) {
        const ds = spline.deltaS(racer.splineS, pad.s);
        if (ds > 8 && ds < 56 && Math.abs(pad.x - racer.lateralX) < 7.5) {
          desired = pad.x;
          foundFeature = true;
          break;
        }
      }

      // Aim for upcoming Ramp (kicker/barrel/mega) based on rampAffinity
      if (!foundFeature && rt.personality.rampAffinity > 0.65) {
        for (const ramp of circuit.ramps) {
          const ds = spline.deltaS(racer.splineS, ramp.s);
          if (ds > 10 && ds < 62 && Math.abs(ramp.x - racer.lateralX) < 7.0) {
            desired = ramp.x;
            foundFeature = true;
            break;
          }
        }
      }

      // Aim for active Item Box when empty-handed
      if (!foundFeature && racer.heldItem === null) {
        for (const box of ctx.itemBoxes) {
          if (!box.active) continue;
          const ds = spline.deltaS(racer.splineS, box.splineS);
          if (ds > 8 && ds < 48 && Math.abs(box.lateralX - racer.lateralX) < 5.5) {
            desired = box.lateralX;
            break;
          }
        }
      }

      // Dodge nearby ground Hazards & Traps
      for (const haz of ctx.hazards) {
        if (haz.kind === 'polisi-tidur') continue; // Hop over instead of swerving!
        const ds = spline.deltaS(racer.splineS, haz.splineS);
        if (ds > 3 && ds < 34 && Math.abs(desired - haz.lateralX) < haz.width * 0.5 + 1.8) {
          const dodgeDir = haz.lateralX >= 0 ? -1 : 1;
          desired = clamp(haz.lateralX + dodgeDir * (haz.width * 0.5 + 3.2), -maxSafeLane, maxSafeLane);
        }
      }
      for (const trap of ctx.traps) {
        if (trap.triggered) continue;
        const ds = spline.deltaS(racer.splineS, trap.splineS);
        if (ds > 2 && ds < 30 && Math.abs(desired - trap.lateralX) < trap.radius + 1.8) {
          const dodgeDir = trap.lateralX >= 0 ? -1 : 1;
          desired = clamp(trap.lateralX + dodgeDir * (trap.radius + 3.0), -maxSafeLane, maxSafeLane);
        }
      }

      // Dodge slow NPC traffic buses/angkots ahead
      for (const npc of ctx.npcTraffic) {
        const ds = spline.deltaS(racer.splineS, npc.splineS);
        if (ds > 4 && ds < 36 && Math.abs(desired - npc.lateralX) < 3.4) {
          const dodgeDir = npc.lateralX >= 0 ? -1 : 1;
          desired = clamp(npc.lateralX + dodgeDir * 4.5, -maxSafeLane, maxSafeLane);
        }
      }

      rt.targetLane = clamp(desired, -maxSafeLane, maxSafeLane);
    }

    // ------------------------------------------------------------------
    // 2. LOOKAHEAD STEERING & CTR CORNER DRIFTING
    // ------------------------------------------------------------------
    const isFormula = ctx.mode === 'formula';
    const lookaheadM = isFormula
      ? clamp(18 + racer.speedMs * 0.48, 20, 58)
      : clamp(18 + racer.speedMs * 0.44, 20, 44);
    const targetWorld = spline.worldPos(
      spline.wrapS(racer.splineS + lookaheadM),
      rt.targetLane,
      0,
    );
    const dx = targetWorld.x - racer.pos.x;
    const dz = targetWorld.z - racer.pos.z;
    const desiredYaw = Math.atan2(dx, dz);
    const yawErr = wrapAngle(desiredYaw - racer.yaw);

    // Remember: positive steer turns RIGHT (decreases yaw), negative steer turns LEFT (increases yaw)
    const steerGain = isFormula ? clamp(2.1 - racer.speedMs * 0.008, 1.35, 2.0) : 2.15;
    let steer = clamp(-yawErr * steerGain, -1, 1);
    // Account for Emak Curse so AI genuinely gets confused slightly (don't cheat-cancel it!)
    if (racer.emakCurseTimerMs > 0 && racer.vehicleId !== 'matic-emak') {
      steer = clamp(steer * 0.65, -1, 1);
    }

    // Detect upcoming corner curvature for CTR drifting!
    const smpMid = spline.sample(racer.splineS + 18);
    const smpFar = spline.sample(racer.splineS + 46);
    const cornerTurn = wrapAngle(smpFar.yaw - smpMid.yaw);
    const sharpCorner = Math.abs(cornerTurn) > 0.24 && racer.speedMs > 22 && racer.grounded;

    let hopHeld = false;
    let hopJustPressed = false;
    let driftBoostJustPressed = false;

    // Hop over polisi-tidur!
    for (const haz of ctx.hazards) {
      if (haz.kind !== 'polisi-tidur') continue;
      const ds = spline.deltaS(racer.splineS, haz.splineS);
      if (ds > 2 && ds < 9 && racer.grounded && !racer.drifting) {
        hopJustPressed = true;
        break;
      }
    }

    if (racer.drifting) {
      // Keep holding drift through corner & boost at Stage 2/3!
      const stillInCorner = Math.abs(cornerTurn) > 0.14 || Math.abs(yawErr) > 0.12;
      hopHeld = stillInCorner;
      const wantStage = rt.personality.driftSkill > 0.85 ? 3 : 2;
      if (racer.driftStage >= wantStage) {
        driftBoostJustPressed = true;
      }
    } else if (sharpCorner && Math.abs(steer) > 0.28) {
      // Instant grounded drift entry without popping airborne past the apex
      hopHeld = true;
    }

    // ------------------------------------------------------------------
    // 3. FAIR ARCADE RUBBER-BANDING & THROTTLE / NITRO / 360
    // ------------------------------------------------------------------
    const gapToPlayerM = racer.lapProgress - ctx.player.lapProgress;
    let throttle = 0.96 * rt.personality.skillPace;

    if (!racer.finished && !ctx.player.finished) {
      const postTrace = isFormula || ctx.raceTimeMs >= 15000;
      if (gapToPlayerM < -65) {
        // Behind player: gentle catch-up boost (less punishing after 15s / in Formula)
        const catchup = clamp((-gapToPlayerM - 65) / 140, 0, 1);
        throttle = postTrace
          ? clamp(throttle + 0.03 + catchup * 0.06, 0.85, 0.99)
          : clamp(throttle + 0.08 + catchup * 0.12, 0.85, 1.0);
      } else if (postTrace && gapToPlayerM > 35) {
        // Ahead of player: ease off fairly so player can overtake from last place
        const ease = clamp((gapToPlayerM - 35) / 110, 0, 1);
        throttle = clamp(throttle - 0.08 - ease * 0.14, 0.72, 0.90);
      } else if (gapToPlayerM > 75) {
        // Legacy < 15s window
        const ease = clamp((gapToPlayerM - 75) / 150, 0, 1);
        throttle = clamp(throttle - 0.06 - ease * 0.11, 0.78, 0.96);
      }
    } else if (racer.finished) {
      // Gentle cruise after finishing
      throttle = 0.55;
    }

    // Nitro usage on straights or when catching up
    let nitroJustPressed = false;
    let nitroHeld = racer.nitroMode !== 'none';
    const onStraight = Math.abs(cornerTurn) < 0.16 && racer.grounded && !racer.drifting;
    const nitroAllowed = isActionAllowed(ctx.mode, 'nitro');

    if (
      nitroAllowed &&
      !racer.finished &&
      onStraight &&
      rt.nitroCooldownMs <= 0 &&
      racer.nitro >= 42 &&
      racer.nitroMode === 'none' &&
      gapToPlayerM < 55
    ) {
      nitroJustPressed = true;
      nitroHeld = true;
      rt.nitroCooldownMs = 3400;
    } else if (nitroAllowed && racer.perfectWindowActive && rt.personality.skillPace >= 0.98) {
      nitroJustPressed = true;
      nitroHeld = true;
    }

    // Tactical 360 Spin if an aggressive rival is right beside another car (never during first 5s!)
    let spin360JustPressed = false;
    if (
      isActionAllowed(ctx.mode, 'spin360') &&
      !racer.finished &&
      ctx.raceTimeMs >= 5000 &&
      rt.spinCooldownMs <= 0 &&
      rt.personality.aggression > 0.72 &&
      racer.grounded &&
      racer.speedMs > 22
    ) {
      for (const other of ctx.racers) {
        if (other.id === racer.id) continue;
        const dSq =
          (other.pos.x - racer.pos.x) ** 2 + (other.pos.z - racer.pos.z) ** 2;
        if (dSq < 3.4 * 3.4) {
          spin360JustPressed = true;
          rt.spinCooldownMs = 7500;
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. TACTICAL ITEM USAGE (never aggressive during first 5s grace period!)
    // ------------------------------------------------------------------
    let itemJustPressed = false;
    let itemBackward = false;

    if (
      isActionAllowed(ctx.mode, 'item') &&
      !racer.finished &&
      ctx.raceTimeMs >= 5000 &&
      racer.heldItem &&
      rt.itemDecisionCooldownMs <= 0
    ) {
      const item = racer.heldItem;
      const postTrace = ctx.raceTimeMs >= 15000;
      if (item === 'kopi-nitro') {
        if (onStraight) {
          itemJustPressed = true;
          rt.itemDecisionCooldownMs = postTrace ? 5200 : 1800;
        }
      } else if (item === 'strobo-shield') {
        itemJustPressed = true;
        rt.itemDecisionCooldownMs = postTrace ? 5200 : 2000;
      } else if (item === 'emak-curse') {
        if (racer.rank > 1 && (!postTrace || gapToPlayerM < -80)) {
          itemJustPressed = true;
          rt.itemDecisionCooldownMs = postTrace ? 6800 : 2500;
        }
      } else if (item === 'telolet-basuri') {
        for (const other of ctx.racers) {
          if (other.id === racer.id) continue;
          const dSq =
            (other.pos.x - racer.pos.x) ** 2 + (other.pos.z - racer.pos.z) ** 2;
          if (dSq < 14 * 14) {
            itemJustPressed = true;
            rt.itemDecisionCooldownMs = postTrace ? 5600 : 2200;
            break;
          }
        }
      } else if (item === 'jukir-gaib') {
        for (const other of ctx.racers) {
          if (other.id === racer.id) continue;
          const ds = spline.deltaS(other.splineS, racer.splineS);
          if (ds > 3 && ds < 28) {
            itemJustPressed = true;
            itemBackward = true;
            rt.itemDecisionCooldownMs = postTrace ? 5800 : 2400;
            break;
          }
        }
      } else if (item === 'gas-melon' || item === 'tahu-bulat-shot') {
        for (const other of ctx.racers) {
          if (other.id === racer.id) continue;
          if (postTrace && other.isPlayer && other.stunTimerMs > 0) continue;
          const ds = spline.deltaS(racer.splineS, other.splineS);
          if (ds > 8 && ds < 68 && Math.abs(other.lateralX - racer.lateralX) < 8) {
            itemJustPressed = true;
            rt.itemDecisionCooldownMs = postTrace ? 5600 : 2000;
            break;
          }
        }
      }
    }

    // Auto-reset if stuck off-track or severely reversed
    const resetJustPressed = racer.wrongWay && racer.speedMs < 5;

    // Formula AI brakes with the same full command as the player's brake key and reads upcoming corner curvature
    // using the shared formulaGripLimitMs2 / formulaCornerSpeedLimitMs model. Arcade keeps its legacy 0.35 rule.
    let finalThrottle = clamp(throttle, 0, 1);
    let finalBrake = Math.abs(yawErr) > 1.15 && racer.speedMs > 24 ? (isFormula ? 1 : 0.35) : 0;

    if (isFormula && finalBrake === 0 && !racer.finished && racer.grounded && racer.speedMs > 18) {
      const massKg = getVehicle(racer.vehicleId).physicsTuning.massKg;
      let maxBrakeUrgency = -Infinity;
      let nearCornerSpeed = Infinity;
      // Scan upcoming curvature up to 240 m ahead (matches 300 km/h braking zones)
      for (let d = 12; d <= 240; d += 12) {
        const sA = spline.wrapS(racer.splineS + d - 10);
        const sB = spline.wrapS(racer.splineS + d + 10);
        const tA = spline.sample(sA).tangent;
        const tB = spline.sample(sB).tangent;
        const la = Math.hypot(tA.x, tA.z) || 1;
        const lb = Math.hypot(tB.x, tB.z) || 1;
        const dTheta = Math.hypot(tB.x / lb - tA.x / la, tB.z / lb - tA.z / la);
        if (dTheta <= 1e-4) continue;
        const radiusM = 20 / dTheta;
        const vLimit = formulaCornerSpeedLimitMs(radiusM, massKg, 1, 0.84 * rt.personality.skillPace);
        if (d <= 36) nearCornerSpeed = Math.min(nearCornerSpeed, vLimit);
        if (racer.speedMs > vLimit) {
          const avgV = (racer.speedMs + vLimit) * 0.5;
          const aBrake = formulaGripLimitMs2(avgV, massKg) * 0.82;
          const distNeeded = (racer.speedMs * racer.speedMs - vLimit * vLimit) / (2 * aBrake) + 14;
          const urgency = distNeeded - d;
          if (urgency > maxBrakeUrgency) maxBrakeUrgency = urgency;
        }
      }
      if (maxBrakeUrgency > 0) {
        finalBrake = clamp(maxBrakeUrgency / 16, 0.4, 1.0);
        finalThrottle = 0;
        hopHeld = false;
      } else if (racer.speedMs > nearCornerSpeed * 0.96) {
        finalThrottle = clamp((nearCornerSpeed - racer.speedMs) / 8 + 0.35, 0.15, finalThrottle);
      }
    }

    return {
      throttle: finalThrottle,
      brake: finalBrake,
      steer,
      hopHeld,
      hopJustPressed,
      driftBoostJustPressed,
      nitroHeld,
      nitroJustPressed,
      spin360JustPressed,
      itemJustPressed,
      itemBackward,
      airPitch: !racer.grounded && racer.airborneTimeMs > 180 ? 0.8 : 0,
      airRoll: 0,
      resetJustPressed,
      seq: rt.seq,
    };
  }

  private emptyInput(seq: number): VehicleInput {
    return {
      throttle: 0,
      brake: 0,
      steer: 0,
      hopHeld: false,
      hopJustPressed: false,
      driftBoostJustPressed: false,
      nitroHeld: false,
      nitroJustPressed: false,
      spin360JustPressed: false,
      itemJustPressed: false,
      itemBackward: false,
      airPitch: 0,
      airRoll: 0,
      resetJustPressed: false,
      seq,
    };
  }
}
