import type { CircuitId, VehicleId, VehicleSimState } from '@brum/shared';
import type { AudioCueEvent, AudioCueKind } from '../contracts';

interface VehicleAudioProfile {
  mainWave: OscillatorType;
  subWave: OscillatorType;
  baseFreq: number;
  maxFreq: number;
  subRatio: number;
  filterBase: number;
  filterMax: number;
  rattleRate: number;
  rattleDepth: number;
  drive: number;
  volume: number;
}

const VEHICLE_AUDIO_PROFILES: Record<VehicleId, VehicleAudioProfile> = {
  'bajaj-turbo': {
    mainWave: 'sawtooth',
    subWave: 'square',
    baseFreq: 54,
    maxFreq: 195,
    subRatio: 0.5,
    filterBase: 480,
    filterMax: 2300,
    rattleRate: 22,
    rattleDepth: 0.36,
    drive: 16,
    volume: 0.24,
  },
  'angkot-lyn': {
    mainWave: 'sawtooth',
    subWave: 'triangle',
    baseFreq: 46,
    maxFreq: 155,
    subRatio: 0.5,
    filterBase: 320,
    filterMax: 1450,
    rattleRate: 11,
    rattleDepth: 0.14,
    drive: 10,
    volume: 0.26,
  },
  'tahu-bulat': {
    mainWave: 'sawtooth',
    subWave: 'square',
    baseFreq: 48,
    maxFreq: 162,
    subRatio: 0.5,
    filterBase: 360,
    filterMax: 1600,
    rattleRate: 15,
    rattleDepth: 0.2,
    drive: 13,
    volume: 0.24,
  },
  'matic-emak': {
    mainWave: 'triangle',
    subWave: 'sawtooth',
    baseFreq: 76,
    maxFreq: 255,
    subRatio: 1.5,
    filterBase: 620,
    filterMax: 2600,
    rattleRate: 18,
    rattleDepth: 0.1,
    drive: 8,
    volume: 0.21,
  },
  'pajeroner-strobo': {
    mainWave: 'sawtooth',
    subWave: 'sawtooth',
    baseFreq: 38,
    maxFreq: 138,
    subRatio: 0.5,
    filterBase: 260,
    filterMax: 1350,
    rattleRate: 9,
    rattleDepth: 0.12,
    drive: 20,
    volume: 0.28,
  },
  'ojol-gacor': {
    mainWave: 'sawtooth',
    subWave: 'triangle',
    baseFreq: 68,
    maxFreq: 242,
    subRatio: 0.5,
    filterBase: 540,
    filterMax: 2550,
    rattleRate: 20,
    rattleDepth: 0.16,
    drive: 12,
    volume: 0.22,
  },
  'lcgc-scbd': {
    mainWave: 'triangle',
    subWave: 'sawtooth',
    baseFreq: 56,
    maxFreq: 198,
    subRatio: 0.5,
    filterBase: 440,
    filterMax: 1950,
    rattleRate: 14,
    rattleDepth: 0.08,
    drive: 7,
    volume: 0.22,
  },
  'sound-horeg': {
    mainWave: 'sawtooth',
    subWave: 'sine',
    baseFreq: 34,
    maxFreq: 124,
    subRatio: 0.5,
    filterBase: 220,
    filterMax: 1200,
    rattleRate: 8,
    rattleDepth: 0.34,
    drive: 24,
    volume: 0.3,
  },
};

function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = Math.max(1, amount);
  const deg = Math.PI / 180;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function createNoiseBuffer(ctx: AudioContext, durationSec = 2.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function createTunnelImpulseBuffer(ctx: AudioContext): AudioBuffer {
  const duration = 1.05;
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Sharp early underpass reflections + warm concrete exponential decay
      const env = Math.pow(1 - t, 2.6);
      const earlyBoost = i < ctx.sampleRate * 0.065 ? 1.45 : 1.0;
      data[i] = (Math.random() * 2 - 1) * env * earlyBoost * 0.55;
    }
  }
  return impulse;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 100% Web Audio API Procedural Indonesian Arcade Synth Engine.
 * Zero external audio files required — includes per-vehicle engines, tunnel echo acoustics,
 * Klakson Telolet Basuri, Strobo siren, Jukir whistle, Gas Melon boom, CTR drift chimes,
 * and an upbeat toggleable procedural arcade synth groove!
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private engineBusGain: GainNode | null = null;

  // Zone acoustics (tunnel echo/reverb)
  private dryBus: GainNode | null = null;
  private tunnelSend: GainNode | null = null;
  private tunnelWetGain: GainNode | null = null;

  // Continuous engine rig
  private engineActive = false;
  private currentVehicleId: VehicleId = 'bajaj-turbo';
  private engineMainOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineTurbineOsc: OscillatorNode | null = null;
  private engineRattleOsc: OscillatorNode | null = null;
  private engineRattleDepth: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineOutGain: GainNode | null = null;
  private turbineGain: GainNode | null = null;

  // Drift screech + wind
  private driftNoiseSrc: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private windNoiseSrc: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // State & settings
  private sfxEnabled = true;
  private musicEnabled = true;
  private paused = false;
  private tunnelBlend = 0;

  // Procedural arcade groove sequencer
  private musicRunning = false;
  private musicCircuit: CircuitId = 'jakarta-scbd';
  private musicStep = 0;
  private nextNoteTime = 0;
  private musicTimerId: number | null = null;

  // Cue throttling so overlapping props don't flood
  private lastCueTimes = new Map<AudioCueKind, number>();

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  public setSettings(sfxOn: boolean, musicOn: boolean): void {
    this.sfxEnabled = sfxOn;
    this.musicEnabled = musicOn;
    this.applyBusVolumes();
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyBusVolumes();
    if (paused) {
      this.silenceContinuousEngine();
    }
  }

  public setVehicleProfile(vehicleId: VehicleId): void {
    this.currentVehicleId = vehicleId;
    if (!this.ctx || !this.engineActive) return;
    const p = VEHICLE_AUDIO_PROFILES[vehicleId];
    if (this.engineMainOsc) this.engineMainOsc.type = p.mainWave;
    if (this.engineSubOsc) this.engineSubOsc.type = p.subWave;
    if (this.engineShaper) this.engineShaper.curve = makeSaturationCurve(p.drive);
  }

  public startEngine(vehicleId: VehicleId): void {
    this.currentVehicleId = vehicleId;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.engineActive) {
      this.setVehicleProfile(vehicleId);
      return;
    }

    const profile = VEHICLE_AUDIO_PROFILES[vehicleId];
    const now = ctx.currentTime;

    const mainOsc = ctx.createOscillator();
    mainOsc.type = profile.mainWave;
    mainOsc.frequency.setValueAtTime(profile.baseFreq, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = profile.subWave;
    subOsc.frequency.setValueAtTime(profile.baseFreq * profile.subRatio, now);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.65, now);

    const turbineOsc = ctx.createOscillator();
    turbineOsc.type = 'sine';
    turbineOsc.frequency.setValueAtTime(360, now);

    const turbineGain = ctx.createGain();
    turbineGain.gain.setValueAtTime(0.0001, now);

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSaturationCurve(profile.drive);
    shaper.oversample = '2x';

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(profile.filterBase, now);
    filter.Q.setValueAtTime(2.6, now);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.0001, now);

    // 2-stroke Bajaj putt-putt / Horeg sub thump LFO modulating outGain
    const rattleOsc = ctx.createOscillator();
    rattleOsc.type = 'sine';
    rattleOsc.frequency.setValueAtTime(profile.rattleRate, now);

    const rattleDepth = ctx.createGain();
    rattleDepth.gain.setValueAtTime(0.0, now);

    mainOsc.connect(shaper);
    subOsc.connect(subGain);
    subGain.connect(shaper);
    shaper.connect(filter);
    filter.connect(outGain);
    rattleOsc.connect(rattleDepth);
    rattleDepth.connect(outGain.gain);
    outGain.connect(this.engineBusGain!);

    turbineOsc.connect(turbineGain);
    turbineGain.connect(this.engineBusGain!);

    mainOsc.start(now);
    subOsc.start(now);
    turbineOsc.start(now);
    rattleOsc.start(now);

    this.engineMainOsc = mainOsc;
    this.engineSubOsc = subOsc;
    this.engineTurbineOsc = turbineOsc;
    this.engineRattleOsc = rattleOsc;
    this.engineRattleDepth = rattleDepth;
    this.engineShaper = shaper;
    this.engineFilter = filter;
    this.engineOutGain = outGain;
    this.turbineGain = turbineGain;

    // Continuous drift tire screech + wind whoosh
    if (this.noiseBuffer) {
      const driftSrc = ctx.createBufferSource();
      driftSrc.buffer = this.noiseBuffer;
      driftSrc.loop = true;

      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.setValueAtTime(1450, now);
      driftFilter.Q.setValueAtTime(5.2, now);

      const driftGain = ctx.createGain();
      driftGain.gain.setValueAtTime(0.0001, now);

      driftSrc.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(this.engineBusGain!);
      driftSrc.start(now);

      this.driftNoiseSrc = driftSrc;
      this.driftFilter = driftFilter;
      this.driftGain = driftGain;

      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.setValueAtTime(480, now);
      windFilter.Q.setValueAtTime(1.1, now);

      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0.0001, now);

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.engineBusGain!);
      windSrc.start(now);

      this.windNoiseSrc = windSrc;
      this.windFilter = windFilter;
      this.windGain = windGain;
    }

    this.engineActive = true;
  }

  public stopEngine(): void {
    if (!this.engineActive) return;
    try {
      this.engineMainOsc?.stop();
      this.engineSubOsc?.stop();
      this.engineTurbineOsc?.stop();
      this.engineRattleOsc?.stop();
      this.driftNoiseSrc?.stop();
      this.windNoiseSrc?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    this.engineMainOsc?.disconnect();
    this.engineSubOsc?.disconnect();
    this.engineTurbineOsc?.disconnect();
    this.engineRattleOsc?.disconnect();
    this.driftNoiseSrc?.disconnect();
    this.windNoiseSrc?.disconnect();

    this.engineMainOsc = null;
    this.engineSubOsc = null;
    this.engineTurbineOsc = null;
    this.engineRattleOsc = null;
    this.engineRattleDepth = null;
    this.engineShaper = null;
    this.engineFilter = null;
    this.engineOutGain = null;
    this.turbineGain = null;
    this.driftNoiseSrc = null;
    this.driftFilter = null;
    this.driftGain = null;
    this.windNoiseSrc = null;
    this.windFilter = null;
    this.windGain = null;
    this.engineActive = false;
  }

  public silenceContinuousEngine(): void {
    if (!this.ctx || !this.engineActive) return;
    const now = this.ctx.currentTime;
    this.engineOutGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.turbineGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.driftGain?.gain.setTargetAtTime(0.0001, now, 0.04);
    this.windGain?.gain.setTargetAtTime(0.0001, now, 0.05);
  }

  /**
   * Update continuous engine RPM, CTR drift screech, high-speed wind, and Tunnel Zone Acoustics.
   */
  public updateEngine(player: VehicleSimState | null, dt: number, isRacing: boolean): void {
    if (!this.ctx || !this.engineActive || !player) return;
    if (this.paused || !this.sfxEnabled) {
      this.silenceContinuousEngine();
      return;
    }

    if (player.vehicleId !== this.currentVehicleId) {
      this.setVehicleProfile(player.vehicleId);
    }

    const now = this.ctx.currentTime;
    const profile = VEHICLE_AUDIO_PROFILES[player.vehicleId];
    const speedKmh = Math.abs(player.speedMs) * 3.6;
    const speedNorm = Math.min(1.4, speedKmh / 185);
    const airborneLift = player.grounded ? 0 : 0.16;
    const fireLift = player.fireTier * 0.08 + (player.nitroMode === 'shockwave' ? 0.18 : 0);

    // Pseudo-gear sawtooth cadence so acceleration sounds musical and snappy
    const gearMod = isRacing ? (speedNorm * 3.2) % 1 : 0;
    const rpmNorm = Math.min(1.35, 0.12 + speedNorm * 0.65 + gearMod * 0.2 + airborneLift + fireLift);

    const freq = profile.baseFreq + (profile.maxFreq - profile.baseFreq) * rpmNorm;
    const filterFreq =
      profile.filterBase +
      (profile.filterMax - profile.filterBase) * Math.min(1.3, speedNorm + fireLift) *
      (1 - this.tunnelBlend * 0.22);

    this.engineMainOsc?.frequency.setTargetAtTime(freq, now, 0.04);
    this.engineSubOsc?.frequency.setTargetAtTime(freq * profile.subRatio, now, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(Math.max(180, filterFreq), now, 0.05);

    const idleGain = isRacing ? profile.volume * (0.48 + Math.min(0.62, speedNorm * 0.55)) : profile.volume * 0.34;
    this.engineOutGain?.gain.setTargetAtTime(idleGain, now, 0.05);

    const rattleFreq = profile.rattleRate * (0.65 + rpmNorm * 1.15);
    this.engineRattleOsc?.frequency.setTargetAtTime(rattleFreq, now, 0.05);
    this.engineRattleDepth?.gain.setTargetAtTime(
      idleGain * profile.rattleDepth * (player.vehicleId === 'sound-horeg' ? 1.1 : 0.85),
      now,
      0.05,
    );

    // High-tier Fire Reserve / Nitro turbine hum
    const turbineTarget =
      isRacing && (player.fireTier >= 2 || player.nitroMode !== 'none')
        ? 0.045 + player.fireTier * 0.015 + (player.nitroMode === 'shockwave' ? 0.04 : 0)
        : 0.0001;
    const turbineFreq = 320 + speedNorm * 340 + player.fireTier * 95;
    this.engineTurbineOsc?.frequency.setTargetAtTime(turbineFreq, now, 0.05);
    this.turbineGain?.gain.setTargetAtTime(turbineTarget, now, 0.06);

    // CTR Drift Tire Screech
    if (this.driftGain && this.driftFilter) {
      const screeching = isRacing && player.drifting && player.grounded && speedKmh > 45;
      const targetDriftGain = screeching ? 0.08 + player.driftStage * 0.025 + player.driftGauge * 0.03 : 0.0001;
      const targetDriftFreq = 1280 + player.driftStage * 260 + player.driftGauge * 320;
      this.driftGain.gain.setTargetAtTime(targetDriftGain, now, 0.04);
      this.driftFilter.frequency.setTargetAtTime(targetDriftFreq, now, 0.05);
    }

    // Wind Whoosh (high speed & ramp airtime)
    if (this.windGain && this.windFilter) {
      const windLevel = isRacing
        ? Math.max(0, (speedKmh - 110) / 160) * 0.11 + (player.grounded ? 0 : 0.065)
        : 0.0001;
      this.windGain.gain.setTargetAtTime(Math.max(0.0001, windLevel), now, 0.08);
      this.windFilter.frequency.setTargetAtTime(420 + speedNorm * 580, now, 0.08);
    }

    // Zone Acoustics: smooth tunnel echo/reverb transition!
    const targetTunnel = player.inTunnel ? 1 : 0;
    this.tunnelBlend += (targetTunnel - this.tunnelBlend) * Math.min(1, dt * 6.5);
    if (this.tunnelWetGain && this.dryBus) {
      this.tunnelWetGain.gain.setTargetAtTime(0.03 + this.tunnelBlend * 0.62, now, 0.08);
      this.dryBus.gain.setTargetAtTime(1.0 - this.tunnelBlend * 0.16, now, 0.08);
    }
  }

  public startMusic(circuitId: CircuitId): void {
    this.musicCircuit = circuitId;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.musicRunning) return;
    this.musicRunning = true;
    this.musicStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;
    this.musicTimerId = window.setInterval(() => this.scheduleMusicSteps(), 50);
  }

  public stopMusic(): void {
    this.musicRunning = false;
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
  }

  /**
   * Play any of the 26 procedural Indonesian arcade SFX cues.
   */
  public playCue(cue: AudioCueEvent): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const nowMs = performance.now();
    const minGapMs = cue.kind === 'prop-smash' || cue.kind === 'token-pickup' ? 55 : 28;
    const last = this.lastCueTimes.get(cue.kind) ?? 0;
    if (nowMs - last < minGapMs) return;
    this.lastCueTimes.set(cue.kind, nowMs);

    const t = ctx.currentTime;
    const intensity = Math.max(0.25, Math.min(1.5, cue.intensity ?? 1.0));
    const pitch = Math.max(0.5, Math.min(2.0, cue.pitch ?? 1.0));

    switch (cue.kind) {
      case 'countdown-beep':
        this.playTone(t, 520 * pitch, 520 * pitch, 0.16, 'triangle', 0.24 * intensity);
        this.playTone(t, 1040 * pitch, 980 * pitch, 0.09, 'sine', 0.1 * intensity);
        break;
      case 'countdown-go':
        this.playChord(t, [523.25, 659.25, 783.99, 1046.5], 0.48, 'sawtooth', 0.13 * intensity, 2600);
        this.playSubDrop(t, 150, 52, 0.3, 0.25 * intensity);
        break;
      case 'hop':
        this.playTone(t, 190 * pitch, 460 * pitch, 0.11, 'triangle', 0.22 * intensity);
        break;
      case 'drift-stage-1':
        this.playChord(t, [523.25, 659.25], 0.22, 'triangle', 0.16 * intensity, 3400);
        break;
      case 'drift-stage-2':
        this.playChord(t, [659.25, 830.61, 987.77], 0.28, 'sawtooth', 0.13 * intensity, 3600);
        break;
      case 'drift-stage-3':
        this.playChord(t, [783.99, 987.77, 1174.66, 1567.98], 0.42, 'sawtooth', 0.15 * intensity, 4500);
        this.playSubDrop(t, 165, 60, 0.22, 0.22 * intensity);
        break;
      case 'nitro-yellow':
        this.playNoiseBurst(t, 0.34, 800, 1.4, 0.22 * intensity);
        this.playTone(t, 180, 420, 0.28, 'sawtooth', 0.16 * intensity);
        break;
      case 'nitro-perfect':
        this.playChord(t, [587.33, 880, 1174.66, 1760], 0.4, 'triangle', 0.16 * intensity, 5200);
        this.playNoiseBurst(t, 0.32, 1900, 1.2, 0.18 * intensity);
        break;
      case 'nitro-shockwave':
        this.playSubDrop(t, 190, 28, 0.58, 0.42 * intensity);
        this.playChord(t, [293.66, 440, 587.33, 880, 1174.66], 0.65, 'sawtooth', 0.13 * intensity, 4800);
        this.playNoiseBurst(t, 0.55, 1100, 0.8, 0.28 * intensity);
        break;
      case 'stunt-trick':
        this.playTone(t, 440 * pitch, 960 * pitch, 0.15, 'triangle', 0.18 * intensity);
        this.playTone(t + 0.05, 660 * pitch, 1320 * pitch, 0.14, 'sine', 0.14 * intensity);
        break;
      case 'stunt-land':
        this.playSubDrop(t, 130, 44, 0.2, 0.26 * intensity);
        this.playChord(t, [523.25, 783.99, 1046.5], 0.32, 'triangle', 0.14 * intensity, 3800);
        break;
      case 'item-pickup':
        this.playTone(t, 523.25, 659.25, 0.09, 'square', 0.12 * intensity);
        this.playTone(t + 0.07, 659.25, 987.77, 0.12, 'square', 0.12 * intensity);
        this.playTone(t + 0.14, 987.77, 1318.5, 0.16, 'triangle', 0.16 * intensity);
        break;
      case 'token-pickup':
        this.playTone(t, 987.77 * pitch, 1318.5 * pitch, 0.08, 'sine', 0.15 * intensity);
        this.playTone(t + 0.055, 1318.5 * pitch, 1760 * pitch, 0.12, 'triangle', 0.14 * intensity);
        break;
      case 'gas-melon-launch':
        // Metallic green 3kg cylinder clink + pressurized launch hiss
        this.playTone(t, 1680, 1420, 0.07, 'square', 0.13 * intensity);
        this.playTone(t + 0.015, 2410, 2120, 0.08, 'triangle', 0.12 * intensity);
        this.playNoiseBurst(t + 0.03, 0.32, 2400, 2.2, 0.2 * intensity);
        this.playTone(t + 0.03, 280, 740, 0.26, 'sawtooth', 0.12 * intensity);
        break;
      case 'gas-melon-boom':
        // Punchy comic BHOOM!
        this.playSubDrop(t, 155, 26, 0.55, 0.44 * intensity);
        this.playNoiseBurst(t, 0.48, 520, 0.7, 0.36 * intensity);
        this.playNoiseBurst(t, 0.16, 1800, 1.0, 0.24 * intensity);
        break;
      case 'tahu-throw':
        this.playTone(t, 260, 690, 0.12, 'sine', 0.2 * intensity);
        this.playNoiseBurst(t, 0.14, 3200, 2.5, 0.12 * intensity);
        break;
      case 'basuri-horn':
        this.playBasuriHorn(t, intensity);
        break;
      case 'strobo-siren':
        this.playStroboSiren(t, intensity);
        break;
      case 'emak-curse':
        this.playEmakCurse(t, intensity);
        break;
      case 'jukir-whistle':
        this.playJukirWhistle(t, intensity);
        break;
      case 'prop-smash':
        this.playNoiseBurst(t, 0.11, 1600 * pitch, 1.5, 0.18 * intensity);
        this.playTone(t, 280 * pitch, 110 * pitch, 0.09, 'triangle', 0.16 * intensity);
        break;
      case 'takedown':
        this.playSubDrop(t, 175, 34, 0.45, 0.38 * intensity);
        this.playNoiseBurst(t, 0.24, 1400, 1.1, 0.26 * intensity);
        this.playChord(t + 0.04, [440, 554.37, 659.25, 880], 0.38, 'sawtooth', 0.14 * intensity, 4000);
        break;
      case 'bump':
        this.playSubDrop(t, 125 * pitch, 48 * pitch, 0.12, 0.22 * intensity);
        this.playNoiseBurst(t, 0.08, 650, 1.2, 0.14 * intensity);
        break;
      case 'paper-popup':
        // Crisp cardstock snap/fold foley
        this.playNoiseBurst(t, 0.055, 2900, 1.8, 0.14 * intensity);
        this.playTone(t, 220, 340, 0.045, 'triangle', 0.11 * intensity);
        break;
      case 'lap-complete':
        this.playTone(t, 587.33, 587.33, 0.1, 'triangle', 0.18 * intensity);
        this.playTone(t + 0.09, 783.99, 783.99, 0.1, 'triangle', 0.18 * intensity);
        this.playChord(t + 0.18, [880, 1108.73, 1318.5], 0.42, 'sawtooth', 0.13 * intensity, 4200);
        break;
      case 'race-finish':
        this.playRaceFinishFanfare(t, intensity);
        break;
    }
  }

  public dispose(): void {
    this.stopMusic();
    this.stopEngine();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.noiseBuffer = createNoiseBuffer(ctx, 2.0);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, ctx.currentTime);
      compressor.knee.setValueAtTime(14, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.16, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.88, ctx.currentTime);

      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(1.0, ctx.currentTime);

      const tunnelSend = ctx.createGain();
      tunnelSend.gain.setValueAtTime(1.0, ctx.currentTime);

      const tunnelWetGain = ctx.createGain();
      tunnelWetGain.gain.setValueAtTime(0.03, ctx.currentTime);

      // Convolver + slapback feedback delay for rich concrete tunnel acoustics
      const convolver = ctx.createConvolver();
      convolver.buffer = createTunnelImpulseBuffer(ctx);

      const slapDelay = ctx.createDelay(0.25);
      slapDelay.delayTime.setValueAtTime(0.068, ctx.currentTime);

      const slapFeedback = ctx.createGain();
      slapFeedback.gain.setValueAtTime(0.28, ctx.currentTime);

      const tunnelTone = ctx.createBiquadFilter();
      tunnelTone.type = 'bandpass';
      tunnelTone.frequency.setValueAtTime(920, ctx.currentTime);
      tunnelTone.Q.setValueAtTime(0.7, ctx.currentTime);

      tunnelSend.connect(convolver);
      convolver.connect(tunnelWetGain);

      tunnelSend.connect(slapDelay);
      slapDelay.connect(tunnelTone);
      tunnelTone.connect(slapFeedback);
      slapFeedback.connect(slapDelay);
      tunnelTone.connect(tunnelWetGain);

      const sfxGain = ctx.createGain();
      const engineBusGain = ctx.createGain();
      const musicGain = ctx.createGain();

      sfxGain.connect(dryBus);
      sfxGain.connect(tunnelSend);
      engineBusGain.connect(dryBus);
      engineBusGain.connect(tunnelSend);
      musicGain.connect(masterGain);

      dryBus.connect(masterGain);
      tunnelWetGain.connect(masterGain);
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      this.musicGain = musicGain;
      this.engineBusGain = engineBusGain;
      this.dryBus = dryBus;
      this.tunnelSend = tunnelSend;
      this.tunnelWetGain = tunnelWetGain;

      this.applyBusVolumes();
      return ctx;
    } catch {
      return null;
    }
  }

  private applyBusVolumes(): void {
    if (!this.ctx || !this.sfxGain || !this.musicGain || !this.engineBusGain) return;
    const now = this.ctx.currentTime;
    const sfxVol = this.sfxEnabled ? (this.paused ? 0.45 : 0.95) : 0.0001;
    const engineVol = this.sfxEnabled && !this.paused ? 0.72 : 0.0001;
    const musicVol = this.musicEnabled ? (this.paused ? 0.1 : 0.24) : 0.0001;

    this.sfxGain.gain.setTargetAtTime(sfxVol, now, 0.04);
    this.engineBusGain.gain.setTargetAtTime(engineVol, now, 0.04);
    this.musicGain.gain.setTargetAtTime(musicVol, now, 0.06);
  }

  /**
   * Iconic 6-note Indonesian Klakson Telolet Basuri brass horn melody!
   */
  private playBasuriHorn(t: number, intensity: number): void {
    const ctx = this.ctx!;
    // Classic bouncy 6-note Basuri fanfare (E5 - G#5 - B5 - E6 - C#6 - E6!)
    const notes: Array<{ midi: number; offset: number; dur: number }> = [
      { midi: 76, offset: 0.0, dur: 0.095 },
      { midi: 80, offset: 0.1, dur: 0.095 },
      { midi: 83, offset: 0.2, dur: 0.095 },
      { midi: 88, offset: 0.3, dur: 0.13 },
      { midi: 83, offset: 0.44, dur: 0.09 },
      { midi: 88, offset: 0.54, dur: 0.28 },
    ];

    for (const n of notes) {
      const start = t + n.offset;
      const baseFreq = midiToFreq(n.midi);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(baseFreq * 1.9, start);
      filter.Q.setValueAtTime(1.8, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.19 * intensity, start + 0.015);
      gain.gain.setValueAtTime(0.17 * intensity, start + n.dur * 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);

      // Pair of slightly detuned brass air-horn oscillators with crisp scoop
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(baseFreq * 0.96, start);
        osc.frequency.exponentialRampToValueAtTime(baseFreq, start + 0.02);
        osc.detune.setValueAtTime(detune, start);
        osc.connect(filter);
        osc.start(start);
        osc.stop(start + n.dur + 0.02);
      }

      filter.connect(gain);
      gain.connect(this.sfxGain!);
    }
  }

  /**
   * Dual-tone Indonesian Patwal TOT-TOT WUK-WUK Strobo siren.
   */
  private playStroboSiren(t: number, intensity: number): void {
    const ctx = this.ctx!;
    // TOT-TOT
    this.playTone(t, 640, 640, 0.09, 'sawtooth', 0.18 * intensity);
    this.playTone(t + 0.11, 640, 640, 0.09, 'sawtooth', 0.18 * intensity);

    // WUK-WUK rising/falling siren chirp
    for (let i = 0; i < 2; i++) {
      const start = t + 0.24 + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.exponentialRampToValueAtTime(1120, start + 0.08);
      osc.frequency.exponentialRampToValueAtTime(540, start + 0.16);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.13 * intensity, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.17);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(start);
      osc.stop(start + 0.18);
    }
  }

  /**
   * Shrill Juru Parkir Gaib pea-whistle "PRIIIT!" with rattling pea FM trill.
   */
  private playJukirWhistle(t: number, intensity: number): void {
    const ctx = this.ctx!;
    const carrier = ctx.createOscillator();
    const peaLfo = ctx.createOscillator();
    const peaGain = ctx.createGain();
    const out = ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(2820, t);
    carrier.frequency.linearRampToValueAtTime(3080, t + 0.16);
    carrier.frequency.linearRampToValueAtTime(2720, t + 0.44);

    peaLfo.type = 'sine';
    peaLfo.frequency.setValueAtTime(38, t);
    peaGain.gain.setValueAtTime(220, t);

    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.22 * intensity, t + 0.02);
    out.gain.setValueAtTime(0.2 * intensity, t + 0.34);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);

    peaLfo.connect(peaGain);
    peaGain.connect(carrier.frequency);
    carrier.connect(out);
    out.connect(this.sfxGain!);

    carrier.start(t);
    peaLfo.start(t);
    carrier.stop(t + 0.48);
    peaLfo.stop(t + 0.48);
  }

  /**
   * Dizzy descending psychedelic synth for Emak-Emak Sein Kiri Curse!
   */
  private playEmakCurse(t: number, intensity: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.62);

    vib.type = 'sine';
    vib.frequency.setValueAtTime(14, t);
    vibGain.gain.setValueAtTime(55, t);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.6);
    filter.Q.setValueAtTime(3.2, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.24 * intensity, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.66);

    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain!);

    osc.start(t);
    vib.start(t);
    osc.stop(t + 0.68);
    vib.stop(t + 0.68);
  }

  private playRaceFinishFanfare(t: number, intensity: number): void {
    const steps = [523.25, 659.25, 783.99, 1046.5];
    steps.forEach((f, idx) => {
      this.playTone(t + idx * 0.08, f, f, 0.22, 'triangle', 0.18 * intensity);
    });
    this.playChord(t + 0.34, [523.25, 659.25, 783.99, 1046.5, 1318.5], 0.85, 'sawtooth', 0.14 * intensity, 4600);
  }

  private playTone(
    start: number,
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    peakGain: number,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + dur);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.012, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(dest ?? this.sfxGain!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private playChord(
    start: number,
    freqs: number[],
    dur: number,
    type: OscillatorType,
    perVoiceGain: number,
    cutoffHz: number,
  ): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.connect(this.sfxGain!);

    for (const f of freqs) {
      this.playTone(start, f, f, dur, type, perVoiceGain, filter);
    }
  }

  private playSubDrop(start: number, f0: number, f1: number, dur: number, peakGain: number): void {
    this.playTone(start, f0, f1, dur, 'sine', peakGain);
  }

  private playNoiseBurst(
    start: number,
    dur: number,
    centerFreq: number,
    q: number,
    peakGain: number,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, start);
    filter.Q.setValueAtTime(q, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest ?? this.sfxGain!);

    src.start(start);
    src.stop(start + dur + 0.02);
  }

  /**
   * Lookahead procedural Indonesian arcade synth groove!
   */
  private scheduleMusicSteps(): void {
    if (!this.musicRunning || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.musicEnabled || this.paused) {
      this.nextNoteTime = this.ctx.currentTime + 0.06;
      return;
    }

    const bpm = this.musicCircuit === 'surabaya-tunjungan' ? 138 : 132;
    const stepDur = 60 / bpm / 4; // 16th note
    const horizon = this.ctx.currentTime + 0.14;

    while (this.nextNoteTime < horizon) {
      this.triggerMusicStep(this.musicStep, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.musicStep = (this.musicStep + 1) % 32;
    }
  }

  private triggerMusicStep(step: number, t: number, stepDur: number): void {
    if (!this.musicGain) return;
    const isSurabaya = this.musicCircuit === 'surabaya-tunjungan';

    // 4-on-the-floor arcade kick with syncopated pickup
    if (step % 4 === 0 || step === 14 || step === 30) {
      this.playTone(t, 128, 38, 0.12, 'sine', 0.44, this.musicGain);
    }

    // Snappy snare on beats 2 & 4
    if (step % 8 === 4) {
      this.playNoiseBurst(t, 0.09, 1750, 1.1, 0.24, this.musicGain);
      this.playTone(t, 210, 110, 0.06, 'triangle', 0.16, this.musicGain);
    }

    // Funky offbeat hi-hat
    if (step % 2 === 1) {
      this.playNoiseBurst(t, 0.032, 7400, 2.2, 0.08, this.musicGain);
    }

    // Bassline (Jakarta = F# minor neon funk; Surabaya = G major sunny ska-arcade)
    const bassPattern = isSurabaya
      ? [43, 0, 43, 47, 50, 0, 47, 50, 48, 0, 48, 52, 50, 0, 45, 47, 43, 0, 43, 47, 50, 0, 52, 50, 45, 0, 45, 48, 50, 50, 47, 45]
      : [42, 0, 42, 45, 49, 0, 45, 47, 42, 0, 42, 45, 50, 0, 49, 47, 40, 0, 40, 44, 47, 0, 49, 47, 45, 0, 45, 47, 49, 0, 47, 45];

    const bassMidi = bassPattern[step] ?? 0;
    if (bassMidi > 0) {
      const f = midiToFreq(bassMidi);
      this.playTone(t, f, f, stepDur * 1.4, 'sawtooth', 0.16, this.musicGain);
    }

    // Playful Indonesian pentatonic brass/marimba lead hook
    const leadPattern = isSurabaya
      ? [0, 0, 74, 0, 79, 0, 76, 74, 0, 0, 72, 0, 74, 76, 79, 0, 0, 0, 81, 0, 79, 0, 76, 74, 72, 0, 74, 76, 79, 0, 0, 0]
      : [73, 0, 76, 0, 78, 0, 76, 0, 73, 71, 69, 0, 73, 0, 0, 0, 76, 0, 78, 0, 81, 0, 78, 76, 73, 0, 71, 73, 76, 0, 0, 0];

    const leadMidi = leadPattern[step] ?? 0;
    if (leadMidi > 0) {
      const f = midiToFreq(leadMidi);
      this.playTone(t, f, f, stepDur * 1.65, 'triangle', 0.12, this.musicGain);
    }
  }
}
