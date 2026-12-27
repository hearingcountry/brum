import {
  getItem,
  getVehicle,
  rollItemForRank,
  type CircuitDef,
  type CombatEvent,
  type ItemId,
  type TrackSpline,
  type Vec3,
  type VehicleSimState,
} from '@brum/shared';
import type {
  ActiveItemBox,
  ActiveProjectile,
  ActiveToken,
  ActiveTrap,
  AudioCueEvent,
} from '../contracts';
import { sampleGroundHeight } from './RapierWorld';
import { addNitro, grantFireReserve, type VehicleAuxState } from './VehicleController';

const ITEM_BOX_RESPAWN_MS = 5000;
const TOKEN_RESPAWN_MS = 8500;
const MAX_TOKENS = 10;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface CombatStepContext {
  circuit: CircuitDef;
  spline: TrackSpline;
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
  triggerSlowMo: (scale: number, durationMs: number) => void;
  smashPropsInRadius: (center: Vec3, radius: number, actor: VehicleSimState) => number;
  applyRapierImpulse: (racerId: string, impulse: Vec3) => void;
}

/**
 * Manages Paket COD Item Boxes, ⭐ Tokens (10 = GACOR juiced!), all 7 Indonesian battle items,
 * projectiles, traps, homing lock-on, and car-to-car Takedowns (360 / Shockwave / Shield / Slam).
 */
export class CombatSystem {
  public itemBoxes: ActiveItemBox[] = [];
  public tokens: ActiveToken[] = [];
  public projectiles: ActiveProjectile[] = [];
  public traps: ActiveTrap[] = [];

  private entityCounter = 0;
  private collisionCooldowns = new Map<string, number>();

  public reset(circuit: CircuitDef, spline: TrackSpline): void {
    this.itemBoxes = [];
    this.tokens = [];
    this.projectiles = [];
    this.traps = [];
    this.entityCounter = 0;
    this.collisionCooldowns.clear();

    // 1. Spawn Paket COD Item Boxes
    for (const row of circuit.itemBoxes) {
      const s = spline.wrapS(row.s);
      for (let i = 0; i < row.lanes.length; i++) {
        const lat = row.lanes[i]!;
        const ground = sampleGroundHeight(s, lat, circuit, spline);
        const wp = spline.worldPos(s, lat, 0);
        this.itemBoxes.push({
          id: `${row.id}-${i}`,
          pos: { x: wp.x, y: ground.height + 1.25, z: wp.z },
          splineS: s,
          lateralX: lat,
          active: true,
          respawnTimerMs: 0,
        });
      }
    }

    // 2. Spawn ⭐ Tokens (supporting parabolic aerial arcs over ramps!)
    for (const row of circuit.tokens) {
      for (let i = 0; i < row.count; i++) {
        const s = spline.wrapS(row.s + i * row.spacing);
        const ground = sampleGroundHeight(s, row.x, circuit, spline);
        const wp = spline.worldPos(s, row.x, 0);
        let arcOffset = 1.05;
        if (row.arcHeight && row.arcHeight > 0 && row.count > 1) {
          const u = i / (row.count - 1); // 0..1
          const parabola = 4 * u * (1 - u); // 0 -> 1 -> 0
          arcOffset = 1.15 + parabola * row.arcHeight;
        }
        this.tokens.push({
          id: `${row.id}-${i}`,
          pos: { x: wp.x, y: ground.height + arcOffset, z: wp.z },
          splineS: s,
          lateralX: row.x,
          active: true,
          respawnTimerMs: 0,
        });
      }
    }
  }

  /**
   * Find closest visible target ahead along the track spline for homing lock-on HUD reticle.
   */
  public findHomingTarget(
    caster: VehicleSimState,
    racers: VehicleSimState[],
    spline: TrackSpline,
  ): VehicleSimState | null {
    if (caster.heldItem !== 'gas-melon' && caster.heldItem !== 'tahu-bulat-shot') {
      return null;
    }
    let best: VehicleSimState | null = null;
    let bestDs = 105;

    for (let i = 0; i < racers.length; i++) {
      const other = racers[i]!;
      if (other.id === caster.id || other.finished) continue;
      const ds = spline.deltaS(caster.splineS, other.splineS);
      if (ds > 4 && ds < bestDs) {
        bestDs = ds;
        best = other;
      }
    }
    return best;
  }

  /**
   * Execute a racer's currently held battle item (normal or 10-token GACOR juiced!).
   */
  public useItem(
    racer: VehicleSimState,
    racers: VehicleSimState[],
    auxMap: Map<string, VehicleAuxState>,
    itemBackward: boolean,
    ctx: CombatStepContext,
  ): void {
    const itemId = racer.heldItem;
    if (!itemId || racer.stunTimerMs > 0) return;

    const juiced = racer.tokens >= MAX_TOKENS;
    racer.heldItem = null;

    const fwdX = Math.sin(racer.yaw);
    const fwdZ = Math.cos(racer.yaw);

    ctx.emitCombatEvent({
      kind: 'item-used',
      actorId: racer.id,
      itemId,
      juiced,
      pos: { ...racer.pos },
      callout: getItem(itemId).shortLabel,
    });

    switch (itemId) {
      case 'gas-melon': {
        if (itemBackward) {
          this.spawnTrap('oil-slick', racer, -3.5, 0, juiced ? 4.4 : 3.2, ctx);
          if (racer.isPlayer) {
            ctx.emitAudio({ kind: 'gas-melon-launch', intensity: 0.75 });
            ctx.emitCallout('GAS MELON BELAKANG!', 'AWAS MELEDAK!', '#22C55E', 1050, 1.0);
          }
          break;
        }
        const target = this.findNearestAhead(racer, racers, ctx.spline, 130);
        const speed = Math.max(88, racer.speedMs + 34);
        this.spawnProjectile(
          'gas-melon',
          racer,
          target?.id,
          juiced,
          {
            x: racer.pos.x + fwdX * 2.6,
            y: racer.pos.y + 1.0,
            z: racer.pos.z + fwdZ * 2.6,
          },
          { x: fwdX * speed, y: 0, z: fwdZ * speed },
          racer.yaw,
          juiced ? 5200 : 4500,
        );
        if (juiced) {
          grantFireReserve(racer, 1, 1400, 5.0);
        }
        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'gas-melon-launch', intensity: 1.0 });
          ctx.emitCallout(
            juiced ? 'GAS MELON GACOR!!' : 'GAS MELON 3KG!',
            target ? `MENGUNCI ${target.name.toUpperCase()}!` : 'MELUNCUR!!',
            '#22C55E',
            1100,
            1.08,
          );
        }
        break;
      }

      case 'tahu-bulat-shot': {
        if (itemBackward) {
          this.spawnTrap('oil-slick', racer, -3.2, 0, juiced ? 4.2 : 3.0, ctx);
          if (racer.isPlayer) {
            ctx.emitAudio({ kind: 'tahu-throw', intensity: 0.8 });
            ctx.emitCallout('MINYAK GORENG PANAS!', 'JEBAKAN BELAKANG!', '#F59E0B', 1000, 1.0);
          }
          break;
        }
        // Pick-Up Tahu Bulat perk: projectiles travel farther & faster!
        const perkMult = racer.vehicleId === 'tahu-bulat' ? 1.28 : 1.0;
        const baseSpeed = Math.max(82, racer.speedMs + 30) * perkMult;
        const maxAge = Math.round(4800 * perkMult);
        const target = this.findNearestAhead(racer, racers, ctx.spline, 110);
        const spreadAngles = juiced ? [-0.14, 0, 0.14] : [0];

        for (const aOff of spreadAngles) {
          const shotYaw = racer.yaw + aOff;
          const sx = Math.sin(shotYaw);
          const sz = Math.cos(shotYaw);
          this.spawnProjectile(
            'tahu-bulat-shot',
            racer,
            aOff === 0 ? target?.id : undefined,
            juiced,
            {
              x: racer.pos.x + sx * 2.4,
              y: racer.pos.y + 0.9,
              z: racer.pos.z + sz * 2.4,
            },
            { x: sx * baseSpeed, y: 2.5, z: sz * baseSpeed },
            shotYaw,
            maxAge,
          );
        }
        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'tahu-throw', intensity: 0.95 });
          ctx.emitCallout(
            juiced ? 'TRIPLE TAHU DADAKAN!!' : 'TAHU BULAT SHOT!',
            'DIGORENG DADAKAN 500-AN!',
            '#F59E0B',
            1100,
            1.08,
          );
        }
        break;
      }

      case 'telolet-basuri': {
        // Sound Horeg perk: +35% shockwave & Basuri radius!
        const baseRadius = 16.0;
        const radius =
          baseRadius *
          (juiced ? 1.22 : 1.0) *
          (racer.vehicleId === 'sound-horeg' ? 1.35 : 1.0);

        addNitro(racer, juiced ? 35 : 22);
        ctx.smashPropsInRadius(racer.pos, radius, racer);

        let hitCount = 0;
        for (const other of racers) {
          if (other.id === racer.id) continue;
          const dx = other.pos.x - racer.pos.x;
          const dz = other.pos.z - racer.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > radius) continue;

          if (this.tryShieldBlock(other, racer, 'telolet-basuri', ctx)) continue;

          const nx = dist > 0.1 ? dx / dist : 1;
          const nz = dist > 0.1 ? dz / dist : 0;
          const resist = other.vehicleId === 'sound-horeg' ? 0.25 : 1.0;
          const kick = (juiced ? 24 : 18) * resist;
          other.vel.x += nx * kick;
          other.vel.z += nz * kick;
          other.vel.y = Math.max(other.vel.y, 7.2 * resist);
          other.grounded = false;
          other.stunTimerMs = Math.max(other.stunTimerMs, juiced ? 950 : 650);
          ctx.applyRapierImpulse(other.id, { x: nx * kick * 450, y: 2400, z: nz * kick * 450 });
          hitCount += 1;

          const actorAux = auxMap.get(racer.id);
          if (actorAux) actorAux.itemHits += 1;

          ctx.emitCombatEvent({
            kind: 'item-hit',
            actorId: racer.id,
            targetId: other.id,
            itemId: 'telolet-basuri',
            juiced,
            pos: { ...other.pos },
            callout: 'TELOLET BASURI!!',
          });
        }

        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'basuri-horn', intensity: 1.0 });
          ctx.addShake(0.48);
          ctx.emitCallout(
            juiced ? 'SUPER BASURI HOREG!!' : 'TELOLET BASURI!!',
            hitCount > 0 ? `${hitCount} RIVAL TERPENTAL! +NITRO!` : 'OM TELOLET OM! +NITRO!',
            '#EC4899',
            1400,
            1.22,
          );
        }
        break;
      }

      case 'emak-curse': {
        // Blue-Shell style rocket hunting 1st place (or rival ahead if caster is 1st; GACOR hits ALL ahead!)
        const targets: VehicleSimState[] = [];
        if (juiced) {
          for (const other of racers) {
            if (other.id !== racer.id && !other.finished && other.lapProgress > racer.lapProgress) {
              targets.push(other);
            }
          }
        }
        if (targets.length === 0) {
          const leader = this.findLeaderOrAhead(racer, racers);
          if (leader) targets.push(leader);
        }

        for (const t of targets) {
          this.spawnProjectile(
            'emak-curse',
            racer,
            t.id,
            juiced,
            {
              x: racer.pos.x + fwdX * 2.0,
              y: racer.pos.y + 2.2,
              z: racer.pos.z + fwdZ * 2.0,
            },
            { x: fwdX * 96, y: 1.5, z: fwdZ * 96 },
            racer.yaw,
            7500,
          );
        }

        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'emak-curse', intensity: 0.95 });
          ctx.emitCallout(
            juiced ? 'SEIN EMAK MASSAL!!' : 'KUTUKAN SEIN EMAK!',
            targets[0] ? `MENGINCAR ${targets[0].name.toUpperCase()}!` : 'SEIN KIRI BELOK KANAN!',
            '#EF4444',
            1350,
            1.18,
          );
        }
        break;
      }

      case 'jukir-gaib': {
        if (juiced) {
          // Row of 3 Jukir Gaib across the road!
          this.spawnTrap('jukir-gaib', racer, -3.5, -3.2, 3.4, ctx);
          this.spawnTrap('jukir-gaib', racer, -3.5, 0, 3.4, ctx);
          this.spawnTrap('jukir-gaib', racer, -3.5, 3.2, 3.4, ctx);
        } else {
          this.spawnTrap('jukir-gaib', racer, -3.5, 0, 3.4, ctx);
        }
        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'jukir-whistle', intensity: 0.85 });
          ctx.emitCallout(
            juiced ? 'GENG JUKIR GAIB!!' : 'JUKIR GAIB TERPASANG!',
            'PRIIIT! TERUS... TERUS...!',
            '#F97316',
            1150,
            1.08,
          );
        }
        break;
      }

      case 'kopi-nitro': {
        if (juiced) {
          racer.nitro = 100;
          grantFireReserve(racer, 3, 3900, 11);
        } else {
          addNitro(racer, 55);
          grantFireReserve(racer, 2, 2700, 8);
        }
        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'nitro-perfect', intensity: 1.0, pitch: juiced ? 1.2 : 1.05 });
          ctx.addShake(0.32);
          const sub = { surabaya: 'KOPI GIRAS SURABAYA!', malang: 'KOPI DAMPIT MALANG!',
            jogja: 'KOPI JOSS JOGJA!', jakarta: 'LEMBUR SCBD GASPOL!', fiktif: 'GASPOL FORMULA!' }[ctx.circuit.cityId];
          ctx.emitCallout(
            juiced ? 'ES KOPI EXTRA SHOT!!' : 'KOPI GULA AREN NITRO!',
            juiced ? '⚡ NITRO 100% + GASPOL BIRU!' : `${sub} +55% NITRO!`,
            '#00E5FF',
            1400,
            1.18,
          );
        }
        break;
      }

      case 'strobo-shield': {
        // Pajeroner Strobo perk: +30% shield duration!
        const perkMult = racer.vehicleId === 'pajeroner-strobo' ? 1.3 : 1.0;
        const dur = (juiced ? 6500 : 4500) * perkMult;
        racer.shieldTimerMs = Math.max(racer.shieldTimerMs, dur);
        // Clear negative curses on shield activation
        racer.emakCurseTimerMs = 0;
        racer.jukirTimerMs = 0;
        if (racer.isPlayer) {
          ctx.emitAudio({ kind: 'strobo-siren', intensity: 1.0 });
          ctx.emitCallout(
            juiced ? 'PATWAL VIP GACOR!!' : 'PERISAI STROBO!',
            'TOT-TOT WUK-WUK! ANTI ITEM & TABRAK!',
            '#3B82F6',
            1350,
            1.15,
          );
        }
        break;
      }
    }
  }

  /**
   * Radial Shockwave Nitro blast knocking nearby rivals away and smashing nearby props!
   */
  public triggerShockwaveKnockback(
    actor: VehicleSimState,
    radius: number,
    racers: VehicleSimState[],
    auxMap: Map<string, VehicleAuxState>,
    ctx: CombatStepContext,
  ): void {
    ctx.smashPropsInRadius(actor.pos, radius, actor);

    // Start-line grace period: never spin out or knock rivals off the grid in the first 5 seconds!
    if (ctx.raceTimeMs < 5000) return;

    for (const victim of racers) {
      if (victim.id === actor.id) continue;
      const dx = victim.pos.x - actor.pos.x;
      const dz = victim.pos.z - actor.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      if (victim.shieldTimerMs > 0 || victim.nitroMode === 'shockwave') continue;

      const nx = dist > 0.1 ? dx / dist : 1;
      const nz = dist > 0.1 ? dz / dist : 0;
      const resist = victim.vehicleId === 'sound-horeg' ? 0.3 : 1.0;
      victim.vel.x += nx * 22 * resist;
      victim.vel.z += nz * 22 * resist;
      victim.vel.y = Math.max(victim.vel.y, 8.5 * resist);
      victim.grounded = false;

      if (dist < radius * 0.72) {
        this.awardTakedown(actor, victim, 'SHOCKWAVE TAKEDOWN!!', false, auxMap, ctx);
      } else {
        victim.stunTimerMs = Math.max(victim.stunTimerMs, 950);
      }
    }
  }

  /**
   * Step pickups, projectiles, traps, and car-to-car Takedowns.
   */
  public step(
    dt: number,
    racers: VehicleSimState[],
    auxMap: Map<string, VehicleAuxState>,
    ctx: CombatStepContext,
  ): void {
    const dtMs = dt * 1000;
    const { circuit, spline } = ctx;

    // ------------------------------------------------------------------
    // 1. PAKET COD ITEM BOXES (5s respawn)
    // ------------------------------------------------------------------
    for (let i = 0; i < this.itemBoxes.length; i++) {
      const box = this.itemBoxes[i]!;
      if (!box.active) {
        box.respawnTimerMs -= dtMs;
        if (box.respawnTimerMs <= 0) {
          box.active = true;
          box.respawnTimerMs = 0;
        }
        continue;
      }

      for (let r = 0; r < racers.length; r++) {
        const racer = racers[r]!;
        if (Math.abs(racer.pos.y - box.pos.y) > 2.6) continue;
        const dx = racer.pos.x - box.pos.x;
        const dz = racer.pos.z - box.pos.z;
        if (dx * dx + dz * dz <= 2.4 * 2.4) {
          box.active = false;
          box.respawnTimerMs = ITEM_BOX_RESPAWN_MS;
          if (racer.heldItem === null) {
            const rolled = rollItemForRank(racer.rank, racers.length);
            racer.heldItem = rolled;
            if (racer.isPlayer) {
              const itemDef = getItem(rolled);
              ctx.emitAudio({ kind: 'item-pickup', intensity: 0.9 });
              ctx.emitCallout(
                `PAKET COD: ${itemDef.shortLabel}!`,
                racer.tokens >= MAX_TOKENS ? '⚡ GACOR UPGRADE AKTIF!' : '[E] PAKAI ITEM!',
                itemDef.color,
                1250,
                1.05,
              );
            }
          }
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. ⭐ TOKENS (max 10 -> GACOR juiced!)
    // ------------------------------------------------------------------
    for (let i = 0; i < this.tokens.length; i++) {
      const tok = this.tokens[i]!;
      if (!tok.active) {
        tok.respawnTimerMs -= dtMs;
        if (tok.respawnTimerMs <= 0) {
          tok.active = true;
          tok.respawnTimerMs = 0;
        }
        continue;
      }

      for (let r = 0; r < racers.length; r++) {
        const racer = racers[r]!;
        const dx = racer.pos.x - tok.pos.x;
        const dy = racer.pos.y + 0.9 - tok.pos.y;
        const dz = racer.pos.z - tok.pos.z;
        if (dx * dx + dy * dy + dz * dz <= 2.6 * 2.6) {
          tok.active = false;
          tok.respawnTimerMs = TOKEN_RESPAWN_MS;
          const wasMax = racer.tokens >= MAX_TOKENS;
          racer.tokens = Math.min(MAX_TOKENS, racer.tokens + 1);
          addNitro(racer, 4);
          if (racer.isPlayer) {
            ctx.emitAudio({
              kind: 'token-pickup',
              intensity: 0.75,
              pitch: 0.95 + racer.tokens * 0.035,
            });
            if (!wasMax && racer.tokens === MAX_TOKENS) {
              ctx.emitCallout('⭐ 10 TOKEN GACOR!!', '+4% TOP SPEED & ITEM SUPER!', '#FACC15', 1500, 1.2);
            }
          }
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. PROJECTILES (Gas Melon, Tahu Bulat, Emak Curse Blue-Shell!)
    // ------------------------------------------------------------------
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i]!;
      proj.ageMs += dtMs;
      if (proj.ageMs >= proj.maxAgeMs) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const speed = Math.max(60, Math.hypot(proj.vel.x, proj.vel.z));
      const target = proj.targetId
        ? racers.find((r) => r.id === proj.targetId && !r.finished) ?? null
        : null;

      if (proj.itemId === 'emak-curse' && target) {
        // Blue-shell style swooping pursuit directly toward target!
        const dx = target.pos.x - proj.pos.x;
        const dz = target.pos.z - proj.pos.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        const pursueSpeed = Math.max(98, target.speedMs + 34);
        proj.vel.x = (dx / dist) * pursueSpeed;
        proj.vel.z = (dz / dist) * pursueSpeed;
        proj.yaw = Math.atan2(proj.vel.x, proj.vel.z);
        proj.pos.x += proj.vel.x * dt;
        proj.pos.z += proj.vel.z * dt;
        const sp = spline.projectWorldToSpline(proj.pos);
        const gh = sampleGroundHeight(sp.s, sp.lateralX, circuit, spline).height;
        const hoverY = dist < 12 ? target.pos.y + 1.0 : gh + 2.8 + Math.sin(proj.ageMs * 0.012) * 0.6;
        proj.pos.y += (hoverY - proj.pos.y) * Math.min(1, 10 * dt);
      } else {
        // Track-hugging homing for Gas Melon & bouncing Tahu Bulat!
        if (target) {
          const dx = target.pos.x - proj.pos.x;
          const dz = target.pos.z - proj.pos.z;
          const desiredYaw = Math.atan2(dx, dz);
          let diff = (desiredYaw - proj.yaw) % (Math.PI * 2);
          if (diff > Math.PI) diff -= Math.PI * 2;
          if (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = (proj.itemId === 'gas-melon' ? 4.8 : 2.6) * dt;
          proj.yaw += clamp(diff, -maxTurn, maxTurn);
          proj.vel.x = Math.sin(proj.yaw) * speed;
          proj.vel.z = Math.cos(proj.yaw) * speed;
        } else {
          // Follow track spline curve gently so shots hug sweeping corners!
          const sp = spline.projectWorldToSpline(proj.pos);
          let diff = (sp.sample.yaw - proj.yaw) % (Math.PI * 2);
          if (diff > Math.PI) diff -= Math.PI * 2;
          if (diff < -Math.PI) diff += Math.PI * 2;
          proj.yaw += clamp(diff, -1.8 * dt, 1.8 * dt);
          proj.vel.x = Math.sin(proj.yaw) * speed;
          proj.vel.z = Math.cos(proj.yaw) * speed;
        }

        proj.pos.x += proj.vel.x * dt;
        proj.pos.z += proj.vel.z * dt;

        const sp = spline.projectWorldToSpline(proj.pos);
        const gh = sampleGroundHeight(sp.s, sp.lateralX, circuit, spline).height;
        if (proj.itemId === 'tahu-bulat-shot') {
          // Bouncing crispy tofu ball!
          proj.pos.y = gh + 0.65 + Math.abs(Math.sin(proj.ageMs * 0.014)) * 1.45;
        } else {
          proj.pos.y = gh + 1.05;
        }
      }

      // Check hit against racers
      let exploded = false;
      for (let r = 0; r < racers.length; r++) {
        const victim = racers[r]!;
        if (victim.id === proj.ownerId && proj.ageMs < 500) continue;
        if (proj.itemId === 'emak-curse' && proj.targetId && victim.id !== proj.targetId) {
          continue;
        }

        const dx = victim.pos.x - proj.pos.x;
        const dz = victim.pos.z - proj.pos.z;
        const hitR = proj.itemId === 'gas-melon' ? 2.8 : 2.45;
        if (dx * dx + dz * dz <= hitR * hitR && Math.abs(victim.pos.y - proj.pos.y) < 3.5) {
          this.resolveProjectileImpact(proj, victim, racers, auxMap, ctx);
          exploded = true;
          break;
        }
      }

      if (exploded) {
        this.projectiles.splice(i, 1);
      }
    }

    // ------------------------------------------------------------------
    // 4. TRAPS (Jukir Gaib & Hot Oil Slick)
    // ------------------------------------------------------------------
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const trap = this.traps[i]!;
      trap.ageMs += dtMs;
      if (trap.triggered || trap.ageMs >= trap.maxAgeMs) {
        this.traps.splice(i, 1);
        continue;
      }

      for (let r = 0; r < racers.length; r++) {
        const victim = racers[r]!;
        if (victim.id === trap.ownerId && trap.ageMs < 950) continue;
        if (Math.abs(victim.pos.y - trap.pos.y) > 2.2) continue;

        const dx = victim.pos.x - trap.pos.x;
        const dz = victim.pos.z - trap.pos.z;
        if (dx * dx + dz * dz <= trap.radius * trap.radius) {
          trap.triggered = true;
          const actor = racers.find((x) => x.id === trap.ownerId) ?? null;

          if (this.tryShieldBlock(victim, actor, trap.kind === 'jukir-gaib' ? 'jukir-gaib' : 'tahu-bulat-shot', ctx)) {
            break;
          }

          if (trap.kind === 'jukir-gaib') {
            victim.jukirTimerMs = Math.max(victim.jukirTimerMs, 2400);
            victim.tokens = Math.max(0, victim.tokens - 1);
            if (victim.isPlayer) {
              ctx.emitAudio({ kind: 'jukir-whistle', intensity: 1.0 });
              ctx.addShake(0.32);
              ctx.emitCallout('PRIIIT! -Rp 2.000!!', '"Terus... terus... KENA!"', '#F97316', 1650, 1.2);
            } else if (actor?.isPlayer) {
              ctx.emitAudio({ kind: 'jukir-whistle', intensity: 0.8 });
              ctx.emitCallout('JUKIR GAIB KENA!', `${victim.name.toUpperCase()} DIPALAK!`, '#F97316', 1200, 1.05);
            }
          } else {
            victim.stunTimerMs = Math.max(victim.stunTimerMs, 1150);
            victim.fireTier = 0;
            victim.reserveTimerMs = 0;
            if (victim.isPlayer) {
              ctx.emitAudio({ kind: 'bump', intensity: 0.9 });
              ctx.addShake(0.4);
              ctx.emitCallout('KEPELESET MINYAK!', 'OLENG!!', '#F59E0B', 1100, 1.05);
            }
          }

          if (actor) {
            const actorAux = auxMap.get(actor.id);
            if (actorAux) actorAux.itemHits += 1;
            ctx.emitCombatEvent({
              kind: 'item-hit',
              actorId: actor.id,
              targetId: victim.id,
              itemId: trap.kind === 'jukir-gaib' ? 'jukir-gaib' : 'tahu-bulat-shot',
              pos: { ...victim.pos },
              callout: trap.kind === 'jukir-gaib' ? 'PRIIIT! -Rp 2.000' : 'MINYAK PANAS!',
            });
          }
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. CAR-TO-CAR COLLISIONS & TAKEDOWNS (360 / Shockwave / Shield / Slam)
    // ------------------------------------------------------------------
    // Start-line grace period: first 5s disable slam/360/ram takedowns (gentle separation only!)
    const startGrace = ctx.raceTimeMs < 5000;

    for (let i = 0; i < racers.length; i++) {
      const a = racers[i]!;
      for (let j = i + 1; j < racers.length; j++) {
        const b = racers[j]!;
        if (Math.abs(a.pos.y - b.pos.y) > 2.4) continue;

        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dz * dz;

        // Wider hit check if either racer is doing a 360 Flat-Spin (disabled during start grace)
        const aSpinR =
          !startGrace && a.spin360TimerMs > 0 ? (a.vehicleId === 'matic-emak' ? 4.75 : 3.8) : 0;
        const bSpinR =
          !startGrace && b.spin360TimerMs > 0 ? (b.vehicleId === 'matic-emak' ? 4.75 : 3.8) : 0;
        const contactRadius = Math.max(2.35, aSpinR, bSpinR);

        if (distSq > contactRadius * contactRadius) continue;

        const dist = Math.max(0.05, Math.sqrt(distSq));
        const nx = dx / dist;
        const nz = dz / dist;

        const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
        const readyAt = this.collisionCooldowns.get(pairKey) ?? 0;

        // Check Takedowns first (disabled during 5s start-line grace period)!
        const aSpinHit = !startGrace && aSpinR > 0 && dist <= aSpinR;
        const bSpinHit = !startGrace && bSpinR > 0 && dist <= bSpinR;
        const aShieldRam = !startGrace && a.shieldTimerMs > 0 && dist <= 2.9;
        const bShieldRam = !startGrace && b.shieldTimerMs > 0 && dist <= 2.9;
        const aShockRam = !startGrace && a.nitroMode === 'shockwave' && dist <= 3.3;
        const bShockRam = !startGrace && b.nitroMode === 'shockwave' && dist <= 3.3;

        const massA = getVehicle(a.vehicleId).physicsTuning.massKg;
        const massB = getVehicle(b.vehicleId).physicsTuning.massKg;
        const relVel = Math.hypot(a.vel.x - b.vel.x, a.vel.z - b.vel.z);

        if (ctx.raceTimeMs >= readyAt) {
          let takedownHandled = false;

          if (!startGrace) {
            if ((aSpinHit || aShockRam || aShieldRam) && !(bSpinHit || bShockRam || bShieldRam)) {
              const label = aSpinHit
                ? '360 TAKEDOWN!!'
                : aShockRam
                  ? 'SHOCKWAVE TAKEDOWN!!'
                  : 'STROBO TAKEDOWN!!';
              this.awardTakedown(a, b, label, aSpinHit, auxMap, ctx);
              this.collisionCooldowns.set(pairKey, ctx.raceTimeMs + 950);
              takedownHandled = true;
            } else if ((bSpinHit || bShockRam || bShieldRam) && !(aSpinHit || aShockRam || aShieldRam)) {
              const label = bSpinHit
                ? '360 TAKEDOWN!!'
                : bShockRam
                  ? 'SHOCKWAVE TAKEDOWN!!'
                  : 'STROBO TAKEDOWN!!';
              this.awardTakedown(b, a, label, bSpinHit, auxMap, ctx);
              this.collisionCooldowns.set(pairKey, ctx.raceTimeMs + 950);
              takedownHandled = true;
            } else if (dist <= 2.4 && relVel > 10.5) {
              // Heavyweight Slam Takedown!
              if (massA >= massB * 1.32 && a.speedMs > b.speedMs + 4) {
                this.awardTakedown(a, b, 'SLAM TAKEDOWN!!', false, auxMap, ctx);
                this.collisionCooldowns.set(pairKey, ctx.raceTimeMs + 1000);
                takedownHandled = true;
              } else if (massB >= massA * 1.32 && b.speedMs > a.speedMs + 4) {
                this.awardTakedown(b, a, 'SLAM TAKEDOWN!!', false, auxMap, ctx);
                this.collisionCooldowns.set(pairKey, ctx.raceTimeMs + 1000);
                takedownHandled = true;
              }
            }
          }

          if (!takedownHandled && dist <= 2.35) {
            this.collisionCooldowns.set(pairKey, ctx.raceTimeMs + 280);
            if ((a.isPlayer || b.isPlayer) && relVel > 2.0) {
              const bumpScale = startGrace ? 0.45 : 1.0;
              ctx.emitAudio({ kind: 'bump', intensity: clamp((relVel / 18) * bumpScale, 0.2, 0.85) });
              ctx.addShake(clamp(relVel * 0.018 * bumpScale, 0.05, 0.32));
            }
          }
        }

        // Physical body separation & mass-weighted elastic arcade bump (extra gentle during start grace)
        if (dist < 2.25) {
          const overlap = (2.25 - dist) * (startGrace ? 0.38 : 0.52);
          const totalM = massA + massB;
          const ratioA = (massB / totalM) * (a.vehicleId === 'sound-horeg' ? 0.25 : 1.0);
          const ratioB = (massA / totalM) * (b.vehicleId === 'sound-horeg' ? 0.25 : 1.0);

          a.pos.x -= nx * overlap * ratioA * 2;
          a.pos.z -= nz * overlap * ratioA * 2;
          b.pos.x += nx * overlap * ratioB * 2;
          b.pos.z += nz * overlap * ratioB * 2;

          const relNormal = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
          if (relNormal < 0) {
            const jMag = (startGrace ? -0.65 : -1.15) * relNormal;
            a.vel.x -= nx * jMag * ratioA;
            a.vel.z -= nz * jMag * ratioA;
            b.vel.x += nx * jMag * ratioB;
            b.vel.z += nz * jMag * ratioB;
          }
        }
      }
    }
  }

  private resolveProjectileImpact(
    proj: ActiveProjectile,
    primaryVictim: VehicleSimState,
    racers: VehicleSimState[],
    auxMap: Map<string, VehicleAuxState>,
    ctx: CombatStepContext,
  ): void {
    const actor = racers.find((r) => r.id === proj.ownerId) ?? null;

    if (proj.itemId === 'gas-melon') {
      // Splash blast radius (6.5m normal, 13m GACOR!)
      const blastRadius = proj.juiced ? 13.0 : 6.5;
      ctx.smashPropsInRadius(proj.pos, blastRadius * 0.8, actor ?? primaryVictim);

      for (const victim of racers) {
        if (victim.id === proj.ownerId && victim.id !== primaryVictim.id) continue;
        const dx = victim.pos.x - proj.pos.x;
        const dz = victim.pos.z - proj.pos.z;
        const dist = Math.hypot(dx, dz);
        if (Math.abs(victim.pos.y - proj.pos.y) > 3.5 || dist > blastRadius) continue;

        if (this.tryShieldBlock(victim, actor, 'gas-melon', ctx)) continue;

        const nx = dist > 0.1 ? dx / dist : 0;
        const nz = dist > 0.1 ? dz / dist : 1;
        const resist = victim.vehicleId === 'sound-horeg' ? 0.35 : 1.0;
        victim.stunTimerMs = Math.max(victim.stunTimerMs, 1500);
        victim.fireTier = 0;
        victim.reserveTimerMs = 0;
        victim.vel.y = Math.max(victim.vel.y, 10.5 * resist);
        victim.vel.x += nx * 12 * resist;
        victim.vel.z += nz * 12 * resist;
        victim.grounded = false;

        if (actor) {
          const aux = auxMap.get(actor.id);
          if (aux) aux.itemHits += 1;
        }
        ctx.emitCombatEvent({
          kind: 'item-hit',
          actorId: proj.ownerId,
          targetId: victim.id,
          itemId: 'gas-melon',
          juiced: proj.juiced,
          pos: { ...victim.pos },
          callout: 'BHOOM!!',
        });
      }

      if (actor?.isPlayer || primaryVictim.isPlayer) {
        ctx.emitAudio({ kind: 'gas-melon-boom', intensity: 1.0 });
        ctx.addShake(primaryVictim.isPlayer ? 0.72 : 0.4);
        ctx.emitCallout(
          'BHOOM!! GAS MELON!',
          primaryVictim.isPlayer ? 'KENA LEDAKAN 3KG!' : `${primaryVictim.name.toUpperCase()} TERBANG!`,
          '#22C55E',
          1450,
          1.25,
        );
      }
      return;
    }

    if (proj.itemId === 'emak-curse') {
      // Matic Emak perk: immune to Emak Curse!
      if (primaryVictim.vehicleId === 'matic-emak') {
        ctx.emitCombatEvent({
          kind: 'shield-block',
          actorId: primaryVictim.id,
          targetId: proj.ownerId,
          itemId: 'emak-curse',
          pos: { ...primaryVictim.pos },
          callout: 'KEBAL KUTUKAN SEIN!',
        });
        if (primaryVictim.isPlayer) {
          ctx.emitCallout('KEBAL KUTUKAN SEIN!', 'PERK MATIC EMAK!', '#E63963', 1200, 1.1);
        }
        return;
      }
      if (this.tryShieldBlock(primaryVictim, actor, 'emak-curse', ctx)) return;

      primaryVictim.emakCurseTimerMs = Math.max(
        primaryVictim.emakCurseTimerMs,
        proj.juiced ? 3400 : 2600,
      );
      if (actor) {
        const aux = auxMap.get(actor.id);
        if (aux) aux.itemHits += 1;
      }
      ctx.emitCombatEvent({
        kind: 'item-hit',
        actorId: proj.ownerId,
        targetId: primaryVictim.id,
        itemId: 'emak-curse',
        juiced: proj.juiced,
        pos: { ...primaryVictim.pos },
        callout: 'SEIN KIRI... BELOK KANAN!!',
      });
      if (primaryVictim.isPlayer) {
        ctx.emitAudio({ kind: 'emak-curse', intensity: 1.0 });
        ctx.addShake(0.45);
        ctx.emitCallout('SEIN KIRI... BELOK KANAN!!', 'SETIR TERBALIK!!', '#EF4444', 2000, 1.25);
      } else if (actor?.isPlayer) {
        ctx.emitAudio({ kind: 'emak-curse', intensity: 0.75, pitch: 1.15 });
        ctx.emitCallout('KENA SEIN EMAK!!', `${primaryVictim.name.toUpperCase()} BINGUNG!`, '#EF4444', 1250, 1.1);
      }
      return;
    }

    // Tahu Bulat Shot
    if (this.tryShieldBlock(primaryVictim, actor, 'tahu-bulat-shot', ctx)) return;
    primaryVictim.stunTimerMs = Math.max(primaryVictim.stunTimerMs, 1150);
    primaryVictim.fireTier = 0;
    primaryVictim.reserveTimerMs = 0;
    primaryVictim.vel.y = Math.max(primaryVictim.vel.y, 6.8);
    primaryVictim.grounded = false;

    if (actor) {
      const aux = auxMap.get(actor.id);
      if (aux) aux.itemHits += 1;
    }
    ctx.emitCombatEvent({
      kind: 'item-hit',
      actorId: proj.ownerId,
      targetId: primaryVictim.id,
      itemId: 'tahu-bulat-shot',
      juiced: proj.juiced,
      pos: { ...primaryVictim.pos },
      callout: 'DIGORENG DADAKAN!',
    });
    if (actor?.isPlayer || primaryVictim.isPlayer) {
      ctx.emitAudio({ kind: 'gas-melon-boom', intensity: 0.78, pitch: 1.28 });
      ctx.addShake(0.36);
      ctx.emitCallout(
        'TAHU BULAT HANTAM!!',
        primaryVictim.isPlayer ? 'KENA TAHU PANAS!' : `${primaryVictim.name.toUpperCase()} KENA!`,
        '#F59E0B',
        1200,
        1.1,
      );
    }
  }

  private tryShieldBlock(
    victim: VehicleSimState,
    actor: VehicleSimState | null,
    itemId: ItemId,
    ctx: CombatStepContext,
  ): boolean {
    if (victim.shieldTimerMs <= 0 && victim.nitroMode !== 'shockwave') {
      return false;
    }
    if (victim.shieldTimerMs > 0) {
      // Absorb hit and keep a short grace window
      victim.shieldTimerMs = Math.min(victim.shieldTimerMs, 600);
    }
    ctx.emitCombatEvent({
      kind: 'shield-block',
      actorId: victim.id,
      targetId: actor?.id,
      itemId,
      pos: { ...victim.pos },
      callout: 'STROBO BLOCK!',
    });
    if (victim.isPlayer) {
      ctx.emitAudio({ kind: 'strobo-siren', intensity: 0.7, pitch: 1.2 });
      ctx.emitCallout('TERTANGKIS STROBO!', 'TOT-TOT WUK-WUK!', '#3B82F6', 1000, 1.0);
    }
    return true;
  }

  private awardTakedown(
    attacker: VehicleSimState,
    victim: VehicleSimState,
    label: string,
    isSpin360: boolean,
    auxMap: Map<string, VehicleAuxState>,
    ctx: CombatStepContext,
  ): void {
    const victimAux = auxMap.get(victim.id);
    if (victimAux && victimAux.stunInvulnMs > 0) return;

    const dx = victim.pos.x - attacker.pos.x;
    const dz = victim.pos.z - attacker.pos.z;
    const dist = Math.max(0.1, Math.hypot(dx, dz));
    const nx = dx / dist;
    const nz = dz / dist;

    victim.stunTimerMs = 1250;
    victim.fireTier = 0;
    victim.reserveTimerMs = 0;
    victim.vel.x += nx * 14;
    victim.vel.z += nz * 14;
    victim.vel.y = Math.max(victim.vel.y, 7.5);
    victim.grounded = false;
    if (victimAux) victimAux.stunInvulnMs = 2600;

    attacker.takedowns += 1;
    // Pajeroner Strobo perk: +60% Nitro on Takedown (default +45%)!
    const nitroGain = attacker.vehicleId === 'pajeroner-strobo' ? 60 : 45;
    addNitro(attacker, nitroGain);
    grantFireReserve(attacker, 2, 1400, 6.0);

    const attackerAux = auxMap.get(attacker.id);
    if (attackerAux && isSpin360) {
      attackerAux.spin360Takedowns += 1;
    }

    ctx.emitCombatEvent({
      kind: 'takedown',
      actorId: attacker.id,
      targetId: victim.id,
      pos: { ...victim.pos },
      callout: label,
      points: 250,
    });

    if (attacker.isPlayer) {
      ctx.emitAudio({ kind: 'takedown', intensity: 1.0 });
      ctx.triggerSlowMo(0.42, 200);
      ctx.addShake(0.75);
      ctx.emitCallout(
        label,
        `${victim.name.toUpperCase()} KO! +${nitroGain}% NITRO!`,
        '#FF5C2B',
        1650,
        1.32,
      );
    } else if (victim.isPlayer) {
      ctx.emitAudio({ kind: 'takedown', intensity: 0.85, pitch: 0.82 });
      ctx.addShake(0.65);
      ctx.emitCallout('KENA TAKEDOWN!!', `DISENGGOL ${attacker.name.toUpperCase()}!`, '#EF4444', 1400, 1.15);
    }
  }

  private spawnProjectile(
    itemId: ItemId,
    owner: VehicleSimState,
    targetId: string | undefined,
    juiced: boolean,
    pos: Vec3,
    vel: Vec3,
    yaw: number,
    maxAgeMs: number,
  ): void {
    this.entityCounter += 1;
    this.projectiles.push({
      id: `proj-${this.entityCounter}`,
      itemId,
      ownerId: owner.id,
      targetId,
      juiced,
      pos,
      vel,
      yaw,
      ageMs: 0,
      maxAgeMs,
    });
  }

  private spawnTrap(
    kind: ActiveTrap['kind'],
    owner: VehicleSimState,
    offsetS: number,
    offsetLat: number,
    radius: number,
    ctx: CombatStepContext,
  ): void {
    const s = ctx.spline.wrapS(owner.splineS + offsetS);
    const smp = ctx.spline.sample(s);
    const lat = clamp(owner.lateralX + offsetLat, -(smp.halfWidth - 1.2), smp.halfWidth - 1.2);
    const gh = sampleGroundHeight(s, lat, ctx.circuit, ctx.spline).height;
    const wp = ctx.spline.worldPos(s, lat, 0);

    this.entityCounter += 1;
    this.traps.push({
      id: `trap-${this.entityCounter}`,
      kind,
      ownerId: owner.id,
      pos: { x: wp.x, y: gh, z: wp.z },
      splineS: s,
      lateralX: lat,
      radius,
      ageMs: 0,
      maxAgeMs: 14_000,
      triggered: false,
    });
  }

  private findNearestAhead(
    caster: VehicleSimState,
    racers: VehicleSimState[],
    spline: TrackSpline,
    maxRange: number,
  ): VehicleSimState | null {
    let best: VehicleSimState | null = null;
    let bestDs = maxRange;
    for (const r of racers) {
      if (r.id === caster.id || r.finished) continue;
      const ds = spline.deltaS(caster.splineS, r.splineS);
      if (ds > 3 && ds < bestDs) {
        bestDs = ds;
        best = r;
      }
    }
    return best;
  }

  private findLeaderOrAhead(
    caster: VehicleSimState,
    racers: VehicleSimState[],
  ): VehicleSimState | null {
    let best: VehicleSimState | null = null;
    let bestProgress = -Infinity;
    for (const r of racers) {
      if (r.id === caster.id || r.finished) continue;
      if (r.lapProgress > bestProgress) {
        bestProgress = r.lapProgress;
        best = r;
      }
    }
    return best;
  }
}
