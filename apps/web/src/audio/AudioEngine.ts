import type { CircuitId, VehicleId, VehicleSimState, WeatherId } from '@brum/shared';
import type { AudioCueEvent, AudioCueKind } from '../contracts';

type EngineArchetype = 'two-stroke' | 'inline-four' | 'scooter-cvt' | 'turbo-diesel';

interface VehicleAudioProfile {
  archetype: EngineArchetype;
  /** Idle fundamental frequency in Hz */
  baseFreq: number;
  /** Redline fundamental frequency in Hz */
  maxFreq: number;
  /** Warm muffler low-pass cutoff at idle (Hz) */
  filterBase: number;
  /** Warm muffler low-pass cutoff at full load & redline (Hz) */
  filterMax: number;
  /** Gentle tanh soft-saturation drive [1.8..2.6] */
  tanhDrive: number;
  /** Sub-octave (0.5x) warm body mix weight */
  subWeight: number;
  /** Secondary mechanical intake harmonic multiplier (1.0 or 2.0 or 1.5) */
  intakeRatio: number;
  /** Subtle detune in cents for organic mechanical depth */
  intakeDetuneCents: number;
  /** Intake bandpass formant frequency range (Hz) */
  intakeFreqBase: number;
  intakeFreqMax: number;
  /** Midrange intake mix weight */
  intakeWeight: number;
  /** Organic exhaust pulse/flutter LFO rate range (Hz) */
  pulseRateBase: number;
  pulseRateMax: number;
  /** Exhaust pulse depth at idle vs under load [0..0.24] */
  pulseDepthIdle: number;
  pulseDepthLoad: number;
  /** True for turbo-diesel trucks/SUVs with subtle spool whistle under load */
  hasTurbo: boolean;
  /** True for CVT scooters (smooth rev glide instead of stepped fallback gears) */
  isCvt: boolean;
  /** Nominal output level for this vehicle */
  volume: number;
}

const VEHICLE_AUDIO_PROFILES: Record<VehicleId, VehicleAudioProfile> = {
  'bajaj-turbo': {
    archetype: 'two-stroke',
    baseFreq: 36,
    maxFreq: 118,
    filterBase: 380,
    filterMax: 1150,
    tanhDrive: 2.1,
    subWeight: 0.48,
    intakeRatio: 2.0,
    intakeDetuneCents: 5,
    intakeFreqBase: 360,
    intakeFreqMax: 880,
    intakeWeight: 0.2,
    pulseRateBase: 11.5,
    pulseRateMax: 29,
    pulseDepthIdle: 0.22,
    pulseDepthLoad: 0.08,
    hasTurbo: false,
    isCvt: false,
    volume: 0.27,
  },
  'angkot-lyn': {
    archetype: 'inline-four',
    baseFreq: 38,
    maxFreq: 132,
    filterBase: 330,
    filterMax: 1220,
    tanhDrive: 2.2,
    subWeight: 0.54,
    intakeRatio: 1.0,
    intakeDetuneCents: 5,
    intakeFreqBase: 340,
    intakeFreqMax: 860,
    intakeWeight: 0.22,
    pulseRateBase: 9.5,
    pulseRateMax: 22,
    pulseDepthIdle: 0.09,
    pulseDepthLoad: 0.03,
    hasTurbo: false,
    isCvt: false,
    volume: 0.26,
  },
  'tahu-bulat': {
    archetype: 'inline-four',
    baseFreq: 40,
    maxFreq: 135,
    filterBase: 345,
    filterMax: 1260,
    tanhDrive: 2.25,
    subWeight: 0.55,
    intakeRatio: 1.0,
    intakeDetuneCents: 6,
    intakeFreqBase: 350,
    intakeFreqMax: 900,
    intakeWeight: 0.22,
    pulseRateBase: 10,
    pulseRateMax: 24,
    pulseDepthIdle: 0.11,
    pulseDepthLoad: 0.04,
    hasTurbo: false,
    isCvt: false,
    volume: 0.26,
  },
  'lcgc-scbd': {
    archetype: 'inline-four',
    baseFreq: 42,
    maxFreq: 135,
    filterBase: 360,
    filterMax: 1340,
    tanhDrive: 1.85,
    subWeight: 0.46,
    intakeRatio: 2.0,
    intakeDetuneCents: 4,
    intakeFreqBase: 380,
    intakeFreqMax: 950,
    intakeWeight: 0.2,
    pulseRateBase: 11,
    pulseRateMax: 26,
    pulseDepthIdle: 0.04,
    pulseDepthLoad: 0.02,
    hasTurbo: false,
    isCvt: false,
    volume: 0.24,
  },
  // Open-wheel V6-style note: the inline-four synth with a higher rev ceiling. Placeholder until P3-09 calibrates it.
  'formula-openwheel': {
    archetype: 'inline-four',
    baseFreq: 48,
    maxFreq: 190,
    filterBase: 380,
    filterMax: 1500,
    tanhDrive: 1.85,
    subWeight: 0.4,
    intakeRatio: 2.0,
    intakeDetuneCents: 4,
    intakeFreqBase: 420,
    intakeFreqMax: 1200,
    intakeWeight: 0.2,
    pulseRateBase: 12,
    pulseRateMax: 30,
    pulseDepthIdle: 0.03,
    pulseDepthLoad: 0.02,
    hasTurbo: false,
    isCvt: false,
    volume: 0.26,
  },
  'matic-emak': {
    archetype: 'scooter-cvt',
    baseFreq: 54,
    maxFreq: 165,
    filterBase: 390,
    filterMax: 1280,
    tanhDrive: 1.85,
    subWeight: 0.36,
    intakeRatio: 1.0,
    intakeDetuneCents: 4,
    intakeFreqBase: 400,
    intakeFreqMax: 920,
    intakeWeight: 0.19,
    pulseRateBase: 14,
    pulseRateMax: 30,
    pulseDepthIdle: 0.07,
    pulseDepthLoad: 0.02,
    hasTurbo: false,
    isCvt: true,
    volume: 0.23,
  },
  'ojol-gacor': {
    archetype: 'scooter-cvt',
    baseFreq: 52,
    maxFreq: 160,
    filterBase: 400,
    filterMax: 1400,
    tanhDrive: 2.0,
    subWeight: 0.4,
    intakeRatio: 1.5,
    intakeDetuneCents: 4,
    intakeFreqBase: 410,
    intakeFreqMax: 950,
    intakeWeight: 0.21,
    pulseRateBase: 14,
    pulseRateMax: 32,
    pulseDepthIdle: 0.09,
    pulseDepthLoad: 0.03,
    hasTurbo: false,
    isCvt: true,
    volume: 0.24,
  },
  'pajeroner-strobo': {
    archetype: 'turbo-diesel',
    baseFreq: 30,
    maxFreq: 98,
    filterBase: 260,
    filterMax: 980,
    tanhDrive: 2.4,
    subWeight: 0.72,
    intakeRatio: 2.0,
    intakeDetuneCents: 5,
    intakeFreqBase: 320,
    intakeFreqMax: 780,
    intakeWeight: 0.23,
    pulseRateBase: 8,
    pulseRateMax: 18,
    pulseDepthIdle: 0.12,
    pulseDepthLoad: 0.04,
    hasTurbo: true,
    isCvt: false,
    volume: 0.29,
  },
  'sound-horeg': {
    archetype: 'turbo-diesel',
    baseFreq: 28,
    maxFreq: 94,
    filterBase: 230,
    filterMax: 920,
    tanhDrive: 2.55,
    subWeight: 0.84,
    intakeRatio: 1.0,
    intakeDetuneCents: 6,
    intakeFreqBase: 320,
    intakeFreqMax: 740,
    intakeWeight: 0.22,
    pulseRateBase: 7.5,
    pulseRateMax: 17,
    pulseDepthIdle: 0.16,
    pulseDepthLoad: 0.06,
    hasTurbo: true,
    isCvt: false,
    volume: 0.3,
  },
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Warm analog-style tanh soft saturation curve (drive 1.8..2.6).
 * Adds gentle muffler/tape warmth without harsh digital hard-clipping.
 */
function makeWarmTanhCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 512;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = clamp(drive, 1.0, 3.0);
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/**
 * Build a custom band-limited PeriodicWave with natural acoustic harmonic rolloff.
 * Avoids harsh digital aliasing from raw sawtooth/square oscillators.
 */
function buildPeriodicWave(
  ctx: AudioContext,
  imagAmps: readonly number[],
  realAmps?: readonly number[],
): PeriodicWave {
  const len = imagAmps.length;
  const real = new Float32Array(new ArrayBuffer(len * 4));
  const imag = new Float32Array(new ArrayBuffer(len * 4));
  for (let i = 1; i < len; i++) {
    imag[i] = imagAmps[i] ?? 0;
    real[i] = realAmps?.[i] ?? 0;
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

/**
 * Seamlessly loopable pink noise buffer (Paul Kellet 7-stage filter + loop crossfade).
 */
function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 3.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let maxAbs = 0.001;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = sample;
    const a = Math.abs(sample);
    if (a > maxAbs) maxAbs = a;
  }

  const norm = 0.85 / maxAbs;
  for (let i = 0; i < length; i++) {
    data[i] *= norm;
  }

  // Smooth crossfade at loop boundary so continuous playback never clicks
  const fade = Math.min(2048, Math.floor(length * 0.05));
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    data[length - fade + i] = data[length - fade + i] * (1 - w) + data[i] * w;
  }
  return buffer;
}

/**
 * Seamlessly loopable warm brown/red noise buffer for low asphalt rolling rumble.
 */
function createBrownNoiseBuffer(ctx: AudioContext, durationSec = 3.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let last = 0;
  let maxAbs = 0.001;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.024 * white) / 1.024;
    data[i] = last;
    const a = Math.abs(last);
    if (a > maxAbs) maxAbs = a;
  }

  const norm = 0.88 / maxAbs;
  for (let i = 0; i < length; i++) {
    data[i] *= norm;
  }

  const fade = Math.min(2048, Math.floor(length * 0.05));
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    data[length - fade + i] = data[length - fade + i] * (1 - w) + data[i] * w;
  }
  return buffer;
}

/**
 * White noise buffer used exclusively behind tight bandpass/highpass filters (hats, snares, splashes).
 */
function createWhiteNoiseBuffer(ctx: AudioContext, durationSec = 1.8): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Warm concrete underpass impulse response (low-pass smoothed so tunnel reverb sounds natural, not metallic).
 */
function createTunnelImpulseBuffer(ctx: AudioContext): AudioBuffer {
  const duration = 1.05;
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      // Progressive concrete air absorption (warmer tail over time)
      const alpha = 0.34 * (1 - t * 0.65);
      lp += alpha * (white - lp);
      const env = Math.pow(1 - t, 2.5);
      const earlyBoost = i < ctx.sampleRate * 0.06 ? 1.45 : 1.0;
      data[i] = lp * env * earlyBoost * 0.72;
    }
  }
  return impulse;
}

/**
 * Short open-street room impulse for realistic air-horn & fanfare outdoor spatial depth.
 */
function createOutdoorRoomImpulseBuffer(ctx: AudioContext): AudioBuffer {
  const duration = 0.42;
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      lp += 0.28 * (white - lp);
      const env = Math.pow(1 - t, 3.2);
      data[i] = lp * env * 0.52;
    }
  }
  return impulse;
}

/**
 * Compute a realistic 5-gear stepped RPM fallback when VehicleSimState.rpm01 is omitted.
 */
function computeFallbackRpm01(speedKmh: number, isCvt: boolean): number {
  if (isCvt) {
    // Scooter CVT rises smoothly into powerband and holds high rev
    const norm = clamp(speedKmh / 165, 0, 1.25);
    return clamp(0.14 + Math.pow(norm, 0.72) * 0.78, 0.12, 1.05);
  }
  const gearBands: ReadonlyArray<[number, number]> = [
    [0, 44],
    [34, 82],
    [72, 122],
    [110, 166],
    [152, 235],
  ];
  for (let g = 0; g < gearBands.length; g++) {
    const [lo, hi] = gearBands[g]!;
    if (speedKmh <= hi || g === gearBands.length - 1) {
      const span = Math.max(1, hi - lo);
      const ratio = clamp((speedKmh - lo) / span, 0, 1.15);
      const floor = g === 0 ? 0.14 : 0.36;
      return clamp(floor + ratio * (0.94 - floor), 0.12, 1.08);
    }
  }
  return 0.15;
}

// ============================================================================
// WARM PROCEDURAL SOUNDTRACK COMPOSITIONS (64-step / 4-bar progressions)
// ============================================================================

// Jakarta SCBD — 122 BPM Golden-Hour City-Pop / Nu-Funk (D Major / B Minor)
const JAKARTA_CHORDS: Record<number, { notes: number[]; durSteps: number; vel: number }> = {
  // Bar 1: Gmaj9
  0: { notes: [55, 59, 62, 66, 69], durSteps: 5.5, vel: 0.72 },
  6: { notes: [59, 62, 66, 69], durSteps: 3.5, vel: 0.48 },
  12: { notes: [55, 59, 62, 66], durSteps: 2.5, vel: 0.52 },
  // Bar 2: F#m7
  16: { notes: [54, 57, 61, 64, 69], durSteps: 5.5, vel: 0.7 },
  22: { notes: [57, 61, 64, 69], durSteps: 3.5, vel: 0.46 },
  28: { notes: [54, 57, 61, 64], durSteps: 2.5, vel: 0.5 },
  // Bar 3: Em9
  32: { notes: [52, 55, 59, 62, 66], durSteps: 5.5, vel: 0.72 },
  38: { notes: [55, 59, 62, 66], durSteps: 3.5, vel: 0.48 },
  44: { notes: [52, 55, 59, 62], durSteps: 2.5, vel: 0.5 },
  // Bar 4: A13 -> Bm7
  48: { notes: [57, 61, 64, 67, 71], durSteps: 5.5, vel: 0.72 },
  56: { notes: [59, 62, 66, 69], durSteps: 5.5, vel: 0.68 },
};

const JAKARTA_BASS: readonly number[] = [
  // Bar 1 (Gmaj9)
  43, 0, 0, 43, 0, 0, 50, 0, 43, 0, 47, 0, 50, 0, 47, 45,
  // Bar 2 (F#m7)
  42, 0, 0, 42, 0, 0, 49, 0, 42, 0, 45, 0, 49, 0, 47, 45,
  // Bar 3 (Em9)
  40, 0, 0, 40, 0, 0, 47, 0, 40, 0, 43, 0, 47, 0, 43, 42,
  // Bar 4 (A13 -> Bm7)
  45, 0, 0, 45, 0, 52, 45, 0, 47, 0, 0, 47, 0, 50, 47, 45,
];

const JAKARTA_HOOK: readonly number[] = [
  // Bar 1
  0, 0, 78, 0, 0, 0, 74, 0, 71, 0, 74, 0, 76, 0, 0, 0,
  // Bar 2
  0, 0, 73, 0, 0, 0, 76, 0, 73, 0, 69, 0, 71, 0, 0, 0,
  // Bar 3 (breathing space)
  0, 0, 0, 0, 0, 0, 74, 0, 71, 0, 0, 0, 67, 0, 69, 0,
  // Bar 4
  71, 0, 74, 0, 76, 0, 78, 0, 0, 0, 76, 0, 74, 0, 0, 0,
];

// Surabaya Tunjungan — 126 BPM Sunny Indonesian Tropical Funk / Ska-Groove (C Major)
const SURABAYA_BAR_CHORDS: readonly (readonly number[])[] = [
  [60, 64, 67, 71, 74], // Bar 1: Cmaj9
  [57, 60, 64, 67, 71], // Bar 2: Am9
  [62, 65, 69, 72, 76], // Bar 3: Dm9
  [55, 59, 62, 65, 69], // Bar 4: G13
];

const SURABAYA_BASS: readonly number[] = [
  // Bar 1 (C)
  48, 0, 48, 0, 52, 0, 55, 0, 48, 0, 55, 52, 50, 0, 48, 47,
  // Bar 2 (Am)
  45, 0, 45, 0, 48, 0, 52, 0, 45, 0, 52, 48, 50, 0, 48, 47,
  // Bar 3 (Dm)
  50, 0, 50, 0, 53, 0, 57, 0, 50, 0, 57, 53, 52, 0, 50, 48,
  // Bar 4 (G)
  43, 0, 43, 0, 47, 0, 50, 0, 43, 0, 47, 50, 52, 0, 50, 47,
];

const SURABAYA_HOOK: readonly number[] = [
  // Bar 1
  0, 0, 76, 0, 79, 0, 76, 74, 72, 0, 0, 0, 74, 0, 76, 0,
  // Bar 2
  0, 0, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 72, 0, 74, 0,
  // Bar 3
  0, 0, 74, 0, 77, 0, 76, 74, 72, 0, 74, 0, 76, 0, 0, 0,
  // Bar 4
  79, 0, 76, 0, 74, 0, 72, 0, 74, 0, 76, 0, 0, 0, 0, 0,
];

/**
 * 100% Web Audio API Realistic Procedural Soundscape & Audio Engine for Brum.
 *
 * Features:
 * - Multi-layer additive PeriodicWave combustion engines (2-stroke Bajaj, Inline-4, Scooter CVT, Turbo Diesel)
 *   with warm tanh saturation, throttle-load muffler filter, midrange intake, road/tire rolling noise,
 *   rain asphalt spray, dual-layer tire scrub/squeal, wind rush, and smooth concrete tunnel reverb.
 * - Warm, lush, non-fatiguing City-Pop / Nu-Funk & Tropical Ska-Groove procedural soundtracks.
 * - Crisp, well-filtered Indonesian motorsport & street SFX (Telolet Basuri, Patwal Strobo, Jukir whistle,
 *   gear-shift exhaust burble, Gas Melon boom, CTR drift chimes, jet-turbine nitro whoosh).
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;

  // Custom band-limited additive PeriodicWaves
  private engineWaves: Record<EngineArchetype, PeriodicWave> | null = null;
  private rhodesWave: PeriodicWave | null = null;
  private warmBassWave: PeriodicWave | null = null;
  private warmBrassWave: PeriodicWave | null = null;
  private bellWave: PeriodicWave | null = null;

  // Master & mix buses
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxRoomSend: GainNode | null = null;
  private engineBusGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicPreBus: GainNode | null = null;
  private musicEchoSend: GainNode | null = null;
  private musicDelayL: DelayNode | null = null;
  private musicDelayR: DelayNode | null = null;

  // Zone acoustics (smooth concrete tunnel reverb + slapback)
  private dryBus: GainNode | null = null;
  private tunnelSend: GainNode | null = null;
  private tunnelWetGain: GainNode | null = null;

  // Continuous 4-layer engine & road rig
  private engineActive = false;
  private currentVehicleId: VehicleId = 'bajaj-turbo';

  // Layer 1: Warm Exhaust Body
  private engineMainOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineSubGain: GainNode | null = null;
  private enginePreShaperGain: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private enginePulseGain: GainNode | null = null;
  private enginePulseOsc: OscillatorNode | null = null;
  private enginePulseDepth: GainNode | null = null;
  private engineOutGain: GainNode | null = null;

  // Layer 2: Mechanical Midrange Intake + Subtle Turbo/Nitro Spool
  private engineIntakeOsc: OscillatorNode | null = null;
  private engineIntakeFilter: BiquadFilterNode | null = null;
  private engineIntakeGain: GainNode | null = null;
  private engineTurbineOsc: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;

  // Layer 3: Continuous Road Rolling + Rain Asphalt Spray
  private roadNoiseSrc: AudioBufferSourceNode | null = null;
  private roadHpFilter: BiquadFilterNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;
  private rainSpraySrc: AudioBufferSourceNode | null = null;
  private rainSprayFilter: BiquadFilterNode | null = null;
  private rainSprayGain: GainNode | null = null;

  // Layer 4: Dual-Layer Tire Skid (Scrub + Damped Squeal) + Wind Rush
  private driftScrubSrc: AudioBufferSourceNode | null = null;
  private driftScrubFilter: BiquadFilterNode | null = null;
  private driftScrubGain: GainNode | null = null;
  private driftSquealSrc: AudioBufferSourceNode | null = null;
  private driftSquealFilter: BiquadFilterNode | null = null;
  private driftSquealGain: GainNode | null = null;
  private windNoiseSrc: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Smoothed continuous telemetry state
  private smoothedRpm = 0.12;
  private smoothedThrottle = 0.0;
  private tunnelBlend = 0;

  // Settings & playback state
  private sfxEnabled = true;
  private musicEnabled = true;
  private paused = false;

  // Warm lookahead groove sequencer
  private musicRunning = false;
  private musicCircuit: CircuitId = 'jakarta-scbd';
  private musicStep = 0;
  private nextNoteTime = 0;
  private musicTimerId: number | null = null;

  // Cue throttling so overlapping props/tokens never flood the mix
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
    if (!this.ctx || !this.engineActive || !this.engineWaves) return;
    const now = this.ctx.currentTime;
    const p = VEHICLE_AUDIO_PROFILES[vehicleId];
    const wave = this.engineWaves[p.archetype];

    this.engineMainOsc?.setPeriodicWave(wave);
    this.engineIntakeOsc?.setPeriodicWave(wave);
    this.engineIntakeOsc?.detune.setTargetAtTime(p.intakeDetuneCents, now, 0.03);
    this.engineSubGain?.gain.setTargetAtTime(p.subWeight, now, 0.04);
    if (this.engineShaper) {
      this.engineShaper.curve = makeWarmTanhCurve(p.tanhDrive);
    }
  }

  public startEngine(vehicleId: VehicleId): void {
    this.currentVehicleId = vehicleId;
    const ctx = this.ensureContext();
    if (!ctx || !this.engineBusGain || !this.engineWaves) return;
    if (this.engineActive) {
      this.setVehicleProfile(vehicleId);
      return;
    }

    const p = VEHICLE_AUDIO_PROFILES[vehicleId];
    const wave = this.engineWaves[p.archetype];
    const now = ctx.currentTime;

    // ------------------------------------------------------------------
    // Layer 1: Warm Exhaust Body (PeriodicWave + sub-octave -> soft tanh -> warm LPF)
    // ------------------------------------------------------------------
    const mainOsc = ctx.createOscillator();
    mainOsc.setPeriodicWave(wave);
    mainOsc.frequency.setValueAtTime(p.baseFreq, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(p.baseFreq * 0.5, now);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(p.subWeight, now);

    // Pre-gain keeps main + sub safely within [-0.95, 0.95] so tanh rounds smoothly without clamping
    const preShaperGain = ctx.createGain();
    preShaperGain.gain.setValueAtTime(0.56, now);

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeWarmTanhCurve(p.tanhDrive);
    shaper.oversample = '2x';

    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'lowpass';
    exhaustFilter.frequency.setValueAtTime(p.filterBase, now);
    exhaustFilter.Q.setValueAtTime(0.85, now);

    // Organic exhaust pulse/flutter modulator (centered around 1.0 before master engineOutGain)
    const pulseGain = ctx.createGain();
    pulseGain.gain.setValueAtTime(1.0, now);

    const pulseOsc = ctx.createOscillator();
    pulseOsc.type = 'sine';
    pulseOsc.frequency.setValueAtTime(p.pulseRateBase, now);

    const pulseDepth = ctx.createGain();
    pulseDepth.gain.setValueAtTime(0.0, now);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.0001, now);

    mainOsc.connect(preShaperGain);
    subOsc.connect(subGain);
    subGain.connect(preShaperGain);
    preShaperGain.connect(shaper);
    shaper.connect(exhaustFilter);
    exhaustFilter.connect(pulseGain);
    pulseOsc.connect(pulseDepth);
    pulseDepth.connect(pulseGain.gain);
    pulseGain.connect(outGain);
    outGain.connect(this.engineBusGain);

    mainOsc.start(now);
    subOsc.start(now);
    pulseOsc.start(now);

    this.engineMainOsc = mainOsc;
    this.engineSubOsc = subOsc;
    this.engineSubGain = subGain;
    this.enginePreShaperGain = preShaperGain;
    this.engineShaper = shaper;
    this.engineFilter = exhaustFilter;
    this.enginePulseGain = pulseGain;
    this.enginePulseOsc = pulseOsc;
    this.enginePulseDepth = pulseDepth;
    this.engineOutGain = outGain;

    // ------------------------------------------------------------------
    // Layer 2: Mechanical Midrange Intake + Subtle Turbo/Boost Spool
    // ------------------------------------------------------------------
    const intakeOsc = ctx.createOscillator();
    intakeOsc.setPeriodicWave(wave);
    intakeOsc.frequency.setValueAtTime(p.baseFreq * p.intakeRatio, now);
    intakeOsc.detune.setValueAtTime(p.intakeDetuneCents, now);

    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.setValueAtTime(p.intakeFreqBase, now);
    intakeFilter.Q.setValueAtTime(0.9, now);

    const intakeGain = ctx.createGain();
    intakeGain.gain.setValueAtTime(0.0001, now);

    intakeOsc.connect(intakeFilter);
    intakeFilter.connect(intakeGain);
    intakeGain.connect(this.engineBusGain);
    intakeOsc.start(now);

    this.engineIntakeOsc = intakeOsc;
    this.engineIntakeFilter = intakeFilter;
    this.engineIntakeGain = intakeGain;

    const turbineOsc = ctx.createOscillator();
    turbineOsc.type = 'sine';
    turbineOsc.frequency.setValueAtTime(520, now);

    const turbineGain = ctx.createGain();
    turbineGain.gain.setValueAtTime(0.0001, now);

    turbineOsc.connect(turbineGain);
    turbineGain.connect(this.engineBusGain);
    turbineOsc.start(now);

    this.engineTurbineOsc = turbineOsc;
    this.turbineGain = turbineGain;

    // ------------------------------------------------------------------
    // Layer 3: Continuous Road/Tire Rolling Noise + Rain Wet-Asphalt Spray
    // ------------------------------------------------------------------
    if (this.pinkNoiseBuffer) {
      const roadSrc = ctx.createBufferSource();
      roadSrc.buffer = this.pinkNoiseBuffer;
      roadSrc.loop = true;

      const roadHp = ctx.createBiquadFilter();
      roadHp.type = 'highpass';
      roadHp.frequency.setValueAtTime(52, now);

      const roadFilter = ctx.createBiquadFilter();
      roadFilter.type = 'lowpass';
      roadFilter.frequency.setValueAtTime(150, now);
      roadFilter.Q.setValueAtTime(0.75, now);

      const roadGain = ctx.createGain();
      roadGain.gain.setValueAtTime(0.0001, now);

      roadSrc.connect(roadHp);
      roadHp.connect(roadFilter);
      roadFilter.connect(roadGain);
      roadGain.connect(this.engineBusGain);
      roadSrc.start(now);

      this.roadNoiseSrc = roadSrc;
      this.roadHpFilter = roadHp;
      this.roadFilter = roadFilter;
      this.roadGain = roadGain;

      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this.pinkNoiseBuffer;
      rainSrc.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.setValueAtTime(2200, now);
      rainFilter.Q.setValueAtTime(0.9, now);

      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0.0001, now);

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(this.engineBusGain);
      rainSrc.start(now);

      this.rainSpraySrc = rainSrc;
      this.rainSprayFilter = rainFilter;
      this.rainSprayGain = rainGain;

      // ------------------------------------------------------------------
      // Layer 4: Dual-Layer Tire Skid (Warm Scrub + Damped Squeal) & Wind Rush
      // ------------------------------------------------------------------
      const scrubSrc = ctx.createBufferSource();
      scrubSrc.buffer = this.pinkNoiseBuffer;
      scrubSrc.loop = true;

      const scrubFilter = ctx.createBiquadFilter();
      scrubFilter.type = 'bandpass';
      scrubFilter.frequency.setValueAtTime(920, now);
      scrubFilter.Q.setValueAtTime(1.5, now);

      const scrubGain = ctx.createGain();
      scrubGain.gain.setValueAtTime(0.0001, now);

      scrubSrc.connect(scrubFilter);
      scrubFilter.connect(scrubGain);
      scrubGain.connect(this.engineBusGain);
      scrubSrc.start(now);

      this.driftScrubSrc = scrubSrc;
      this.driftScrubFilter = scrubFilter;
      this.driftScrubGain = scrubGain;

      const squealSrc = ctx.createBufferSource();
      squealSrc.buffer = this.pinkNoiseBuffer;
      squealSrc.loop = true;

      const squealFilter = ctx.createBiquadFilter();
      squealFilter.type = 'bandpass';
      squealFilter.frequency.setValueAtTime(1680, now);
      squealFilter.Q.setValueAtTime(5.2, now);

      const squealGain = ctx.createGain();
      squealGain.gain.setValueAtTime(0.0001, now);

      squealSrc.connect(squealFilter);
      squealFilter.connect(squealGain);
      squealGain.connect(this.engineBusGain);
      squealSrc.start(now);

      this.driftSquealSrc = squealSrc;
      this.driftSquealFilter = squealFilter;
      this.driftSquealGain = squealGain;

      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.pinkNoiseBuffer;
      windSrc.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.setValueAtTime(340, now);
      windFilter.Q.setValueAtTime(0.85, now);

      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0.0001, now);

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.engineBusGain);
      windSrc.start(now);

      this.windNoiseSrc = windSrc;
      this.windFilter = windFilter;
      this.windGain = windGain;
    }

    this.smoothedRpm = 0.12;
    this.smoothedThrottle = 0.0;
    this.engineActive = true;
  }

  public stopEngine(): void {
    if (!this.engineActive) return;

    const sources: Array<AudioScheduledSourceNode | null> = [
      this.engineMainOsc,
      this.engineSubOsc,
      this.enginePulseOsc,
      this.engineIntakeOsc,
      this.engineTurbineOsc,
      this.roadNoiseSrc,
      this.rainSpraySrc,
      this.driftScrubSrc,
      this.driftSquealSrc,
      this.windNoiseSrc,
    ];
    for (const src of sources) {
      if (!src) continue;
      try {
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        src.disconnect();
      } catch {
        // Ignore already-disconnected source
      }
    }

    const gainsAndFilters: Array<AudioNode | null> = [
      this.engineSubGain,
      this.enginePreShaperGain,
      this.engineShaper,
      this.engineFilter,
      this.enginePulseGain,
      this.enginePulseDepth,
      this.engineOutGain,
      this.engineIntakeFilter,
      this.engineIntakeGain,
      this.turbineGain,
      this.roadHpFilter,
      this.roadFilter,
      this.roadGain,
      this.rainSprayFilter,
      this.rainSprayGain,
      this.driftScrubFilter,
      this.driftScrubGain,
      this.driftSquealFilter,
      this.driftSquealGain,
      this.windFilter,
      this.windGain,
    ];
    for (const node of gainsAndFilters) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected node
      }
    }

    this.engineMainOsc = null;
    this.engineSubOsc = null;
    this.engineSubGain = null;
    this.enginePreShaperGain = null;
    this.engineShaper = null;
    this.engineFilter = null;
    this.enginePulseGain = null;
    this.enginePulseOsc = null;
    this.enginePulseDepth = null;
    this.engineOutGain = null;
    this.engineIntakeOsc = null;
    this.engineIntakeFilter = null;
    this.engineIntakeGain = null;
    this.engineTurbineOsc = null;
    this.turbineGain = null;
    this.roadNoiseSrc = null;
    this.roadHpFilter = null;
    this.roadFilter = null;
    this.roadGain = null;
    this.rainSpraySrc = null;
    this.rainSprayFilter = null;
    this.rainSprayGain = null;
    this.driftScrubSrc = null;
    this.driftScrubFilter = null;
    this.driftScrubGain = null;
    this.driftSquealSrc = null;
    this.driftSquealFilter = null;
    this.driftSquealGain = null;
    this.windNoiseSrc = null;
    this.windFilter = null;
    this.windGain = null;
    this.engineActive = false;
  }

  public silenceContinuousEngine(): void {
    if (!this.ctx || !this.engineActive) return;
    const now = this.ctx.currentTime;
    this.engineOutGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.engineIntakeGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.turbineGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.roadGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.rainSprayGain?.gain.setTargetAtTime(0.0001, now, 0.05);
    this.driftScrubGain?.gain.setTargetAtTime(0.0001, now, 0.04);
    this.driftSquealGain?.gain.setTargetAtTime(0.0001, now, 0.04);
    this.windGain?.gain.setTargetAtTime(0.0001, now, 0.05);
  }

  /**
   * Update continuous multi-layer combustion engine, road/tire rolling noise, rain spray,
   * dual-layer drift skid, high-speed wind rush, and smooth concrete tunnel acoustics.
   */
  public updateEngine(
    player: VehicleSimState | null,
    dt: number,
    isRacing: boolean,
    weatherId?: WeatherId,
  ): void {
    if (!this.ctx || !this.engineActive || !player) return;
    if (this.paused || !this.sfxEnabled) {
      this.silenceContinuousEngine();
      return;
    }

    if (player.vehicleId !== this.currentVehicleId) {
      this.setVehicleProfile(player.vehicleId);
    }

    const safeDt = clamp(dt, 0.001, 0.1);
    const now = this.ctx.currentTime;
    const p = VEHICLE_AUDIO_PROFILES[player.vehicleId];

    const speedKmh = Math.abs(player.speedMs) * 3.6;
    const speedNorm = clamp(speedKmh / 180, 0, 1.4);
    const fireBoost =
      player.fireTier * 0.045 +
      (player.nitroMode === 'shockwave' ? 0.12 : player.nitroMode !== 'none' ? 0.07 : 0);

    // Live throttle telemetry (with smooth fallback when omitted)
    const rawThrottle =
      player.throttle !== undefined
        ? clamp(player.throttle, 0, 1)
        : isRacing
          ? clamp(speedKmh / 95 + (player.nitroMode !== 'none' ? 0.35 : 0), 0.14, 1.0)
          : 0;

    // Live RPM telemetry (with realistic stepped gearbox / CVT fallback when omitted)
    let targetRpm: number;
    if (isRacing) {
      const baseRpm =
        player.rpm01 !== undefined
          ? clamp(player.rpm01, 0.05, 1.2)
          : computeFallbackRpm01(speedKmh, p.isCvt);
      const airborneRev = player.grounded ? 0 : 0.09 * Math.max(0.3, rawThrottle);
      targetRpm = clamp(baseRpm + airborneRev + fireBoost, 0.08, 1.22);
    } else {
      // Warm realistic idle purr during preview & countdown (flares smoothly if revving throttle!)
      const idleWander = Math.sin(now * 2.9) * 0.012 + Math.sin(now * 6.1) * 0.006;
      targetRpm = clamp(0.09 + idleWander + rawThrottle * 0.48, 0.06, 0.72);
    }

    // Mechanical inertia smoothing (revs climb quickly on load, settle smoothly on lift-off)
    const rpmRate = targetRpm > this.smoothedRpm ? 14 : 9;
    this.smoothedRpm += (targetRpm - this.smoothedRpm) * clamp(safeDt * rpmRate, 0, 1);
    const thrRate = rawThrottle > this.smoothedThrottle ? 14 : 10;
    this.smoothedThrottle += (rawThrottle - this.smoothedThrottle) * clamp(safeDt * thrRate, 0, 1);

    const rpm = this.smoothedRpm;
    const thr = this.smoothedThrottle;

    // ------------------------------------------------------------------
    // Layer 1: Warm Exhaust Body
    // ------------------------------------------------------------------
    const gear = player.gear ?? 1;
    // Slight low-end acoustic fullness in higher gears
    const gearBodyTrim = 1.0 - clamp((gear - 1) * 0.018, 0, 0.08);
    const mainFreq = (p.baseFreq + (p.maxFreq - p.baseFreq) * rpm) * gearBodyTrim;

    // Warm muffler low-pass opens dynamically with throttle load & RPM
    const filterOpen = clamp(rpm * 0.62 + thr * 0.38 + fireBoost * 0.5, 0, 1.2);
    const filterFreq =
      (p.filterBase + (p.filterMax - p.filterBase) * filterOpen) * (1 - this.tunnelBlend * 0.14);

    this.engineMainOsc?.frequency.setTargetAtTime(mainFreq, now, 0.03);
    this.engineSubOsc?.frequency.setTargetAtTime(mainFreq * 0.5, now, 0.03);
    this.engineFilter?.frequency.setTargetAtTime(Math.max(160, filterFreq), now, 0.04);

    const baseLevel = isRacing
      ? p.volume * (0.42 + thr * 0.36 + clamp(rpm, 0, 1) * 0.24)
      : p.volume * (0.28 + thr * 0.34);
    this.engineOutGain?.gain.setTargetAtTime(Math.max(0.0001, baseLevel), now, 0.045);

    // Organic 2-stroke pop-pop / diesel idle flutter (strongest at idle, smooths out at high rev)
    const pulseRate = p.pulseRateBase + (p.pulseRateMax - p.pulseRateBase) * clamp(rpm, 0, 1.1);
    const pulseDepth =
      p.pulseDepthIdle + (p.pulseDepthLoad - p.pulseDepthIdle) * clamp(rpm * 0.8 + thr * 0.35, 0, 1);
    this.enginePulseOsc?.frequency.setTargetAtTime(pulseRate, now, 0.05);
    this.enginePulseDepth?.gain.setTargetAtTime(pulseDepth, now, 0.05);

    // ------------------------------------------------------------------
    // Layer 2: Mechanical Midrange Intake + Subtle Turbo/Boost Spool
    // ------------------------------------------------------------------
    const intakeFreq = mainFreq * p.intakeRatio;
    const intakeFormant = p.intakeFreqBase + (p.intakeFreqMax - p.intakeFreqBase) * clamp(rpm * 0.7 + thr * 0.35, 0, 1);
    const intakeLevel = isRacing
      ? p.volume * p.intakeWeight * (0.25 + thr * 0.75) * (0.55 + rpm * 0.55)
      : p.volume * p.intakeWeight * (0.18 + thr * 0.65);

    this.engineIntakeOsc?.frequency.setTargetAtTime(intakeFreq, now, 0.03);
    this.engineIntakeFilter?.frequency.setTargetAtTime(clamp(intakeFormant, 280, 1050), now, 0.045);
    this.engineIntakeGain?.gain.setTargetAtTime(Math.max(0.0001, intakeLevel), now, 0.045);

    // Subtle turbo whistle (diesel trucks under load) OR high-tier nitro/fire turbine hum
    let turbineLevel = 0.0001;
    let turbineFreq = 540 + rpm * 520;
    if (isRacing && p.hasTurbo && thr > 0.45 && rpm > 0.42) {
      const spool = clamp((thr - 0.45) / 0.55, 0, 1) * clamp((rpm - 0.42) / 0.58, 0, 1);
      turbineLevel = Math.max(turbineLevel, spool * 0.022);
      turbineFreq = 780 + spool * 620;
    }
    if (isRacing && (player.fireTier >= 2 || player.nitroMode !== 'none')) {
      const boostHum =
        0.016 +
        player.fireTier * 0.007 +
        (player.nitroMode === 'shockwave' ? 0.022 : player.nitroMode !== 'none' ? 0.01 : 0);
      turbineLevel = Math.max(turbineLevel, boostHum);
      turbineFreq = 460 + speedNorm * 340 + player.fireTier * 85;
    }
    this.engineTurbineOsc?.frequency.setTargetAtTime(turbineFreq, now, 0.05);
    this.turbineGain?.gain.setTargetAtTime(turbineLevel, now, 0.06);

    // ------------------------------------------------------------------
    // Layer 3: Continuous Road/Tire Rolling Noise + Rain Asphalt Spray
    // ------------------------------------------------------------------
    if (this.roadGain && this.roadFilter) {
      const rollNorm = clamp(speedKmh / 160, 0, 1.3);
      const roadLevel =
        player.grounded && speedKmh > 2
          ? Math.pow(rollNorm, 1.1) * 0.21
          : 0.0001;
      const roadCutoff = 140 + clamp(rollNorm, 0, 1.2) * 320; // 140 -> 480 Hz
      this.roadGain.gain.setTargetAtTime(Math.max(0.0001, roadLevel), now, 0.05);
      this.roadFilter.frequency.setTargetAtTime(clamp(roadCutoff, 140, 480), now, 0.05);
    }

    if (this.rainSprayGain && this.rainSprayFilter) {
      if (weatherId === 'rain') {
        const sprayNorm = clamp((speedKmh - 8) / 152, 0, 1.2);
        const ambientRain = 0.011;
        const tireSpray = player.grounded ? sprayNorm * 0.072 : 0.006;
        this.rainSprayGain.gain.setTargetAtTime(ambientRain + tireSpray, now, 0.07);
        this.rainSprayFilter.frequency.setTargetAtTime(1850 + clamp(sprayNorm, 0, 1.1) * 1250, now, 0.07);
      } else {
        this.rainSprayGain.gain.setTargetAtTime(0.0001, now, 0.12);
      }
    }

    // ------------------------------------------------------------------
    // Layer 4: Dual-Layer Tire Skid (Scrub + Damped Squeal) & Wind Rush
    // ------------------------------------------------------------------
    if (this.driftScrubGain && this.driftScrubFilter && this.driftSquealGain && this.driftSquealFilter) {
      const latSlip = Math.abs(player.latSlipMs ?? 0);
      const slipFromTelemetry = clamp((latSlip - 2.6) / 10.5, 0, 1.0);
      const slipFromDrift = player.drifting
        ? 0.42 + player.driftStage * 0.16 + player.driftGauge * 0.18
        : 0;
      const skidIntensity =
        isRacing && player.grounded && speedKmh > 26
          ? clamp(Math.max(slipFromTelemetry, slipFromDrift), 0, 1.1)
          : 0;

      // Wet tarmac reduces dry rubber squeal slightly while keeping scrub tactile
      const rainSquealDamp = weatherId === 'rain' ? 0.65 : 1.0;

      const scrubLevel = skidIntensity > 0.02 ? skidIntensity * 0.095 : 0.0001;
      const scrubFreq = 760 + skidIntensity * 340 + player.driftStage * 65;

      const squealIntensity = Math.max(0, skidIntensity - 0.16);
      const squealLevel = squealIntensity > 0.02 ? squealIntensity * 0.048 * rainSquealDamp : 0.0001;
      const squealFreq = 1560 + player.driftStage * 110 + clamp(latSlip * 12, 0, 180);

      this.driftScrubGain.gain.setTargetAtTime(scrubLevel, now, 0.04);
      this.driftScrubFilter.frequency.setTargetAtTime(clamp(scrubFreq, 750, 1250), now, 0.05);

      this.driftSquealGain.gain.setTargetAtTime(squealLevel, now, 0.045);
      this.driftSquealFilter.frequency.setTargetAtTime(clamp(squealFreq, 1550, 1950), now, 0.05);
    }

    if (this.windGain && this.windFilter) {
      const highSpeedWind = clamp((speedKmh - 75) / 145, 0, 1.35) * 0.105;
      const airLift = !player.grounded && speedKmh > 30 ? 0.06 : 0;
      const windLevel = isRacing ? Math.max(0.0001, highSpeedWind + airLift) : 0.0001;
      const windFreq = 280 + clamp((speedKmh - 60) / 160, 0, 1.2) * 420 + (player.grounded ? 0 : 80);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.075);
      this.windFilter.frequency.setTargetAtTime(clamp(windFreq, 280, 780), now, 0.075);
    }

    // ------------------------------------------------------------------
    // Zone Acoustics: Smooth Concrete Tunnel Reverb & Slapback
    // ------------------------------------------------------------------
    const targetTunnel = player.inTunnel ? 1 : 0;
    this.tunnelBlend += (targetTunnel - this.tunnelBlend) * Math.min(1, safeDt * 6.0);
    if (this.tunnelWetGain && this.dryBus) {
      this.tunnelWetGain.gain.setTargetAtTime(0.015 + this.tunnelBlend * 0.56, now, 0.08);
      this.dryBus.gain.setTargetAtTime(1.0 - this.tunnelBlend * 0.14, now, 0.08);
    }
  }

  public startMusic(circuitId: CircuitId): void {
    const circuitChanged = this.musicCircuit !== circuitId;
    this.musicCircuit = circuitId;
    const ctx = this.ensureContext();
    if (!ctx) return;

    // Tempo-lock subtle stereo echo to the active circuit's BPM (122 vs 126 BPM)
    const bpm = circuitId === 'surabaya-tunjungan' ? 126 : 122;
    const beatSec = 60 / bpm;
    const now = ctx.currentTime;
    this.musicDelayL?.delayTime.setTargetAtTime(beatSec * 0.75, now, 0.05);
    this.musicDelayR?.delayTime.setTargetAtTime(beatSec * 0.5, now, 0.05);

    if (this.musicRunning) {
      if (circuitChanged) {
        this.musicStep = 0;
      }
      return;
    }
    this.musicRunning = true;
    this.musicStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;
    this.musicTimerId = window.setInterval(() => this.scheduleMusicSteps(), 45);
  }

  public stopMusic(): void {
    this.musicRunning = false;
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
  }

  /**
   * Play any of the 27 crisp, warm, procedurally synthesized SFX cues.
   */
  public playCue(cue: AudioCueEvent): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const nowMs = performance.now();
    const minGapMs =
      cue.kind === 'prop-smash' || cue.kind === 'token-pickup'
        ? 55
        : cue.kind === 'gear-shift'
          ? 120
          : 28;
    const last = this.lastCueTimes.get(cue.kind) ?? 0;
    if (nowMs - last < minGapMs) return;
    this.lastCueTimes.set(cue.kind, nowMs);

    const t = ctx.currentTime;
    const intensity = clamp(cue.intensity ?? 1.0, 0.25, 1.5);
    const pitch = clamp(cue.pitch ?? 1.0, 0.5, 2.0);

    switch (cue.kind) {
      case 'countdown-beep':
        // Clean motorsport start-light harmonic ping (warm sine + soft triangle overtone)
        this.playFilteredTone(t, 520 * pitch, 520 * pitch, 0.19, 'sine', 0.22 * intensity, 2400);
        this.playFilteredTone(t, 1040 * pitch, 1032 * pitch, 0.11, 'triangle', 0.075 * intensity, 2200);
        break;

      case 'countdown-go':
        // Uplifting warm brass/synth chord + crisp punchy sub launch thump!
        this.playWarmChord(
          t,
          [523.25, 659.25, 783.99, 987.77, 1174.66],
          0.56,
          'brass',
          0.11 * intensity,
          3000,
          true,
        );
        this.playSubDrop(t, 145, 48, 0.28, 0.28 * intensity);
        break;

      case 'gear-shift':
        // Subtle, satisfying muffled exhaust shift pop / lift-off burble
        this.playGearShiftBurble(t, intensity, pitch);
        break;

      case 'hop':
        // Crisp pneumatic suspension hop
        this.playFilteredTone(t, 170 * pitch, 390 * pitch, 0.11, 'triangle', 0.19 * intensity, 1600);
        this.playNoiseBurst(t, 0.06, 620, 1.2, 0.07 * intensity, 'pink');
        break;

      case 'drift-stage-1':
        // Clean warm boost chime + gentle turbo flutter whoosh
        this.playWarmChord(t, [523.25, 659.25], 0.24, 'bell', 0.14 * intensity, 3200, false);
        this.playSweepNoise(t, 0.1, 720, 1380, 1.4, 0.08 * intensity, 'pink');
        break;

      case 'drift-stage-2':
        this.playWarmChord(t, [659.25, 830.61, 987.77], 0.3, 'bell', 0.12 * intensity, 3500, true);
        this.playSweepNoise(t, 0.13, 860, 1750, 1.4, 0.1 * intensity, 'pink');
        break;

      case 'drift-stage-3':
        this.playWarmChord(t, [783.99, 987.77, 1174.66, 1567.98], 0.42, 'bell', 0.11 * intensity, 4000, true);
        this.playSubDrop(t, 150, 56, 0.2, 0.2 * intensity);
        this.playSweepNoise(t, 0.16, 980, 2200, 1.3, 0.12 * intensity, 'pink');
        break;

      case 'nitro-yellow':
        // Rich jet-turbine filtered noise whoosh + warm sub-bass swell (ZERO clipped sawtooth!)
        this.playSweepNoise(t, 0.42, 420, 1550, 1.1, 0.21 * intensity, 'pink');
        this.playSubSwell(t, 88, 152, 74, 0.36, 0.22 * intensity);
        break;

      case 'nitro-perfect':
        // Silky high-energy turbine whoosh + warm shimmering chime + tight sub swell
        this.playSweepNoise(t, 0.44, 620, 2300, 1.1, 0.2 * intensity, 'pink');
        this.playSubSwell(t, 96, 172, 82, 0.34, 0.22 * intensity);
        this.playWarmChord(t, [587.33, 880, 1174.66, 1479.98], 0.4, 'bell', 0.11 * intensity, 3900, true);
        break;

      case 'nitro-shockwave':
        // Cinematic sub-bass drop + warm brass swell + deep turbine roar
        this.playSubDrop(t, 168, 30, 0.58, 0.4 * intensity);
        this.playWarmChord(t, [293.66, 440, 587.33, 880], 0.62, 'brass', 0.11 * intensity, 2900, true);
        this.playSweepNoise(t, 0.58, 340, 1850, 0.85, 0.26 * intensity, 'pink');
        break;

      case 'stunt-trick':
        this.playFilteredTone(t, 440 * pitch, 880 * pitch, 0.14, 'triangle', 0.15 * intensity, 2800);
        this.playFilteredTone(t + 0.05, 660 * pitch, 1320 * pitch, 0.14, 'sine', 0.13 * intensity, 3200);
        break;

      case 'stunt-land':
        // Deep punchy suspension thud + warm landing chord
        this.playSubDrop(t, 118, 42, 0.2, 0.28 * intensity);
        this.playNoiseBurst(t, 0.09, 360, 0.9, 0.16 * intensity, 'pink');
        this.playWarmChord(t + 0.02, [523.25, 783.99, 1046.5], 0.34, 'rhodes', 0.12 * intensity, 3200, true);
        break;

      case 'item-pickup':
        // Warm glossy pickup chime (no harsh square wave!)
        this.playWaveTone(t, 523.25, 659.25, 0.09, 'bell', 0.15 * intensity, 3200);
        this.playWaveTone(t + 0.065, 659.25, 987.77, 0.11, 'bell', 0.15 * intensity, 3500);
        this.playWaveTone(t + 0.13, 987.77, 1318.5, 0.17, 'bell', 0.16 * intensity, 3800);
        break;

      case 'token-pickup':
        // Crisp glassy coin/token ping
        this.playFilteredTone(t, 987.77 * pitch, 1318.5 * pitch, 0.075, 'sine', 0.13 * intensity, 3600);
        this.playFilteredTone(t + 0.05, 1318.5 * pitch, 1760 * pitch, 0.12, 'triangle', 0.11 * intensity, 3600);
        break;

      case 'gas-melon-launch':
        // Metallic green 3kg LPG cylinder clink + pressurized gas valve hiss + warm whoosh
        this.playFilteredTone(t, 1480, 1360, 0.07, 'sine', 0.13 * intensity, 3400);
        this.playFilteredTone(t + 0.012, 2240, 2060, 0.075, 'triangle', 0.09 * intensity, 3400);
        this.playSweepNoise(t + 0.025, 0.3, 2400, 1450, 1.8, 0.17 * intensity, 'pink');
        this.playWaveTone(t + 0.03, 220, 560, 0.24, 'brass', 0.11 * intensity, 1600);
        break;

      case 'gas-melon-boom':
        // Punchy warm comic BHOOM!
        this.playSubDrop(t, 148, 28, 0.54, 0.42 * intensity);
        this.playSweepNoise(t, 0.48, 420, 110, 0.7, 0.34 * intensity, 'brown');
        this.playNoiseBurst(t, 0.15, 1350, 1.0, 0.2 * intensity, 'pink');
        break;

      case 'tahu-throw':
        this.playFilteredTone(t, 240, 620, 0.11, 'sine', 0.18 * intensity, 2200);
        this.playNoiseBurst(t, 0.12, 2200, 1.8, 0.11 * intensity, 'pink');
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
        this.playNoiseBurst(t, 0.11, 1150 * pitch, 1.2, 0.16 * intensity, 'pink');
        this.playFilteredTone(t, 250 * pitch, 98 * pitch, 0.09, 'triangle', 0.15 * intensity, 1100);
        break;

      case 'takedown':
        this.playSubDrop(t, 162, 34, 0.42, 0.36 * intensity);
        this.playNoiseBurst(t, 0.22, 980, 1.0, 0.22 * intensity, 'pink');
        this.playWarmChord(t + 0.04, [440, 554.37, 659.25, 880], 0.38, 'brass', 0.12 * intensity, 2900, true);
        break;

      case 'bump':
        // Deep punchy suspension / bumper thud
        this.playSubDrop(t, 112 * pitch, 44 * pitch, 0.13, 0.24 * intensity);
        this.playNoiseBurst(t, 0.075, 340, 1.0, 0.15 * intensity, 'pink');
        break;

      case 'paper-popup':
        // Clean modern subtle UI wooden/glass click (25ms)
        this.playFilteredTone(t, 680 * pitch, 420 * pitch, 0.024, 'sine', 0.11 * intensity, 2200);
        this.playNoiseBurst(t, 0.02, 2400, 2.2, 0.065 * intensity, 'pink');
        break;

      case 'lap-complete':
        this.playWaveTone(t, 587.33, 587.33, 0.11, 'bell', 0.16 * intensity, 3400);
        this.playWaveTone(t + 0.09, 783.99, 783.99, 0.11, 'bell', 0.16 * intensity, 3400);
        this.playWarmChord(t + 0.18, [880, 1108.73, 1318.5], 0.44, 'rhodes', 0.12 * intensity, 3600, true);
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
    this.pinkNoiseBuffer = null;
    this.brownNoiseBuffer = null;
    this.whiteNoiseBuffer = null;
    this.engineWaves = null;
    this.rhodesWave = null;
    this.warmBassWave = null;
    this.warmBrassWave = null;
    this.bellWave = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.sfxRoomSend = null;
    this.engineBusGain = null;
    this.musicGain = null;
    this.musicPreBus = null;
    this.musicEchoSend = null;
    this.musicDelayL = null;
    this.musicDelayR = null;
    this.dryBus = null;
    this.tunnelSend = null;
    this.tunnelWetGain = null;
  }

  // ============================================================================
  // AUDIO GRAPH INITIALIZATION
  // ============================================================================

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Pre-generate seamless noise buffers
      this.pinkNoiseBuffer = createPinkNoiseBuffer(ctx, 3.0);
      this.brownNoiseBuffer = createBrownNoiseBuffer(ctx, 3.0);
      this.whiteNoiseBuffer = createWhiteNoiseBuffer(ctx, 1.8);

      // Craft custom band-limited additive PeriodicWaves (natural exponential harmonic rolloff!)
      this.engineWaves = {
        // Warm plucky 2-stroke Bajaj exhaust (asymmetrical phase gives authentic pop-pop body)
        'two-stroke': buildPeriodicWave(
          ctx,
          [0, 1.0, 0.56, 0.42, 0.24, 0.18, 0.1, 0.055, 0.028, 0.012, 0.005],
          [0, 0, 0.14, -0.08, 0.06, -0.04, 0.02, 0, 0, 0, 0],
        ),
        // Balanced Inline-4 firing harmonics (strong 1st & 2nd, smooth warm decay above 6th)
        'inline-four': buildPeriodicWave(
          ctx,
          [0, 0.88, 1.0, 0.44, 0.32, 0.16, 0.095, 0.05, 0.025, 0.012, 0.005],
          [0, 0, 0.05, 0, -0.04, 0, 0.015, 0, 0, 0, 0],
        ),
        // Silky single-cylinder scooter CVT purr (quick rolloff above 5th — zero buzz)
        'scooter-cvt': buildPeriodicWave(
          ctx,
          [0, 1.0, 0.66, 0.34, 0.16, 0.08, 0.038, 0.016, 0.006],
        ),
        // Deep chesty turbo-diesel / V6 truck growl
        'turbo-diesel': buildPeriodicWave(
          ctx,
          [0, 1.0, 0.82, 0.54, 0.32, 0.18, 0.1, 0.052, 0.024, 0.01, 0.004],
          [0, 0, -0.08, 0.06, -0.04, 0.02, 0, 0, 0, 0, 0],
        ),
      };

      // Warm Rhodes electric piano wave (velvety fundamental + soft tine overtones)
      this.rhodesWave = buildPeriodicWave(ctx, [0, 1.0, 0.34, 0.14, 0.055, 0.035, 0.015, 0.01]);
      // Round flatwound muted bass wave
      this.warmBassWave = buildPeriodicWave(ctx, [0, 1.0, 0.52, 0.22, 0.08, 0.03, 0.01]);
      // Warm acoustic brass / air-horn wave (rich 1..6 harmonics, smooth high rolloff)
      this.warmBrassWave = buildPeriodicWave(
        ctx,
        [0, 0.92, 1.0, 0.72, 0.48, 0.3, 0.18, 0.095, 0.048, 0.022, 0.01],
      );
      // Clean warm chime / marimba-bell wave
      this.bellWave = buildPeriodicWave(ctx, [0, 1.0, 0.28, 0.12, 0.07, 0.025, 0.01]);

      const now = ctx.currentTime;

      // Gentle musical glue compressor on master output
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, now);
      compressor.knee.setValueAtTime(18, now);
      compressor.ratio.setValueAtTime(3.6, now);
      compressor.attack.setValueAtTime(0.008, now);
      compressor.release.setValueAtTime(0.18, now);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.86, now);

      // Dry + Concrete Tunnel Acoustics buses
      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(1.0, now);

      const tunnelSend = ctx.createGain();
      tunnelSend.gain.setValueAtTime(1.0, now);

      const tunnelWetGain = ctx.createGain();
      tunnelWetGain.gain.setValueAtTime(0.015, now);

      const tunnelConvolver = ctx.createConvolver();
      tunnelConvolver.buffer = createTunnelImpulseBuffer(ctx);

      const slapDelay = ctx.createDelay(0.25);
      slapDelay.delayTime.setValueAtTime(0.062, now);

      const slapFeedback = ctx.createGain();
      slapFeedback.gain.setValueAtTime(0.24, now);

      const tunnelTone = ctx.createBiquadFilter();
      tunnelTone.type = 'bandpass';
      tunnelTone.frequency.setValueAtTime(840, now);
      tunnelTone.Q.setValueAtTime(0.65, now);

      tunnelSend.connect(tunnelConvolver);
      tunnelConvolver.connect(tunnelWetGain);

      tunnelSend.connect(slapDelay);
      slapDelay.connect(tunnelTone);
      tunnelTone.connect(slapFeedback);
      slapFeedback.connect(slapDelay);
      tunnelTone.connect(tunnelWetGain);

      // Subtle outdoor room reverb for horns & celebratory fanfare
      const sfxRoomSend = ctx.createGain();
      sfxRoomSend.gain.setValueAtTime(0.26, now);
      const roomConvolver = ctx.createConvolver();
      roomConvolver.buffer = createOutdoorRoomImpulseBuffer(ctx);
      sfxRoomSend.connect(roomConvolver);

      // Engine bus with gentle top-end air smoothing (eliminates any harsh upper hiss)
      const engineBusGain = ctx.createGain();
      const engineTrimFilter = ctx.createBiquadFilter();
      engineTrimFilter.type = 'lowpass';
      engineTrimFilter.frequency.setValueAtTime(6200, now);
      engineTrimFilter.Q.setValueAtTime(0.5, now);

      const sfxGain = ctx.createGain();
      roomConvolver.connect(sfxGain);

      sfxGain.connect(dryBus);
      sfxGain.connect(tunnelSend);

      engineBusGain.connect(engineTrimFilter);
      engineTrimFilter.connect(dryBus);
      engineTrimFilter.connect(tunnelSend);

      // Dedicated Warm Music Bus (smooth low-pass + subtle warm stereo echo)
      const musicPreBus = ctx.createGain();
      musicPreBus.gain.setValueAtTime(1.0, now);

      const musicLowpass = ctx.createBiquadFilter();
      musicLowpass.type = 'lowpass';
      musicLowpass.frequency.setValueAtTime(5400, now);
      musicLowpass.Q.setValueAtTime(0.55, now);

      const musicWarmth = ctx.createBiquadFilter();
      musicWarmth.type = 'lowshelf';
      musicWarmth.frequency.setValueAtTime(175, now);
      musicWarmth.gain.setValueAtTime(2.0, now);

      const musicEchoSend = ctx.createGain();
      musicEchoSend.gain.setValueAtTime(0.22, now);

      // Warm tempo-synced stereo echo (L: dotted 8th, R: 8th) for lush Rhodes/hook depth
      const musicDelayL = ctx.createDelay(0.6);
      musicDelayL.delayTime.setValueAtTime(0.369, now);
      const musicDelayR = ctx.createDelay(0.6);
      musicDelayR.delayTime.setValueAtTime(0.246, now);

      const musicDelayFilterL = ctx.createBiquadFilter();
      musicDelayFilterL.type = 'lowpass';
      musicDelayFilterL.frequency.setValueAtTime(1950, now);
      musicDelayFilterL.Q.setValueAtTime(0.6, now);

      const musicDelayFilterR = ctx.createBiquadFilter();
      musicDelayFilterR.type = 'lowpass';
      musicDelayFilterR.frequency.setValueAtTime(1850, now);
      musicDelayFilterR.Q.setValueAtTime(0.6, now);

      const musicDelayFbL = ctx.createGain();
      musicDelayFbL.gain.setValueAtTime(0.22, now);
      const musicDelayFbR = ctx.createGain();
      musicDelayFbR.gain.setValueAtTime(0.18, now);

      const musicGain = ctx.createGain();

      musicPreBus.connect(musicLowpass);
      musicLowpass.connect(musicWarmth);
      musicWarmth.connect(musicGain);

      musicEchoSend.connect(musicDelayL);
      musicDelayL.connect(musicDelayFilterL);
      musicDelayFilterL.connect(musicDelayFbL);
      musicDelayFbL.connect(musicDelayL);

      musicEchoSend.connect(musicDelayR);
      musicDelayR.connect(musicDelayFilterR);
      musicDelayFilterR.connect(musicDelayFbR);
      musicDelayFbR.connect(musicDelayR);

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = ctx.createStereoPanner();
        panL.pan.setValueAtTime(-0.48, now);
        const panR = ctx.createStereoPanner();
        panR.pan.setValueAtTime(0.48, now);
        musicDelayFilterL.connect(panL);
        panL.connect(musicGain);
        musicDelayFilterR.connect(panR);
        panR.connect(musicGain);
      } else {
        musicDelayFilterL.connect(musicGain);
        musicDelayFilterR.connect(musicGain);
      }

      musicGain.connect(masterGain);

      dryBus.connect(masterGain);
      tunnelWetGain.connect(masterGain);
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      this.sfxRoomSend = sfxRoomSend;
      this.engineBusGain = engineBusGain;
      this.musicGain = musicGain;
      this.musicPreBus = musicPreBus;
      this.musicEchoSend = musicEchoSend;
      this.musicDelayL = musicDelayL;
      this.musicDelayR = musicDelayR;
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
    const sfxVol = this.sfxEnabled ? (this.paused ? 0.42 : 0.92) : 0.0001;
    const engineVol = this.sfxEnabled && !this.paused ? 0.8 : 0.0001;
    const musicVol = this.musicEnabled ? (this.paused ? 0.1 : 0.28) : 0.0001;

    this.sfxGain.gain.setTargetAtTime(sfxVol, now, 0.04);
    this.engineBusGain.gain.setTargetAtTime(engineVol, now, 0.04);
    this.musicGain.gain.setTargetAtTime(musicVol, now, 0.06);
  }

  // ============================================================================
  // REFINED PROCEDURAL SFX GENERATORS
  // ============================================================================

  /**
   * Subtle, mechanical muffled exhaust pop / lift-off burble on gear shifts.
   */
  private playGearShiftBurble(t: number, intensity: number, pitch: number): void {
    const ctx = this.ctx!;
    // 1. Quick warm low-passed pink-noise exhaust puff
    if (this.pinkNoiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420 * pitch, t);
      filter.frequency.exponentialRampToValueAtTime(145, t + 0.085);
      filter.Q.setValueAtTime(1.1, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.15 * intensity, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain!);
      src.start(t);
      src.stop(t + 0.11);
    }

    // 2. Tiny 60ms muffled sub thump
    this.playSubDrop(t, 95 * pitch, 52, 0.065, 0.15 * intensity);

    // 3. Soft mechanical transmission click
    this.playFilteredTone(t, 440 * pitch, 210 * pitch, 0.026, 'triangle', 0.045 * intensity, 900);
  }

  /**
   * Iconic 6-note Indonesian Klakson Telolet Basuri played through a warm brass formant filter + outdoor room echo!
   */
  private playBasuriHorn(t: number, intensity: number): void {
    const ctx = this.ctx!;
    if (!this.warmBrassWave) return;

    // Classic cheerful 6-note Basuri fanfare (E5 - G#5 - B5 - E6 - C#6 - E6)
    const notes: ReadonlyArray<{ midi: number; offset: number; dur: number }> = [
      { midi: 76, offset: 0.0, dur: 0.095 },
      { midi: 80, offset: 0.1, dur: 0.095 },
      { midi: 83, offset: 0.2, dur: 0.095 },
      { midi: 88, offset: 0.3, dur: 0.135 },
      { midi: 85, offset: 0.445, dur: 0.095 },
      { midi: 88, offset: 0.55, dur: 0.28 },
    ];

    for (const n of notes) {
      const start = t + n.offset;
      const baseFreq = midiToFreq(n.midi);

      // Warm brass air-horn formant chain (low-pass + brass bell presence)
      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.setValueAtTime(1180, start);
      formant.Q.setValueAtTime(1.5, start);
      formant.gain.setValueAtTime(4.0, start);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2450, start);
      lp.Q.setValueAtTime(0.8, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.16 * intensity, start + 0.018);
      gain.gain.setValueAtTime(0.145 * intensity, start + n.dur * 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur + 0.02);

      // Pair of softly detuned warm brass voices with realistic air-valve pitch scoop
      for (const detune of [-5.5, 5.5]) {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(this.warmBrassWave);
        osc.frequency.setValueAtTime(baseFreq * 0.968, start);
        osc.frequency.exponentialRampToValueAtTime(baseFreq, start + 0.022);
        osc.detune.setValueAtTime(detune, start);
        osc.connect(formant);
        osc.start(start);
        osc.stop(start + n.dur + 0.04);
      }

      formant.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain!);
      if (this.sfxRoomSend) {
        gain.connect(this.sfxRoomSend);
      }
    }
  }

  /**
   * Warm horn-filtered Indonesian Patwal TOT-TOT WUK-WUK Strobo siren (no harsh unfiltered square/saw).
   */
  private playStroboSiren(t: number, intensity: number): void {
    const ctx = this.ctx!;
    if (!this.warmBrassWave) return;

    // TOT-TOT horn double tap
    this.playWaveTone(t, 640, 640, 0.09, 'brass', 0.16 * intensity, 1800, true);
    this.playWaveTone(t + 0.11, 640, 640, 0.09, 'brass', 0.16 * intensity, 1800, true);

    // WUK-WUK megaphone-filtered siren chirps
    for (let i = 0; i < 2; i++) {
      const start = t + 0.24 + i * 0.18;
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(this.warmBrassWave);
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.exponentialRampToValueAtTime(1060, start + 0.08);
      osc.frequency.exponentialRampToValueAtTime(540, start + 0.16);

      const hornFilter = ctx.createBiquadFilter();
      hornFilter.type = 'bandpass';
      hornFilter.frequency.setValueAtTime(1150, start);
      hornFilter.Q.setValueAtTime(1.3, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.15 * intensity, start + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.175);

      osc.connect(hornFilter);
      hornFilter.connect(gain);
      gain.connect(this.sfxGain!);
      if (this.sfxRoomSend) gain.connect(this.sfxRoomSend);

      osc.start(start);
      osc.stop(start + 0.19);
    }
  }

  /**
   * Authentic Juru Parkir Gaib pea-whistle "PRIIIT!" with breathy air + rattling pea trill.
   */
  private playJukirWhistle(t: number, intensity: number): void {
    const ctx = this.ctx!;
    const carrier = ctx.createOscillator();
    const peaLfo = ctx.createOscillator();
    const peaGain = ctx.createGain();
    const out = ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(2520, t);
    carrier.frequency.linearRampToValueAtTime(2760, t + 0.15);
    carrier.frequency.linearRampToValueAtTime(2440, t + 0.42);

    peaLfo.type = 'sine';
    peaLfo.frequency.setValueAtTime(34, t);
    peaGain.gain.setValueAtTime(165, t);

    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.15 * intensity, t + 0.02);
    out.gain.setValueAtTime(0.135 * intensity, t + 0.32);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

    peaLfo.connect(peaGain);
    peaGain.connect(carrier.frequency);
    carrier.connect(out);
    out.connect(this.sfxGain!);
    if (this.sfxRoomSend) out.connect(this.sfxRoomSend);

    carrier.start(t);
    peaLfo.start(t);
    carrier.stop(t + 0.46);
    peaLfo.stop(t + 0.46);

    // Subtle breathy whistle air hiss
    this.playNoiseBurst(t, 0.38, 2700, 3.0, 0.035 * intensity, 'pink');
  }

  /**
   * Playful dizzy descending warble for Emak-Emak Sein Kiri Curse (warm & musical).
   */
  private playEmakCurse(t: number, intensity: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (this.warmBrassWave) {
      osc.setPeriodicWave(this.warmBrassWave);
    } else {
      osc.type = 'triangle';
    }
    osc.frequency.setValueAtTime(780, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.6);

    vib.type = 'sine';
    vib.frequency.setValueAtTime(12.5, t);
    vibGain.gain.setValueAtTime(42, t);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, t);
    filter.frequency.exponentialRampToValueAtTime(380, t + 0.58);
    filter.Q.setValueAtTime(2.0, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.2 * intensity, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.64);

    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain!);

    osc.start(t);
    vib.start(t);
    osc.stop(t + 0.66);
    vib.stop(t + 0.66);
  }

  /**
   * Celebratory warm golden-hour victory fanfare.
   */
  private playRaceFinishFanfare(t: number, intensity: number): void {
    const steps = [523.25, 659.25, 783.99, 1046.5];
    steps.forEach((f, idx) => {
      this.playWaveTone(t + idx * 0.08, f, f, 0.24, 'bell', 0.16 * intensity, 3400, true);
    });
    this.playWarmChord(
      t + 0.34,
      [523.25, 659.25, 783.99, 987.77, 1174.66],
      0.95,
      'brass',
      0.11 * intensity,
      3200,
      true,
    );
    this.playSubDrop(t + 0.34, 130, 52, 0.35, 0.2 * intensity);
  }

  // ============================================================================
  // WARM VOICE & NOISE PRIMITIVES
  // ============================================================================

  private getNamedWave(kind: 'rhodes' | 'bass' | 'brass' | 'bell'): PeriodicWave | null {
    switch (kind) {
      case 'rhodes':
        return this.rhodesWave;
      case 'bass':
        return this.warmBassWave;
      case 'brass':
        return this.warmBrassWave;
      case 'bell':
        return this.bellWave;
    }
  }

  private playFilteredTone(
    start: number,
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    peakGain: number,
    cutoffHz: number,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + dur);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.Q.setValueAtTime(0.7, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.012, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest ?? this.sfxGain!);

    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private playWaveTone(
    start: number,
    freqStart: number,
    freqEnd: number,
    dur: number,
    waveKind: 'rhodes' | 'bass' | 'brass' | 'bell',
    peakGain: number,
    cutoffHz: number,
    sendToRoom = false,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const wave = this.getNamedWave(waveKind);
    if (wave) {
      osc.setPeriodicWave(wave);
    } else {
      osc.type = 'triangle';
    }

    osc.frequency.setValueAtTime(Math.max(20, freqStart), start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + dur);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(320, cutoffHz * 0.45), start + dur);
    filter.Q.setValueAtTime(0.7, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.016, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain!);
    if (sendToRoom && this.sfxRoomSend) {
      gain.connect(this.sfxRoomSend);
    }

    osc.start(start);
    osc.stop(start + dur + 0.025);
  }

  private playWarmChord(
    start: number,
    freqs: readonly number[],
    dur: number,
    waveKind: 'rhodes' | 'brass' | 'bell',
    perVoiceGain: number,
    cutoffHz: number,
    sendToRoom: boolean,
  ): void {
    const ctx = this.ctx!;
    const wave = this.getNamedWave(waveKind);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(480, cutoffHz * 0.48), start + dur);
    filter.Q.setValueAtTime(0.75, start);

    filter.connect(this.sfxGain!);
    if (sendToRoom && this.sfxRoomSend) {
      filter.connect(this.sfxRoomSend);
    }

    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i]!;
      const osc = ctx.createOscillator();
      if (wave) {
        osc.setPeriodicWave(wave);
      } else {
        osc.type = 'triangle';
      }
      osc.frequency.setValueAtTime(Math.max(20, f), start);
      // Subtle stereo/chorus detune across chord voices for lush warmth
      osc.detune.setValueAtTime((i % 2 === 0 ? -3.5 : 3.5), start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(perVoiceGain, start + Math.min(0.02, dur * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }
  }

  private playSubDrop(start: number, f0: number, f1: number, dur: number, peakGain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(20, f0), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(this.sfxGain!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private playSubSwell(
    start: number,
    f0: number,
    fPeak: number,
    fEnd: number,
    dur: number,
    peakGain: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(20, f0), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fPeak), start + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), start + dur);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + dur * 0.22);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(this.sfxGain!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private getNoiseBuffer(color: 'pink' | 'brown' | 'white'): AudioBuffer | null {
    if (color === 'brown') return this.brownNoiseBuffer ?? this.pinkNoiseBuffer;
    if (color === 'white') return this.whiteNoiseBuffer ?? this.pinkNoiseBuffer;
    return this.pinkNoiseBuffer;
  }

  private playNoiseBurst(
    start: number,
    dur: number,
    centerFreq: number,
    q: number,
    peakGain: number,
    color: 'pink' | 'brown' | 'white' = 'pink',
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx!;
    const buffer = this.getNoiseBuffer(color);
    if (!buffer) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, start);
    filter.Q.setValueAtTime(q, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.008, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest ?? this.sfxGain!);

    src.start(start);
    src.stop(start + dur + 0.02);
  }

  private playSweepNoise(
    start: number,
    dur: number,
    freqStart: number,
    freqEnd: number,
    q: number,
    peakGain: number,
    color: 'pink' | 'brown' | 'white' = 'pink',
  ): void {
    const ctx = this.ctx!;
    const buffer = this.getNoiseBuffer(color);
    if (!buffer) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(Math.max(40, freqStart), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + dur * 0.65);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, (freqStart + freqEnd) * 0.45),
      start + dur,
    );
    filter.Q.setValueAtTime(q, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.04, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain!);

    src.start(start);
    src.stop(start + dur + 0.025);
  }

  // ============================================================================
  // WARM, NON-FATIGUING PROCEDURAL SOUNDTRACK (CITY-POP / NU-FUNK & TROPICAL SKA)
  // ============================================================================

  private scheduleMusicSteps(): void {
    if (!this.musicRunning || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.musicEnabled || this.paused) {
      this.nextNoteTime = this.ctx.currentTime + 0.06;
      return;
    }

    // Prevent burst catch-up if tab was backgrounded
    if (this.nextNoteTime < this.ctx.currentTime - 0.15) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
    }

    const isSurabaya = this.musicCircuit === 'surabaya-tunjungan';
    const bpm = isSurabaya ? 126 : 122;
    const stepDur = 60 / bpm / 4; // 16th note duration
    const swingAmount = isSurabaya ? 0.1 : 0.14;
    const horizon = this.ctx.currentTime + 0.14;

    while (this.nextNoteTime < horizon) {
      const isSwungStep = this.musicStep % 2 === 1;
      const scheduledTime = this.nextNoteTime + (isSwungStep ? stepDur * swingAmount : 0);
      this.triggerMusicStep(this.musicStep, scheduledTime, stepDur, isSurabaya);
      this.nextNoteTime += stepDur;
      this.musicStep = (this.musicStep + 1) % 64;
    }
  }

  private triggerMusicStep(step: number, t: number, stepDur: number, isSurabaya: boolean): void {
    if (!this.musicPreBus) return;
    const barStep = step % 16;
    const barIndex = Math.floor(step / 16) % 4;

    // ------------------------------------------------------------------
    // 1. Tight Punchy Deep Kick & Dusty Swung Percussion Groove
    // ------------------------------------------------------------------
    if (isSurabaya) {
      // Sunny upbeat tropical funk / ska kick pattern
      if (barStep === 0 || barStep === 6 || barStep === 8 || barStep === 14) {
        this.playGrooveKick(t, barStep === 0 || barStep === 8 ? 0.42 : 0.3);
      }
      // Crisp snare on beats 2 & 4 + playful ghost rimshot
      if (barStep === 4 || barStep === 12) {
        this.playGrooveSnare(t, 0.22);
      } else if (barStep === 10 || (barIndex === 3 && barStep === 15)) {
        this.playGrooveRim(t, 0.1);
      }
      // Lively swung hi-hat shuffle
      if (barStep % 2 === 0) {
        this.playGrooveHat(t, 0.042, false);
      } else {
        this.playGrooveHat(t, barStep === 11 ? 0.062 : 0.032, barStep === 11);
      }
    } else {
      // Jakarta SCBD golden-hour Nu-Funk / Lo-Fi Breakbeat groove
      if (barStep === 0 || barStep === 6 || barStep === 10 || (barIndex % 2 === 1 && barStep === 14)) {
        this.playGrooveKick(t, barStep === 0 ? 0.44 : 0.33);
      }
      // Dusty crisp snare on beats 2 & 4 + pocket ghost notes
      if (barStep === 4 || barStep === 12) {
        this.playGrooveSnare(t, 0.21);
      } else if (barStep === 7 || barStep === 15) {
        this.playGrooveRim(t, 0.075);
      }
      // Warm swung 16th hi-hat groove (open-hat lift on the "and" of beat 4!)
      if (barStep % 2 === 0) {
        const openLift = barStep === 14;
        this.playGrooveHat(t, openLift ? 0.056 : barStep % 4 === 0 ? 0.044 : 0.035, openLift);
      } else {
        this.playGrooveHat(t, 0.026, false);
      }
    }

    // ------------------------------------------------------------------
    // 2. Warm Rhodes Electric Piano 7th/9th Chords
    // ------------------------------------------------------------------
    if (isSurabaya) {
      const chord = SURABAYA_BAR_CHORDS[barIndex]!;
      // Warm pad anchor on downbeat + bouncy upbeat ska/funk stabs on offbeats
      if (barStep === 0) {
        this.playRhodesChord(t, chord, stepDur * 5.2, 0.052);
      } else if (barStep === 2 || barStep === 6 || barStep === 10 || barStep === 14) {
        this.playRhodesChord(t, chord, stepDur * 1.65, 0.068);
      }
    } else {
      const chordHit = JAKARTA_CHORDS[step];
      if (chordHit) {
        this.playRhodesChord(t, chordHit.notes, stepDur * chordHit.durSteps, chordHit.vel * 0.088);
      }
    }

    // ------------------------------------------------------------------
    // 3. Warm Muted Electric/Sub Bass (Low-passed at 380 / 420 Hz!)
    // ------------------------------------------------------------------
    const bassMidi = isSurabaya ? (SURABAYA_BASS[step] ?? 0) : (JAKARTA_BASS[step] ?? 0);
    if (bassMidi > 0) {
      this.playWarmBass(t, midiToFreq(bassMidi), stepDur * 1.75, isSurabaya ? 420 : 380, 0.26);
    }

    // ------------------------------------------------------------------
    // 4. Gentle Melodic Rhodes-Tine / Marimba Hook
    // ------------------------------------------------------------------
    const hookMidi = isSurabaya ? (SURABAYA_HOOK[step] ?? 0) : (JAKARTA_HOOK[step] ?? 0);
    if (hookMidi > 0) {
      this.playMusicHookNote(t, midiToFreq(hookMidi), stepDur * (isSurabaya ? 1.85 : 2.3), isSurabaya);
    }
  }

  private playGrooveKick(t: number, peakGain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.048);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.145);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peakGain, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.155);

    osc.connect(gain);
    gain.connect(this.musicPreBus!);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  private playGrooveSnare(t: number, peakGain: number): void {
    const ctx = this.ctx!;
    // Dusty filtered pink-noise snare brush
    this.playNoiseBurst(t, 0.095, 1680, 1.15, peakGain, 'pink', this.musicPreBus!);
    // Warm wooden drum shell body
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(198, t);
    body.frequency.exponentialRampToValueAtTime(128, t + 0.055);
    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.linearRampToValueAtTime(peakGain * 0.52, t + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    body.connect(bodyGain);
    bodyGain.connect(this.musicPreBus!);
    body.start(t);
    body.stop(t + 0.08);
  }

  private playGrooveRim(t: number, peakGain: number): void {
    this.playFilteredTone(t, 760, 480, 0.028, 'triangle', peakGain, 1900, this.musicPreBus!);
    this.playNoiseBurst(t, 0.024, 2400, 2.5, peakGain * 0.55, 'pink', this.musicPreBus!);
  }

  private playGrooveHat(t: number, peakGain: number, open: boolean): void {
    const ctx = this.ctx!;
    if (!this.whiteNoiseBuffer) return;

    const dur = open ? 0.11 : 0.028;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6200, t);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(10800, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peakGain, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicPreBus!);

    src.start(t);
    src.stop(t + dur + 0.015);
  }

  private playRhodesChord(
    t: number,
    midiNotes: readonly number[],
    dur: number,
    perVoiceGain: number,
  ): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2150, t);
    filter.frequency.exponentialRampToValueAtTime(680, t + dur);
    filter.Q.setValueAtTime(0.65, t);

    filter.connect(this.musicPreBus!);
    if (this.musicEchoSend) {
      filter.connect(this.musicEchoSend);
    }

    for (let i = 0; i < midiNotes.length; i++) {
      const freq = midiToFreq(midiNotes[i]!);
      const osc = ctx.createOscillator();
      if (this.rhodesWave) {
        osc.setPeriodicWave(this.rhodesWave);
      } else {
        osc.type = 'sine';
      }
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.setValueAtTime(i % 2 === 0 ? -3.0 : 3.0, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(perVoiceGain, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.025);
    }
  }

  private playWarmBass(
    t: number,
    freq: number,
    dur: number,
    cutoffHz: number,
    peakGain: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    if (this.warmBassWave) {
      osc.setPeriodicWave(this.warmBassWave);
    } else {
      osc.type = 'sine';
    }
    osc.frequency.setValueAtTime(freq, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz * 1.55, t);
    filter.frequency.exponentialRampToValueAtTime(cutoffHz, t + Math.min(0.07, dur * 0.4));
    filter.Q.setValueAtTime(0.8, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peakGain, t + 0.01);
    gain.gain.setValueAtTime(peakGain * 0.85, t + dur * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicPreBus!);

    osc.start(t);
    osc.stop(t + dur + 0.025);
  }

  private playMusicHookNote(t: number, freq: number, dur: number, isMarimba: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const wave = isMarimba ? this.bellWave : this.rhodesWave;
    if (wave) {
      osc.setPeriodicWave(wave);
    } else {
      osc.type = 'sine';
    }
    osc.frequency.setValueAtTime(freq, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isMarimba ? 2400 : 2100, t);
    filter.frequency.exponentialRampToValueAtTime(750, t + dur);
    filter.Q.setValueAtTime(0.65, t);

    const peak = isMarimba ? 0.085 : 0.075;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicPreBus!);
    if (this.musicEchoSend) {
      gain.connect(this.musicEchoSend);
    }

    osc.start(t);
    osc.stop(t + dur + 0.025);
  }
}
