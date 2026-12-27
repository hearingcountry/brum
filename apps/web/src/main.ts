import './styles/brum.css';
import { resolvePedals } from './engine/Pedals';
import { getCircuit, vehicleForMode, type CircuitId, type RaceMode, type VehicleId, type VehicleInput, type WeatherId } from '@brum/shared';
import type { RaceRuntimeState } from './contracts';
import { AudioEngine } from './audio/AudioEngine';
import { RaceEngine } from './engine/RaceEngine';
import { SceneRenderer } from './render/SceneRenderer';
import { ProgressionStore, type UserSettings } from './storage/ProgressionStore';
import { HudCanvas } from './ui/HudCanvas';
import { MenuUI, type TouchInputState } from './ui/MenuUI';

type AppMode = 'loading' | 'menu' | 'racing' | 'paused' | 'finishing' | 'results';

class BrumApp {
  private readonly viewportCanvas: HTMLCanvasElement;
  private readonly hudCanvasEl: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;

  private readonly store: ProgressionStore;
  private readonly audio: AudioEngine;
  private readonly engine: RaceEngine;
  private readonly renderer: SceneRenderer;
  private readonly hud: HudCanvas;
  private readonly menu: MenuUI;

  private mode: AppMode = 'loading';
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private inputSeq = 0;
  private previewReqSeq = 0;
  private startingRace = false;

  // Current active launch parameters for instant Restart & Preview sync
  private activeCircuitId: CircuitId;
  private activeVehicleId: VehicleId;
  private activeWeatherId: WeatherId;
  private activeMode: RaceMode = 'arcade';
  // Mode the renderer's circuit was built for: Formula hides ramps, boost pads and item boxes.
  private renderedMode: RaceMode | null = null;

  // Per-race telemetry supplement for mission evaluation
  private raceMaxStuntCombo = 0;
  private raceItemHits = 0;
  private raceSpin360Takedowns = 0;
  private seenCombatEventIds = new Set<string>();
  private finishDelaySec = 0;
  private resultsRecorded = false;

  // Input state
  private keys = new Set<string>();
  private touch: TouchInputState = {
    steerLeft: false,
    steerRight: false,
    hopHeld: false,
    gas: false, brake: false,
    nitroHeld: false,
    steerAnalog: 0,
  };
  private pendingHop = false;
  private pendingDriftBoost = false;
  private pendingNitro = false;
  private pendingSpin360 = false;
  private pendingItem = false;
  private pendingReset = false;

  private lastSpaceTapMs = -10_000;
  private prevGamepadButtons: boolean[] = [];

  constructor() {
    const viewport = document.getElementById('viewport') as HTMLCanvasElement | null;
    const hudEl = document.getElementById('hud') as HTMLCanvasElement | null;
    const uiRoot = document.getElementById('ui-root');
    if (!viewport || !hudEl || !uiRoot) {
      throw new Error('BrumApp: required DOM elements (#viewport, #hud, #ui-root) missing.');
    }

    this.viewportCanvas = viewport;
    this.hudCanvasEl = hudEl;
    this.uiRoot = uiRoot;

    this.store = new ProgressionStore();
    const profile = this.store.getProfile();
    this.activeCircuitId = profile.selectedCircuit;
    this.activeVehicleId = profile.selectedVehicle;
    this.activeWeatherId = profile.selectedWeather;

    this.audio = new AudioEngine();
    this.audio.setSettings(profile.settings.sfxOn, profile.settings.musicOn);

    this.engine = new RaceEngine();
    this.renderer = new SceneRenderer(this.viewportCanvas);
    this.renderer.setQuality(profile.settings.quality);

    this.hud = new HudCanvas(this.hudCanvasEl);
    this.menu = new MenuUI(this.uiRoot, this.store, {
      onStartRace: (circuitId, vehicleId, weatherId, mode) => {
        void this.startRace(circuitId, vehicleId, weatherId, mode, false);
      },
      onPreviewChanged: (circuitId, vehicleId, weatherId, mode) => {
        void this.syncPreview(circuitId, vehicleId, weatherId, mode);
      },
      onResumeRace: () => this.resumeRace(),
      onRestartRace: () => {
        void this.startRace(this.activeCircuitId, this.activeVehicleId, this.activeWeatherId, this.activeMode, true);
      },
      onReturnToTitle: () => this.returnToTitle(),
      onSettingsChanged: (settings) => this.applySettings(settings),
      onPlayUiSfx: (kind) => {
        this.audio.unlock();
        this.audio.playCue({ kind, intensity: 0.9 });
      },
      onTouchStateChange: (touchState) => {
        this.touch = touchState;
      },
      onTouchAction: (action) => this.handleTouchAction(action),
    });

    this.handleResize();
    this.bindEvents();
  }

  public async boot(): Promise<void> {
    const profile = this.store.getProfile();
    this.menu.showLoading(25, 'Menyiapkan lintasan & mesin fisika...');
    try {
      const ghostFrames = profile.settings.ghostOn
        ? this.store.loadGhost(profile.selectedCircuit, undefined, undefined, { mode: this.activeMode })
        : null;

      const state = await this.engine.setupPreview({
        circuitId: profile.selectedCircuit,
        vehicleId: profile.selectedVehicle,
        weatherId: profile.selectedWeather,
        mode: this.activeMode,
        ghostFrames,
      });

      this.menu.showLoading(75, 'Memuat kota 3D & pencahayaan...');
      this.renderer.loadCircuit(state.circuit, state.spline, profile.selectedWeather, state.mode);
      this.renderedMode = state.mode;
      this.renderer.setQuality(profile.settings.quality);
      this.handleResize();

      // Paint the live 3D showroom frame immediately before revealing the transparent menu
      this.renderer.render(state, 1 / 60);
    } catch (err) {
      console.error('Brum init warning:', err);
    }

    this.hud.clear();
    this.menu.hideLoading();
    this.mode = 'menu';
    this.engine.setPaused(false);
    this.menu.showTitle();
    this.startLoop();
  }

  private async syncPreview(
    circuitId: CircuitId,
    vehicleId: VehicleId,
    weatherId: WeatherId,
    mode: RaceMode,
  ): Promise<void> {
    const reqId = ++this.previewReqSeq;
    vehicleId = vehicleForMode(mode, vehicleId); // ghost, audio and records read the car the race runs
    if (mode !== this.activeMode) this.clearInputState();
    this.activeCircuitId = circuitId;
    this.activeVehicleId = vehicleId;
    this.activeWeatherId = weatherId;
    this.activeMode = mode;

    const profile = this.store.getProfile();
    const ghostFrames = profile.settings.ghostOn ? this.store.loadGhost(circuitId, vehicleId, weatherId, { mode }) : null;

    try {
      const state = await this.engine.setupPreview({
        circuitId,
        vehicleId,
        weatherId,
        mode,
        ghostFrames,
      });

      if (reqId !== this.previewReqSeq || this.mode !== 'menu') return;

      if (this.renderer.getLoadedCircuitId() !== circuitId || this.renderedMode !== mode) {
        this.renderer.loadCircuit(state.circuit, state.spline, weatherId, state.mode);
        this.renderedMode = state.mode;
        this.renderer.setQuality(profile.settings.quality);
        this.handleResize();
      } else {
        this.renderer.setWeather(weatherId);
      }

      this.engine.setPaused(false);
      this.startLoop();
    } catch (err) {
      console.error('Brum preview sync error:', err);
    }
  }

  private async startRace(
    circuitId: CircuitId,
    vehicleId: VehicleId,
    weatherId: WeatherId,
    mode: RaceMode,
    forceFullRestart = false,
  ): Promise<void> {
    if (this.startingRace) return;
    this.startingRace = true;

    try {
      vehicleId = vehicleForMode(mode, vehicleId); // ghost, audio and records read the car the race runs
      this.audio.unlock();
      this.audio.stopMusic();
      this.audio.setPaused(false);

      this.activeCircuitId = circuitId;
      this.activeVehicleId = vehicleId;
      this.activeWeatherId = weatherId;
      this.activeMode = mode;

      // Reset race telemetry trackers
      this.raceMaxStuntCombo = 0;
      this.raceItemHits = 0;
      this.raceSpin360Takedowns = 0;
      this.seenCombatEventIds.clear();
      this.finishDelaySec = 0;
      this.resultsRecorded = false;
      this.clearInputState();
      this.menu.applyRaceControls(mode);

      const profile = this.store.getProfile();
      const ghostFrames = profile.settings.ghostOn ? this.store.loadGhost(circuitId, vehicleId, weatherId, { mode }) : null;

      const curState = this.engine.getState();
      const curPlayer = curState ? curState.racers[curState.playerIndex] : null;
      const canSeamlessStart =
        !forceFullRestart &&
        this.mode === 'menu' &&
        this.renderer.getLoadedCircuitId() === circuitId &&
        this.renderedMode === mode &&
        curState?.phase === 'preview' &&
        curState.circuit.id === circuitId &&
        curState.mode === mode &&
        curPlayer?.vehicleId === vehicleId;

      if (canSeamlessStart) {
        // 0ms instant transition straight from the live 3D street showroom into 3-2-1-GO!
        curState.weatherId = weatherId;
        this.menu.hideAllMenus(true);
        this.hud.clear();
        this.engine.beginCountdownFromPreview(ghostFrames);
        this.renderer.setWeather(weatherId);
        this.audio.startEngine(vehicleId);
        this.mode = 'racing';
        this.menu.setRacingTouchActive(true);
        this.engine.setPaused(false);
        this.lastFrameMs = performance.now();
        this.startLoop();
        return;
      }

      // Full race setup (Restart or circuit switched right before launch)
      const needsCircuitLoad = this.renderer.getLoadedCircuitId() !== circuitId;
      this.mode = 'loading';
      this.menu.hideAllMenus(false);
      this.menu.setRacingTouchActive(false);
      this.hud.clear();

      if (needsCircuitLoad) {
        this.menu.showLoading(35, `Menuju ${getCircuit(circuitId).name}...`);
      }

      await this.engine.startRace({
        circuitId,
        vehicleId,
        weatherId,
        mode,
        ghostFrames,
      });

      const state = this.engine.getState();
      if (state) {
        if (this.renderer.getLoadedCircuitId() !== circuitId || this.renderedMode !== mode) {
          this.renderer.loadCircuit(state.circuit, state.spline, weatherId, state.mode);
          this.renderedMode = state.mode;
          this.renderer.setQuality(profile.settings.quality);
          this.handleResize();
        } else {
          this.renderer.setWeather(weatherId);
        }
      }

      this.audio.startEngine(vehicleId);
      this.menu.hideLoading();
      this.mode = 'racing';
      this.menu.setRacingTouchActive(true);
      this.engine.setPaused(false);
      this.lastFrameMs = performance.now();
      this.startLoop();
    } finally {
      this.startingRace = false;
    }
  }

  private pauseRace(): void {
    if (this.mode !== 'racing') return;
    this.mode = 'paused';
    this.engine.setPaused(true);
    this.audio.setPaused(true);
    this.menu.setRacingTouchActive(false);
    this.clearPendingEdges();
    this.menu.showPause();
  }

  private resumeRace(): void {
    if (this.mode !== 'paused') return;
    this.mode = 'racing';
    this.menu.hideAllMenus(false);
    this.menu.setRacingTouchActive(true);
    this.engine.setPaused(false);
    this.audio.setPaused(false);
    this.lastFrameMs = performance.now();
  }

  private returnToTitle(): void {
    this.audio.stopMusic();
    this.audio.stopEngine();
    this.audio.setPaused(false);
    this.menu.setRacingTouchActive(false);
    this.hud.clear();
    this.mode = 'menu';
    this.menu.showTitle();

    const p = this.store.getProfile();
    void this.syncPreview(p.selectedCircuit, p.selectedVehicle, p.selectedWeather, this.menu.getRaceMode());
  }

  private applySettings(settings: UserSettings): void {
    this.audio.setSettings(settings.sfxOn, settings.musicOn);
    this.renderer.setQuality(settings.quality);
    const state = this.engine.getState();
    if (state) {
      state.ghostEnabled = settings.ghostOn && state.ghostFrame !== null;
    }
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      if (this.mode === 'menu' && nowMs - this.lastFrameMs < 32) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.onFrame(dt);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private onFrame(dt: number): void {
    if (this.mode === 'loading') return;

    this.pollGamepad();

    // Live 3D showroom preview loop while on Title / Garage / Leaderboard menus
    if (this.mode === 'menu') {
      const prevState = this.engine.getState();
      if (prevState) {
        const state = this.engine.step(dt);
        // Keep preview completely silent until player clicks Start or Basuri
        state.audioCues.length = 0;
        this.renderer.render(state, dt);
      }
      return;
    }

    let state: RaceRuntimeState | null = this.engine.getState();

    if (this.mode === 'racing' || this.mode === 'finishing') {
      // Drain out-of-band cues (e.g. H Basuri horn pressed between frames) before step() clears audioCues
      this.drainAudioCues(state);

      const input = this.buildVehicleInput();
      this.engine.setInput(input);
      state = this.engine.step(dt);

      // Consume cues emitted during this simulation step
      this.drainAudioCues(state);

      const player = state.racers[state.playerIndex] ?? state.racers[0] ?? null;

      // Track extra mission metrics (maxStuntCombo, itemHits, spin360Takedowns)
      if (player) {
        if (player.stuntCombo > this.raceMaxStuntCombo) {
          this.raceMaxStuntCombo = player.stuntCombo;
        }
        for (const ev of state.recentEvents) {
          if (this.seenCombatEventIds.has(ev.id)) continue;
          this.seenCombatEventIds.add(ev.id);
          if (ev.actorId === player.id) {
            if (ev.kind === 'item-hit') {
              this.raceItemHits += 1;
            } else if (ev.kind === 'takedown' && player.spin360TimerMs > 0) {
              this.raceSpin360Takedowns += 1;
            }
          }
        }
      }

      // Update continuous engine + weather ambience (soft idle during countdown, full audio when racing)
      this.audio.updateEngine(player, dt, state.phase === 'racing', state.weatherId);

      // Detect finish transition -> 1.45s celebratory podium flyover -> Results screen
      if (state.phase === 'finished' && this.mode === 'racing') {
        this.mode = 'finishing';
        this.finishDelaySec = 1.45;
        this.menu.setRacingTouchActive(false);
      }

      if (this.mode === 'finishing') {
        this.finishDelaySec -= dt;
        if (this.finishDelaySec <= 0 && !this.resultsRecorded && player) {
          this.resultsRecorded = true;
          this.mode = 'results';
          this.audio.silenceContinuousEngine();
          const recordedGhost = this.engine.getRecordedGhost();
          const outcome = this.store.recordRaceResult({
            circuitId: state.circuit.id,
            player,
            totalRacers: state.racers.length,
            finishTimeMs: player.finishTimeMs > 0 ? player.finishTimeMs : state.raceTimeMs,
            maxStuntCombo: this.raceMaxStuntCombo,
            itemHits: this.raceItemHits,
            spin360Takedowns: this.raceSpin360Takedowns,
            weatherId: state.weatherId,
            ghostFrames: recordedGhost,
            mode: state.mode,
            laps: state.totalLaps,
          });
          this.menu.showResults(state, outcome);
        }
      }
    }

    if (!state) return;

    // Render 3D scene (keep smooth orbit running in finishing/results; crisp frame in pause)
    this.renderer.render(state, this.mode === 'paused' ? 0 : dt);

    // Render 60 FPS 2D Canvas HUD when actively racing or in finish celebration
    if (this.mode === 'racing' || this.mode === 'finishing') {
      this.hud.render(state, dt, {
        touch: this.menu.touchEnabled,
        compactTouch: this.menu.compactDriving,
        fps: this.renderer.getEffectiveFps(),
        quality: this.renderer.getQuality(),
        cameraMode: this.renderer.getCameraMode(),
        projectToScreen: (pos, w, h) => this.renderer.projectToScreen(pos, w, h),
      });
    } else if (this.mode === 'results') {
      this.hud.clear();
    }
  }

  private drainAudioCues(state: RaceRuntimeState | null): void {
    if (!state || state.audioCues.length === 0) return;
    for (const cue of state.audioCues) {
      this.audio.playCue(cue);
      if (cue.kind === 'countdown-go') {
        this.audio.startMusic(state.circuit.id);
      }
    }
    state.audioCues.length = 0;
  }

  private buildVehicleInput(): VehicleInput {
    const state = this.engine.getState();
    const player = state?.racers[state.playerIndex];
    this.menu.setItemAvailable(!!player?.heldItem);
    const autoAccel = this.store.getProfile().settings.autoAccel || this.menu.compactDriving;

    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touch.steerLeft;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touch.steerRight;

    const gp = this.readGamepadAxes();

    const { throttle, brake } = resolvePedals(autoAccel, up || this.touch.gas,
      down || this.touch.brake, gp.throttle, gp.brake);

    let steer = 0;
    if (left) steer -= 1;
    if (right) steer += 1;
    if (Math.abs(this.touch.steerAnalog) > Math.abs(steer)) steer = this.touch.steerAnalog;
    if (Math.abs(gp.steer) > Math.abs(steer)) steer = gp.steer;

    const hopHeld = this.keys.has('Space') || this.touch.hopHeld || gp.hopHeld;
    const nitroHeld =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touch.nitroHeld ||
      gp.nitroHeld;

    const input: VehicleInput = {
      throttle,
      brake,
      steer,
      hopHeld,
      hopJustPressed: this.pendingHop,
      driftBoostJustPressed: this.pendingDriftBoost,
      nitroHeld,
      nitroJustPressed: this.pendingNitro,
      spin360JustPressed: this.pendingSpin360,
      itemJustPressed: this.pendingItem,
      itemBackward: brake > 0.5,
      airPitch: (up || this.touch.gas ? 1 : 0) - (down || this.touch.brake ? 1 : 0) || gp.airPitch,
      airRoll: steer,
      resetJustPressed: this.pendingReset,
      seq: ++this.inputSeq,
    };

    this.clearPendingEdges();
    return input;
  }

  /** Held keys, touch holds and queued presses from before a mode change or start must not reach the next race. */
  private clearInputState(): void {
    this.keys.clear();
    this.touch = { steerLeft: false, steerRight: false, hopHeld: false, gas: false, brake: false, nitroHeld: false, steerAnalog: 0 };
    this.clearPendingEdges();
    this.engine.clearPlayerInput();
  }

  private clearPendingEdges(): void {
    this.pendingHop = false;
    this.pendingDriftBoost = false;
    this.pendingNitro = false;
    this.pendingSpin360 = false;
    this.pendingItem = false;
    this.pendingReset = false;
  }

  private handleTouchAction(action: 'hop' | 'nitro' | 'item' | 'horn' | 'reset' | 'pause'): void {
    this.audio.unlock();
    if (action === 'pause') {
      this.pauseRace();
      return;
    }
    if (this.mode !== 'racing') return;

    const now = performance.now();
    switch (action) {
      case 'reset':
        this.pendingReset = true;
        break;
      case 'hop':
        this.pendingHop = true;
        if (now - this.lastSpaceTapMs <= 300) {
          this.pendingSpin360 = true;
          this.lastSpaceTapMs = -10_000;
        } else {
          this.lastSpaceTapMs = now;
        }
        break;
      case 'nitro':
        this.pendingDriftBoost = true;
        this.pendingNitro = true;
        break;
      case 'item':
        this.pendingItem = true;
        break;
      case 'horn':
        this.engine.triggerPlayerHorn();
        break;
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.handleResize());

    window.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.mode === 'racing' && this.hud.hitTestPause(e.clientX, e.clientY)) {
        this.pauseRace();
      }
    });

    window.addEventListener('keydown', (e) => {
      // Ignore keyboard shortcuts while typing inside the Driver Handle input
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      this.audio.unlock();

      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      // Instant 1-keypress race start from the live Title overlay (Enter or Space)
      if (
        this.mode === 'menu' &&
        this.menu.getActiveModal() === 'title' &&
        (e.code === 'Enter' || e.code === 'Space') &&
        !e.repeat
      ) {
        e.preventDefault();
        const p = this.store.getProfile();
        this.audio.playCue({ kind: 'drift-stage-3', intensity: 0.9 });
        void this.startRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather, this.menu.getRaceMode(), false);
        return;
      }

      // Pause / Escape handling
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        if (this.mode === 'racing') {
          this.pauseRace();
          return;
        }
        if (this.mode === 'paused') {
          this.resumeRace();
          return;
        }
        if (this.mode === 'menu' && this.menu.getActiveModal() !== 'title') {
          this.audio.playCue({ kind: 'paper-popup', intensity: 0.85 });
          this.menu.showTitle();
          return;
        }
      }

      // Quick Audio Mute toggle (M)
      if (e.code === 'KeyM' && !e.repeat) {
        const cur = this.store.getProfile().settings;
        const next = !(cur.sfxOn || cur.musicOn);
        const updated = this.store.updateSettings({ sfxOn: next, musicOn: next });
        this.applySettings(updated);
        this.menu.refreshTitleIfActive();
        this.menu.showToast(next ? '🔊 Audio AKTIF' : '🔇 Audio BISU');
        return;
      }

      this.keys.add(e.code);
      if (e.repeat || this.mode !== 'racing') return;

      const now = performance.now();

      if (e.code === 'Space') {
        this.pendingHop = true;
        if (now - this.lastSpaceTapMs <= 300) {
          this.pendingSpin360 = true;
          this.lastSpaceTapMs = -10_000;
        } else {
          this.lastSpaceTapMs = now;
        }
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.pendingDriftBoost = true;
        this.pendingNitro = true;
      } else if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Enter') {
        this.pendingItem = true;
      } else if (e.code === 'KeyH') {
        this.engine.triggerPlayerHorn();
      } else if (e.code === 'KeyR') {
        this.pendingReset = true;
      } else if (e.code === 'KeyC') {
        const nextCam = this.renderer.cycleCameraMode();
        this.menu.showToast(`Kamera: ${nextCam.toUpperCase()}`);
      } else if (e.code === 'KeyV') {
        const nextCam = this.renderer.toggleCinematicCamera();
        this.menu.showToast(`Kamera: ${nextCam.toUpperCase()}`);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'racing') {
        this.pauseRace();
      }
    });
  }

  private pollGamepad(): void {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads?.[0];
    if (!gp) return;

    const pressed = (idx: number): boolean => Boolean(gp.buttons[idx]?.pressed);
    const justPressed = (idx: number): boolean =>
      pressed(idx) && !this.prevGamepadButtons[idx];

    if (this.mode === 'menu' && this.menu.getActiveModal() === 'title') {
      if (justPressed(0) || justPressed(9)) {
        const p = this.store.getProfile();
        this.audio.unlock();
        this.audio.playCue({ kind: 'drift-stage-3', intensity: 0.9 });
        void this.startRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather, this.menu.getRaceMode(), false);
      }
    }

    if (justPressed(9)) {
      if (this.mode === 'racing') this.pauseRace();
      else if (this.mode === 'paused') this.resumeRace();
    }

    if (this.mode === 'racing') {
      const now = performance.now();
      if (justPressed(5) || justPressed(2)) {
        this.pendingHop = true;
        if (now - this.lastSpaceTapMs <= 300) {
          this.pendingSpin360 = true;
          this.lastSpaceTapMs = -10_000;
        } else {
          this.lastSpaceTapMs = now;
        }
      }
      if (justPressed(4) || justPressed(3)) {
        this.pendingDriftBoost = true;
        this.pendingNitro = true;
      }
      if (justPressed(0)) {
        this.pendingItem = true;
      }
      if (justPressed(1)) {
        this.engine.triggerPlayerHorn();
      }
      if (justPressed(8)) {
        this.pendingReset = true;
      }
    }

    this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
  }

  private readGamepadAxes(): {
    throttle: number;
    brake: number;
    steer: number;
    airPitch: number;
    hopHeld: boolean;
    nitroHeld: boolean;
  } {
    if (!navigator.getGamepads) {
      return { throttle: 0, brake: 0, steer: 0, airPitch: 0, hopHeld: false, nitroHeld: false };
    }
    const gp = navigator.getGamepads()?.[0];
    if (!gp) {
      return { throttle: 0, brake: 0, steer: 0, airPitch: 0, hopHeld: false, nitroHeld: false };
    }
    const rawSteer = gp.axes[0] ?? 0;
    const rawPitch = -(gp.axes[1] ?? 0);
    const steer = Math.abs(rawSteer) > 0.14 ? rawSteer : 0;
    const airPitch = Math.abs(rawPitch) > 0.2 ? rawPitch : 0;
    const rt = gp.buttons[7]?.value ?? 0;
    const lt = gp.buttons[6]?.value ?? 0;
    const hopHeld = Boolean(gp.buttons[5]?.pressed || gp.buttons[2]?.pressed);
    const nitroHeld = Boolean(gp.buttons[4]?.pressed || gp.buttons[3]?.pressed);

    return {
      throttle: rt > 0.08 ? rt : 0,
      brake: lt > 0.08 ? lt : 0,
      steer,
      airPitch,
      hopHeld,
      nitroHeld,
    };
  }

  private handleResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.resize(w, h);
    this.hud.resize(w, h);
  }
}

async function bootstrap(): Promise<void> {
  try {
    const app = new BrumApp();
    await app.boot();
  } catch (err) {
    console.error('Failed to launch Brum:', err);
    const uiRoot = document.getElementById('ui-root');
    if (uiRoot) {
      uiRoot.innerHTML = `
        <div class="loading-overlay">
          <div class="glass-panel loading-card">
            <h1 class="loading-logo">BRUM</h1>
            <p class="loading-tip">Maaf, browser belum mengaktifkan WebGL2 atau terjadi galat inisialisasi.</p>
            <code style="font-size:0.74rem;display:block;word-break:break-word;color:#94a3b8;">${String(err)}</code>
          </div>
        </div>
      `;
    }
  }
}

void bootstrap();
