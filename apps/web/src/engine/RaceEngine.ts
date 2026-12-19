import {
  VEHICLES,
  getCircuit,
  getTrackSpline,
  getVehicle,
  type CombatEvent,
  type GhostFrame,
  type VehicleInput,
  type VehicleSimState,
} from '@brum/shared';
import type {
  AudioCueEvent,
  HudCallout,
  RaceRuntimeState,
  RaceStartOptions,
  RivalToast,
} from '../contracts';
import { AiRacerManager } from './AiRacer';
import { CombatSystem, type CombatStepContext } from './CombatSystem';
import { GhostSystem } from './GhostSystem';
import { RapierWorld } from './RapierWorld';
import { TrafficAndPropsManager, type TrafficPropsContext } from './TrafficAndProps';
import {
  FIXED_DT,
  VehicleController,
  createInitialVehicleState,
  type VehicleAuxState,
  type VehicleStepContext,
} from './VehicleController';

const COUNTDOWN_DURATION_MS = 3000;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 4;
const MAX_RECENT_EVENTS = 16;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function createEmptyInput(): VehicleInput {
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
    seq: 0,
  };
}

/**
 * Master 60 Hz Hybrid Rapier + Rumble Racing × CTR × Asphalt Race Engine for Brum.
 */
export class RaceEngine {
  private rapierWorld = new RapierWorld();
  private vehicleController = new VehicleController();
  private aiManager = new AiRacerManager();
  private combatSystem = new CombatSystem();
  private trafficAndProps = new TrafficAndPropsManager();
  private ghostSystem = new GhostSystem();

  private state: RaceRuntimeState | null = null;
  private auxMap = new Map<string, VehicleAuxState>();
  private playerInput: VehicleInput = createEmptyInput();
  private initialized = false;

  private accumulator = 0;
  private slowMoRemainingMs = 0;
  private targetTimeScale = 1.0;

  private countdownBeepStage = 4; // 4 -> 3 -> 2 -> 1 -> 0 (GO!)
  private popupCueStage = 3; // 3 -> 2 -> 1 -> 0
  private countdownRevMs = 0;
  private hornCooldownMs = 0;
  private eventCounter = 0;
  private calloutCounter = 0;
  private toastCounter = 0;

  /**
   * Pre-initialize Rapier WASM physics cleanly before the first race.
   */
  public async init(): Promise<void> {
    if (this.initialized) return;
    await this.rapierWorld.init();
    this.initialized = true;
  }

  /**
   * Build the track, spawn player + 7 Indonesian rivals, reset pickups/traffic/ghost,
   * and start the 3.0s Pop-Up Diorama countdown.
   */
  public async startRace(options: RaceStartOptions): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }

    const circuit = getCircuit(options.circuitId);
    const spline = getTrackSpline(options.circuitId);
    const totalLaps = Math.max(1, Math.min(5, options.laps ?? circuit.laps));
    const aiCount = Math.max(0, Math.min(7, options.aiCount ?? 7));

    // Build fresh Rapier world & static track/guardrail colliders
    this.rapierWorld.buildTrack(circuit, spline);

    // Build 8-racer roster: player + up to 7 distinct Indonesian rival vehicles
    const rivalDefs = VEHICLES.filter((v) => v.id !== options.vehicleId).slice(0, aiCount);
    const totalRacers = rivalDefs.length + 1;
    // Place player in slot 4 (or rear-mid pack) so colorful rivals fill the view right off the line!
    const playerSlot = Math.min(4, totalRacers - 1);

    const racers: VehicleSimState[] = [];
    this.auxMap.clear();

    let rivalCursor = 0;
    for (let slot = 0; slot < totalRacers; slot++) {
      const isPlayer = slot === playerSlot;
      const vDef = isPlayer ? getVehicle(options.vehicleId) : rivalDefs[rivalCursor++]!;
      const id = isPlayer ? 'player' : `ai-${vDef.id}`;
      const displayName = isPlayer ? vDef.shortName : vDef.driverName;

      const { state: vState, aux } = createInitialVehicleState({
        id,
        slot,
        name: displayName,
        vehicleId: vDef.id,
        isPlayer,
        circuit,
        spline,
      });

      racers.push(vState);
      this.auxMap.set(id, aux);

      this.rapierWorld.createChassisBody(
        id,
        vState.pos,
        vState.yaw,
        vDef.physicsTuning.chassisSize,
        vDef.physicsTuning.massKg,
      );
    }

    const player = racers[playerSlot]!;

    // Reset subsystems
    this.aiManager.reset(racers, player);
    this.combatSystem.reset(circuit, spline);
    this.trafficAndProps.reset(circuit, spline);
    this.ghostSystem.reset(options.ghostFrames ?? null);

    this.playerInput = createEmptyInput();
    this.accumulator = 0;
    this.slowMoRemainingMs = 0;
    this.targetTimeScale = 1.0;
    this.countdownBeepStage = 4;
    this.popupCueStage = 3;
    this.countdownRevMs = 0;
    this.hornCooldownMs = 0;
    this.eventCounter = 0;
    this.calloutCounter = 0;
    this.toastCounter = 0;

    this.state = {
      circuit,
      spline,
      weatherId: options.weatherId,
      phase: 'countdown',
      raceTimeMs: 0,
      countdownMs: COUNTDOWN_DURATION_MS,
      introProgress01: 0,
      totalLaps,
      paused: false,
      racers,
      playerIndex: playerSlot,
      ghostFrame: this.ghostSystem.samplePlayback(0),
      ghostEnabled: this.ghostSystem.isPlaybackEnabled(),
      itemBoxes: this.combatSystem.itemBoxes,
      tokens: this.combatSystem.tokens,
      destructibles: this.trafficAndProps.destructibles,
      debris: this.trafficAndProps.debris,
      hazards: this.trafficAndProps.hazards,
      projectiles: this.combatSystem.projectiles,
      traps: this.combatSystem.traps,
      npcTraffic: this.trafficAndProps.npcTraffic,
      recentEvents: [],
      callouts: [],
      toasts: [],
      homingTargetId: null,
      timeScale: 1.0,
      shakeIntensity: 0,
      audioCues: [],
    };
  }

  /**
   * Update latest player control input, latching edge-triggered button presses cleanly
   * so they are never dropped between 60 Hz fixed ticks.
   */
  public setInput(input: VehicleInput): void {
    this.playerInput.throttle = input.throttle;
    this.playerInput.brake = input.brake;
    this.playerInput.steer = input.steer;
    this.playerInput.hopHeld = input.hopHeld;
    this.playerInput.nitroHeld = input.nitroHeld;
    this.playerInput.itemBackward = input.itemBackward;
    this.playerInput.airPitch = input.airPitch;
    this.playerInput.airRoll = input.airRoll;
    this.playerInput.seq = input.seq;

    // Latch edge triggers until consumed by a fixed tick
    if (input.hopJustPressed) this.playerInput.hopJustPressed = true;
    if (input.driftBoostJustPressed) this.playerInput.driftBoostJustPressed = true;
    if (input.nitroJustPressed) this.playerInput.nitroJustPressed = true;
    if (input.spin360JustPressed) this.playerInput.spin360JustPressed = true;
    if (input.itemJustPressed) this.playerInput.itemJustPressed = true;
    if (input.resetJustPressed) this.playerInput.resetJustPressed = true;
  }

  public setPaused(paused: boolean): void {
    if (!this.state) return;
    this.state.paused = paused;
  }

  /**
   * Fun manual Klakson Telolet Basuri horn trigger (`H` key / mobile Horn button).
   */
  public triggerPlayerHorn(): void {
    if (!this.state || this.state.paused) return;
    if (this.hornCooldownMs > 0) return;
    this.hornCooldownMs = 1500;
    this.emitAudio({ kind: 'basuri-horn', intensity: 0.9 });
    this.emitCallout('OM TELOLET OM!!', 'KLAKSON BASURI V3', '#EC4899', 1100, 1.0);
  }

  /**
   * Advance the simulation by `dtSeconds`, running strict 60 Hz fixed substeps.
   */
  public step(dtSeconds: number): RaceRuntimeState {
    if (!this.state) {
      throw new Error('RaceEngine.step() called before startRace().');
    }

    const st = this.state;
    // Clear frame-consumed audio cues at the start of every frame
    st.audioCues.length = 0;

    if (st.paused) {
      return st;
    }

    const realDt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : FIXED_DT, 0, MAX_FRAME_DT);
    const realDtMs = realDt * 1000;

    // Horn cooldown & screen shake decay in real time
    this.hornCooldownMs = Math.max(0, this.hornCooldownMs - realDtMs);
    st.shakeIntensity = Math.max(0, st.shakeIntensity - realDt * 2.4);

    // Hitstop / cinematic slow-mo recovery in real time
    if (this.slowMoRemainingMs > 0) {
      this.slowMoRemainingMs = Math.max(0, this.slowMoRemainingMs - realDtMs);
      st.timeScale += (this.targetTimeScale - st.timeScale) * Math.min(1, realDt * 22);
      if (this.slowMoRemainingMs === 0) {
        this.targetTimeScale = 1.0;
      }
    } else {
      st.timeScale += (1.0 - st.timeScale) * Math.min(1, realDt * 12);
      if (Math.abs(1.0 - st.timeScale) < 0.01) st.timeScale = 1.0;
    }

    // Handle 3.0s Pop-Up Diorama Countdown
    if (st.phase === 'countdown') {
      this.stepCountdown(realDtMs);
    }

    // Fixed 60 Hz accumulator
    const scaledDt = realDt * st.timeScale;
    this.accumulator += scaledDt;

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.accumulator -= FIXED_DT;
      this.stepFixedTick(FIXED_DT);
      steps += 1;
    }

    // If accumulator overflowed on a hitch, clamp remainder cleanly
    if (this.accumulator > FIXED_DT * 2) {
      this.accumulator = 0;
    }

    // Prune expired HUD callouts & toasts
    const nowMs = st.raceTimeMs;
    for (let i = st.callouts.length - 1; i >= 0; i--) {
      const c = st.callouts[i]!;
      if (nowMs - c.createdAtMs >= c.durationMs) {
        st.callouts.splice(i, 1);
      }
    }
    for (let i = st.toasts.length - 1; i >= 0; i--) {
      const t = st.toasts[i]!;
      if (nowMs - t.createdAtMs >= t.durationMs) {
        st.toasts.splice(i, 1);
      }
    }

    return st;
  }

  public getState(): RaceRuntimeState | null {
    return this.state;
  }

  public getRecordedGhost(): GhostFrame[] {
    return this.ghostSystem.getRecordedFrames();
  }

  public dispose(): void {
    this.rapierWorld.dispose();
    this.auxMap.clear();
    this.state = null;
  }

  // ====================================================================
  // Internal Simulation Pipeline
  // ====================================================================

  private stepCountdown(dtMs: number): void {
    const st = this.state!;
    st.countdownMs = Math.max(0, st.countdownMs - dtMs);

    // Smooth pop-up diorama unfolding progress (0 -> 1 over the countdown!)
    const rawIntro = 1 - st.countdownMs / (COUNTDOWN_DURATION_MS - 150);
    st.introProgress01 = clamp(rawIntro, 0, 1);

    // Tactile papercraft pop-up fold cues during diorama unfold
    if (this.popupCueStage === 3 && st.countdownMs <= 2850) {
      this.popupCueStage = 2;
      this.emitAudio({ kind: 'paper-popup', intensity: 0.75, pitch: 0.92 });
    } else if (this.popupCueStage === 2 && st.countdownMs <= 2100) {
      this.popupCueStage = 1;
      this.emitAudio({ kind: 'paper-popup', intensity: 0.78, pitch: 1.04 });
    } else if (this.popupCueStage === 1 && st.countdownMs <= 1350) {
      this.popupCueStage = 0;
      this.emitAudio({ kind: 'paper-popup', intensity: 0.8, pitch: 1.14 });
    }

    // Track launch rev window for CTR Start Boost!
    if (st.countdownMs <= 900 && this.playerInput.throttle > 0.35) {
      this.countdownRevMs += dtMs;
    }

    // 3 - 2 - 1 - GASPOL!! beeps
    if (this.countdownBeepStage === 4 && st.countdownMs <= 2980) {
      this.countdownBeepStage = 3;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.85, pitch: 0.9 });
    } else if (this.countdownBeepStage === 3 && st.countdownMs <= 2000) {
      this.countdownBeepStage = 2;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.9, pitch: 1.02 });
    } else if (this.countdownBeepStage === 2 && st.countdownMs <= 1000) {
      this.countdownBeepStage = 1;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.95, pitch: 1.15 });
    } else if (this.countdownBeepStage >= 1 && st.countdownMs <= 0) {
      this.countdownBeepStage = 0;
      st.phase = 'racing';
      st.introProgress01 = 1;
      this.emitAudio({ kind: 'countdown-go', intensity: 1.0 });

      const goText = st.circuit.cityId === 'surabaya' ? 'GASPOL REK!!' : 'GASPOL!!';
      this.emitCallout(goText, st.circuit.name.toUpperCase(), '#FFC632', 1400, 1.35);

      const player = st.racers[st.playerIndex]!;
      if (this.countdownRevMs >= 180) {
        this.vehicleController.applyStartBoost(player, this.buildVehicleStepContext());
      }
    }
  }

  private stepFixedTick(dt: number): void {
    const st = this.state!;
    const dtMs = dt * 1000;
    const racingActive = st.phase === 'racing' || st.phase === 'finished';

    if (st.phase === 'racing') {
      st.raceTimeMs += dtMs;
    } else if (st.phase === 'finished') {
      // Keep advancing clock smoothly for callout pruning & post-race cruise animation
      st.raceTimeMs += dtMs;
    }

    const player = st.racers[st.playerIndex]!;

    // Snapshot & consume latched edge-triggered player inputs for this fixed tick
    const pInput: VehicleInput = { ...this.playerInput };
    this.consumeEdgeTriggers();

    const vCtx = this.buildVehicleStepContext();
    const combatCtx = this.buildCombatStepContext();
    const trafficCtx = this.buildTrafficStepContext();

    // 1. Step all racers (player + 7 AI) and handle item usage
    for (let i = 0; i < st.racers.length; i++) {
      const racer = st.racers[i]!;
      const aux = this.auxMap.get(racer.id)!;

      let input: VehicleInput;
      if (racer.isPlayer && !racer.finished) {
        input = pInput;
      } else if (racer.isPlayer && racer.finished) {
        // Post-finish cruise autopilot so the camera orbit looks awesome!
        input = this.aiManager.computeInput(
          racer,
          {
            circuit: st.circuit,
            spline: st.spline,
            raceTimeMs: st.raceTimeMs,
            racers: st.racers,
            player,
            itemBoxes: st.itemBoxes,
            hazards: st.hazards,
            traps: st.traps,
            npcTraffic: st.npcTraffic,
            onEmitToast: () => {},
          },
          dt,
        );
      } else {
        input = racingActive
          ? this.aiManager.computeInput(
              racer,
              {
                circuit: st.circuit,
                spline: st.spline,
                raceTimeMs: st.raceTimeMs,
                racers: st.racers,
                player,
                itemBoxes: st.itemBoxes,
                hazards: st.hazards,
                traps: st.traps,
                npcTraffic: st.npcTraffic,
                onEmitToast: (toast) => this.emitToast(toast),
              },
              dt,
            )
          : createEmptyInput();
      }

      // Use held battle item if triggered
      if (racingActive && input.itemJustPressed && racer.heldItem) {
        this.combatSystem.useItem(racer, st.racers, this.auxMap, input.itemBackward, combatCtx);
      }

      // Step hybrid vehicle dynamics
      this.vehicleController.stepVehicle(racer, aux, input, vCtx, dt);
    }

    // 2. Sync dynamic CCD chassis bodies into Rapier and step Rapier World
    if (this.rapierWorld.isReady() && racingActive) {
      const preVelMap = new Map<string, { x: number; z: number }>();
      for (let i = 0; i < st.racers.length; i++) {
        const r = st.racers[i]!;
        preVelMap.set(r.id, { x: r.vel.x, z: r.vel.z });
        this.rapierWorld.syncChassisToRapier(r.id, r.pos, r.vel, r.yaw);
      }

      this.rapierWorld.step(dt);

      // Blend subtle horizontal Rapier collision impulse deltas back cleanly without disturbing vertical suspension
      for (let i = 0; i < st.racers.length; i++) {
        const r = st.racers[i]!;
        const post = this.rapierWorld.readChassisFromRapier(r.id);
        const pre = preVelMap.get(r.id);
        if (post && pre) {
          const dvx = post.vel.x - pre.x;
          const dvz = post.vel.z - pre.z;
          const deltaMag = Math.hypot(dvx, dvz);
          if (deltaMag > 1.2 && deltaMag < 24) {
            r.vel.x += dvx * 0.25;
            r.vel.z += dvz * 0.25;
          }
        }
      }
    }

    // 3. Step CombatSystem (item boxes, tokens, projectiles, traps, car-to-car Takedowns)
    if (racingActive) {
      this.combatSystem.step(dt, st.racers, this.auxMap, combatCtx);

      // 4. Step TrafficAndProps (destructibles, debris, hazards, moving NPC traffic + SELIP MAUT!)
      this.trafficAndProps.step(dt, st.racers, this.auxMap, trafficCtx);
    }

    // 5. Update standings (1-indexed rank)
    this.updateRankings();

    // 6. Update player Homing Lock-On reticle target
    const lockTarget =
      racingActive && !player.finished
        ? this.combatSystem.findHomingTarget(player, st.racers, st.spline)
        : null;
    st.homingTargetId = lockTarget ? lockTarget.id : null;

    // 7. Record & sample PB Ghost
    if (st.phase === 'racing') {
      this.ghostSystem.record(st.raceTimeMs, player);
      st.ghostFrame = this.ghostSystem.samplePlayback(st.raceTimeMs);
    }
  }

  private consumeEdgeTriggers(): void {
    this.playerInput.hopJustPressed = false;
    this.playerInput.driftBoostJustPressed = false;
    this.playerInput.nitroJustPressed = false;
    this.playerInput.spin360JustPressed = false;
    this.playerInput.itemJustPressed = false;
    this.playerInput.resetJustPressed = false;
  }

  private updateRankings(): void {
    const st = this.state!;
    const sorted = st.racers.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.lapProgress - a.lapProgress;
    });
    for (let i = 0; i < sorted.length; i++) {
      sorted[i]!.rank = i + 1;
    }
  }

  private buildVehicleStepContext(): VehicleStepContext {
    const st = this.state!;
    return {
      circuit: st.circuit,
      spline: st.spline,
      weatherId: st.weatherId,
      raceTimeMs: st.raceTimeMs,
      totalLaps: st.totalLaps,
      racingActive: st.phase === 'racing' || st.phase === 'finished',
      allRacers: st.racers,
      emitAudio: (cue) => this.emitAudio(cue),
      emitCallout: (text, subtext, color, durationMs, scale) =>
        this.emitCallout(text, subtext, color, durationMs, scale),
      emitCombatEvent: (ev) => this.emitCombatEvent(ev),
      addShake: (amt) => this.addShake(amt),
      triggerSlowMo: (scale, dur) => this.triggerSlowMo(scale, dur),
      onShockwaveBlast: (actor, radius) => {
        this.combatSystem.triggerShockwaveKnockback(
          actor,
          radius,
          st.racers,
          this.auxMap,
          this.buildCombatStepContext(),
        );
      },
      onLapComplete: (racer, completedLap) => {
        if (!racer.isPlayer) return;
        this.emitAudio({ kind: 'lap-complete', intensity: 1.0 });
        const nextLap = completedLap + 1;
        const isFinal = nextLap === st.totalLaps;
        this.emitCallout(
          isFinal ? 'FINAL LAP!!' : `LAP ${nextLap} / ${st.totalLaps}`,
          isFinal ? 'GASPOL SAMPAI FINISH!!' : 'PERTAHANKAN BLUE FIRE!',
          isFinal ? '#FF5C2B' : '#FFC632',
          1700,
          isFinal ? 1.35 : 1.18,
        );
      },
      onRacerFinish: (racer) => {
        if (!racer.isPlayer) return;
        this.updateRankings();
        this.ghostSystem.recordFinal(st.raceTimeMs, racer);
        st.phase = 'finished';
        this.emitAudio({ kind: 'race-finish', intensity: 1.0 });
        const title =
          racer.rank === 1
            ? '🏆 JUARA 1!! MENYALA!!'
            : racer.rank <= 3
              ? `🏅 PODIUM #${racer.rank}!!`
              : `🏁 FINIS #${racer.rank}!`;
        this.emitCallout(title, st.circuit.name.toUpperCase(), '#FFC632', 2600, 1.38);
      },
    };
  }

  private buildCombatStepContext(): CombatStepContext {
    const st = this.state!;
    const trafficCtx = this.buildTrafficStepContext();
    return {
      circuit: st.circuit,
      spline: st.spline,
      raceTimeMs: st.raceTimeMs,
      emitAudio: (cue) => this.emitAudio(cue),
      emitCallout: (text, subtext, color, durationMs, scale) =>
        this.emitCallout(text, subtext, color, durationMs, scale),
      emitCombatEvent: (ev) => this.emitCombatEvent(ev),
      addShake: (amt) => this.addShake(amt),
      triggerSlowMo: (scale, dur) => this.triggerSlowMo(scale, dur),
      smashPropsInRadius: (center, radius, actor) =>
        this.trafficAndProps.smashPropsInRadius(center, radius, actor, trafficCtx),
      applyRapierImpulse: (racerId, impulse) =>
        this.rapierWorld.applyChassisImpulse(racerId, impulse),
    };
  }

  private buildTrafficStepContext(): TrafficPropsContext {
    const st = this.state!;
    return {
      circuit: st.circuit,
      spline: st.spline,
      weatherId: st.weatherId,
      raceTimeMs: st.raceTimeMs,
      emitAudio: (cue) => this.emitAudio(cue),
      emitCallout: (text, subtext, color, durationMs, scale) =>
        this.emitCallout(text, subtext, color, durationMs, scale),
      emitCombatEvent: (ev) => this.emitCombatEvent(ev),
      addShake: (amt) => this.addShake(amt),
    };
  }

  private emitAudio(cue: AudioCueEvent): void {
    if (!this.state) return;
    this.state.audioCues.push(cue);
  }

  private emitCallout(
    text: string,
    subtext?: string,
    color: string = '#FFC632',
    durationMs: number = 1200,
    scale: number = 1.0,
  ): void {
    if (!this.state) return;
    this.calloutCounter += 1;
    const callout: HudCallout = {
      id: `cal-${this.calloutCounter}`,
      text,
      subtext,
      color,
      createdAtMs: this.state.raceTimeMs,
      durationMs,
      scale,
    };
    this.state.callouts.push(callout);
    if (this.state.callouts.length > 5) {
      this.state.callouts.shift();
    }
  }

  private emitToast(toast: Omit<RivalToast, 'id' | 'createdAtMs'>): void {
    if (!this.state) return;
    this.toastCounter += 1;
    this.state.toasts.push({
      id: `toast-${this.toastCounter}`,
      driverName: toast.driverName,
      portraitIndex: toast.portraitIndex,
      quote: toast.quote,
      createdAtMs: this.state.raceTimeMs,
      durationMs: toast.durationMs,
    });
    if (this.state.toasts.length > 2) {
      this.state.toasts.shift();
    }
  }

  private emitCombatEvent(event: Omit<CombatEvent, 'id' | 'timeMs'>): void {
    if (!this.state) return;
    this.eventCounter += 1;
    this.state.recentEvents.push({
      ...event,
      id: `ev-${this.eventCounter}`,
      timeMs: Math.round(this.state.raceTimeMs),
    });
    if (this.state.recentEvents.length > MAX_RECENT_EVENTS) {
      this.state.recentEvents.shift();
    }
  }

  private addShake(amount: number): void {
    if (!this.state) return;
    this.state.shakeIntensity = clamp(
      Math.max(this.state.shakeIntensity, amount),
      0,
      1,
    );
  }

  private triggerSlowMo(scale: number, durationMs: number): void {
    this.targetTimeScale = clamp(scale, 0.3, 1.0);
    this.slowMoRemainingMs = Math.max(this.slowMoRemainingMs, durationMs);
  }
}
