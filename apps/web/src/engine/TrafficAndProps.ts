import { PropGrid, PROP_RADIUS } from './PropGrid';
import { isActionAllowed } from '@brum/shared';
import type {
  CircuitDef,
  CombatEvent,
  DestructibleKind,
  RaceMode,
  TrackSpline,
  Vec3,
  VehicleSimState,
  WeatherId,
} from '@brum/shared';
import type {
  ActiveDebris,
  ActiveDestructible,
  ActiveHazard,
  ActiveNpcVehicle,
  AudioCueEvent,
} from '../contracts';
import { sampleGroundHeight } from './RapierWorld';
import { addNitro, grantFireReserve, type VehicleAuxState } from './VehicleController';

const MAX_ACTIVE_DEBRIS = 96;
const DEBRIS_GRAVITY = -25;
const PROP_RESPAWN_MS = 16_000;

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEBRIS_COLORS: Record<DestructibleKind, readonly string[]> = {
  'gultik-stools': ['#E63946', '#1D70B8', '#FFF4E6'],
  cones: ['#FF6B1A', '#FFFFFF', '#FFB703'],
  planters: ['#2D936C', '#52B788', '#D97706'],
  'es-degan': ['#22C55E', '#A7F3D0', '#FDE047'],
  'galian-barriers': ['#FACC15', '#1F2937', '#F97316'],
  'cafe-tables': ['#F4A261', '#FFF8EC', '#2A9D8F'],
  'plastic-bottles': ['#38BDF8', '#E0F2FE', '#60A5FA'],
};

export interface TrafficPropsContext {
  circuit: CircuitDef;
  spline: TrackSpline;
  weatherId: WeatherId;
  raceTimeMs: number;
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
}

/**
 * Manages destructible Indonesian street props (zero slowdown + flying debris + Nitro!),
 * road hazards (hoppable polisi tidur / potholes, puddles, angkot ngetem, pak ogah),
 * and moving city-authentic NPC traffic (TransJakarta, Suroboyo Bus, Angkot, Ojol)
 * with SELIP MAUT! near-miss bonuses.
 */
export class TrafficAndPropsManager {
  public destructibles: ActiveDestructible[] = [];
  public debris: ActiveDebris[] = [];
  public hazards: ActiveHazard[] = [];
  public npcTraffic: ActiveNpcVehicle[] = [];

  private propGrid = new PropGrid([]);
  private debrisCounter = 0;
  private nearMissCooldowns = new Map<string, number>(); // key: `${racerId}:${npcId}` -> readyAtMs
  private npcBumpCooldowns = new Map<string, number>();
  private hopBonusCooldowns = new Map<string, number>();

  public reset(circuit: CircuitDef, spline: TrackSpline, mode: RaceMode): void {
    this.destructibles = [];
    this.debris = [];
    this.hazards = [];
    this.npcTraffic = [];
    this.debrisCounter = 0;
    this.nearMissCooldowns.clear();
    this.npcBumpCooldowns.clear();
    this.hopBonusCooldowns.clear();

    // 1. Populate deterministic destructible clusters
    for (const cluster of circuit.destructibles) {
      const rng = makeSeededRng(hashString(cluster.id));
      for (let i = 0; i < cluster.count; i++) {
        const fracS = cluster.count > 1 ? i / (cluster.count - 1) - 0.5 : 0;
        const offsetS = fracS * cluster.spreadS + (rng() - 0.5) * 2.2;
        const offsetX = (rng() - 0.5) * cluster.spreadX;
        const s = spline.wrapS(cluster.s + offsetS);
        const smp = spline.sample(s);
        const lat = Math.max(
          -(smp.halfWidth - 0.5),
          Math.min(smp.halfWidth - 0.5, cluster.x + offsetX),
        );
        const ground = sampleGroundHeight(s, lat, circuit, spline);
        const wp = spline.worldPos(s, lat, 0);

        this.destructibles.push({
          id: `${cluster.id}-${i}`,
          kind: cluster.kind,
          pos: { x: wp.x, y: ground.height, z: wp.z },
          yaw: smp.yaw + (rng() - 0.5) * 0.9,
          splineS: s,
          lateralX: lat,
          intact: true,
          respawnTimerMs: 0,
        });
      }
    }

    this.propGrid = new PropGrid(this.destructibles);

    // 2. Populate road hazards
    for (const h of circuit.hazards) {
      const s = spline.wrapS(h.s);
      const smp = spline.sample(s);
      const ground = sampleGroundHeight(s, h.x, circuit, spline);
      const wp = spline.worldPos(s, h.x, 0);
      this.hazards.push({
        id: h.id,
        kind: h.kind,
        pos: { x: wp.x, y: ground.height, z: wp.z },
        yaw: smp.yaw,
        splineS: s,
        lateralX: h.x,
        width: h.width ?? 3.2,
        length: h.length ?? 3.8,
        label: h.label,
      });
    }

    // 3. Populate city-authentic moving NPC traffic (refused in Formula; hazards are removed by circuitForMode)
    if (!isActionAllowed(mode, 'traffic')) return;
    const len = spline.length;
    if (circuit.cityId === 'jakarta') {
      const specs: Array<{
        kind: ActiveNpcVehicle['kind'];
        sFrac: number;
        lat: number;
        speed: number;
        color: string;
      }> = [
        { kind: 'transjakarta', sFrac: 0.14, lat: -5.8, speed: 19.5, color: '#0077C8' },
        { kind: 'transjakarta', sFrac: 0.44, lat: -5.8, speed: 18.5, color: '#0077C8' },
        { kind: 'transjakarta', sFrac: 0.76, lat: -5.8, speed: 20.0, color: '#0077C8' },
        { kind: 'angkot-npc', sFrac: 0.27, lat: 6.4, speed: 16.0, color: '#22B8CF' },
        { kind: 'angkot-npc', sFrac: 0.63, lat: 6.2, speed: 16.5, color: '#22B8CF' },
        { kind: 'ojol-npc', sFrac: 0.21, lat: 2.8, speed: 22.5, color: '#00AA13' },
        { kind: 'ojol-npc', sFrac: 0.37, lat: -2.2, speed: 23.0, color: '#00AA13' },
        { kind: 'ojol-npc', sFrac: 0.56, lat: 3.1, speed: 21.8, color: '#00AA13' },
        { kind: 'ojol-npc', sFrac: 0.88, lat: -2.8, speed: 22.2, color: '#00AA13' },
      ];
      specs.forEach((sp, idx) => this.spawnNpc(`npc-jkt-${idx}`, sp, len, circuit, spline));
    } else {
      const specs: Array<{
        kind: ActiveNpcVehicle['kind'];
        sFrac: number;
        lat: number;
        speed: number;
        color: string;
      }> = [
        { kind: 'suroboyo-bus', sFrac: 0.16, lat: -5.6, speed: 19.0, color: '#E11D48' },
        { kind: 'suroboyo-bus', sFrac: 0.48, lat: -5.6, speed: 18.2, color: '#E11D48' },
        { kind: 'suroboyo-bus', sFrac: 0.78, lat: -5.6, speed: 19.5, color: '#E11D48' },
        { kind: 'angkot-npc', sFrac: 0.30, lat: 5.8, speed: 16.2, color: '#0EA5E9' },
        { kind: 'angkot-npc', sFrac: 0.62, lat: 5.8, speed: 15.8, color: '#0EA5E9' },
        { kind: 'angkot-npc', sFrac: 0.86, lat: 5.5, speed: 16.5, color: '#0EA5E9' },
        { kind: 'ojol-npc', sFrac: 0.22, lat: 2.4, speed: 22.0, color: '#00AA13' },
        { kind: 'ojol-npc', sFrac: 0.54, lat: -2.1, speed: 22.8, color: '#00AA13' },
        { kind: 'ojol-npc', sFrac: 0.72, lat: 2.7, speed: 21.5, color: '#00AA13' },
      ];
      // Suroboyo Bus only runs in Surabaya; Malang and Yogyakarta keep the angkot and ojol.
      specs.filter(sp => circuit.cityId === 'surabaya' || sp.kind !== 'suroboyo-bus')
        .forEach((sp, idx) => this.spawnNpc(`npc-sby-${idx}`, sp, len, circuit, spline));
    }
  }

  private spawnNpc(
    id: string,
    spec: {
      kind: ActiveNpcVehicle['kind'];
      sFrac: number;
      lat: number;
      speed: number;
      color: string;
    },
    trackLength: number,
    circuit: CircuitDef,
    spline: TrackSpline,
  ): void {
    const s = spline.wrapS(spec.sFrac * trackLength);
    const smp = spline.sample(s);
    const clampedLat = Math.max(
      -(smp.halfWidth - 2.2),
      Math.min(smp.halfWidth - 2.2, spec.lat),
    );
    const ground = sampleGroundHeight(s, clampedLat, circuit, spline);
    const wp = spline.worldPos(s, clampedLat, 0);
    this.npcTraffic.push({
      id,
      kind: spec.kind,
      splineS: s,
      lateralX: clampedLat,
      speedMs: spec.speed,
      direction: 1,
      pos: { x: wp.x, y: ground.height, z: wp.z },
      yaw: smp.yaw,
      color: spec.color,
    });
  }

  /**
   * Smash all intact destructible props within `radius` (used by Telolet Basuri & Shockwave).
   */
  public smashPropsInRadius(
    center: Vec3,
    radius: number,
    actor: VehicleSimState,
    ctx: TrafficPropsContext,
  ): number {
    const rSq = radius * radius;
    let smashed = 0;
    for (let i = 0; i < this.destructibles.length; i++) {
      const prop = this.destructibles[i]!;
      if (!prop.intact) continue;
      if (Math.abs(prop.pos.y - center.y) > 3.5) continue;
      const dx = prop.pos.x - center.x;
      const dz = prop.pos.z - center.z;
      if (dx * dx + dz * dz <= rSq) {
        this.smashProp(prop, actor, ctx, 1.45);
        smashed += 1;
      }
    }
    return smashed;
  }

  private smashProp(
    prop: ActiveDestructible,
    racer: VehicleSimState,
    ctx: TrafficPropsContext,
    impulseMult: number = 1.0,
  ): void {
    prop.intact = false;
    prop.respawnTimerMs = PROP_RESPAWN_MS;
    racer.propsSmashed += 1;
    // ZERO slowdown! +7% Nitro (Angkot Lyn gets +25% bonus via addNitro)
    addNitro(racer, 7, true);

    // Special Surabaya 42°C Es Degan cooling & refreshment bonus!
    if (prop.kind === 'es-degan') {
      racer.heatLevel = Math.max(0, racer.heatLevel - 0.55);
      addNitro(racer, 8, true);
      if (racer.isPlayer) {
        ctx.emitCallout('ES DEGAN SEGER!!', 'MESIN ADEM · +15% NITRO!', '#22C55E', 1150, 1.1);
      }
    }

    // Spawn 3 spinning flying comic debris pieces
    const palette = DEBRIS_COLORS[prop.kind];
    const baseVx = racer.vel.x * 0.72 * impulseMult;
    const baseVz = racer.vel.z * 0.72 * impulseMult;

    for (let k = 0; k < 3; k++) {
      if (this.debris.length >= MAX_ACTIVE_DEBRIS) {
        this.debris.shift();
      }
      const angle = (k / 3) * Math.PI * 2 + (this.debrisCounter % 7) * 0.4;
      const spread = (4.5 + (k % 2) * 3.5) * impulseMult;
      this.debrisCounter += 1;
      this.debris.push({
        id: `deb-${this.debrisCounter}`,
        kind: prop.kind,
        pos: {
          x: prop.pos.x + Math.cos(angle) * 0.4,
          y: prop.pos.y + 0.5 + k * 0.25,
          z: prop.pos.z + Math.sin(angle) * 0.4,
        },
        vel: {
          x: baseVx + Math.cos(angle) * spread,
          y: (8.5 + k * 2.6) * impulseMult,
          z: baseVz + Math.sin(angle) * spread,
        },
        rot: { x: angle, y: prop.yaw, z: angle * 0.5 },
        angVel: {
          x: (k % 2 === 0 ? 1 : -1) * (8 + k * 2.5),
          y: (k === 1 ? -1 : 1) * (10 + k * 2),
          z: 7 + k * 3,
        },
        color: palette[k % palette.length]!,
        lifeMs: 0,
        maxLifeMs: 1150 + k * 200,
      });
    }

    ctx.emitCombatEvent({
      kind: 'prop-smash',
      actorId: racer.id,
      pos: { ...prop.pos },
      points: 25,
    });

    if (racer.isPlayer) {
      ctx.emitAudio({
        kind: 'prop-smash',
        intensity: 0.7,
        pitch: 0.92 + (this.debrisCounter % 5) * 0.05,
      });
      ctx.addShake(0.08);
    }
  }

  /**
   * Gently cruise ambient city NPC traffic during Live 3D Preview & Countdown so
   * Jakarta SCBD / Surabaya Tunjungan streets feel alive without clipping the stationary grid.
   */
  public stepAmbientTraffic(
    dt: number,
    circuit: CircuitDef,
    spline: TrackSpline,
    elapsedMs: number,
  ): void {
    for (let i = 0; i < this.npcTraffic.length; i++) {
      const npc = this.npcTraffic[i]!;
      npc.splineS = spline.wrapS(npc.splineS + npc.speedMs * 0.65 * npc.direction * dt);
      const smp = spline.sample(npc.splineS);
      let lat = npc.lateralX;
      if (npc.kind === 'ojol-npc') {
        lat += Math.sin(elapsedMs * 0.0014 + i * 2.1) * 0.015;
      }

      // Keep cruising traffic cleanly in outer lanes while passing the parked starting grid
      const distFromStart = spline.deltaS(0, npc.splineS);
      if (distFromStart > -52 && distFromStart < 18 && Math.abs(lat) < 5.4) {
        const targetOuter = lat >= 0 ? 5.8 : -5.8;
        lat += (targetOuter - lat) * Math.min(1, dt * 4.0);
      }

      const maxLat = Math.max(2.5, smp.halfWidth - 2.0);
      npc.lateralX = Math.max(-maxLat, Math.min(maxLat, lat));
      const ground = sampleGroundHeight(npc.splineS, npc.lateralX, circuit, spline);
      const wp = spline.worldPos(npc.splineS, npc.lateralX, 0);
      npc.pos.x = wp.x;
      npc.pos.y = ground.height;
      npc.pos.z = wp.z;
      npc.yaw = smp.yaw;
    }
  }

  public step(
    dt: number,
    racers: VehicleSimState[],
    auxMap: Map<string, VehicleAuxState>,
    ctx: TrafficPropsContext,
  ): void {
    const dtMs = dt * 1000;
    const { circuit, spline } = ctx;

    // ------------------------------------------------------------------
    // 1. DESTRUCTIBLES (respawn + collision smash with ZERO slowdown)
    // ------------------------------------------------------------------
    const nearby = this.propGrid.near(racers);
    for (let i = 0; i < this.destructibles.length; i++) {
      const prop = this.destructibles[i]!;
      if (!prop.intact) {
        prop.respawnTimerMs -= dtMs;
        if (prop.respawnTimerMs <= 0) {
          prop.intact = true;
          prop.respawnTimerMs = 0;
        }
        continue;
      }

      if (!nearby[i]) continue;
      for (let r = 0; r < racers.length; r++) {
        const racer = racers[r]!;
        if (Math.abs(racer.pos.y - prop.pos.y) > 2.4) continue;
        const dx = racer.pos.x - prop.pos.x;
        const dz = racer.pos.z - prop.pos.z;
        if (dx * dx + dz * dz <= PROP_RADIUS * PROP_RADIUS) {
          this.smashProp(prop, racer, ctx, 1.0);
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. ACTIVE FLYING DEBRIS PHYSICS
    // ------------------------------------------------------------------
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.lifeMs += dtMs;
      if (d.lifeMs >= d.maxLifeMs) {
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.y += DEBRIS_GRAVITY * dt;
      d.pos.x += d.vel.x * dt;
      d.pos.y += d.vel.y * dt;
      d.pos.z += d.vel.z * dt;
      d.rot.x += d.angVel.x * dt;
      d.rot.y += d.angVel.y * dt;
      d.rot.z += d.angVel.z * dt;
    }

    // ------------------------------------------------------------------
    // 3. ROAD HAZARDS (hoppable polisi-tidur / potholes, puddles, obstacles)
    // ------------------------------------------------------------------
    for (let i = 0; i < this.hazards.length; i++) {
      const haz = this.hazards[i]!;
      const halfW = haz.width * 0.5 + 0.7;
      const halfL = haz.length * 0.5 + 0.9;

      for (let r = 0; r < racers.length; r++) {
        const racer = racers[r]!;
        const aux = auxMap.get(racer.id);
        if (!aux) continue;

        const ds = Math.abs(spline.deltaS(haz.splineS, racer.splineS));
        if (ds > halfL) continue;
        const dLat = Math.abs(racer.lateralX - haz.lateralX);
        if (dLat > halfW) continue;

        const heightAboveHazard = racer.pos.y - haz.pos.y;
        const immune = racer.shieldTimerMs > 0 || racer.nitroMode === 'shockwave';

        // Hoppable ground hazards!
        if (haz.kind === 'polisi-tidur' || haz.kind === 'pothole') {
          if (heightAboveHazard > 0.35 && !racer.grounded) {
            // Reward hopping cleanly over polisi-tidur!
            const hopKey = `${racer.id}:${haz.id}`;
            const readyAt = this.hopBonusCooldowns.get(hopKey) ?? 0;
            if (ctx.raceTimeMs >= readyAt) {
              this.hopBonusCooldowns.set(hopKey, ctx.raceTimeMs + 3000);
              addNitro(racer, 8);
              grantFireReserve(racer, 1, 500, 3.0);
              if (racer.isPlayer) {
                ctx.emitAudio({ kind: 'drift-stage-1', intensity: 0.7, pitch: 1.15 });
                ctx.emitCallout(
                  haz.kind === 'polisi-tidur' ? 'LOMPAT POLISI TIDUR!' : 'LOMPAT GALIAN!',
                  '+8% NITRO!',
                  '#38BDF8',
                  950,
                  1.0,
                );
              }
            }
            continue;
          }

          if (aux.hazardCooldownMs > 0 || immune) continue;
          aux.hazardCooldownMs = 850;
          if (haz.kind === 'polisi-tidur') {
            racer.vel.y = Math.max(racer.vel.y, 5.2);
            racer.grounded = false;
            racer.vel.x *= 0.88;
            racer.vel.z *= 0.88;
            if (racer.isPlayer) {
              ctx.emitAudio({ kind: 'bump', intensity: 0.65 });
              ctx.addShake(0.24);
              ctx.emitCallout('POLISI TIDUR!', 'TEKAN SPACE BIAR LOMPAT!', '#FACC15', 950, 0.95);
            }
          } else if (racer.nitroMode !== 'perfect') {
            racer.vel.y = Math.max(racer.vel.y, 4.2);
            racer.grounded = false;
            racer.vel.x *= 0.78;
            racer.vel.z *= 0.78;
            if (racer.isPlayer) {
              ctx.emitAudio({ kind: 'bump', intensity: 0.8 });
              ctx.addShake(0.38);
              ctx.emitCallout('LUBANG GALIAN!', haz.label ?? 'PROYEK BELUM SELESAI!', '#F97316', 1050, 1.0);
            }
          }
          continue;
        }

        if (haz.kind === 'flood-puddle') {
          // Perfect Cyan Nitro & Shockwave completely ignore flood puddle drag!
          if (
            heightAboveHazard > 0.35 ||
            immune ||
            racer.nitroMode === 'perfect'
          ) {
            continue;
          }
          const drag = Math.pow(0.55, dt);
          racer.vel.x *= drag;
          racer.vel.z *= drag;
          // Cool Heat42 slightly in puddles too!
          racer.heatLevel = Math.max(0, racer.heatLevel - 0.35 * dt);
          if (racer.isPlayer && aux.hazardCooldownMs <= 0) {
            aux.hazardCooldownMs = 1200;
            ctx.emitCallout('GENANGAN BANJIR!', 'PAKE PERFECT NITRO BIAR ANTI SELIP!', '#38BDF8', 1000, 0.92);
          }
          continue;
        }

        // Solid roadside obstacles: angkot-ngetem & pak-ogah
        if (haz.kind === 'angkot-ngetem' || haz.kind === 'pak-ogah') {
          if (heightAboveHazard > 2.2) continue;
          if (aux.hazardCooldownMs > 0) continue;
          aux.hazardCooldownMs = 950;

          if (immune) {
            addNitro(racer, 12);
            if (racer.isPlayer) {
              ctx.emitAudio({ kind: 'prop-smash', intensity: 0.9 });
              ctx.addShake(0.2);
            }
            continue;
          }

          // Smooth bounce deflection away from obstacle
          const pushSign = racer.lateralX >= haz.lateralX ? 1 : -1;
          const smp = spline.sample(racer.splineS);
          racer.vel.x = racer.vel.x * 0.7 + smp.right.x * pushSign * 11;
          racer.vel.z = racer.vel.z * 0.7 + smp.right.z * pushSign * 11;
          if (racer.isPlayer) {
            ctx.emitAudio({ kind: 'bump', intensity: 0.85 });
            ctx.addShake(0.42);
            ctx.emitCallout(
              haz.kind === 'angkot-ngetem' ? 'ANGKOT NGETEM!!' : 'PAK OGAH MENDADAK!',
              haz.label ?? 'MINGGIR BANG!',
              '#EF4444',
              1100,
              1.05,
            );
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. MOVING NPC TRAFFIC + SELIP MAUT! NEAR-MISS NITRO BONUS
    // ------------------------------------------------------------------
    for (let i = 0; i < this.npcTraffic.length; i++) {
      const npc = this.npcTraffic[i]!;
      npc.splineS = spline.wrapS(npc.splineS + npc.speedMs * npc.direction * dt);
      const smp = spline.sample(npc.splineS);
      // Gentle weaving for Ojol traffic scooters
      let lat = npc.lateralX;
      if (npc.kind === 'ojol-npc') {
        lat += Math.sin(ctx.raceTimeMs * 0.0014 + i * 2.1) * 0.015;
      }
      const maxLat = Math.max(2.5, smp.halfWidth - 2.0);
      npc.lateralX = Math.max(-maxLat, Math.min(maxLat, lat));
      const ground = sampleGroundHeight(npc.splineS, npc.lateralX, circuit, spline);
      const wp = spline.worldPos(npc.splineS, npc.lateralX, 0);
      npc.pos.x = wp.x;
      npc.pos.y = ground.height;
      npc.pos.z = wp.z;
      npc.yaw = smp.yaw;

      const isBus = npc.kind === 'transjakarta' || npc.kind === 'suroboyo-bus';
      const npcHalfW = isBus ? 1.4 : npc.kind === 'angkot-npc' ? 1.05 : 0.65;
      const npcHalfL = isBus ? 5.2 : npc.kind === 'angkot-npc' ? 2.3 : 1.3;

      for (let r = 0; r < racers.length; r++) {
        const racer = racers[r]!;
        if (Math.abs(racer.pos.y - npc.pos.y) > 2.6) continue;

        const ds = spline.deltaS(npc.splineS, racer.splineS);
        const absDs = Math.abs(ds);
        const absDLat = Math.abs(racer.lateralX - npc.lateralX);

        // Collision check
        const hitHalfW = npcHalfW + 0.95;
        const hitHalfL = npcHalfL + 1.6;
        if (absDs < hitHalfL && absDLat < hitHalfW) {
          const bumpKey = `${racer.id}:${npc.id}`;
          const readyAt = this.npcBumpCooldowns.get(bumpKey) ?? 0;
          if (ctx.raceTimeMs >= readyAt) {
            this.npcBumpCooldowns.set(bumpKey, ctx.raceTimeMs + 650);
            const pushSign = racer.lateralX >= npc.lateralX ? 1 : -1;
            const immune = racer.shieldTimerMs > 0 || racer.nitroMode === 'shockwave';
            if (immune) {
              // Blast cleanly past bus/angkot!
              racer.pos.x += smp.right.x * pushSign * 0.85;
              racer.pos.z += smp.right.z * pushSign * 0.85;
              addNitro(racer, 10);
            } else {
              racer.pos.x += smp.right.x * pushSign * 1.1;
              racer.pos.z += smp.right.z * pushSign * 1.1;
              racer.vel.x = racer.vel.x * 0.78 + smp.right.x * pushSign * 10;
              racer.vel.z = racer.vel.z * 0.78 + smp.right.z * pushSign * 10;
            }
            if (racer.isPlayer) {
              ctx.emitAudio({ kind: 'bump', intensity: immune ? 0.5 : 0.85 });
              ctx.addShake(immune ? 0.18 : 0.42);
            }
          }
          continue;
        }

        // Near-Miss check: passing within 2.4m clearance at > 26 m/s (~94 km/h) -> SELIP MAUT!!
        const clearanceLat = absDLat - hitHalfW;
        if (
          racer.speedMs > 26 &&
          absDs < hitHalfL + 1.4 &&
          clearanceLat >= 0 &&
          clearanceLat <= 2.4
        ) {
          const nmKey = `${racer.id}:${npc.id}`;
          const readyAt = this.nearMissCooldowns.get(nmKey) ?? 0;
          if (ctx.raceTimeMs >= readyAt) {
            this.nearMissCooldowns.set(nmKey, ctx.raceTimeMs + 2200);
            addNitro(racer, 10, true);
            grantFireReserve(racer, 1, 550, 2.5);
            if (racer.isPlayer) {
              ctx.emitAudio({ kind: 'drift-stage-1', intensity: 0.85, pitch: 1.24 });
              ctx.emitCallout('SELIP MAUT!!', '+10% NITRO!', '#00E5FF', 1050, 1.12);
              ctx.addShake(0.12);
            }
          }
        }
      }
    }
  }
}
