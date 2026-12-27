import {
  VEHICLES,
  circuitForMode,
  filterInputForMode,
  getCircuit,
  isActionAllowed,
  getTrackSpline,
  getVehicle,
  resolveRaceMode,
  vehicleForMode,
  type CircuitDef,
  type CombatEvent,
  type GhostFrame,
  type RaceMode,
  type TrackSpline,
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

const COUNTDOWN_DURATION_MS = 2700;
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
  private countdownRevMs = 0;
  private ambientElapsedMs = 0;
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
   * Build (or fast-swap) a Live 3D Preview scene on the starting grid with ambient cruising traffic
   * and idle engine revving, ready to transition straight into countdown via `beginCountdownFromPreview()`.
   */
  public async setupPreview(options: RaceStartOptions): Promise<RaceRuntimeState> {
    if (!this.initialized) {
      await this.init();
    }

    const mode = resolveRaceMode(options.mode, options.circuitId);
    options = { ...options, vehicleId: vehicleForMode(mode, options.vehicleId) };
    const circuit = circuitForMode(getCircuit(options.circuitId), mode);
    const spline = getTrackSpline(options.circuitId);
    const totalLaps = Math.max(1, Math.min(5, options.laps ?? circuit.laps));
    const aiCount = Math.max(0, Math.min(7, options.aiCount ?? 7));

    // Fast-swap vehicle and/or weather on the SAME circuit and mode without rebuilding Rapier track colliders!
    if (this.state && this.state.phase === 'preview' && this.state.circuit.id === options.circuitId && this.state.mode === mode) {
      const st = this.state;
      st.weatherId = options.weatherId;
      st.totalLaps = totalLaps;
      st.paused = false;

      if (options.ghostFrames !== undefined) {
        this.ghostSystem.reset(options.ghostFrames ?? null);
        st.ghostFrame = this.ghostSystem.samplePlayback(0);
        st.ghostEnabled = this.ghostSystem.isPlaybackEnabled();
      }

      const currPlayer = st.racers[st.playerIndex];
      const desiredTotalRacers = mode === 'formula' ? aiCount + 1 : Math.min(VEHICLES.length, aiCount + 1);
      if (!currPlayer || currPlayer.vehicleId !== options.vehicleId || st.racers.length !== desiredTotalRacers) {
        this.rapierWorld.clearChassisBodies();
        const { racers, playerSlot } = this.spawnGridRacers(options, circuit, spline, aiCount, mode);
        st.racers = racers;
        st.playerIndex = playerSlot;
      }

      return st;
    }

    // Full build for a fresh preview or switched circuit
    this.buildSessionState(options, circuit, spline, totalLaps, aiCount, 'preview', mode);
    return this.state!;
  }

  /**
   * Transition seamlessly from Live 3D Preview (`phase === 'preview'`) directly into
   * the 2.7s race countdown without rebuilding track colliders or teleporting ambient traffic.
   */
  public beginCountdownFromPreview(ghostFrames?: GhostFrame[] | null): void {
    const st = this.state;
    if (!st) return;

    st.phase = 'countdown';
    st.raceTimeMs = 0;
    st.countdownMs = COUNTDOWN_DURATION_MS;
    st.introProgress01 = 0;
    st.paused = false;
    st.callouts.length = 0;
    st.toasts.length = 0;
    st.recentEvents.length = 0;
    st.audioCues.length = 0;
    st.homingTargetId = null;
    st.timeScale = 1.0;
    st.shakeIntensity = 0;

    this.accumulator = 0;
    this.slowMoRemainingMs = 0;
    this.targetTimeScale = 1.0;
    this.countdownBeepStage = 4;
    this.countdownRevMs = 0;
    this.clearPlayerInput();
    this.consumeEdgeTriggers();

    if (ghostFrames !== undefined) {
      this.ghostSystem.reset(ghostFrames ?? null);
      st.ghostFrame = this.ghostSystem.samplePlayback(0);
      st.ghostEnabled = this.ghostSystem.isPlaybackEnabled();
    }
  }

  /**
   * Build the track, spawn player + 7 Indonesian rivals, reset pickups/traffic/ghost,
   * and start the crisp 2.7s street-race countdown.
   */
  public async startRace(options: RaceStartOptions): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }

    const mode = resolveRaceMode(options.mode, options.circuitId);
    options = { ...options, vehicleId: vehicleForMode(mode, options.vehicleId) };
    const circuit = circuitForMode(getCircuit(options.circuitId), mode);
    const spline = getTrackSpline(options.circuitId);
    const totalLaps = Math.max(1, Math.min(5, options.laps ?? circuit.laps));
    const aiCount = Math.max(0, Math.min(7, options.aiCount ?? 7));

    this.buildSessionState(options, circuit, spline, totalLaps, aiCount, 'countdown', mode);
  }

  /** `circuit` is already the mode's view (see `circuitForMode`). */
  private buildSessionState(
    options: RaceStartOptions,
    circuit: CircuitDef,
    spline: TrackSpline,
    totalLaps: number,
    aiCount: number,
    initialPhase: 'preview' | 'countdown',
    mode: RaceMode,
  ): void {
    // Build fresh Rapier world & static track/guardrail colliders
    this.rapierWorld.buildTrack(circuit, spline);

    const { racers, playerSlot } = this.spawnGridRacers(options, circuit, spline, aiCount, mode);

    // Reset subsystems
    this.combatSystem.reset(circuit, spline);
    this.trafficAndProps.reset(circuit, spline, mode);
    this.ghostSystem.reset(options.ghostFrames ?? null);

    this.playerInput = createEmptyInput();
    this.accumulator = 0;
    this.slowMoRemainingMs = 0;
    this.targetTimeScale = 1.0;
    this.countdownBeepStage = 4;
    this.countdownRevMs = 0;
    this.ambientElapsedMs = 0;
    this.hornCooldownMs = 0;
    this.eventCounter = 0;
    this.calloutCounter = 0;
    this.toastCounter = 0;

    this.state = {
      circuit,
      spline,
      weatherId: options.weatherId,
      mode,
      phase: initialPhase,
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

  private spawnGridRacers(
    options: RaceStartOptions,
    circuit: CircuitDef,
    spline: TrackSpline,
    aiCount: number,
    mode: RaceMode,
  ): { racers: VehicleSimState[]; playerSlot: number } {
    // Formula: every rival is the same open-wheel car, so ids are numbered and names come from the Arcade roster.
    const formula = mode === 'formula';
    const rivalDefs = formula
      ? Array.from({ length: aiCount }, () => getVehicle(options.vehicleId))
      : VEHICLES.filter((v) => v.id !== options.vehicleId).slice(0, aiCount);
    const totalRacers = rivalDefs.length + 1;
    // Place player at staggered slot 2: rivals visible ahead & beside with a clear showroom street view!
    const playerSlot = Math.min(2, totalRacers - 1);

    const racers: VehicleSimState[] = [];
    this.auxMap.clear();

    let rivalCursor = 0;
    for (let slot = 0; slot < totalRacers; slot++) {
      const isPlayer = slot === playerSlot;
      const vDef = isPlayer ? getVehicle(options.vehicleId) : rivalDefs[rivalCursor]!;
      const rivalName = formula ? VEHICLES[rivalCursor % VEHICLES.length]!.driverName : vDef.driverName;
      if (!isPlayer) rivalCursor++;
      const id = isPlayer ? 'player' : formula ? `ai-${vDef.id}-${slot}` : `ai-${vDef.id}`;
      const displayName = isPlayer ? vDef.shortName : rivalName;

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
        vDef.physicsTuning.colliderHalf,
      );
    }

    const player = racers[playerSlot]!;
    this.aiManager.reset(racers, player);
    return { racers, playerSlot };
  }

  /**
   * Update latest player control input, latching edge-triggered button presses cleanly
   * so they are never dropped between 60 Hz fixed ticks.
   */
  /** Drops held and queued presses from the previous race, so a new start begins with no input. */
  public clearPlayerInput(): void {
    this.playerInput = createEmptyInput();
  }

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

    // Handle crisp 2.7s race start countdown (0.9s per beat: 3, 2, 1, GO!)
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

    // Smooth camera/grid intro progress (0 -> 1 over 2.7s countdown; no paper-popup cues!)
    st.introProgress01 = clamp(1 - st.countdownMs / COUNTDOWN_DURATION_MS, 0, 1);

    // Track launch rev window during final beat for CTR Start Boost!
    if (st.countdownMs <= 900 && this.playerInput.throttle > 0.35) {
      this.countdownRevMs += dtMs;
    }

    // Crisp 0.9s per beat: 3 (2700ms) -> 2 (1800ms) -> 1 (900ms) -> GASPOL!! (0ms)
    if (this.countdownBeepStage === 4 && st.countdownMs <= 2680) {
      this.countdownBeepStage = 3;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.85, pitch: 0.9 });
    } else if (this.countdownBeepStage === 3 && st.countdownMs <= 1800) {
      this.countdownBeepStage = 2;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.9, pitch: 1.02 });
    } else if (this.countdownBeepStage === 2 && st.countdownMs <= 900) {
      this.countdownBeepStage = 1;
      this.emitAudio({ kind: 'countdown-beep', intensity: 0.95, pitch: 1.15 });
    } else if (this.countdownBeepStage >= 1 && st.countdownMs <= 0) {
      this.countdownBeepStage = 0;
      st.phase = 'racing';
      st.introProgress01 = 1;
      this.emitAudio({ kind: 'countdown-go', intensity: 1.0 });

      const goText = { surabaya: 'GASPOL REK!!', malang: 'GASPOL KER!!', jogja: 'GASPOL LUR!!', jakarta: 'GASPOL!!', fiktif: 'GASPOL!!' }[st.circuit.cityId];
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
    } else {
      // Live 3D Preview & Countdown: advance ambient street clock so traffic & idle hum feel alive!
      this.ambientElapsedMs += dtMs;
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
            mode: st.mode,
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
                mode: st.mode,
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

      // Race mode rules: refused presses are cleared for player and AI alike, before anything reads them
      input = filterInputForMode(st.mode, input, racer.grounded);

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

      // Blend horizontal Rapier collision impulse deltas ONLY when another racer is actually nearby
      // (preserves real CCD vehicle-to-vehicle bump physics with ZERO phantom road-trimesh braking!)
      const nearbyRacerSq = 4.5 * 4.5;
      for (let i = 0; i < st.racers.length; i++) {
        const r = st.racers[i]!;
        let hasNearbyRacer = false;
        for (let j = 0; j < st.racers.length; j++) {
          if (i === j) continue;
          const other = st.racers[j]!;
          const dx = other.pos.x - r.pos.x;
          const dz = other.pos.z - r.pos.z;
          if (Math.abs(other.pos.y - r.pos.y) <= 2.4 && dx * dx + dz * dz < nearbyRacerSq) {
            hasNearbyRacer = true;
            break;
          }
        }
        if (!hasNearbyRacer) continue;

        const post = this.rapierWorld.readChassisFromRapier(r.id);
        const pre = preVelMap.get(r.id);
        if (post && pre) {
          const dvx = post.vel.x - pre.x;
          const dvz = post.vel.z - pre.z;
          const deltaMag = Math.hypot(dvx, dvz);
          if (deltaMag > 1.2 && deltaMag < 24) {
            const blend = st.raceTimeMs < 5000 ? 0.12 : 0.25;
            r.vel.x += dvx * blend;
            r.vel.z += dvz * blend;
          }
        }
      }
    }

    // 3. Step CombatSystem & TrafficAndProps (or ambient cruising traffic during Preview/Countdown!)
    if (racingActive) {
      this.combatSystem.step(dt, st.racers, this.auxMap, combatCtx);

      // 4. Step TrafficAndProps (destructibles, debris, hazards, moving NPC traffic + SELIP MAUT!)
      this.trafficAndProps.step(dt, st.racers, this.auxMap, trafficCtx);
    } else {
      this.trafficAndProps.stepAmbientTraffic(dt, st.circuit, st.spline, this.ambientElapsedMs);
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
      mode: st.mode,
      driftBoostAllowed: isActionAllowed(st.mode, 'driftBoost'),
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
