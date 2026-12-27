import type {
  CircuitDef,
  SectorDef,
  SplineProjection,
  SplineSample,
  SurfaceType,
  TrackControlPoint,
  TunnelZoneDef,
  Vec3,
} from './types.js';

const DEFAULT_SAMPLE_COUNT = 1200;
const RAW_STEPS_PER_SEGMENT = 36;
const EPS = 1e-6;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function lenSq3(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

function len3(v: Vec3): number {
  return Math.sqrt(lenSq3(v));
}

function norm3(v: Vec3, fallback: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
  const l = len3(v);
  if (l < EPS) return { ...fallback };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Centripetal Catmull-Rom (alpha = 0.5) evaluation for 3D position.
 * Prevents cusps and overshoot even when control-point spacing varies.
 */
function evalCentripetalCatmullRom3(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  u: number,
): Vec3 {
  const d01 = Math.max(1e-3, Math.pow(len3(sub3(p1, p0)), 0.5));
  const d12 = Math.max(1e-3, Math.pow(len3(sub3(p2, p1)), 0.5));
  const d23 = Math.max(1e-3, Math.pow(len3(sub3(p3, p2)), 0.5));

  const t0 = 0;
  const t1 = t0 + d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const t = lerp(t1, t2, u);

  const a1 = add3(scale3(p0, (t1 - t) / (t1 - t0)), scale3(p1, (t - t0) / (t1 - t0)));
  const a2 = add3(scale3(p1, (t2 - t) / (t2 - t1)), scale3(p2, (t - t1) / (t2 - t1)));
  const a3 = add3(scale3(p2, (t3 - t) / (t3 - t2)), scale3(p3, (t - t2) / (t3 - t2)));

  const b1 = add3(scale3(a1, (t2 - t) / (t2 - t0)), scale3(a2, (t - t0) / (t2 - t0)));
  const b2 = add3(scale3(a2, (t3 - t) / (t3 - t1)), scale3(a3, (t - t1) / (t3 - t1)));

  return add3(scale3(b1, (t2 - t) / (t2 - t1)), scale3(b2, (t - t1) / (t2 - t1)));
}

/**
 * Smooth scalar Catmull-Rom interpolation for road halfWidth and banking.
 */
function evalCatmullRomScalar(
  v0: number,
  v1: number,
  v2: number,
  v3: number,
  u: number,
): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * v1 +
      (-v0 + v2) * u +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * u2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * u3)
  );
}

function buildFrame(
  pos: Vec3,
  tangentRaw: Vec3,
  bank: number,
  s: number,
  halfWidth: number,
  surface: SurfaceType,
): SplineSample {
  const tangent = norm3(tangentRaw, { x: 0, y: 0, z: -1 });
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };

  // Right-handed frame where +Y is up and forward driving is along `tangent`:
  // right = normalize(tangent × worldUp), unbankedUp = right × tangent
  let flatRight = cross3(tangent, worldUp);
  if (lenSq3(flatRight) < 1e-6) {
    flatRight = { x: 1, y: 0, z: 0 };
  } else {
    flatRight = norm3(flatRight);
  }
  const flatUp = norm3(cross3(flatRight, tangent), worldUp);

  const cosB = Math.cos(bank);
  const sinB = Math.sin(bank);
  const right = norm3(add3(scale3(flatRight, cosB), scale3(flatUp, sinB)));
  const up = norm3(sub3(scale3(flatUp, cosB), scale3(flatRight, sinB)));

  const yaw = Math.atan2(tangent.x, tangent.z);
  const pitch = Math.asin(clamp(tangent.y, -1, 1));

  return {
    s,
    pos,
    tangent,
    right,
    up,
    yaw,
    pitch,
    bank,
    halfWidth,
    surface,
  };
}

interface RawPoint {
  arcS: number;
  pos: Vec3;
  halfWidth: number;
  bank: number;
  surface: SurfaceType;
}

export interface TrackGeometryMetrics {
  lengthMeters: number;
  sampleCount: number;
  minCurvatureRadiusM: number;
  minCurvatureS: number;
  maxGradePercent: number;
  maxGradeS: number;
  minElevationM: number;
  maxElevationM: number;
  closeApproaches: Array<{
    sA: number;
    sB: number;
    horizDistM: number;
    vertDistM: number;
  }>;
}

/**
 * Closed 3D centripetal Catmull-Rom track spline with uniform arc-length lookup table.
 * Shared verbatim by client Three.js/Rapier rendering & Cloudflare Workers/DOs.
 */
export class TrackSpline {
  public readonly circuit: CircuitDef;
  public readonly length: number;
  public readonly sampleCount: number;
  public readonly samples: readonly SplineSample[];
  private readonly stepS: number;

  constructor(circuit: CircuitDef, sampleCount: number = DEFAULT_SAMPLE_COUNT) {
    if (circuit.controlPoints.length < 4) {
      throw new Error(`Circuit "${circuit.id}" requires at least 4 control points.`);
    }
    this.circuit = circuit;
    this.sampleCount = Math.max(120, Math.floor(sampleCount));

    const pts = circuit.controlPoints;
    const count = pts.length;
    const rawPoints: RawPoint[] = [];

    let cumulative = 0;
    let prevPos: Vec3 | null = null;

    for (let i = 0; i < count; i++) {
      const p0 = pts[(i - 1 + count) % count]!;
      const p1 = pts[i]!;
      const p2 = pts[(i + 1) % count]!;
      const p3 = pts[(i + 2) % count]!;

      for (let step = 0; step < RAW_STEPS_PER_SEGMENT; step++) {
        const u = step / RAW_STEPS_PER_SEGMENT;
        const pos = evalCentripetalCatmullRom3(p0, p1, p2, p3, u);
        if (prevPos) {
          cumulative += len3(sub3(pos, prevPos));
        }
        prevPos = pos;

        const halfWidth = clamp(
          evalCatmullRomScalar(p0.halfWidth, p1.halfWidth, p2.halfWidth, p3.halfWidth, u),
          5.5,
          22,
        );
        const bank = clamp(
          evalCatmullRomScalar(p0.bank, p1.bank, p2.bank, p3.bank, u),
          -0.45,
          0.45,
        );
        rawPoints.push({
          arcS: cumulative,
          pos,
          halfWidth,
          bank,
          surface: p1.surface,
        });
      }
    }

    // Close the loop back to rawPoints[0]
    const closingDist = prevPos ? len3(sub3(rawPoints[0]!.pos, prevPos)) : 0;
    const totalLength = cumulative + closingDist;
    this.length = totalLength;
    this.stepS = totalLength / this.sampleCount;

    // Resample uniformly by arc length
    const uniformPos: Vec3[] = new Array(this.sampleCount);
    const uniformHW: number[] = new Array(this.sampleCount);
    const uniformBank: number[] = new Array(this.sampleCount);
    const uniformSurface: SurfaceType[] = new Array(this.sampleCount);

    const rawCount = rawPoints.length;
    let rawIdx = 0;

    for (let k = 0; k < this.sampleCount; k++) {
      const targetS = (k / this.sampleCount) * totalLength;
      while (rawIdx < rawCount - 1 && rawPoints[rawIdx + 1]!.arcS < targetS) {
        rawIdx++;
      }
      const a = rawPoints[rawIdx]!;
      const nextIdx = (rawIdx + 1) % rawCount;
      const b = rawPoints[nextIdx]!;
      const segEndS = nextIdx === 0 ? totalLength : b.arcS;
      const segLen = Math.max(EPS, segEndS - a.arcS);
      const t = clamp((targetS - a.arcS) / segLen, 0, 1);

      uniformPos[k] = lerp3(a.pos, b.pos, t);
      uniformHW[k] = lerp(a.halfWidth, b.halfWidth, t);
      uniformBank[k] = lerp(a.bank, b.bank, t);
      uniformSurface[k] = a.surface;
    }

    // Build orthonormal frames via central differences
    const builtSamples: SplineSample[] = new Array(this.sampleCount);
    for (let k = 0; k < this.sampleCount; k++) {
      const prev = uniformPos[(k - 1 + this.sampleCount) % this.sampleCount]!;
      const next = uniformPos[(k + 1) % this.sampleCount]!;
      const tangent = sub3(next, prev);
      builtSamples[k] = buildFrame(
        uniformPos[k]!,
        tangent,
        uniformBank[k]!,
        k * this.stepS,
        uniformHW[k]!,
        uniformSurface[k]!,
      );
    }

    this.samples = builtSamples;
  }

  /** Wrap any arc-length value into [0, length). */
  public wrapS(s: number): number {
    const m = s % this.length;
    return m < 0 ? m + this.length : m;
  }

  /**
   * Shortest signed arc distance from `a` to `b` in (-length/2, length/2].
   * Positive means `b` is ahead of `a`.
   */
  public deltaS(a: number, b: number): number {
    const wa = this.wrapS(a);
    const wb = this.wrapS(b);
    let d = wb - wa;
    const half = this.length * 0.5;
    if (d > half) d -= this.length;
    else if (d <= -half) d += this.length;
    return d;
  }

  /** O(1) smooth interpolated sample at arc distance `s`. */
  public sample(s: number): SplineSample {
    const ws = this.wrapS(s);
    const f = ws / this.stepS;
    const i0 = Math.floor(f) % this.sampleCount;
    const i1 = (i0 + 1) % this.sampleCount;
    const t = f - Math.floor(f);

    const a = this.samples[i0]!;
    const b = this.samples[i1]!;

    const pos = lerp3(a.pos, b.pos, t);
    const tangent = lerp3(a.tangent, b.tangent, t);
    const bank = lerp(a.bank, b.bank, t);
    const halfWidth = lerp(a.halfWidth, b.halfWidth, t);
    const surface = t < 0.5 ? a.surface : b.surface;

    return buildFrame(pos, tangent, bank, ws, halfWidth, surface);
  }

  /**
   * Convert track coordinates (arc distance `s`, lateral offset `lateralX`, optional `heightOffset`)
   * into a world-space 3D position.
   */
  public worldPos(s: number, lateralX: number, heightOffset: number = 0): Vec3 {
    const smp = this.sample(s);
    return {
      x: smp.pos.x + smp.right.x * lateralX + smp.up.x * heightOffset,
      y: smp.pos.y + smp.right.y * lateralX + smp.up.y * heightOffset,
      z: smp.pos.z + smp.right.z * lateralX + smp.up.z * heightOffset,
    };
  }

  /**
   * Project an arbitrary world position onto the closest point on the track spline.
   * Uses a fast local window around `hintS` (also preserving deck lock across multi-level flyovers)
   * with automatic full-track fallback if the car is far from the hint.
   */
  public projectWorldToSpline(pos: Vec3, hintS?: number): SplineProjection {
    let bestIdx = 0;
    let bestDistSq = Number.POSITIVE_INFINITY;
    const n = this.sampleCount;

    if (hintS !== undefined && Number.isFinite(hintS)) {
      const centerIdx = Math.round(this.wrapS(hintS) / this.stepS) % n;
      // ±50 samples ≈ ±100m local search window
      const windowRadius = 50;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (centerIdx + offset + n) % n;
        const p = this.samples[idx]!.pos;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        // Weight vertical separation slightly higher so multi-level flyovers never snap across decks
        const dSq = dx * dx + dy * dy * 2.25 + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }

      // Full fallback if far away from hint (e.g., teleport / hard respawn)
      if (bestDistSq > 34 * 34) {
        bestDistSq = Number.POSITIVE_INFINITY;
        for (let idx = 0; idx < n; idx++) {
          const p = this.samples[idx]!.pos;
          const dx = pos.x - p.x;
          const dy = pos.y - p.y;
          const dz = pos.z - p.z;
          const dSq = dx * dx + dy * dy * 2.25 + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = idx;
          }
        }
      }
    } else {
      for (let idx = 0; idx < n; idx++) {
        const p = this.samples[idx]!.pos;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }

    // Refine sub-sample `s` analytically along local tangent
    const baseSample = this.samples[bestIdx]!;
    const offsetVec = sub3(pos, baseSample.pos);
    const alongTangent = clamp(dot3(offsetVec, baseSample.tangent), -this.stepS, this.stepS);
    const refinedS = this.wrapS(baseSample.s + alongTangent);
    const refined = this.sample(refinedS);
    const diff = sub3(pos, refined.pos);
    const lateralX = dot3(diff, refined.right);
    const distSq = lenSq3(diff);

    return {
      s: refinedS,
      lateralX,
      distSq,
      sample: refined,
    };
  }

  /** Return the sector covering arc distance `s`. */
  public getSectorAt(s: number): SectorDef {
    const ws = this.wrapS(s);
    const sectors = this.circuit.sectors;
    for (let i = 0; i < sectors.length; i++) {
      const sec = sectors[i]!;
      if (sec.sStart <= sec.sEnd) {
        if (ws >= sec.sStart && ws < sec.sEnd) return sec;
      } else {
        // Wrap-around sector
        if (ws >= sec.sStart || ws < sec.sEnd) return sec;
      }
    }
    return sectors[sectors.length - 1]!;
  }

  /** Return the active TunnelZoneDef if `s` lies inside a tunnel/underpass, otherwise null. */
  public getTunnelAt(s: number): TunnelZoneDef | null {
    const ws = this.wrapS(s);
    for (const tz of this.circuit.tunnels) {
      if (tz.sStart <= tz.sEnd) {
        if (ws >= tz.sStart && ws <= tz.sEnd) return tz;
      } else {
        if (ws >= tz.sStart || ws <= tz.sEnd) return tz;
      }
    }
    return null;
  }

  /** True if arc distance `s` is inside a tunnel/underpass (triggers audio echo & Heat42 cooling). */
  public isInTunnel(s: number): boolean {
    return this.getTunnelAt(s) !== null;
  }

  /**
   * Diagnostic sanity metrics for verifying minimum turn radius, max grade,
   * and vertical clearance at flyover crossovers.
   */
  public computeMetrics(): TrackGeometryMetrics {
    let minRadius = Number.POSITIVE_INFINITY;
    let minRadiusS = 0;
    let maxGrade = 0;
    let maxGradeS = 0;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    const n = this.sampleCount;
    const span = 4; // evaluate curvature across ~8m chord to reject micro-noise

    for (let i = 0; i < n; i++) {
      const smp = this.samples[i]!;
      if (smp.pos.y < minY) minY = smp.pos.y;
      if (smp.pos.y > maxY) maxY = smp.pos.y;

      const horizLen = Math.hypot(smp.tangent.x, smp.tangent.z);
      const gradePct = horizLen > EPS ? (Math.abs(smp.tangent.y) / horizLen) * 100 : 100;
      if (gradePct > maxGrade) {
        maxGrade = gradePct;
        maxGradeS = smp.s;
      }

      const prev = this.samples[(i - span + n) % n]!;
      const next = this.samples[(i + span) % n]!;
      const dt = sub3(
        norm3({ x: next.tangent.x, y: 0, z: next.tangent.z }),
        norm3({ x: prev.tangent.x, y: 0, z: prev.tangent.z }),
      );
      const dTheta = len3(dt);
      const arcChord = span * 2 * this.stepS;
      if (dTheta > 1e-4) {
        const radius = arcChord / dTheta;
        if (radius < minRadius) {
          minRadius = radius;
          minRadiusS = smp.s;
        }
      }
    }

    // Check horizontal close approaches between non-adjacent sections (ignoring ±120m neighbors)
    const closeApproaches: TrackGeometryMetrics['closeApproaches'] = [];
    const stride = 3;
    const minArcSep = 120;
    for (let i = 0; i < n; i += stride) {
      const a = this.samples[i]!;
      for (let j = i + stride; j < n; j += stride) {
        const b = this.samples[j]!;
        if (Math.abs(this.deltaS(a.s, b.s)) < minArcSep) continue;
        const horizDistM = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        const minClearHoriz = a.halfWidth + b.halfWidth + 4;
        if (horizDistM < minClearHoriz) {
          closeApproaches.push({
            sA: Math.round(a.s),
            sB: Math.round(b.s),
            horizDistM: Number(horizDistM.toFixed(2)),
            vertDistM: Number(Math.abs(a.pos.y - b.pos.y).toFixed(2)),
          });
        }
      }
    }

    return {
      lengthMeters: Number(this.length.toFixed(2)),
      sampleCount: n,
      minCurvatureRadiusM: Number(minRadius.toFixed(2)),
      minCurvatureS: Math.round(minRadiusS),
      maxGradePercent: Number(maxGrade.toFixed(2)),
      maxGradeS: Math.round(maxGradeS),
      minElevationM: Number(minY.toFixed(2)),
      maxElevationM: Number(maxY.toFixed(2)),
      closeApproaches,
    };
  }
}

/**
 * Compute exact closed-loop length of a control-point ring using the same spline solver.
 */
export function measureControlPointsLength(controlPoints: TrackControlPoint[]): number {
  const dummyCircuit: CircuitDef = {
    id: 'jakarta-scbd',
    name: '',
    city: 'Jakarta',
    cityId: 'jakarta',
    tagline: '',
    defaultWeather: 'dusk',
    laps: 2,
    lengthMeters: 0,
    controlPoints,
    sectors: [{ index: 0, name: '', subtitle: '', sStart: 0, sEnd: 10000, landmark: '' }],
    ramps: [],
    boostPads: [],
    itemBoxes: [],
    tokens: [],
    destructibles: [],
    hazards: [],
    tunnels: [],
    medalTimesMs: { bronze: 0, silver: 0, gold: 0, gacor: 0 },
    palette: {
      skyTop: '#000',
      skyMid: '#000',
      skyHorizon: '#000',
      fogColor: '#000',
      fogNear: 0,
      fogFar: 1,
      sunColor: '#fff',
      ambientColor: '#fff',
      shadowTint: '#000',
      asphalt: '#222',
      curbA: '#ff0',
      curbB: '#000',
      accentNeon: '#0ff',
      secondaryNeon: '#f0f',
    },
    cardImage: '',
    skyImage: '',
  };
  return new TrackSpline(dummyCircuit, 400).length;
}

// Guardrail geometry. Circuits with `wallFaceInset` (Formula) use one face for Rapier, the barrier
// panels and the controller. Circuits without it keep their legacy values (Arcade).
/** Vertex and barrier panel spacing along a unified guardrail, metres. */
export const GUARDRAIL_STEP_M = 4;

/** Inner face of the guardrail, metres beyond halfWidth. Rapier builds its wall here. */
export function guardrailInset(circuit: Pick<CircuitDef, 'wallFaceInset'>): number {
  return circuit.wallFaceInset ?? 0.8;
}

/**
 * Rounded chassis box as Rapier builds it: half extents of the outer shape and its border radius.
 * The collider and the controller clamp both read this, so they cannot drift apart.
 */
export function chassisBox(
  size: Vec3,
  colliderHalf?: { x: number; z: number },
): { halfX: number; halfZ: number; radius: number } {
  if (colliderHalf) return { halfX: colliderHalf.x, halfZ: colliderHalf.z, radius: 0.16 };
  return { halfX: Math.max(0.55, size.x * 0.45), halfZ: Math.max(0.95, size.z * 0.45), radius: 0.16 };
}

/**
 * Lateral reach of the chassis from its centre against a wall whose normal is `angle` away from the
 * chassis width axis. Zero angle gives halfX; a sideways car gives halfZ.
 */
export function chassisLateralSupport(size: Vec3, angle: number, colliderHalf?: { x: number; z: number }): number {
  const { halfX, halfZ, radius } = chassisBox(size, colliderHalf);
  return (halfX - radius) * Math.abs(Math.cos(angle)) + (halfZ - radius) * Math.abs(Math.sin(angle)) + radius;
}

/**
 * Controller centre limit, metres beyond halfWidth. Formula: the unified face minus the chassis reach at
 * the current yaw. Arcade ignores `lateralSupport` and keeps its legacy 0.65 m.
 */
export function centreLimitInset(circuit: Pick<CircuitDef, 'wallFaceInset'>, lateralSupport: number): number {
  return circuit.wallFaceInset === undefined ? 0.65 : circuit.wallFaceInset - lateralSupport;
}

/** Vertex count around a closed loop of `length` metres. `legacy` is the Arcade count. */
export function guardrailSegments(circuit: Pick<CircuitDef, 'wallFaceInset'>, length: number, legacy: number): number {
  return circuit.wallFaceInset === undefined ? legacy : Math.round(length / GUARDRAIL_STEP_M);
}
