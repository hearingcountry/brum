import { chassisBox, guardrailInset, guardrailSegments, type CircuitDef, type RampDef, type SurfaceType, type TrackSpline, type Vec3 } from '@brum/shared';
import type * as RapierType from '@dimforge/rapier3d-compat';

type RapierModule = typeof RapierType;

let cachedRapier: RapierModule | null = null;
let rapierInitPromise: Promise<RapierModule | null> | null = null;

/**
 * Dynamically load and initialize `@dimforge/rapier3d-compat` once per browser session.
 * Returns null gracefully if WASM cannot initialize in restricted environments.
 */
export async function loadRapier(): Promise<RapierModule | null> {
  if (cachedRapier) return cachedRapier;
  if (!rapierInitPromise) {
    rapierInitPromise = (async () => {
      try {
        const mod = await import('@dimforge/rapier3d-compat');
        const rapier = (mod.default ?? mod) as RapierModule;
        await rapier.init();
        cachedRapier = rapier;
        return rapier;
      } catch (err) {
        console.warn('[Brum/RapierWorld] WASM init fallback active:', err);
        return null;
      }
    })();
  }
  return rapierInitPromise;
}

export interface GroundSample {
  height: number;
  normalY: number;
  slopePitch: number;
  bankAngle: number;
  onRamp: RampDef | null;
  rampProgress01: number;
  rampLip: boolean;
  surface: SurfaceType;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Exact analytical ground height sampler combining banked spline road deck +
 * smooth curved ramp geometry (kicker, barrel-roll, mega, shortcut).
 * Guarantees zero triangle-seam snags and ultra-smooth 4-corner spring-damper suspension.
 */
export function sampleGroundHeight(
  s: number,
  lateralX: number,
  circuit: CircuitDef,
  spline: TrackSpline,
): GroundSample {
  const smp = spline.sample(s);
  const clampedLat = clamp(lateralX, -(smp.halfWidth + 2.5), smp.halfWidth + 2.5);
  const baseRoadY = smp.pos.y + smp.right.y * clampedLat;
  let bestHeight = baseRoadY;
  let slopePitch = smp.pitch;
  let bankAngle = smp.bank;
  let onRamp: RampDef | null = null;
  let rampProgress01 = 0;
  let rampLip = false;
  let surface: SurfaceType = smp.surface;

  for (let i = 0; i < circuit.ramps.length; i++) {
    const ramp = circuit.ramps[i]!;
    const ds = spline.deltaS(ramp.s, s);
    const halfLen = ramp.length * 0.5;
    if (ds < -halfLen || ds > halfLen) continue;

    const halfW = ramp.width * 0.5 + 0.35;
    const dx = lateralX - ramp.x;
    if (Math.abs(dx) > halfW) continue;

    // Normalized progress along ramp: 0 at entry, 1 at launch lip
    const t = clamp((ds + halfLen) / Math.max(0.5, ramp.length), 0, 1);
    // Smooth tangent entry curving cleanly upward toward a crisp arcade launch lip
    const profile = 0.22 * t + 0.78 * t * t;
    let rampH = ramp.height * profile;
    const dProfileDt = 0.22 + 1.56 * t;
    const rampSlope = (ramp.height * dProfileDt) / Math.max(0.5, ramp.length);

    let rampBank = smp.bank;
    if (ramp.kind === 'barrel') {
      const targetBank = ramp.bankAngle ?? 0.42;
      const uLat = clamp(dx / Math.max(0.5, ramp.width * 0.5), -1, 1);
      // Curved asymmetric twist rising on one side to trigger a dramatic barrel roll
      const twistFactor = t * t;
      rampBank = smp.bank + targetBank * twistFactor;
      rampH += Math.max(0, uLat * Math.sign(targetBank)) * 0.55 * twistFactor;
    }

    const totalY = baseRoadY + rampH;
    if (totalY >= bestHeight - 0.02) {
      bestHeight = totalY;
      slopePitch = smp.pitch + Math.atan(rampSlope);
      bankAngle = rampBank;
      onRamp = ramp;
      rampProgress01 = t;
      rampLip = t >= 0.82;
      surface = 'ramp';
    }
  }

  return {
    height: bestHeight,
    normalY: Math.cos(slopePitch) * Math.cos(bankAngle),
    slopePitch,
    bankAngle,
    onRamp,
    rampProgress01,
    rampLip,
    surface,
  };
}

const CHASSIS_GROUND_CLEARANCE_Y = 0.08;

interface ChassisHandle {
  body: RapierType.RigidBody;
  collider: RapierType.Collider;
  massKg: number;
  halfHeight: number;
}

function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/**
 * Hybrid Rapier 3D physics world wrapper for Brum.
 * - Snappy arcade gravity (-26 m/s^2)
 * - Static track surface trimesh + ramp wedges + smooth zero-snag invisible guardrails
 * - Dynamic CCD chassis rigid bodies for racers (collision separation, knockback impulses, wall grind)
 * - Deterministic WASM memory cleanup via `.free()` on track switch / dispose
 */
export class RapierWorld {
  public static readonly GRAVITY_Y = -26;
  public static readonly FIXED_DT = 1 / 60;

  private rapier: RapierModule | null = null;
  private world: RapierType.World | null = null;
  private eventQueue: RapierType.EventQueue | null = null;
  private chassisMap = new Map<string, ChassisHandle>();
  private ready = false;

  public async init(): Promise<boolean> {
    this.rapier = await loadRapier();
    this.ready = this.rapier !== null;
    return this.ready;
  }

  public isReady(): boolean {
    return this.ready && this.world !== null;
  }

  /**
   * Build a fresh Rapier World for the given circuit & spline:
   * 1. Road deck ribbon trimesh with FIX_INTERNAL_EDGES
   * 2. Smooth invisible left/right guardrails along ±(halfWidth + 0.8)
   * 3. Static ramp collision wedges matching `circuit.ramps`
   */
  public buildTrack(circuit: CircuitDef, spline: TrackSpline): void {
    this.disposeTrack();
    if (!this.rapier) return;

    const R = this.rapier;
    const world = new R.World({ x: 0, y: RapierWorld.GRAVITY_Y, z: 0 });
    world.timestep = RapierWorld.FIXED_DT;
    this.world = world;
    this.eventQueue = new R.EventQueue(true);

    const triFlags =
      R.TriMeshFlags && typeof R.TriMeshFlags.FIX_INTERNAL_EDGES === 'number'
        ? R.TriMeshFlags.FIX_INTERNAL_EDGES
        : undefined;

    // 1. Static Road Deck Trimesh (closed loop ribbon)
    const segCount = 480;
    const roadVerts = new Float32Array(segCount * 2 * 3);
    const roadIndices = new Uint32Array(segCount * 2 * 3);

    for (let i = 0; i < segCount; i++) {
      const s = (i / segCount) * spline.length;
      const smp = spline.sample(s);
      const edgeW = smp.halfWidth + 2.4;

      // Left edge vertex
      const lx = smp.pos.x - smp.right.x * edgeW;
      const ly = smp.pos.y - smp.right.y * edgeW;
      const lz = smp.pos.z - smp.right.z * edgeW;
      // Right edge vertex
      const rx = smp.pos.x + smp.right.x * edgeW;
      const ry = smp.pos.y + smp.right.y * edgeW;
      const rz = smp.pos.z + smp.right.z * edgeW;

      const vBase = i * 6;
      roadVerts[vBase] = lx;
      roadVerts[vBase + 1] = ly;
      roadVerts[vBase + 2] = lz;
      roadVerts[vBase + 3] = rx;
      roadVerts[vBase + 4] = ry;
      roadVerts[vBase + 5] = rz;

      const i0 = i * 2;
      const i1 = i0 + 1;
      const nextI = (i + 1) % segCount;
      const i2 = nextI * 2;
      const i3 = i2 + 1;

      const idxBase = i * 6;
      roadIndices[idxBase] = i0;
      roadIndices[idxBase + 1] = i2;
      roadIndices[idxBase + 2] = i1;
      roadIndices[idxBase + 3] = i1;
      roadIndices[idxBase + 4] = i2;
      roadIndices[idxBase + 5] = i3;
    }

    const roadDesc = R.ColliderDesc.trimesh(roadVerts, roadIndices, triFlags)
      .setFriction(0.0)
      .setRestitution(0.0);
    world.createCollider(roadDesc);

    // 2. Smooth invisible guardrail walls at ±(halfWidth + inset); barrier panels read the same face
    const wallSegs = guardrailSegments(circuit, spline.length, segCount);
    for (const side of [-1, 1] as const) {
      const wallVerts = new Float32Array(wallSegs * 2 * 3);
      const wallIndices = new Uint32Array(wallSegs * 2 * 3);
      const wallHeight = 5.5;

      for (let i = 0; i < wallSegs; i++) {
        const s = (i / wallSegs) * spline.length;
        const smp = spline.sample(s);
        const offset = side * (smp.halfWidth + guardrailInset(circuit));

        const bx = smp.pos.x + smp.right.x * offset;
        const by = smp.pos.y + smp.right.y * offset - 0.5;
        const bz = smp.pos.z + smp.right.z * offset;

        const tx = bx + smp.up.x * wallHeight;
        const ty = by + smp.up.y * wallHeight;
        const tz = bz + smp.up.z * wallHeight;

        const vBase = i * 6;
        wallVerts[vBase] = bx;
        wallVerts[vBase + 1] = by;
        wallVerts[vBase + 2] = bz;
        wallVerts[vBase + 3] = tx;
        wallVerts[vBase + 4] = ty;
        wallVerts[vBase + 5] = tz;

        const i0 = i * 2;
        const i1 = i0 + 1;
        const nextI = (i + 1) % wallSegs;
        const i2 = nextI * 2;
        const i3 = i2 + 1;

        const idxBase = i * 6;
        if (side < 0) {
          wallIndices[idxBase] = i0;
          wallIndices[idxBase + 1] = i1;
          wallIndices[idxBase + 2] = i2;
          wallIndices[idxBase + 3] = i1;
          wallIndices[idxBase + 4] = i3;
          wallIndices[idxBase + 5] = i2;
        } else {
          wallIndices[idxBase] = i0;
          wallIndices[idxBase + 1] = i2;
          wallIndices[idxBase + 2] = i1;
          wallIndices[idxBase + 3] = i1;
          wallIndices[idxBase + 4] = i2;
          wallIndices[idxBase + 5] = i3;
        }
      }

      const wallDesc = R.ColliderDesc.trimesh(wallVerts, wallIndices, triFlags)
        .setFriction(0.0)
        .setRestitution(0.2);
      world.createCollider(wallDesc);
    }

    // 3. Ramp wedge colliders
    for (const ramp of circuit.ramps) {
      const slices = 6;
      const rVerts = new Float32Array((slices + 1) * 2 * 3);
      const rIndices = new Uint32Array(slices * 2 * 3);
      const halfL = ramp.length * 0.5;
      const halfW = ramp.width * 0.5;

      for (let k = 0; k <= slices; k++) {
        const t = k / slices;
        const sampleS = spline.wrapS(ramp.s - halfL + t * ramp.length);
        const leftG = sampleGroundHeight(sampleS, ramp.x - halfW, circuit, spline);
        const rightG = sampleGroundHeight(sampleS, ramp.x + halfW, circuit, spline);
        const pL = spline.worldPos(sampleS, ramp.x - halfW, 0);
        const pR = spline.worldPos(sampleS, ramp.x + halfW, 0);

        const vBase = k * 6;
        rVerts[vBase] = pL.x;
        rVerts[vBase + 1] = leftG.height;
        rVerts[vBase + 2] = pL.z;
        rVerts[vBase + 3] = pR.x;
        rVerts[vBase + 4] = rightG.height;
        rVerts[vBase + 5] = pR.z;

        if (k < slices) {
          const i0 = k * 2;
          const i1 = i0 + 1;
          const i2 = i0 + 2;
          const i3 = i0 + 3;
          const idxBase = k * 6;
          rIndices[idxBase] = i0;
          rIndices[idxBase + 1] = i2;
          rIndices[idxBase + 2] = i1;
          rIndices[idxBase + 3] = i1;
          rIndices[idxBase + 4] = i2;
          rIndices[idxBase + 5] = i3;
        }
      }

      const rampDesc = R.ColliderDesc.trimesh(rVerts, rIndices, triFlags)
        .setFriction(0.0)
        .setRestitution(0.0);
      world.createCollider(rampDesc);
    }
  }

  /**
   * Create a dynamic CCD-enabled chassis rigid body for a racer.
   */
  public createChassisBody(
    id: string,
    pos: Vec3,
    yaw: number,
    chassisSize: Vec3,
    massKg: number,
    colliderHalf?: { x: number; z: number },
  ): void {
    if (!this.rapier || !this.world) return;
    const R = this.rapier;

    const existing = this.chassisMap.get(id);
    if (existing) {
      this.world.removeRigidBody(existing.body);
      this.chassisMap.delete(id);
    }

    // Same box the controller clamps against (chassisBox in shared), so the wall stops where the clamp does.
    const { halfX, halfZ, radius: borderRadius } = chassisBox(chassisSize, colliderHalf);
    const halfY = Math.max(0.45, chassisSize.y * 0.42);

    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y + halfY + borderRadius + CHASSIS_GROUND_CLEARANCE_Y, pos.z)
      .setRotation(yawToQuat(yaw))
      .setCcdEnabled(true)
      .setCanSleep(false)
      .setLinearDamping(0.0)
      .setAngularDamping(8.0)
      .enabledRotations(false, true, false);

    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = R.ColliderDesc.roundCuboid(
      Math.max(0.2, halfX - borderRadius),
      Math.max(0.2, halfY - borderRadius),
      Math.max(0.3, halfZ - borderRadius),
      borderRadius,
    )
      .setMass(massKg)
      .setFriction(0.0)
      .setRestitution(0.25);

    const collider = this.world.createCollider(colliderDesc, body);
    this.chassisMap.set(id, {
      body,
      collider,
      massKg,
      halfHeight: halfY + borderRadius,
    });
  }

  /**
   * Remove all dynamic chassis rigid bodies while keeping the static track & guardrail colliders intact
   * (used for instant vehicle swaps in Live 3D Preview mode).
   */
  public clearChassisBodies(): void {
    if (this.world) {
      for (const entry of this.chassisMap.values()) {
        try {
          this.world.removeRigidBody(entry.body);
        } catch {
          // Body already removed
        }
      }
    }
    this.chassisMap.clear();
  }

  /**
   * Sync hybrid arcade vehicle kinematics into the Rapier dynamic chassis before stepping.
   * Slight +0.08m clearance prevents chordal road-trimesh edges from snagging or braking cars.
   */
  public syncChassisToRapier(id: string, pos: Vec3, vel: Vec3, yaw: number): void {
    const entry = this.chassisMap.get(id);
    if (!entry) return;
    entry.body.setTranslation(
      { x: pos.x, y: pos.y + entry.halfHeight + CHASSIS_GROUND_CLEARANCE_Y, z: pos.z },
      true,
    );
    entry.body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    entry.body.setRotation(yawToQuat(yaw), true);
    entry.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /**
   * Apply a physics impulse (in kg*m/s) directly to a racer's dynamic chassis.
   */
  public applyChassisImpulse(id: string, impulse: Vec3): void {
    const entry = this.chassisMap.get(id);
    if (!entry) return;
    entry.body.applyImpulse({ x: impulse.x, y: impulse.y, z: impulse.z }, true);
  }

  /**
   * Read Rapier's post-step chassis position and velocity back (for bump knockbacks & wall grinds).
   */
  public readChassisFromRapier(id: string): { pos: Vec3; vel: Vec3 } | null {
    const entry = this.chassisMap.get(id);
    if (!entry) return null;
    const t = entry.body.translation();
    const v = entry.body.linvel();
    return {
      pos: { x: t.x, y: t.y - entry.halfHeight - CHASSIS_GROUND_CLEARANCE_Y, z: t.z },
      vel: { x: v.x, y: v.y, z: v.z },
    };
  }

  /**
   * Advance the Rapier simulation by one fixed step.
   */
  public step(dt: number = RapierWorld.FIXED_DT): void {
    if (!this.world || !this.eventQueue) return;
    this.world.timestep = dt;
    this.world.step(this.eventQueue);
  }

  /**
   * Free Rapier WASM resources for the current track cleanly.
   */
  public disposeTrack(): void {
    this.chassisMap.clear();
    if (this.eventQueue) {
      try {
        this.eventQueue.free();
      } catch {
        // Already freed
      }
      this.eventQueue = null;
    }
    if (this.world) {
      try {
        this.world.free();
      } catch {
        // Already freed
      }
      this.world = null;
    }
  }

  public dispose(): void {
    this.disposeTrack();
  }
}
