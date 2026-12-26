import * as THREE from 'three';
import type { CombatEvent, WeatherId } from '@brum/shared';
import type { RaceRuntimeState } from '../contracts';

const MAX_PARTICLES = 900;
const RAIN_COUNT = 420;
const PETAL_COUNT = 220;
const MAX_BURST_RINGS = 12;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  life: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  r: number;
  g: number;
  b: number;
}

interface PetalSlot {
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  phase: number;
  scale: number;
}

interface BurstRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float dist = max(1.0, -mvPos.z);
    gl_PointSize = clamp(aSize * (340.0 / dist), 1.5, 84.0);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;
    // Crisp comic spark core with bright inner hot center
    float soft = smoothstep(0.5, 0.14, d);
    vec3 col = mix(vColor, vec3(1.0), smoothstep(0.24, 0.0, d) * 0.45);
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Lightweight zero-GC pooled particle engine:
 * - CTR Drift sparks (Yellow -> Orange -> Electric Cyan-Blue)
 * - Exhaust Nitro & Purple Shockwave flame trails
 * - Comic BHOOM! explosion starbursts & paper-cut prop-smash puffs
 * - Falling Jakarta Tropical Rain streaks (weatherId === 'rain')
 * - Drifting Surabaya Pink & Yellow Tabebuya Petals (surabaya-tunjungan)
 */
export class ParticleSystem {
  public readonly root = new THREE.Group();

  // Dynamic pooled sparks / flames / puffs
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;
  private readonly positions = new Float32Array(MAX_PARTICLES * 3);
  private readonly colors = new Float32Array(MAX_PARTICLES * 3);
  private readonly sizes = new Float32Array(MAX_PARTICLES);
  private readonly alphas = new Float32Array(MAX_PARTICLES);
  private readonly pointsGeo: THREE.BufferGeometry;
  private readonly pointsMat: THREE.ShaderMaterial;
  private readonly pointsMesh: THREE.Points;

  // Comic shock-ring starbursts for BHOOM! / takedown / shockwave
  private readonly burstRings: BurstRing[] = [];
  private readonly ringGeo: THREE.RingGeometry;

  // Tropical rain streaks
  private readonly rainPositions = new Float32Array(RAIN_COUNT * 6);
  private readonly rainVelocities = new Float32Array(RAIN_COUNT);
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly rainLines: THREE.LineSegments;

  // Surabaya Tabebuya paper-cut fluttering petals
  private readonly petals: PetalSlot[] = [];
  private readonly petalGeo: THREE.BufferGeometry;
  private readonly petalMat: THREE.MeshBasicMaterial;
  private readonly petalMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  // Event deduplication
  private readonly seenEvents = new Set<string>();
  private readonly seenQueue: string[] = [];
  private emitAccum = 0;

  constructor() {
    // 1. Pooled Points Particle Buffer
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 0.96,
        life: 0,
        maxLife: 1,
        startSize: 0.5,
        endSize: 0.1,
        r: 1,
        g: 1,
        b: 1,
      });
      this.positions[i * 3 + 1] = -999;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
    }

    this.pointsGeo = new THREE.BufferGeometry();
    this.pointsGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.pointsGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.pointsGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.pointsGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.pointsMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.pointsMesh = new THREE.Points(this.pointsGeo, this.pointsMat);
    this.pointsMesh.frustumCulled = false;
    this.root.add(this.pointsMesh);

    // 2. Comic Burst Rings (for BHOOM!, Takedown, Shockwave!)
    this.ringGeo = new THREE.RingGeometry(0.65, 1.0, 14);
    for (let i = 0; i < MAX_BURST_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFD60A',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.burstRings.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.45,
        maxScale: 7,
      });
    }

    // 3. Jakarta Tropical Rain Streaks
    for (let i = 0; i < RAIN_COUNT; i++) {
      const rx = (Math.random() - 0.5) * 68;
      const ry = Math.random() * 28;
      const rz = (Math.random() - 0.5) * 68;
      this.rainPositions[i * 6 + 0] = rx;
      this.rainPositions[i * 6 + 1] = ry;
      this.rainPositions[i * 6 + 2] = rz;
      this.rainPositions[i * 6 + 3] = rx - 0.14;
      this.rainPositions[i * 6 + 4] = ry - 1.55;
      this.rainPositions[i * 6 + 5] = rz - 0.08;
      this.rainVelocities[i] = 32 + Math.random() * 14;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: '#CFE8FF',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.root.add(this.rainLines);

    // 4. Surabaya Pink & Yellow Tabebuya Paper-Cut Petals
    const petalShape = new THREE.BufferGeometry();
    const pVerts = new Float32Array([
      0, 0.18, 0,
      0.11, 0, 0.02,
      0, -0.18, 0,
      -0.11, 0, -0.02,
    ]);
    petalShape.setAttribute('position', new THREE.BufferAttribute(pVerts, 3));
    petalShape.setIndex([0, 1, 2, 0, 2, 3]);
    petalShape.computeVertexNormals();
    this.petalGeo = petalShape;

    this.petalMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });

    this.petalMesh = new THREE.InstancedMesh(this.petalGeo, this.petalMat, PETAL_COUNT);
    this.petalMesh.frustumCulled = false;
    this.petalMesh.visible = false;

    const palette = [
      new THREE.Color('#F7A8C4'),
      new THREE.Color('#FF7EB3'),
      new THREE.Color('#FFE066'),
      new THREE.Color('#FFD1DC'),
      new THREE.Color('#FFF8EB'),
    ];
    for (let i = 0; i < PETAL_COUNT; i++) {
      this.petals.push({
        x: (Math.random() - 0.5) * 64,
        y: Math.random() * 20,
        z: (Math.random() - 0.5) * 64,
        vy: -(1.6 + Math.random() * 1.8),
        vx: (Math.random() - 0.5) * 2.4 + 1.1,
        vz: (Math.random() - 0.5) * 2.4,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 4.2,
        vry: (Math.random() - 0.5) * 3.6,
        phase: Math.random() * Math.PI * 2,
        scale: 0.7 + Math.random() * 0.85,
      });
      this.petalMesh.setColorAt(i, palette[i % palette.length]!);
    }
    if (this.petalMesh.instanceColor) {
      this.petalMesh.instanceColor.needsUpdate = true;
    }
    this.root.add(this.petalMesh);
  }

  public reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots[i]!.active = false;
      this.alphas[i] = 0;
      this.positions[i * 3 + 1] = -999;
    }
    for (const r of this.burstRings) {
      r.active = false;
      r.mesh.visible = false;
    }
    this.seenEvents.clear();
    this.seenQueue.length = 0;
    this.emitAccum = 0;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    gravity = -8,
    drag = 0.96,
  ): void {
    const slot = this.slots[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    slot.startSize = startSize;
    slot.endSize = endSize;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.gravity = gravity;
    slot.drag = drag;
  }

  private spawnBurstRing(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    maxScale = 7,
    maxLife = 0.42,
  ): void {
    for (const ring of this.burstRings) {
      if (!ring.active) {
        ring.active = true;
        ring.life = 0;
        ring.maxLife = maxLife;
        ring.maxScale = maxScale;
        ring.mat.color.setHex(colorHex);
        ring.mat.opacity = 0.95;
        ring.mesh.position.set(x, y, z);
        ring.mesh.scale.setScalar(0.5);
        ring.mesh.visible = true;
        return;
      }
    }
  }

  private handleCombatEvent(ev: CombatEvent): void {
    if (this.seenEvents.has(ev.id)) return;
    this.seenEvents.add(ev.id);
    this.seenQueue.push(ev.id);
    if (this.seenQueue.length > 120) {
      const old = this.seenQueue.shift();
      if (old) this.seenEvents.delete(old);
    }

    const { x, y, z } = ev.pos;
    if (
      ev.kind === 'takedown' ||
      ev.kind === 'item-hit' ||
      ev.kind === 'shockwave-blast'
    ) {
      const isShock = ev.kind === 'shockwave-blast';
      const count = isShock ? 38 : 28;
      this.spawnBurstRing(
        x,
        y + 1.1,
        z,
        isShock ? 0xc026d3 : ev.kind === 'takedown' ? 0x00f0ff : 0xff6b00,
        isShock ? 11.5 : 7.5,
        0.48,
      );
      for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const speed = 5 + Math.random() * (isShock ? 18 : 13);
        const vy = 3 + Math.random() * 11;
        const pick = i % 3;
        const r = isShock ? (pick === 0 ? 0.85 : 0.05) : pick === 0 ? 1.0 : 1.0;
        const g = isShock ? (pick === 0 ? 0.18 : 0.95) : pick === 0 ? 0.86 : 0.42;
        const b = isShock ? 1.0 : pick === 0 ? 0.12 : 0.08;
        this.spawn(
          x,
          y + 0.9,
          z,
          Math.cos(theta) * speed,
          vy,
          Math.sin(theta) * speed,
          r,
          g,
          b,
          1.4 + Math.random() * 1.0,
          0.15,
          0.45 + Math.random() * 0.35,
          -15,
          0.94,
        );
      }
    } else if (ev.kind === 'prop-smash') {
      // Paper-cut confetti debris puff!
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 3 + Math.random() * 9;
        const huePick = i % 4;
        const r = huePick === 0 ? 1.0 : huePick === 1 ? 0.95 : huePick === 2 ? 0.25 : 1.0;
        const g = huePick === 0 ? 0.82 : huePick === 1 ? 0.36 : huePick === 2 ? 0.85 : 0.96;
        const b = huePick === 0 ? 0.2 : huePick === 1 ? 0.2 : huePick === 2 ? 0.45 : 0.85;
        this.spawn(
          x,
          y + 0.65,
          z,
          Math.cos(a) * sp,
          4 + Math.random() * 7,
          Math.sin(a) * sp,
          r,
          g,
          b,
          0.95 + Math.random() * 0.55,
          0.25,
          0.42 + Math.random() * 0.28,
          -14,
          0.95,
        );
      }
    } else if (ev.kind === 'stunt-landed' || ev.kind === 'boost-pad') {
      this.spawnBurstRing(
        x,
        y + 0.6,
        z,
        ev.kind === 'boost-pad' ? 0x00e5ff : 0xffd60a,
        5.5,
        0.34,
      );
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const sp = 4 + Math.random() * 6;
        const isBlue = ev.kind === 'boost-pad';
        this.spawn(
          x,
          y + 0.35,
          z,
          Math.cos(a) * sp,
          2 + Math.random() * 4,
          Math.sin(a) * sp,
          isBlue ? 0.1 : 1.0,
          isBlue ? 0.92 : 0.85,
          isBlue ? 1.0 : 0.22,
          1.1,
          0.15,
          0.36,
          -6,
          0.94,
        );
      }
    }
  }

  public update(
    state: RaceRuntimeState,
    cameraPos: THREE.Vector3,
    dt: number,
    elapsedSec: number,
  ): void {
    const safeDt = clamp(dt, 0.001, 0.05);

    // 1. Trigger Combat Event Starbursts & Paper Debris Puffs
    for (let i = 0; i < state.recentEvents.length; i++) {
      this.handleCombatEvent(state.recentEvents[i]!);
    }

    // 2. Emit CTR Drift Sparks & Nitro/Blue-Fire/Shockwave Exhaust Trails
    this.emitAccum += safeDt;
    if (this.emitAccum >= 0.016) {
      const steps = Math.min(2, Math.floor(this.emitAccum / 0.016));
      this.emitAccum -= steps * 0.016;

      for (const racer of state.racers) {
        const dx = racer.pos.x - cameraPos.x;
        const dz = racer.pos.z - cameraPos.z;
        const distSq = dx * dx + dz * dz;
        if (!racer.isPlayer && distSq > 110 * 110) continue;

        const fwdX = Math.sin(racer.yaw);
        const fwdZ = Math.cos(racer.yaw);
        const rightX = -fwdZ;
        const rightZ = fwdX;

        // CTR Drift Sparks from Rear Tires
        if (racer.drifting && racer.grounded && Math.abs(racer.speedMs) > 10) {
          let sr = 1.0;
          let sg = 0.88;
          let sb = 0.22;
          if (racer.driftStage >= 3) {
            sr = 0.05;
            sg = 0.95;
            sb = 1.0;
          } else if (racer.driftStage === 2) {
            sr = 1.0;
            sg = 0.45;
            sb = 0.06;
          }
          const sparkCount = racer.isPlayer ? 2 + racer.driftStage : 1;
          for (let k = 0; k < sparkCount; k++) {
            const side = k % 2 === 0 ? 0.82 : -0.82;
            const px = racer.pos.x - fwdX * 1.1 + rightX * side;
            const py = racer.pos.y + 0.22;
            const pz = racer.pos.z - fwdZ * 1.1 + rightZ * side;
            const kickOut = (Math.random() * 5 + 2) * (racer.driftDir || 1);
            this.spawn(
              px,
              py,
              pz,
              -fwdX * (6 + Math.random() * 6) + rightX * kickOut + (Math.random() - 0.5) * 2,
              2.2 + Math.random() * 4.5,
              -fwdZ * (6 + Math.random() * 6) + rightZ * kickOut + (Math.random() - 0.5) * 2,
              sr,
              sg,
              sb,
              0.55 + racer.driftStage * 0.22,
              0.08,
              0.22 + Math.random() * 0.16,
              -14,
              0.94,
            );
          }
        }

        // Exhaust Nitro / Fire Tier / Shockwave Flame Puffs
        const boosted = racer.nitroMode !== 'none' || racer.fireTier > 0;
        if (boosted) {
          let fr = 1.0;
          let fg = 0.65;
          let fb = 0.1;
          let fSize = 0.95;
          if (racer.nitroMode === 'shockwave') {
            fr = 0.82;
            fg = 0.18;
            fb = 1.0;
            fSize = 1.75;
          } else if (racer.fireTier === 3) {
            fr = 0.05;
            fg = 0.88;
            fb = 1.0;
            fSize = 1.45;
          } else if (racer.nitroMode === 'perfect') {
            fr = 0.2;
            fg = 0.95;
            fb = 1.0;
            fSize = 1.25;
          } else if (racer.fireTier === 2) {
            fr = 1.0;
            fg = 0.4;
            fb = 0.05;
            fSize = 1.15;
          }

          const puffs = racer.isPlayer ? 2 : 1;
          for (let p = 0; p < puffs; p++) {
            const side = (p - 0.5) * 0.65;
            this.spawn(
              racer.pos.x - fwdX * 1.9 + rightX * side,
              racer.pos.y + 0.45,
              racer.pos.z - fwdZ * 1.9 + rightZ * side,
              -fwdX * (5 + Math.random() * 6) + (Math.random() - 0.5) * 1.8,
              0.6 + Math.random() * 1.6,
              -fwdZ * (5 + Math.random() * 6) + (Math.random() - 0.5) * 1.8,
              fr,
              fg,
              fb,
              fSize * 0.46,
              0.08,
              0.08 + Math.random() * 0.05,
              1.5,
              0.58,
            );
          }
        }
      }
    }

    // 3. Integrate Dynamic Particle Pool
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i]!;
      if (!s.active) {
        this.alphas[i] = 0;
        continue;
      }
      s.life += safeDt;
      if (s.life >= s.maxLife) {
        s.active = false;
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      const t = s.life / s.maxLife;
      const damp = Math.pow(s.drag, safeDt * 60);
      s.vx *= damp;
      s.vz *= damp;
      s.vy = s.vy * damp + s.gravity * safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.z += s.vz * safeDt;

      this.positions[i * 3 + 0] = s.x;
      this.positions[i * 3 + 1] = s.y;
      this.positions[i * 3 + 2] = s.z;
      this.colors[i * 3 + 0] = s.r;
      this.colors[i * 3 + 1] = s.g;
      this.colors[i * 3 + 2] = s.b;
      this.sizes[i] = s.startSize + (s.endSize - s.startSize) * t;
      this.alphas[i] = 1 - t * t;
    }

    (this.pointsGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.pointsGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.pointsGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.pointsGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    // 4. Update Comic Burst Rings (billboarded toward camera)
    for (const ring of this.burstRings) {
      if (!ring.active) continue;
      ring.life += safeDt;
      if (ring.life >= ring.maxLife) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const t = ring.life / ring.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 3);
      ring.mesh.scale.setScalar(0.5 + ring.maxScale * easeOut);
      ring.mat.opacity = (1 - t) * 0.92;
      ring.mesh.lookAt(cameraPos);
    }

    // 5. Update Tropical Rain Streaks (Jakarta/Surabaya rain weather)
    const isRain = state.weatherId === 'rain';
    this.rainLines.visible = isRain;
    if (isRain) {
      const player = state.racers[state.playerIndex] ?? state.racers[0];
      const cx = player ? player.pos.x : cameraPos.x;
      const cy = player ? player.pos.y : cameraPos.y;
      const cz = player ? player.pos.z : cameraPos.z;
      const boxHalf = 34;

      for (let i = 0; i < RAIN_COUNT; i++) {
        let x = this.rainPositions[i * 6 + 0]!;
        let y = this.rainPositions[i * 6 + 1]!;
        let z = this.rainPositions[i * 6 + 2]!;
        const v = this.rainVelocities[i]!;

        y -= v * safeDt;
        x -= 3.2 * safeDt;

        // Toroidal wrap around player position
        if (y < cy - 2) y += 28;
        if (y > cy + 26) y -= 28;
        if (x - cx > boxHalf) x -= boxHalf * 2;
        else if (x - cx < -boxHalf) x += boxHalf * 2;
        if (z - cz > boxHalf) z -= boxHalf * 2;
        else if (z - cz < -boxHalf) z += boxHalf * 2;

        this.rainPositions[i * 6 + 0] = x;
        this.rainPositions[i * 6 + 1] = y;
        this.rainPositions[i * 6 + 2] = z;
        this.rainPositions[i * 6 + 3] = x - 0.18;
        this.rainPositions[i * 6 + 4] = y - 1.75;
        this.rainPositions[i * 6 + 5] = z - 0.1;
      }
      (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // 6. Update Surabaya Pink & Yellow Tabebuya Petals!
    const showPetals = state.circuit.id === 'surabaya-tunjungan';
    this.petalMesh.visible = showPetals;
    if (showPetals) {
      const player = state.racers[state.playerIndex] ?? state.racers[0];
      const cx = player ? player.pos.x : cameraPos.x;
      const cy = player ? player.pos.y : cameraPos.y;
      const cz = player ? player.pos.z : cameraPos.z;
      const half = 32;

      for (let i = 0; i < PETAL_COUNT; i++) {
        const p = this.petals[i]!;
        const flutter = Math.sin(elapsedSec * 2.8 + p.phase);
        p.x += (p.vx + flutter * 1.4) * safeDt;
        p.y += p.vy * safeDt;
        p.z += (p.vz + Math.cos(elapsedSec * 2.2 + p.phase) * 1.2) * safeDt;
        p.rx += p.vrx * safeDt;
        p.ry += p.vry * safeDt;

        if (p.y < cy - 1.5) p.y = cy + 16 + Math.random() * 6;
        if (p.x - cx > half) p.x -= half * 2;
        else if (p.x - cx < -half) p.x += half * 2;
        if (p.z - cz > half) p.z -= half * 2;
        else if (p.z - cz < -half) p.z += half * 2;

        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(p.rx, p.ry, p.rz);
        this.dummy.scale.setScalar(p.scale);
        this.dummy.updateMatrix();
        this.petalMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.petalMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.pointsGeo.dispose();
    this.pointsMat.dispose();
    this.ringGeo.dispose();
    for (const r of this.burstRings) r.mat.dispose();
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.petalGeo.dispose();
    this.petalMat.dispose();
  }
}
