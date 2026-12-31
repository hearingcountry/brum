import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FORMULA_BODY, FORMULA_WHEELS, VEHICLES_BY_ID, type VehicleId, type VehicleSimState } from '@brum/shared';
import { createPaperMaterial } from '../materials/paperMaterials';

export interface VehicleVisualRig {
  vehicleId: VehicleId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  updateRig: (state: VehicleSimState, dt: number, elapsedSec: number) => void;
  /** 0..1 brake dive that lifts a motorbike's rear wheel; 0 for cars. */
  rearLift: () => number;
  dispose: () => void;
}

interface VehicleInternalRefs {
  frontSteerPivots: THREE.Object3D[];
  tailLightMats: THREE.MeshStandardMaterial[];
  exhaustFlames: {
    outer: THREE.Mesh;
    inner: THREE.Mesh;
    outerMat: THREE.MeshBasicMaterial;
    innerMat: THREE.MeshBasicMaterial;
    baseScale: THREE.Vector3;
  }[];
  driftRims: THREE.MeshBasicMaterial[];
  shieldGroup: THREE.Group;
  shieldRingA: THREE.Mesh;
  shieldRingB: THREE.Mesh;
  shieldMat: THREE.MeshBasicMaterial;
  curseHalo: THREE.Group;
  jukirHalo: THREE.Group;
  contactShadow: THREE.Mesh;
  // Bespoke per-vehicle interactive parts
  cargo?: THREE.Group;
  angkotDoor?: THREE.Object3D;
  tahuBalls?: { mesh: THREE.InstancedMesh; balls: { basePos: THREE.Vector3; phase: number }[] };
  toaHorn?: THREE.Object3D;
  emakLeftLamp?: THREE.MeshBasicMaterial;
  emakRightLamp?: THREE.MeshBasicMaterial;
  emakLeftHalo?: THREE.Mesh;
  emakRightHalo?: THREE.Mesh;
  emakRiderPivot?: THREE.Object3D;
  stroboRedMat?: THREE.MeshBasicMaterial;
  stroboBlueMat?: THREE.MeshBasicMaterial;
  stroboRedFlare?: THREE.Mesh;
  stroboBlueFlare?: THREE.Mesh;
  horegCones?: THREE.Object3D[];
  horegLedMats?: THREE.MeshBasicMaterial[];
  prevYaw: number;
  hasPrevYaw: boolean;
  smoothedSteer: number;
  smoothedDriftAngle: number;
  smoothedSuspensionY: number;
  wheelSpinAngle: number;
  wasGrounded: boolean;
  maxAirborneMs: number;
  landingSquash: number;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

interface BuildCtx {
  inkColor: string;
  decals: ReturnType<typeof createDecalSheet>;
  disposables: VehicleInternalRefs['disposables'];
}

function trackGeo<T extends THREE.BufferGeometry>(ctx: BuildCtx, geo: T): T {
  ctx.disposables.geometries.push(geo);
  return geo;
}

function trackMat<T extends THREE.Material>(ctx: BuildCtx, mat: T): T {
  ctx.disposables.materials.push(mat);
  return mat;
}

function trackTex<T extends THREE.Texture>(ctx: BuildCtx, tex: T): T {
  ctx.disposables.textures.push(tex);
  return tex;
}

/** Realistic glossy automotive paint catching golden sunlight & PMREM sky reflections. */
function makePaintMat(
  ctx: BuildCtx,
  color: string | number,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.28,
      metalness: 0.35,
      envMapIntensity: 1.15,
      flatShading: false,
      ...extra,
    }),
  );
}

/** Dark reflective automotive tinted windshield & cabin glass. */
function makeGlassMat(
  ctx: BuildCtx,
  transparent = false,
  opacity = 0.72,
): THREE.MeshStandardMaterial {
  return trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1A2B3C'),
      roughness: 0.08,
      metalness: 0.85,
      envMapIntensity: 1.6,
      flatShading: false,
      transparent,
      opacity: transparent ? opacity : 1.0,
    }),
  );
}

/** Polished chrome trim, exhausts, grilles, and headlight bezels. */
function makeChromeMat(ctx: BuildCtx, color: string | number = '#DCE4EE'): THREE.MeshStandardMaterial {
  return trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.18,
      metalness: 0.88,
      envMapIntensity: 1.5,
      flatShading: false,
    }),
  );
}

/** Clean automotive trim / bumper / fabric / wood material (smooth PBR, no cardstock bump). */
function makeTrimMat(
  ctx: BuildCtx,
  color: string | number,
  roughness = 0.78,
  metalness = 0.06,
): THREE.MeshStandardMaterial {
  return trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness,
      metalness,
      envMapIntensity: 0.5,
      flatShading: false,
    }),
  );
}

/** Warm glowing automotive headlight lens material. */
function makeHeadLightMat(ctx: BuildCtx, color: string = '#FFF7D6'): THREE.MeshStandardMaterial {
  return trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      emissive: new THREE.Color('#FFE8A6'),
      emissiveIntensity: 1.45,
      roughness: 0.12,
      metalness: 0.15,
      envMapIntensity: 1.2,
    }),
  );
}

/** Reactive brake/taillight lens material registered on refs so braking lights up vividly! */
function makeTailLightMat(
  ctx: BuildCtx,
  refs: VehicleInternalRefs,
): THREE.MeshStandardMaterial {
  const mat = trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#A81414'),
      emissive: new THREE.Color('#FF1E1E'),
      emissiveIntensity: 0.75,
      roughness: 0.16,
      metalness: 0.2,
      envMapIntensity: 1.1,
    }),
  );
  refs.tailLightMats.push(mat);
  return mat;
}

// Project a subdivided shell onto a filleted inner box. Shared normals
// across face seams keep specular highlights continuous on painted panels.
function curvedPanel(w:number,h:number,d:number,r:number,seg=10) {
  const geo=new THREE.BoxGeometry(w,h,d,seg,Math.min(6,seg),seg);
  const pos=geo.getAttribute('position'), normal=geo.getAttribute('normal');
  const half=new THREE.Vector3(w/2-r,h/2-r,d/2-r);
  const min=half.clone().negate(), p=new THREE.Vector3(), core=new THREE.Vector3();
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i);
    core.copy(p).clamp(min,half);
    p.sub(core).normalize();
    normal.setXYZ(i,p.x,p.y,p.z);
    core.addScaledVector(p,r);
    pos.setXYZ(i,core.x,core.y,core.z);
  }
  return geo;
}

function makeOutlinedMesh(
  ctx: BuildCtx,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  _outlineThickness = 0,
  castShadow = true,
): THREE.Mesh {
  trackGeo(ctx, geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function makeShadowBlobTexture(ctx: BuildCtx): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12, 14, 24, 0.58)');
  grad.addColorStop(0.65, 'rgba(12, 14, 24, 0.28)');
  grad.addColorStop(1, 'rgba(12, 14, 24, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return trackTex(ctx, tex);
}

// ============================================================================
// BAKING, DECALS AND SHARED PARTS (also used by NPC traffic)
// ============================================================================

const finishCache: Record<string, THREE.MeshStandardMaterial> = {};
/** Module-wide vertex-coloured materials, so static parts collapse to a few draw calls. */
function finishMat(kind: 'paint' | 'matte' | 'chrome' | 'wheel'): THREE.MeshStandardMaterial {
  const [roughness, metalness, envMapIntensity] = {
    paint: [0.3, 0.32, 1.1],
    matte: [0.85, 0.04, 0.5],
    chrome: [0.2, 0.85, 1.45],
    wheel: [0.55, 0.3, 0.8],
  }[kind] as [number, number, number];
  return (finishCache[kind] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, envMapIntensity }));
}

/**
 * Merges every visible static mesh below `root` into one mesh per material.
 * Plain opaque colours are moved into vertex colours so they share a finish material.
 * `keep` lists animated objects that must stay separate.
 */
export function bakeStatic(
  root: THREE.Object3D,
  keep: ReadonlySet<THREE.Object3D> = new Set(),
  finish?: 'wheel',
): THREE.BufferGeometry[] {
  root.updateWorldMatrix(false, true);
  const toLocal = root.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();

  const visit = (node: THREE.Object3D): void => {
    for (const child of [...node.children]) {
      if (keep.has(child) || !child.visible) continue;
      visit(child);
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh || child.children.length) continue;
      let mat = child.material as THREE.Material;
      const geo = (child.geometry as THREE.BufferGeometry).clone();
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, child.matrixWorld));
      if (!geo.index) geo.setIndex([...Array(geo.getAttribute('position').count).keys()]);
      geo.clearGroups();
      const std = mat instanceof THREE.MeshStandardMaterial ? mat : null;
      if (std && !std.transparent && !std.map && std.emissive.getHex() === 0) {
        if (!geo.getAttribute('color')) {
          const n = geo.getAttribute('position').count;
          const colors = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) std.color.toArray(colors, i * 3);
          geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        }
        mat = finishMat(finish ?? (std.metalness > 0.6 ? 'chrome' : std.roughness > 0.6 ? 'matte' : 'paint'));
      }
      let bucket = buckets.get(mat);
      if (!bucket) buckets.set(mat, (bucket = { geos: [], cast: false }));
      bucket.geos.push(geo);
      bucket.cast ||= child.castShadow;
      node.remove(child);
    }
  };
  visit(root);

  const out: THREE.BufferGeometry[] = [];
  for (const [mat, { geos, cast }] of buckets) {
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast && (mat as THREE.MeshStandardMaterial).vertexColors;
    mesh.receiveShadow = !mat.transparent;
    root.add(mesh);
    out.push(merged);
  }
  return out;
}

type Painter = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** One canvas atlas per vehicle: plates, windows and stickers all render in a single draw call. */
export function createDecalSheet() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    emissiveMap: texture,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.2,
    roughness: 0.5,
    metalness: 0,
    alphaTest: 0.5,
  });
  let x = 0;
  let y = 0;
  let row = 0;
  /** Adds a w×h metre decal; faces -Z (the chase camera) unless `yaw` says otherwise. */
  const add = (parent: THREE.Object3D, w: number, h: number, px: number, py: number, pz: number, paint: Painter, yaw = Math.PI) => {
    const cw = Math.min(512, Math.round(w * 320));
    const ch = Math.round((h / w) * cw);
    if (x + cw > canvas.width) {
      x = 0;
      y += row + 4;
      row = 0;
    }
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, cw, ch);
    g.clip();
    paint(g, cw, ch);
    g.restore();
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x + uv.getX(i) * cw) / canvas.width, 1 - (y + (1 - uv.getY(i)) * ch) / canvas.height);
    }
    x += cw + 4;
    row = Math.max(row, ch);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(px, py, pz);
    mesh.rotation.y = yaw;
    parent.add(mesh);
    return mesh;
  };
  return { add, material, texture };
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, maxW: number, color: string): void {
  g.fillStyle = color;
  g.font = `900 ${size}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y, maxW);
}

export function stickerPaint(lines: string[], bg: string, fg: string, border = fg): Painter {
  return (g, w, h) => {
    g.fillStyle = border;
    g.beginPath();
    g.roundRect(0, 0, w, h, h * 0.18);
    g.fill();
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(3, 3, w - 6, h - 6, h * 0.14);
    g.fill();
    const lh = (h - 8) / lines.length;
    lines.forEach((t, i) => label(g, t, w / 2, 5 + lh * (i + 0.5), lh * 0.82, w - 14, fg));
  };
}

/** Indonesian plate: white = private (2022+), yellow = public transport, black = old private. */
export function platePaint(text: string, style: 'white' | 'yellow' | 'black'): Painter {
  const bg = { white: '#F4F4EF', yellow: '#F6C514', black: '#14161B' }[style];
  const fg = style === 'black' ? '#F5F6F8' : '#111318';
  return (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 3;
    g.strokeRect(4, 4, w - 8, h - 8);
    label(g, text, w / 2, h * 0.41, h * 0.55, w - 18, fg);
    label(g, '08 · 29', w / 2, h * 0.79, h * 0.22, w - 18, fg);
  };
}

/** Tinted rear window with occupants seen from behind. `heads` = [x 0..1, headgear]. */
export function windowPaint(heads: [number, 'cap' | 'hijab' | 'hair'][], sticker = '', family = false): Painter {
  return (g, w, h) => {
    const r = h * 0.2;
    g.fillStyle = '#0E1116';
    g.beginPath();
    g.roundRect(0, 0, w, h, r);
    g.fill();
    g.save();
    g.beginPath();
    g.roundRect(7, 7, w - 14, h - 14, r - 5);
    g.clip();
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#E9A27E');
    sky.addColorStop(0.5, '#8C7F92');
    sky.addColorStop(1, '#34465C');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#14171F';
    for (const [hx, gear] of heads) {
      const cx = hx * w;
      const s = h * 0.2;
      g.beginPath(); // shoulders
      g.ellipse(cx, h * 1.02, s * 2.1, h * 0.34, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(cx - s * 0.35, h * 0.55, s * 0.7, h * 0.25);
      g.beginPath();
      g.ellipse(cx, h * 0.48, gear === 'hijab' ? s * 1.25 : s, s * 1.15, 0, 0, Math.PI * 2);
      g.fill();
      if (gear === 'hijab') {
        g.beginPath();
        g.moveTo(cx - s * 1.2, h * 0.5);
        g.lineTo(cx - s * 1.7, h * 0.85);
        g.lineTo(cx + s * 1.7, h * 0.85);
        g.lineTo(cx + s * 1.2, h * 0.5);
        g.fill();
      } else if (gear === 'cap') {
        g.fillRect(cx - s * 1.15, h * 0.34, s * 2.3, h * 0.08);
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.14)'; // diagonal glare
    for (const [gx, gw] of [[0.12, 0.09], [0.25, 0.03], [0.8, 0.05]] as const) {
      g.beginPath();
      g.moveTo(w * gx, h);
      g.lineTo(w * (gx + 0.14), 0);
      g.lineTo(w * (gx + 0.14 + gw), 0);
      g.lineTo(w * (gx + gw), h);
      g.fill();
    }
    g.restore();
    if (sticker) label(g, sticker, w / 2, h * 0.19, h * 0.17, w * 0.7, '#FFF4D0');
    if (family) {
      g.strokeStyle = '#F4F6FA';
      g.lineWidth = 3;
      [0.24, 0.2, 0.15, 0.12].forEach((s, i) => {
        const cx = w * 0.07 + i * h * 0.17;
        const base = h - 12;
        const top = base - h * s * 1.6;
        g.beginPath();
        g.arc(cx, top, h * s * 0.22, 0, Math.PI * 2);
        g.moveTo(cx, top + h * s * 0.22);
        g.lineTo(cx, base - h * s * 0.4);
        g.moveTo(cx - h * s * 0.3, base);
        g.lineTo(cx, base - h * s * 0.4);
        g.lineTo(cx + h * s * 0.3, base);
        g.stroke();
      });
    }
  };
}

const UP = new THREE.Vector3(0, 1, 0);
type V3 = [number, number, number];

/** Small builder for static parts: everything added here is later merged by bakeStatic. */
export function partsOf(parent: THREE.Object3D) {
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const between = (geo: THREE.BufferGeometry, mat: THREE.Material, a: V3, b: V3) => {
    const va = new THREE.Vector3(...a);
    const d = new THREE.Vector3(...b).sub(va);
    const mesh = put(geo, mat, a[0] + d.x / 2, a[1] + d.y / 2, a[2] + d.z / 2);
    mesh.quaternion.setFromUnitVectors(UP, d.normalize());
    return mesh;
  };
  const length = (a: V3, b: V3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return {
    put,
    box: (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) =>
      put(new THREE.BoxGeometry(w, h, d), mat, x, y, z),
    /** Rounded box. */
    soft: (mat: THREE.Material, w: number, h: number, d: number, r: number, x: number, y: number, z: number) =>
      put(curvedPanel(w, h, d, r, Math.max(w, h, d) > 1 ? 7 : 3), mat, x, y, z),
    ball: (mat: THREE.Material, r: number, x: number, y: number, z: number) =>
      put(new THREE.SphereGeometry(r, r > 0.12 ? 14 : 8, r > 0.12 ? 10 : 6), mat, x, y, z),
    /** Disc / short drum facing front-back. */
    disc: (mat: THREE.Material, r: number, d: number, x: number, y: number, z: number) =>
      put(new THREE.CylinderGeometry(r, r, d, 14).rotateX(Math.PI / 2), mat, x, y, z),
    rod: (mat: THREE.Material, r: number, a: V3, b: V3) =>
      between(new THREE.CylinderGeometry(r, r, length(a, b), 8), mat, a, b),
    limb: (mat: THREE.Material, r: number, a: V3, b: V3) =>
      between(new THREE.CapsuleGeometry(r, length(a, b), 2, 8), mat, a, b),
  };
}

export interface RiderLook {
  jacket: THREE.Material;
  pants: THREE.Material;
  helmet: THREE.Material;
  trim: THREE.Material;
  skin: THREE.Material;
  dark: THREE.Material;
}

/** Seated motorbike rider: hips on a ~0.93 m seat, hands on a handlebar at (±0.34, 1.16, 0.56). */
export function addRider(parent: THREE.Object3D, m: RiderLook): void {
  const p = partsOf(parent);
  p.limb(m.jacket, 0.17, [0, 1.06, -0.24], [0, 1.36, -0.1]).scale.set(1.2, 1, 0.9);
  p.limb(m.jacket, 0.11, [-0.17, 1.42, -0.08], [0.17, 1.42, -0.08]);
  p.limb(m.pants, 0.14, [-0.08, 0.99, -0.25], [0.08, 0.99, -0.25]);
  for (const s of [-1, 1]) {
    p.limb(m.jacket, 0.075, [s * 0.26, 1.43, -0.08], [s * 0.37, 1.19, 0.12]);
    p.limb(m.jacket, 0.062, [s * 0.37, 1.19, 0.12], [s * 0.34, 1.17, 0.48]);
    p.ball(m.dark, 0.065, s * 0.34, 1.16, 0.55);
    p.limb(m.pants, 0.095, [s * 0.13, 0.98, -0.2], [s * 0.2, 0.9, 0.24]);
    p.limb(m.pants, 0.072, [s * 0.2, 0.9, 0.24], [s * 0.21, 0.52, 0.34]);
    p.soft(m.dark, 0.15, 0.11, 0.3, 0.05, s * 0.21, 0.47, 0.42);
  }
  // Neck, then an open-face helmet with chin line, visor and a stripe over the crown
  p.rod(m.skin, 0.07, [0, 1.46, -0.07], [0, 1.6, -0.05]);
  p.ball(m.helmet, 0.2, 0, 1.72, -0.03).scale.set(1, 1, 1.08);
  p.put(new THREE.TorusGeometry(0.17, 0.028, 6, 18).rotateX(Math.PI / 2), m.dark, 0, 1.62, -0.03);
  p.soft(m.dark, 0.3, 0.11, 0.14, 0.05, 0, 1.73, 0.14);
  p.put(new THREE.TorusGeometry(0.198, 0.022, 6, 16, Math.PI).rotateY(Math.PI / 2), m.trim, 0, 1.72, -0.03).scale.z = 1.08;
}

interface WheelAssembly {
  pivot: THREE.Group;
  spinGroup: THREE.Group;
  driftRimMat: THREE.MeshBasicMaterial;
}

function buildWheel(
  ctx: BuildCtx,
  radius: number,
  width: number,
  rimColor = '#EAECEF',
  hubAccent = '#FF5C2B',
): WheelAssembly {
  const pivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  pivot.add(spinGroup);
  const p = partsOf(spinGroup);

  // [x along axle / width, radius / R, shade]
  const profile: [number, number, number][] = [
    [-0.42, 0.58, 0.014], [-0.5, 0.72, 0.022], [-0.48, 0.9, 0.012], [-0.36, 0.99, 0.01],
    [-0.2, 1, 0.012], [-0.15, 0.95, 0.09], [-0.1, 1, 0.012], [0.1, 1, 0.012], [0.15, 0.95, 0.09],
    [0.2, 1, 0.012], [0.36, 0.99, 0.01], [0.48, 0.9, 0.012], [0.5, 0.72, 0.022], [0.42, 0.58, 0.014],
  ];
  const segments = 18;
  const tireGeo = new THREE.LatheGeometry(
    profile.map(([y, r]) => new THREE.Vector2(r * radius, y * width)),
    segments,
  );
  const shades = new Float32Array((segments + 1) * profile.length * 3);
  for (let i = 0; i <= segments; i++) {
    profile.forEach(([, , v], j) => shades.fill(v, (i * profile.length + j) * 3, (i * profile.length + j) * 3 + 3));
  }
  tireGeo.setAttribute('color', new THREE.BufferAttribute(shades, 3));
  tireGeo.rotateZ(-Math.PI / 2);
  p.put(tireGeo, trackMat(ctx, new THREE.MeshStandardMaterial({ color: '#ffffff' })), 0, 0, 0);

  const rimMat = makeChromeMat(ctx, rimColor);
  const hubMat = makePaintMat(ctx, hubAccent);
  const well = makeTrimMat(ctx, '#2a2e36');
  const axle = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 18).rotateZ(Math.PI / 2);
  p.put(axle(radius * 0.6, width * 0.82), well, 0, 0, 0);
  p.put(axle(radius * 0.17, width + 0.05), hubMat, 0, 0, 0);
  for (const side of [-1, 1]) {
    const face = side * width * 0.43;
    p.put(new THREE.TorusGeometry(radius * 0.53, radius * 0.065, 4, 16).rotateY(Math.PI / 2), rimMat, face, 0, 0);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      p.box(rimMat, 0.035, radius * 0.46, radius * 0.14, face, Math.cos(a) * radius * 0.3, Math.sin(a) * radius * 0.3).rotation.x = a;
    }
  }

  // CTR Drift Glow Ring flanking the rim (skipped by the renderer until drifting)
  const driftRimMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFD60A',
      transparent: true,
      opacity: 0,
      visible: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const ringGeo = trackGeo(ctx, new THREE.TorusGeometry(radius * 0.72, 0.042, 8, 20));
  ringGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const ring = new THREE.Mesh(ringGeo, driftRimMat);
    ring.position.x = side * width * 0.56;
    spinGroup.add(ring);
  }
  ctx.disposables.geometries.push(...bakeStatic(spinGroup, new Set(), 'wheel'));

  return { pivot, spinGroup, driftRimMat };
}

/** Rear lamp cluster with a dark housing: red (brake reactive), amber, reverse white. */
function rearLamp(ctx: BuildCtx, parent: THREE.Object3D, tail: THREE.Material, x: number, y: number, z: number, w: number, h: number): void {
  const p = partsOf(parent);
  p.soft(makeTrimMat(ctx, '#15171d', 0.5), w + 0.06, h + 0.06, 0.08, 0.035, x, y, z);
  p.soft(tail, w, h * 0.52, 0.06, 0.02, x, y + h * 0.22, z - 0.03);
  p.soft(makePaintMat(ctx, '#FF9A1F'), w, h * 0.24, 0.06, 0.015, x, y - h * 0.17, z - 0.028);
  p.soft(makePaintMat(ctx, '#E9EDF2'), w, h * 0.17, 0.06, 0.012, x, y - h * 0.39, z - 0.026);
}

function mudflap(ctx: BuildCtx, parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number): void {
  const p = partsOf(parent);
  p.box(makeTrimMat(ctx, '#121318', 0.9), w, h, 0.035, x, y, z);
  p.box(makePaintMat(ctx, '#D8262B'), w * 0.8, 0.035, 0.02, x, y - h * 0.3, z - 0.025);
}

function exhaustPipe(ctx: BuildCtx, parent: THREE.Object3D, x: number, y: number, z: number, r = 0.06): void {
  const p = partsOf(parent);
  p.disc(makeChromeMat(ctx, '#9aa6b8'), r, 0.28, x, y, z + 0.1);
  p.disc(makeTrimMat(ctx, '#08090b'), r * 0.68, 0.02, x, y, z - 0.045);
}

function buildDriverBust(
  ctx: BuildCtx,
  opts: {
    skinColor?: string;
    shirtColor: string;
    headgear: 'cap' | 'headband' | 'peci' | 'shades' | 'headphones' | 'hair-lanyard';
    headgearColor?: string;
  },
): THREE.Group {
  const group = new THREE.Group();
  const skinMat = trackMat(ctx, createPaperMaterial(opts.skinColor ?? '#D89B6E', { roughness: 0.92 }));
  const shirtMat = trackMat(ctx, createPaperMaterial(opts.shirtColor, { roughness: 0.94 }));

  // Torso
  const torso = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.46, 0.36, 0.28), shirtMat, 0.028, false);
  torso.position.y = 0.18;
  group.add(torso);

  // Head
  const head = makeOutlinedMesh(ctx, new THREE.SphereGeometry(0.18, 12, 10), skinMat, 0.025, false);
  head.position.set(0, 0.48, 0.02);
  group.add(head);

  // Expressive headgear
  const hgColor = opts.headgearColor ?? '#FF5C2B';
  if (opts.headgear === 'cap') {
    const capMat = trackMat(ctx, createPaperMaterial(hgColor));
    const dome = makeOutlinedMesh(ctx, new THREE.SphereGeometry(0.195, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat, 0.02, false);
    dome.position.set(0, 0.5, 0.01);
    const brim = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.28, 0.035, 0.2), capMat, 0.015, false);
    brim.position.set(0, 0.52, 0.16);
    group.add(dome, brim);
  } else if (opts.headgear === 'headband') {
    const bandMat = trackMat(ctx, createPaperMaterial('#FFD60A'));
    const band = makeOutlinedMesh(ctx, new THREE.CylinderGeometry(0.195, 0.195, 0.07, 12), bandMat, 0.016, false);
    band.position.set(0, 0.54, 0.02);
    group.add(band);
  } else if (opts.headgear === 'peci') {
    const peciMat = trackMat(ctx, createPaperMaterial('#1A1D24'));
    const peci = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.24, 0.14, 0.3), peciMat, 0.018, false);
    peci.position.set(0, 0.62, 0.01);
    group.add(peci);
  } else if (opts.headgear === 'shades') {
    const hairMat = trackMat(ctx, createPaperMaterial('#1C1F26'));
    const hair = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.34, 0.12, 0.34), hairMat, 0.016, false);
    hair.position.set(0, 0.62, 0);
    const glassMat = trackMat(ctx, createPaperMaterial('#0B0E14', { foil: true }));
    const shades = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.34, 0.08, 0.1)), glassMat);
    shades.position.set(0, 0.5, 0.16);
    group.add(hair, shades);
  } else if (opts.headgear === 'headphones') {
    const capMat = trackMat(ctx, createPaperMaterial('#B5179E'));
    const dome = makeOutlinedMesh(ctx, new THREE.SphereGeometry(0.195, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat, 0.02, false);
    dome.position.set(0, 0.5, 0);
    const brim = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.24, 0.035, 0.18), capMat, 0.014, false);
    brim.position.set(0, 0.52, -0.16); // backwards cap!
    const cupMat = trackMat(ctx, createPaperMaterial('#00F5FF', { emissive: '#00F5FF', emissiveIntensity: 0.45 }));
    const cupGeo = trackGeo(ctx, new THREE.CylinderGeometry(0.08, 0.08, 0.07, 10));
    cupGeo.rotateZ(Math.PI / 2);
    const cupL = new THREE.Mesh(cupGeo, cupMat);
    cupL.position.set(0.2, 0.48, 0.01);
    const cupR = new THREE.Mesh(cupGeo, cupMat);
    cupR.position.set(-0.2, 0.48, 0.01);
    group.add(dome, brim, cupL, cupR);
  } else if (opts.headgear === 'hair-lanyard') {
    const hairMat = trackMat(ctx, createPaperMaterial('#20242E'));
    const hair = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.34, 0.12, 0.34), hairMat, 0.016, false);
    hair.position.set(0, 0.62, 0.02);
    const lanyardMat = trackMat(ctx, createPaperMaterial('#00E5FF', { emissive: '#00E5FF', emissiveIntensity: 0.25 }));
    const lanyard = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.08, 0.22, 0.04)), lanyardMat);
    lanyard.position.set(0, 0.2, 0.15);
    group.add(hair, lanyard);
  }

  return group;
}

function addExhaustFlame(
  ctx: BuildCtx,
  parent: THREE.Object3D,
  refs: VehicleInternalRefs,
  pos: THREE.Vector3,
  radius = 0.16,
  length = 1.05,
): void {
  const outerMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FF9500',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const innerMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFF7AE',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  // Cone pointing along -Z (behind vehicle)
  const outerGeo = trackGeo(ctx, new THREE.ConeGeometry(radius, length, 8, 1, true));
  outerGeo.rotateX(-Math.PI / 2);
  outerGeo.translate(0, 0, -length * 0.5);
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.position.copy(pos);
  outer.visible = false;

  const innerGeo = trackGeo(ctx, new THREE.ConeGeometry(radius * 0.55, length * 0.72, 7, 1, true));
  innerGeo.rotateX(-Math.PI / 2);
  innerGeo.translate(0, 0, -length * 0.36);
  const inner = new THREE.Mesh(innerGeo, innerMat);
  inner.position.copy(pos);
  inner.visible = false;

  parent.add(outer, inner);
  refs.exhaustFlames.push({
    outer,
    inner,
    outerMat,
    innerMat,
    baseScale: new THREE.Vector3(1, 1, 1),
  });
}

function buildSharedStatusEffects(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  chassisSize: { x: number; y: number; z: number },
): Pick<
  VehicleInternalRefs,
  'shieldGroup' | 'shieldRingA' | 'shieldRingB' | 'shieldMat' | 'curseHalo' | 'jukirHalo'
> {
  const maxDim = Math.max(chassisSize.x, chassisSize.y, chassisSize.z * 0.72);
  const shieldRadius = maxDim * 0.72 + 0.35;

  // Strobo Shield Dome
  const shieldGroup = new THREE.Group();
  shieldGroup.position.y = chassisSize.y * 0.52;
  shieldGroup.visible = false;

  const shieldMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#38BDF8',
      transparent: true,
      opacity: 0.24,
      wireframe: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const dome = new THREE.Mesh(trackGeo(ctx, new THREE.IcosahedronGeometry(shieldRadius, 1)), shieldMat);
  const wireMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#E0F2FE',
      transparent: true,
      opacity: 0.35,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const wire = new THREE.Mesh(trackGeo(ctx, new THREE.IcosahedronGeometry(shieldRadius * 1.02, 1)), wireMat);

  const redRingMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FF2A4B',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const blueRingMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#2B7BFF',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const ringGeo = trackGeo(ctx, new THREE.TorusGeometry(shieldRadius * 0.96, 0.06, 8, 28));
  const shieldRingA = new THREE.Mesh(ringGeo, redRingMat);
  shieldRingA.rotation.x = Math.PI * 0.35;
  const shieldRingB = new THREE.Mesh(ringGeo, blueRingMat);
  shieldRingB.rotation.x = -Math.PI * 0.35;
  shieldGroup.add(dome, wire, shieldRingA, shieldRingB);
  bodyGroup.add(shieldGroup);

  // Emak Curse Dizzy Halo (spinning pink/amber inverted arrows above roof)
  const curseHalo = new THREE.Group();
  curseHalo.position.y = chassisSize.y + 0.65;
  curseHalo.visible = false;
  const arrowGeo = trackGeo(ctx, new THREE.ConeGeometry(0.18, 0.42, 4));
  const arrowMatA = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFBF00' }));
  const arrowMatB = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#EC4899' }));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const cone = new THREE.Mesh(arrowGeo, i % 2 === 0 ? arrowMatA : arrowMatB);
    cone.position.set(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72);
    cone.rotation.z = Math.PI / 2;
    cone.rotation.y = -a;
    curseHalo.add(cone);
  }
  bodyGroup.add(curseHalo);

  // Jukir Gaib Warning Halo (spinning neon-orange traffic ring)
  const jukirHalo = new THREE.Group();
  jukirHalo.position.y = chassisSize.y + 0.5;
  jukirHalo.visible = false;
  const jukirRingMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({ color: '#FF6B00', transparent: true, opacity: 0.9 }),
  );
  const jukirRing = new THREE.Mesh(trackGeo(ctx, new THREE.TorusGeometry(0.68, 0.075, 8, 20)), jukirRingMat);
  jukirRing.rotation.x = Math.PI / 2;
  jukirHalo.add(jukirRing);
  bodyGroup.add(jukirHalo);

  return { shieldGroup, shieldRingA, shieldRingB, shieldMat, curseHalo, jukirHalo };
}

// ============================================================================
// BESPOKE BUILDERS FOR ALL 8 INDONESIAN VEHICLES
// Coordinate Convention: +Z = Front, -Z = Rear, +Y = Up, +X = Left, -X = Right
// ============================================================================

function buildBajajTurbo(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const bodyMat = makePaintMat(ctx, '#008FD4');
  const panelMat = makePaintMat(ctx, '#0A74B4');
  const roofMat = makePaintMat(ctx, '#F2BE00', { roughness: 0.42, metalness: 0.18 });
  const canvasMat = makeTrimMat(ctx, '#E2A304', 0.9);
  const foldMat = makeTrimMat(ctx, '#B77F02', 0.9);
  const lightFoldMat = makeTrimMat(ctx, '#F7C332', 0.9);
  const accentMat = makePaintMat(ctx, '#FF5C2B');
  const chromeMat = makeChromeMat(ctx, '#DCE4EE');
  const seal = makeTrimMat(ctx, '#17232b', 0.6);
  const glassMat = makeGlassMat(ctx, true, 0.62);
  const tailMat = makeTailLightMat(ctx, refs);
  const p = partsOf(bodyGroup);

  // Lower rounded tub, tapered nose and fender over the single front wheel
  p.soft(bodyMat, 1.5, 0.62, 2.2, 0.2, 0, 0.66, -0.15);
  p.put(new THREE.CylinderGeometry(0.46, 0.68, 0.92, 12), bodyMat, 0, 0.78, 0.95);
  p.soft(accentMat, 0.48, 0.22, 0.78, 0.09, 0, 0.62, 1.24);
  const bezel = p.disc(chromeMat, 0.2, 0.14, 0, 0.88, 1.38);
  bezel.castShadow = false;
  p.put(new THREE.CircleGeometry(0.15, 14), makeHeadLightMat(ctx), 0, 0.88, 1.46);

  const wsFrame = p.box(bodyMat, 1.16, 0.68, 0.12, 0, 1.35, 0.86);
  const wsGlass = p.box(glassMat, 0.96, 0.52, 0.15, 0, 1.35, 0.86);
  wsFrame.rotation.x = wsGlass.rotation.x = -0.18;
  for (const sx of [-0.66, 0.66]) p.rod(seal, 0.04, [sx, 0.95, 0.05], [sx, 1.68, 0.05]);

  // Canvas hood: ribbed roof that drapes down the back with pleats, stitching and a rolled flap
  p.soft(roofMat, 1.62, 0.26, 2.25, 0.125, 0, 1.76, -0.18);
  p.soft(roofMat, 1.22, 0.14, 2.0, 0.069, 0, 1.9, -0.2);
  for (const z of [-0.95, -0.5, -0.05, 0.4]) p.soft(foldMat, 1.26, 0.035, 0.05, 0.015, 0, 1.972, z);
  p.soft(canvasMat, 1.54, 0.64, 0.16, 0.07, 0, 1.39, -1.17);
  for (const s of [-1, 1]) {
    for (const [x, mat] of [[0.71, foldMat], [0.66, lightFoldMat], [0.61, foldMat], [0.565, lightFoldMat]] as const) {
      p.rod(mat, 0.022, [s * (x + 0.015), 1.12, -1.252], [s * (x - 0.015), 1.66, -1.252]);
    }
    p.box(seal, 0.07, 0.14, 0.05, s * 0.45, 1.11, -1.3); // buckle straps
  }
  p.box(foldMat, 1.48, 0.022, 0.02, 0, 1.645, -1.262);
  p.rod(canvasMat, 0.05, [-0.72, 1.12, -1.27], [0.72, 1.12, -1.27]);
  p.box(seal, 1.6, 0.045, 0.05, 0, 1.69, -1.29); // hem under the roof edge

  // Rear window: rubber seal, driver seen from behind, windscreen sticker
  ctx.decals.add(bodyGroup, 1.04, 0.42, 0, 1.395, -1.262, windowPaint([[0.52, 'cap']], '♥ DOA IBU ♥'));

  // Beltline and corner posts
  p.soft(bodyMat, 1.54, 0.18, 0.2, 0.06, 0, 1.02, -1.17);
  p.box(chromeMat, 1.53, 0.03, 0.025, 0, 1.075, -1.272);
  for (const s of [-1, 1]) p.soft(bodyMat, 0.09, 0.66, 0.16, 0.035, s * 0.755, 1.38, -1.14);

  // Engine hatch with louvred grille and latch
  p.soft(panelMat, 0.82, 0.48, 0.08, 0.035, 0, 0.71, -1.245);
  p.box(seal, 0.64, 0.21, 0.02, 0, 0.79, -1.29);
  for (let i = 0; i < 5; i++) p.box(chromeMat, 0.6, 0.018, 0.03, 0, 0.714 + i * 0.038, -1.298);
  p.disc(chromeMat, 0.028, 0.03, 0.34, 0.62, -1.29);

  for (const s of [-1, 1]) {
    // Tail lamp pod: amber indicator over round red lens
    p.soft(seal, 0.2, 0.36, 0.1, 0.045, s * 0.585, 0.81, -1.255);
    p.disc(accentMat, 0.06, 0.05, s * 0.585, 0.905, -1.315);
    p.disc(chromeMat, 0.085, 0.035, s * 0.585, 0.765, -1.312);
    p.disc(tailMat, 0.07, 0.04, s * 0.585, 0.765, -1.33);
    // Arched rear fender and mudflap with reflector
    p.put(new THREE.TorusGeometry(0.42, 0.045, 8, 18, Math.PI).rotateY(Math.PI / 2), panelMat, s * 0.79, 0.36, -0.78).scale.x = 2.6;
    mudflap(ctx, bodyGroup, s * 0.79, 0.28, -1.21, 0.27, 0.27);
    exhaustPipe(ctx, bodyGroup, s * 0.42, 0.34, -1.4, 0.055);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.42, 0.34, -1.52), 0.14, 1.1);
    // Chrome tube bumper brackets and end caps
    p.rod(seal, 0.025, [s * 0.55, 0.45, -1.2], [s * 0.55, 0.43, -1.37]);
    p.ball(chromeMat, 0.055, s * 0.81, 0.43, -1.37);
  }
  p.rod(chromeMat, 0.045, [-0.81, 0.43, -1.37], [0.81, 0.43, -1.37]);

  ctx.decals.add(bodyGroup, 0.54, 0.17, 0, 0.565, -1.292, platePaint('B 2026 BRM', 'yellow'));
  ctx.decals.add(bodyGroup, 0.36, 0.1, -0.56, 0.56, -1.258, stickerPaint(['JAGA JARAK!'], '#FFFFFF', '#C8102E'));
  ctx.decals.add(bodyGroup, 0.3, 0.11, 0.56, 0.56, -1.258, stickerPaint(['BBG · 1287'], '#12834A', '#FFFFFF'));
  ctx.decals.add(bodyGroup, 0.42, 0.09, 0, 1.025, -1.274, stickerPaint(['BAJAJ BANG JALI'], '#0A74B4', '#FFE9A8'));

  // Jasmine ("melati") stickers on the sides
  const jasmineMat = makeTrimMat(ctx, '#FFFFFF');
  const centerMat = makeTrimMat(ctx, '#FFD60A');
  for (const sx of [-0.76, 0.76]) {
    for (const sz of [-0.55, -0.15, 0.25]) {
      p.ball(jasmineMat, 0.065, sx, 0.72, sz).scale.set(0.3, 1, 1);
      p.ball(centerMat, 0.028, sx + Math.sign(sx) * 0.02, 0.72, sz);
    }
  }

  // Driver Bang Jali
  const driver = buildDriverBust(ctx, { shirtColor: '#FF5C2B', headgear: 'cap', headgearColor: '#0095D9' });
  driver.position.set(0, 0.88, 0.12);
  bodyGroup.add(driver);

  // 3 Wheels: 1 front + 2 rear
  const frontW = buildWheel(ctx, 0.32, 0.17, '#F5C400', '#FF5C2B');
  frontW.pivot.position.set(0, 0.32, 1.18);
  bodyGroup.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  for (const sx of [-0.79, 0.79]) {
    const rw = buildWheel(ctx, 0.36, 0.24, '#F5C400', '#FF5C2B');
    rw.pivot.position.set(sx, 0.36, -0.78);
    bodyGroup.add(rw.pivot);
    wheels.push(rw.spinGroup);
    refs.driftRims.push(rw.driftRimMat);
  }
}

function buildAngkotLyn(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const blueMat = makePaintMat(ctx, '#1B74C4');
  const creamMat = makePaintMat(ctx, '#F4F1EA', { roughness: 0.34, metalness: 0.25 });
  const yellowMat = makePaintMat(ctx, '#F7C424');
  const glassMat = makeGlassMat(ctx, true, 0.72);
  const darkMat = makeTrimMat(ctx, '#1D222D', 0.76, 0.1);
  const chromeMat = makeChromeMat(ctx);
  const p = partsOf(bodyGroup);

  p.soft(blueMat, 1.86, 0.86, 3.85, 0.13, 0, 0.76, 0);
  p.soft(creamMat, 1.9, 0.2, 3.88, 0.06, 0, 0.86, 0);
  p.soft(blueMat, 1.78, 0.86, 3.65, 0.14, 0, 1.56, -0.05);
  p.soft(yellowMat, 1.74, 0.16, 3.5, 0.075, 0, 2.02, -0.06);

  // Roof rack with rails, crate and tied rice sacks
  const sack = makeTrimMat(ctx, '#D9CBA6');
  for (const s of [-1, 1]) {
    p.rod(darkMat, 0.03, [s * 0.72, 2.2, 0.45], [s * 0.72, 2.2, -1.5]);
    for (const z of [0.4, -0.5, -1.45]) p.rod(darkMat, 0.025, [s * 0.72, 2.08, z], [s * 0.72, 2.2, z]);
  }
  p.rod(darkMat, 0.03, [-0.72, 2.2, -1.5], [0.72, 2.2, -1.5]);
  p.soft(makeTrimMat(ctx, '#C96A2C'), 0.7, 0.3, 0.6, 0.04, 0.3, 2.27, -0.55);
  p.limb(sack, 0.16, [-0.55, 2.24, -1.05], [-0.05, 2.24, -1.15]);
  p.limb(sack, 0.14, [-0.5, 2.24, -0.6], [-0.2, 2.24, -0.35]);
  p.box(darkMat, 0.025, 0.34, 0.34, -0.3, 2.24, -1.1);

  p.box(glassMat, 1.56, 0.56, 0.08, 0, 1.54, 1.78);
  p.box(glassMat, 0.08, 0.48, 2.7, -0.88, 1.56, -0.15);
  ctx.decals.add(bodyGroup, 1.1, 0.26, 0, 1.92, 1.8, stickerPaint(['LYN C · GAS'], '#FFCB2B', '#151924'), 0);

  // Rear: route board, hatch seams, passenger window, handle
  p.soft(darkMat, 1.02, 0.2, 0.1, 0.04, 0, 1.96, -1.84);
  ctx.decals.add(bodyGroup, 0.96, 0.16, 0, 1.96, -1.897, stickerPaint(['C  GADANG – ARJOSARI'], '#FFCB2B', '#151924'));
  ctx.decals.add(bodyGroup, 1.3, 0.48, 0, 1.56, -1.882, windowPaint([[0.24, 'hijab'], [0.52, 'hair'], [0.78, 'cap']], 'UTAMAKAN SHOLAT'));
  for (const s of [-1, 1]) p.box(darkMat, 0.02, 0.9, 0.02, s * 0.7, 1.38, -1.884);
  p.box(darkMat, 1.42, 0.02, 0.02, 0, 1.24, -1.884);
  p.soft(chromeMat, 0.24, 0.05, 0.05, 0.02, 0, 1.17, -1.9);
  ctx.decals.add(bodyGroup, 0.42, 0.12, 0.34, 1.08, -1.882, stickerPaint(['C-1945'], '#1B74C4', '#FFFFFF'));
  ctx.decals.add(bodyGroup, 0.46, 0.12, -0.3, 1.08, -1.882, stickerPaint(['REJEKI ANAK'], '#C8102E', '#FFE9A8'));

  // Sliding door on the curb side flaps open during drifts
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.95, 1.18, -0.2);
  const door = partsOf(doorPivot);
  door.soft(blueMat, 0.12, 1.28, 1.22, 0.04, 0, 0, 0);
  door.box(yellowMat, 0.15, 0.24, 1.24, 0, -0.3, 0);
  door.box(glassMat, 0.15, 0.46, 0.92, 0, 0.32, 0);
  bodyGroup.add(doorPivot);
  refs.angkotDoor = doorPivot;
  p.box(darkMat, 0.1, 1.2, 1.15, 0.87, 1.16, -0.2);

  // Bumpers and rear step
  p.soft(darkMat, 1.94, 0.24, 0.24, 0.08, 0, 0.42, 1.95);
  p.soft(darkMat, 1.9, 0.18, 0.24, 0.06, 0, 0.42, -1.96);
  p.box(chromeMat, 0.9, 0.035, 0.2, 0, 0.52, -1.98);

  const headMat = makeHeadLightMat(ctx);
  const tailMat = makeTailLightMat(ctx, refs);
  for (const s of [-1, 1]) {
    p.box(headMat, 0.25, 0.18, 0.08, s * 0.64, 0.78, 1.94);
    rearLamp(ctx, bodyGroup, tailMat, s * 0.79, 1.2, -1.87, 0.13, 0.46);
    mudflap(ctx, bodyGroup, s * 0.82, 0.24, -1.62, 0.3, 0.26);
    exhaustPipe(ctx, bodyGroup, s * 0.52, 0.3, -1.98);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.52, 0.3, -2.08), 0.17, 1.15);
  }
  ctx.decals.add(bodyGroup, 0.6, 0.19, 0, 0.66, -1.945, platePaint('L 1945 LYN', 'yellow'));

  for (const [sx, sz, isFront] of [
    [-0.9, 1.18, true],
    [0.9, 1.18, true],
    [-0.9, -1.18, false],
    [0.9, -1.18, false],
  ] as const) {
    const w = buildWheel(ctx, 0.36, 0.24, '#F8F6F0', '#1E78C8');
    w.pivot.position.set(sx, 0.36, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
  }
}

function buildTahuBulat(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const orangeMat = makePaintMat(ctx, '#EE9B06');
  const blueMat = makePaintMat(ctx, '#2856BD');
  const woodMat = makeTrimMat(ctx, '#9C6639', 0.84, 0.04);
  const ironMat = makeChromeMat(ctx, '#383E4A');
  const chromeMat = makeChromeMat(ctx);
  const darkMat = makeTrimMat(ctx, '#1D2028', 0.8);
  const glassMat = makeGlassMat(ctx, true, 0.72);
  const p = partsOf(bodyGroup);

  // Forward cab with rear window facing the bed
  p.soft(blueMat, 1.88, 1.38, 1.56, 0.14, 0, 1.1, 1.25);
  p.soft(orangeMat, 1.92, 0.24, 1.6, 0.06, 0, 0.85, 1.25);
  p.box(glassMat, 1.62, 0.56, 0.08, 0, 1.42, 2.04);
  ctx.decals.add(bodyGroup, 1.46, 0.4, 0, 1.52, 0.46, windowPaint([[0.74, 'cap']]));

  // Open bed with wooden slats
  p.soft(orangeMat, 1.92, 0.42, 2.52, 0.05, 0, 0.68, -0.82);
  for (const sx of [-0.9, 0.9]) {
    for (const y of [1.0, 1.24]) p.soft(woodMat, 0.1, 0.18, 2.46, 0.03, sx, y, -0.82);
    for (const z of [-2.0, -0.82, 0.36]) p.box(ironMat, 0.14, 0.52, 0.08, sx, 1.12, z);
  }

  // Tailgate: hand-painted sign, top rail, hinges, chains
  p.soft(orangeMat, 1.92, 0.52, 0.12, 0.03, 0, 1.12, -2.04);
  ctx.decals.add(bodyGroup, 1.56, 0.4, 0, 1.11, -2.106, stickerPaint(['TAHU BULAT 500', 'DIGORENG DADAKAN'], '#FFE566', '#B91C1C'));
  p.rod(chromeMat, 0.028, [-0.94, 1.41, -2.06], [0.94, 1.41, -2.06]);
  for (const s of [-1, 1]) {
    p.box(ironMat, 0.14, 0.1, 0.05, s * 0.6, 0.88, -2.11);
    p.rod(chromeMat, 0.015, [s * 0.86, 1.34, -2.11], [s * 0.93, 0.9, -2.11]);
  }

  const bannerPaint = stickerPaint(['TAHU BULAT 500'], '#FFE566', '#B91C1C');
  for (const s of [-1, 1]) ctx.decals.add(bodyGroup, 1.6, 0.34, s * 0.956, 1.12, -0.82, bannerPaint, (s * Math.PI) / 2);

  // Stove, wok and bouncing tofu balls
  p.put(new THREE.CylinderGeometry(0.55, 0.62, 0.24, 14), trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF5400' })), 0, 1.0, -0.86);
  const wok = p.put(new THREE.SphereGeometry(0.84, 16, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), ironMat, 0, 1.62, -0.86);
  wok.castShadow = true;
  p.put(new THREE.CircleGeometry(0.76, 16).rotateX(-Math.PI / 2), trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFB703' })), 0, 1.38, -0.86);
  // LPG "melon" canister strapped in the corner
  const gas = makePaintMat(ctx, '#4FBF4A');
  p.limb(gas, 0.17, [0.62, 1.22, -1.72], [0.62, 1.38, -1.72]);
  p.put(new THREE.TorusGeometry(0.09, 0.022, 6, 12).rotateX(Math.PI / 2), gas, 0.62, 1.6, -1.72);

  const tahuGeo = trackGeo(ctx, new THREE.SphereGeometry(0.18, 10, 8));
  const tahuMat = trackMat(
    ctx,
    createPaperMaterial('#FFC83D', { emissive: '#FF8C00', emissiveIntensity: 0.22, roughness: 0.78 }),
  );
  const mesh = new THREE.InstancedMesh(tahuGeo, tahuMat, 9);
  mesh.frustumCulled = false;
  const balls = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2;
    const rad = i === 0 ? 0 : i < 5 ? 0.34 : 0.52;
    const basePos = new THREE.Vector3(Math.cos(angle) * rad, 1.54 + (i % 2) * 0.1, -0.86 + Math.sin(angle) * rad);
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(basePos.x, basePos.y, basePos.z));
    return { basePos, phase: i * 1.15 };
  });
  bodyGroup.add(mesh);
  refs.tahuBalls = { mesh, balls };

  // Roof megaphone
  const toaGroup = new THREE.Group();
  toaGroup.position.set(0, 1.98, 1.35);
  const toa = partsOf(toaGroup);
  toa.put(new THREE.CylinderGeometry(0.06, 0.07, 0.26, 8), ironMat, 0, -0.1, 0);
  toa.put(new THREE.ConeGeometry(0.32, 0.62, 14).rotateX(-Math.PI / 2), makeTrimMat(ctx, '#F4F1E8'), 0, 0.14, 0.12);
  toa.ball(makeTrimMat(ctx, '#FF5C2B'), 0.12, 0, 0.14, 0.28);
  bodyGroup.add(toaGroup);
  refs.toaHorn = toaGroup;

  // Driver Mang Ujang
  const driver = buildDriverBust(ctx, { shirtColor: '#F29F05', headgear: 'peci' });
  driver.position.set(-0.36, 1.0, 1.48);
  bodyGroup.add(driver);

  // Chassis rails, bumper, spare tyre, lamps, plate, mudflaps
  for (const s of [-1, 1]) p.box(darkMat, 0.14, 0.16, 2.3, s * 0.45, 0.42, -0.9);
  p.put(new THREE.TorusGeometry(0.24, 0.1, 8, 18).rotateX(Math.PI / 2), darkMat, 0, 0.36, -1.66);
  p.soft(darkMat, 1.86, 0.12, 0.14, 0.04, 0, 0.42, -2.12);
  const headMat = makeHeadLightMat(ctx);
  const tailMat = makeTailLightMat(ctx, refs);
  for (const s of [-1, 1]) {
    p.box(headMat, 0.25, 0.18, 0.08, s * 0.66, 0.82, 2.05);
    rearLamp(ctx, bodyGroup, tailMat, s * 0.7, 0.66, -2.08, 0.22, 0.24);
    mudflap(ctx, bodyGroup, s * 0.93, 0.28, -1.64, 0.34, 0.32);
    exhaustPipe(ctx, bodyGroup, s * 0.4, 0.32, -2.12);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.4, 0.32, -2.22), 0.19, 1.25);
  }
  ctx.decals.add(bodyGroup, 0.58, 0.19, 0, 0.64, -2.092, platePaint('D 500 TAHU', 'black'));

  for (const [sx, sz, isFront] of [
    [-0.93, 1.25, true],
    [0.93, 1.25, true],
    [-0.93, -1.15, false],
    [0.93, -1.15, false],
  ] as const) {
    const w = buildWheel(ctx, 0.38, 0.26, '#FFE566', '#2B59C3');
    w.pivot.position.set(sx, 0.38, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
  }
}

/** Handlebar, grips and mirrors shared by both scooters. */
function handlebar(ctx: BuildCtx, parent: THREE.Object3D, mirror: THREE.Material): void {
  const p = partsOf(parent);
  const dark = makeTrimMat(ctx, '#16181d', 0.7);
  const chrome = makeChromeMat(ctx);
  p.rod(chrome, 0.025, [-0.32, 1.17, 0.58], [0.32, 1.17, 0.58]);
  for (const s of [-1, 1]) {
    p.rod(dark, 0.04, [s * 0.29, 1.165, 0.57], [s * 0.45, 1.155, 0.54]);
    p.rod(chrome, 0.012, [s * 0.34, 1.18, 0.6], [s * 0.5, 1.42, 0.6]);
    p.ball(mirror, 0.085, s * 0.51, 1.45, 0.6).scale.set(1.15, 0.75, 0.5);
  }
}

function buildMaticEmak(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const redMat = makePaintMat(ctx, '#E23560');
  const creamMat = makePaintMat(ctx, '#FAF0E2', { roughness: 0.34, metalness: 0.24 });
  const darkMat = makeTrimMat(ctx, '#22202A', 0.82, 0.08);
  const goldMat = makeTrimMat(ctx, '#F5B800', 0.8);
  const chromeMat = makeChromeMat(ctx);

  // Lean pivot for scooter + Emak rider
  const riderPivot = new THREE.Group();
  bodyGroup.add(riderPivot);
  refs.emakRiderPivot = riderPivot;
  const p = partsOf(riderPivot);

  // Step-through floor, rounded tail cowl and seat
  p.soft(darkMat, 0.54, 0.14, 1.0, 0.05, 0, 0.42, 0.22);
  p.soft(redMat, 0.48, 0.38, 1.02, 0.15, 0, 0.66, -0.55);
  p.soft(redMat, 0.36, 0.22, 0.36, 0.1, 0, 0.78, -1.02);
  p.soft(darkMat, 0.34, 0.12, 0.9, 0.055, 0, 0.89, -0.42);
  p.rod(chromeMat, 0.02, [-0.2, 0.9, -0.82], [-0.14, 0.93, -1.2]);
  p.rod(chromeMat, 0.02, [0.2, 0.9, -0.82], [0.14, 0.93, -1.2]);
  p.rod(chromeMat, 0.02, [-0.14, 0.93, -1.2], [0.14, 0.93, -1.2]);

  // Front apron, forks, handlebar cowl, headlight, basket of vegetables
  const apron = p.soft(redMat, 0.56, 0.82, 0.2, 0.09, 0, 0.82, 0.72);
  apron.rotation.x = -0.18;
  p.box(creamMat, 0.18, 0.7, 0.22, 0, 0.8, 0.725).rotation.x = -0.18;
  for (const s of [-1, 1]) p.rod(chromeMat, 0.035, [s * 0.11, 0.34, 0.92], [s * 0.1, 0.9, 0.76]);
  p.soft(redMat, 0.44, 0.2, 0.28, 0.08, 0, 1.19, 0.62);
  p.box(makeHeadLightMat(ctx), 0.24, 0.12, 0.05, 0, 1.19, 0.77);
  handlebar(ctx, riderPivot, redMat);
  p.soft(creamMat, 0.46, 0.24, 0.28, 0.04, 0, 0.98, 0.96);
  const veg = makeTrimMat(ctx, '#22A04A');
  p.ball(veg, 0.11, 0.08, 1.13, 0.96);
  p.ball(makeTrimMat(ctx, '#E8482F'), 0.08, -0.1, 1.12, 0.98);

  // Emak: flowered daster, floral helmet, fluttering scarf, shopping bag
  const daster = makeTrimMat(ctx, '#F472B6');
  addRider(riderPivot, {
    jacket: daster,
    pants: makeTrimMat(ctx, '#8E3D9E'),
    helmet: makePaintMat(ctx, '#FF4D8D'),
    trim: creamMat,
    skin: makeTrimMat(ctx, '#D89B6E'),
    dark: darkMat,
  });
  const petalA = makeTrimMat(ctx, '#FFE066');
  const petalB = makeTrimMat(ctx, '#FFFFFF');
  for (const [x, y, z, a] of [
    [-0.1, 1.36, -0.285, 1], [0.11, 1.27, -0.43, 0], [-0.06, 1.14, -0.43, 1], [0.13, 1.43, -0.25, 1], [-0.17, 1.22, -0.38, 0],
  ] as const) {
    p.ball(a ? petalA : petalB, 0.033, x, y, z);
  }
  for (const [x, y, z, a] of [[0.14, 1.83, -0.13, 1], [-0.15, 1.77, -0.16, 0], [0, 1.91, -0.07, 1]] as const) {
    p.ball(a ? petalA : petalB, 0.04, x, y, z);
  }
  p.soft(goldMat, 0.11, 0.035, 0.44, 0.015, 0.11, 1.56, -0.37).rotation.set(0.45, -0.3, 0.25);
  p.soft(makeTrimMat(ctx, '#3FB5E8'), 0.14, 0.28, 0.24, 0.06, 0.33, 0.68, -0.72);

  // Tail: fender, mudguard, big amber sein lamps on stalks, brake lamp, muffler
  p.put(new THREE.TorusGeometry(0.39, 0.035, 6, 14, Math.PI * 0.62).rotateZ(Math.PI * 0.26).rotateY(Math.PI / 2), redMat, 0, 0.33, -0.8).scale.x = 3;
  mudflap(ctx, riderPivot, 0, 0.36, -1.19, 0.2, 0.15);
  p.soft(darkMat, 0.3, 0.17, 0.1, 0.04, 0, 0.78, -1.19);
  p.soft(makeTailLightMat(ctx, refs), 0.24, 0.11, 0.06, 0.025, 0, 0.78, -1.24);
  p.box(darkMat, 0.08, 0.2, 0.05, 0, 0.62, -1.17);
  p.limb(chromeMat, 0.065, [-0.27, 0.38, -0.5], [-0.29, 0.44, -1.12]);
  p.disc(darkMat, 0.05, 0.04, -0.29, 0.445, -1.19);

  const lampGeo = trackGeo(ctx, new THREE.SphereGeometry(0.095, 12, 10));
  const haloGeo = trackGeo(ctx, new THREE.SphereGeometry(0.21, 10, 8));
  const sein = (s: number) => {
    p.rod(darkMat, 0.03, [s * 0.14, 0.8, -1.12], [s * 0.31, 0.82, -1.14]);
    p.disc(chromeMat, 0.1, 0.05, s * 0.34, 0.82, -1.13);
    const lampMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#5A3800' }));
    const haloMat = trackMat(
      ctx,
      new THREE.MeshBasicMaterial({ color: '#FFBF00', transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const lamp = p.put(lampGeo, lampMat, s * 0.34, 0.82, -1.17);
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.copy(lamp.position);
    halo.visible = false;
    riderPivot.add(halo);
    return { lampMat, halo };
  };
  // +X is Left, -X is Right
  const left = sein(1);
  const right = sein(-1);
  refs.emakLeftLamp = left.lampMat;
  refs.emakRightLamp = right.lampMat;
  refs.emakLeftHalo = left.halo;
  refs.emakRightHalo = right.halo;

  ctx.decals.add(riderPivot, 0.4, 0.15, 0, 0.59, -1.2, platePaint('L 5E1N EMK', 'white'));
  addExhaustFlame(ctx, riderPivot, refs, new THREE.Vector3(-0.29, 0.445, -1.24), 0.13, 1.05);

  const frontW = buildWheel(ctx, 0.33, 0.13, '#FFF3E6', '#E63963');
  frontW.pivot.position.set(0, 0.33, 0.92);
  riderPivot.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  const rearW = buildWheel(ctx, 0.33, 0.16, '#FFF3E6', '#E63963');
  rearW.pivot.position.set(0, 0.33, -0.8);
  riderPivot.add(rearW.pivot);
  wheels.push(rearW.spinGroup);
  refs.driftRims.push(rearW.driftRimMat);
}

function buildPajeronerStrobo(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const hullMat = makePaintMat(ctx, '#181E2A', { roughness: 0.22, metalness: 0.48, envMapIntensity: 1.35 });
  const chromeMat = makeChromeMat(ctx, '#D8E0EB');
  const glassMat = makeGlassMat(ctx, false);
  const skidMat = makeChromeMat(ctx, '#9AA5B6');
  const cladMat = makeTrimMat(ctx, '#2B2F38', 0.8);
  const p = partsOf(bodyGroup);

  // Muscular SUV body: the greenhouse runs all the way to the tailgate
  p.soft(hullMat, 2.08, 0.82, 4.55, 0.17, 0, 0.82, 0);
  p.soft(hullMat, 1.94, 0.22, 1.48, 0.09, 0, 1.28, 1.38);
  p.soft(hullMat, 1.9, 0.74, 3.14, 0.2, 0, 1.55, -0.66);
  const ws = p.box(glassMat, 1.66, 0.52, 0.12, 0, 1.54, 0.9);
  ws.rotation.x = -0.22;
  p.box(glassMat, 1.912, 0.32, 2.4, 0, 1.56, -0.55);

  p.soft(chromeMat, 1.32, 0.44, 0.16, 0.05, 0, 0.92, 2.28);
  p.soft(skidMat, 1.62, 0.24, 0.2, 0.08, 0, 0.46, 2.3);
  const drlMat = makeHeadLightMat(ctx, '#E4F8FF');
  for (const sx of [-0.74, 0.74]) p.box(drlMat, 0.42, 0.14, 0.12, sx, 1.06, 2.28);

  // Tailgate: rear window with family sticker, spoiler with third brake lamp, wiper
  const tailMat = makeTailLightMat(ctx, refs);
  ctx.decals.add(bodyGroup, 1.4, 0.45, 0, 1.6, -2.236, windowPaint([[0.34, 'cap'], [0.68, 'hair']], 'KELUARGA SULTAN', true));
  p.soft(hullMat, 1.66, 0.09, 0.34, 0.04, 0, 1.9, -2.26);
  p.box(tailMat, 0.36, 0.028, 0.03, 0, 1.89, -2.44);
  p.rod(cladMat, 0.014, [0, 1.37, -2.26], [0.42, 1.45, -2.26]);
  p.soft(chromeMat, 1.3, 0.14, 0.08, 0.035, 0, 1.17, -2.26);
  ctx.decals.add(bodyGroup, 0.9, 0.1, 0, 1.17, -2.302, stickerPaint(['P A J E R O N E R'], '#C6CEDA', '#11141A', '#C6CEDA'));
  p.box(cladMat, 1.5, 0.014, 0.02, 0, 0.99, -2.278);

  // Tall vertical tail lamps running up the D-pillars
  for (const s of [-1, 1]) {
    p.soft(cladMat, 0.2, 0.7, 0.1, 0.045, s * 0.84, 1.37, -2.2);
    p.soft(tailMat, 0.11, 0.66, 0.06, 0.028, s * 0.855, 1.37, -2.26);
    p.soft(tailMat, 0.3, 0.12, 0.06, 0.028, s * 0.76, 1.05, -2.265);
  }

  // Black bumper cladding, reflectors, skid plate, mudflaps, tow hitch
  p.soft(cladMat, 2.12, 0.3, 0.24, 0.09, 0, 0.6, -2.25);
  p.soft(skidMat, 0.96, 0.13, 0.14, 0.04, 0, 0.43, -2.32);
  p.ball(chromeMat, 0.055, 0, 0.45, -2.41);
  for (const s of [-1, 1]) {
    p.box(tailMat, 0.26, 0.05, 0.03, s * 0.72, 0.58, -2.375);
    mudflap(ctx, bodyGroup, s * 0.94, 0.32, -1.92, 0.34, 0.3);
    exhaustPipe(ctx, bodyGroup, s * 0.62, 0.42, -2.34, 0.08);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.62, 0.42, -2.44), 0.2, 1.35);
    p.soft(hullMat, 0.28, 0.18, 0.14, 0.06, s * 1.12, 1.34, 0.85); // mirrors
    p.box(cladMat, 0.06, 0.06, 2.6, s * 0.78, 1.95, -0.7); // roof rails
  }
  ctx.decals.add(bodyGroup, 0.64, 0.21, 0, 0.83, -2.29, platePaint('B 1 BOS', 'black'));

  // Flashing red-and-blue roof lightbar ("Tot-Tot Wuk-Wuk")
  p.box(cladMat, 1.24, 0.1, 0.28, 0, 1.98, 0.15);
  const stroboRedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF1E3C' }));
  const stroboBlueMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#1E7BFF' }));
  p.box(stroboRedMat, 0.48, 0.18, 0.24, 0.32, 2.08, 0.15);
  p.box(stroboBlueMat, 0.48, 0.18, 0.24, -0.32, 2.08, 0.15);
  const flareGeo = trackGeo(ctx, new THREE.SphereGeometry(0.34, 10, 8));
  const flare = (color: string, x: number) => {
    const mesh = new THREE.Mesh(
      flareGeo,
      trackMat(ctx, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    mesh.position.set(x, 2.08, 0.15);
    bodyGroup.add(mesh);
    return mesh;
  };
  refs.stroboRedMat = stroboRedMat;
  refs.stroboBlueMat = stroboBlueMat;
  refs.stroboRedFlare = flare('#FF2A4B', 0.32);
  refs.stroboBlueFlare = flare('#2B7BFF', -0.32);

  for (const [sx, sz, isFront] of [
    [-0.99, 1.4, true],
    [0.99, 1.4, true],
    [-0.99, -1.35, false],
    [0.99, -1.35, false],
  ] as const) {
    const w = buildWheel(ctx, 0.46, 0.32, '#C8D1DC', '#2B7BFF');
    w.pivot.position.set(sx, 0.46, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
  }
}

function buildOjolGacor(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const greenMat = makePaintMat(ctx, '#00A814');
  const darkMat = makeTrimMat(ctx, '#1B1F24', 0.72, 0.15);
  const limeMat = makePaintMat(ctx, '#B0FA28', { emissive: '#6FB814', emissiveIntensity: 0.25 });
  const boxMat = makeTrimMat(ctx, '#048A18', 0.65);
  const chromeMat = makeChromeMat(ctx, '#aeb8c6');

  const bikePivot = new THREE.Group();
  bodyGroup.add(bikePivot);
  refs.emakRiderPivot = bikePivot; // reuse lean-into-turns
  const p = partsOf(bikePivot);

  // Commuter motorbike: frame, engine, tank, cowl, seat, forks, swingarm
  p.soft(darkMat, 0.3, 0.3, 0.85, 0.1, 0, 0.52, 0.1);
  p.soft(chromeMat, 0.34, 0.26, 0.36, 0.09, 0, 0.42, 0.12);
  p.soft(greenMat, 0.4, 0.28, 0.6, 0.12, 0, 0.82, 0.28);
  p.soft(greenMat, 0.44, 0.5, 0.3, 0.13, 0, 0.98, 0.72).rotation.x = 0.24;
  p.soft(darkMat, 0.32, 0.12, 0.95, 0.055, 0, 0.89, -0.3);
  p.soft(greenMat, 0.3, 0.2, 0.75, 0.09, 0, 0.74, -0.65);
  p.box(limeMat, 0.315, 0.035, 0.66, 0, 0.75, -0.66);
  p.box(makeHeadLightMat(ctx, '#EEFFF0'), 0.24, 0.14, 0.05, 0, 1.0, 0.9);
  for (const s of [-1, 1]) {
    p.rod(chromeMat, 0.035, [s * 0.11, 0.34, 0.95], [s * 0.1, 1.12, 0.62]);
    p.rod(darkMat, 0.04, [s * 0.14, 0.46, 0], [s * 0.13, 0.34, -0.78]);
    p.rod(chromeMat, 0.022, [s * 0.14, 0.36, -0.8], [s * 0.17, 0.78, -0.62]); // shocks
  }
  handlebar(ctx, bikePivot, darkMat);

  // Rider in the green jacket with reflective bands
  addRider(bikePivot, {
    jacket: greenMat,
    pants: makeTrimMat(ctx, '#2B3040'),
    helmet: makePaintMat(ctx, '#00B317'),
    trim: limeMat,
    skin: makeTrimMat(ctx, '#C98D62'),
    dark: darkMat,
  });
  p.soft(limeMat, 0.4, 0.045, 0.33, 0.02, 0, 1.42, -0.09);

  // Insulated delivery box on a tube rack, sized to sit below the rider's shoulders
  for (const s of [-1, 1]) {
    p.rod(chromeMat, 0.022, [s * 0.18, 0.78, -0.45], [s * 0.2, 0.94, -1.0]);
    p.rod(chromeMat, 0.022, [s * 0.2, 0.94, -0.55], [s * 0.2, 0.94, -1.0]);
  }
  const cargo = refs.cargo = new THREE.Group();
  cargo.name = 'delivery-box';
  bikePivot.add(cargo);
  const box = partsOf(cargo);
  box.soft(boxMat, 0.54, 0.42, 0.42, 0.06, 0, 1.17, -0.8);
  box.soft(darkMat, 0.57, 0.1, 0.45, 0.04, 0, 1.39, -0.8);
  box.box(limeMat, 0.55, 0.035, 0.43, 0, 1.0, -0.8);
  box.soft(chromeMat, 0.06, 0.08, 0.03, 0.012, 0, 1.33, -1.03);
  ctx.decals.add(cargo, 0.46, 0.18, 0, 1.19, -1.012, stickerPaint(['GO-NGEBUT'], '#00AA13', '#FFFFFF', '#B6FF2E'));
  ctx.decals.add(cargo, 0.4, 0.075, 0, 1.055, -1.012, stickerPaint(['AWAS ADA MAKANAN'], '#FFD60A', '#141720'));

  // Tail: fender, lamp, indicators, plate, muffler
  p.put(new THREE.TorusGeometry(0.42, 0.03, 6, 14, Math.PI * 0.55).rotateZ(Math.PI * 0.3).rotateY(Math.PI / 2), darkMat, 0, 0.34, -0.78).scale.x = 3;
  p.soft(darkMat, 0.24, 0.13, 0.1, 0.035, 0, 0.77, -1.05);
  p.soft(makeTailLightMat(ctx, refs), 0.18, 0.09, 0.05, 0.02, 0, 0.77, -1.11);
  const amber = makePaintMat(ctx, '#FF9A1F', { emissive: '#8A4A00' });
  for (const s of [-1, 1]) {
    p.rod(darkMat, 0.022, [s * 0.08, 0.72, -1.08], [s * 0.21, 0.72, -1.09]);
    p.ball(amber, 0.048, s * 0.24, 0.72, -1.1);
  }
  p.box(darkMat, 0.07, 0.24, 0.04, 0, 0.6, -1.11);
  ctx.decals.add(bikePivot, 0.38, 0.14, 0, 0.56, -1.14, platePaint('B 5000 OJL', 'white'));
  mudflap(ctx, bikePivot, 0, 0.4, -1.15, 0.18, 0.13);
  p.limb(chromeMat, 0.07, [-0.24, 0.36, -0.45], [-0.27, 0.45, -1.08]);
  p.disc(darkMat, 0.055, 0.04, -0.27, 0.455, -1.16);
  addExhaustFlame(ctx, bikePivot, refs, new THREE.Vector3(-0.27, 0.455, -1.2), 0.13, 1.15);

  const frontW = buildWheel(ctx, 0.34, 0.13, '#3a4048', '#B6FF2E');
  frontW.pivot.position.set(0, 0.34, 0.95);
  bikePivot.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  const rearW = buildWheel(ctx, 0.34, 0.17, '#3a4048', '#B6FF2E');
  rearW.pivot.position.set(0, 0.34, -0.78);
  bikePivot.add(rearW.pivot);
  wheels.push(rearW.spinGroup);
  refs.driftRims.push(rearW.driftRimMat);
}

function buildLcgcScbd(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const whiteMat = makePaintMat(ctx, '#F2F5FA', { roughness: 0.24, metalness: 0.34, envMapIntensity: 1.25 });
  const darkMat = makePaintMat(ctx, '#1D2230', { roughness: 0.32, metalness: 0.4 });
  const cyanMat = makePaintMat(ctx, '#00E0FA', { emissive: '#00C8E0', emissiveIntensity: 0.35 });
  const cladMat = makeTrimMat(ctx, '#2A2E38', 0.8);
  const chromeMat = makeChromeMat(ctx);
  const glassMat = makeGlassMat(ctx, true, 0.72);
  const p = partsOf(bodyGroup);

  // Compact city hatchback: rounded body, greenhouse to the hatch, blacked-out roof
  p.soft(whiteMat, 1.84, 0.66, 3.78, 0.17, 0, 0.66, 0);
  p.soft(whiteMat, 1.76, 0.24, 1.15, 0.1, 0, 0.96, 1.22).rotation.x = 0.16;
  p.soft(whiteMat, 1.7, 0.6, 2.66, 0.2, 0, 1.24, -0.53);
  p.soft(darkMat, 1.5, 0.08, 2.2, 0.035, 0, 1.55, -0.6);
  const ws = p.box(glassMat, 1.46, 0.46, 0.1, 0, 1.26, 0.8);
  ws.rotation.x = -0.34;
  p.box(glassMat, 1.712, 0.22, 1.8, 0, 1.26, -0.46);
  p.put(new THREE.CylinderGeometry(0.06, 0.045, 0.2, 8), makeTrimMat(ctx, '#00E5FF'), 0.32, 1.12, 0.68);

  const driver = buildDriverBust(ctx, { shirtColor: '#334155', headgear: 'hair-lanyard' });
  driver.position.set(-0.34, 0.85, 0.15);
  bodyGroup.add(driver);

  // Hatch: rear window, wiper, handle, badge
  ctx.decals.add(bodyGroup, 1.3, 0.4, 0, 1.28, -1.866, windowPaint([[0.3, 'hair']], 'ADA BAYI ♥'));
  p.rod(cladMat, 0.012, [-0.05, 1.1, -1.88], [0.38, 1.18, -1.88]);
  p.soft(chromeMat, 0.26, 0.05, 0.05, 0.02, 0, 0.93, -1.895);
  p.box(cladMat, 1.4, 0.012, 0.015, 0, 1.015, -1.888);

  // Miniature carbon GT wing on the roof edge
  for (const sx of [-0.52, 0.52]) p.box(darkMat, 0.07, 0.22, 0.14, sx, 1.63, -1.66);
  p.soft(darkMat, 1.74, 0.07, 0.32, 0.03, 0, 1.75, -1.72).rotation.x = 0.14;
  for (const s of [-1, 1]) p.soft(cyanMat, 0.07, 0.19, 0.36, 0.03, s * 0.88, 1.75, -1.72);
  p.box(makeTailLightMat(ctx, refs), 0.3, 0.035, 0.03, 0, 1.56, -1.87);

  // Bumper, diffuser, fake-EV stripe and stickers
  p.soft(cladMat, 1.86, 0.24, 0.18, 0.07, 0, 0.46, -1.84);
  p.box(cyanMat, 1.6, 0.04, 0.02, 0, 0.55, -1.94);
  for (const x of [-0.24, -0.08, 0.08, 0.24]) p.box(darkMat, 0.03, 0.12, 0.08, x, 0.34, -1.9);
  p.box(cyanMat, 1.88, 0.1, 0.24, 0, 0.42, 1.84);
  const evSticker = stickerPaint(['⚡ FAKE EV'], '#00E5FF', '#0F172A');
  ctx.decals.add(bodyGroup, 0.4, 0.13, 0.56, 0.66, -1.895, evSticker);
  ctx.decals.add(bodyGroup, 0.4, 0.13, -0.56, 0.66, -1.895, stickerPaint(['CICILAN 60X'], '#FFFFFF', '#C8102E'));

  const headMat = makeHeadLightMat(ctx);
  const tailMat = makeTailLightMat(ctx, refs);
  for (const s of [-1, 1]) {
    p.box(headMat, 0.22, 0.16, 0.08, s * 0.66, 0.78, 1.9);
    rearLamp(ctx, bodyGroup, tailMat, s * 0.7, 0.9, -1.85, 0.24, 0.26);
    p.box(tailMat, 0.2, 0.05, 0.03, s * 0.66, 0.46, -1.94);
    mudflap(ctx, bodyGroup, s * 0.82, 0.24, -1.6, 0.28, 0.2);
    exhaustPipe(ctx, bodyGroup, s * 0.46, 0.3, -1.9);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.46, 0.3, -2.0), 0.17, 1.25);
  }
  ctx.decals.add(bodyGroup, 0.56, 0.18, 0, 0.72, -1.9, platePaint('B 999 SCBD', 'white'));

  for (const [sx, sz, isFront] of [
    [-0.87, 1.18, true],
    [0.87, 1.18, true],
    [-0.87, -1.16, false],
    [0.87, -1.16, false],
  ] as const) {
    const w = buildWheel(ctx, 0.35, 0.23, '#cfd6e2', '#00E5FF');
    w.pivot.position.set(sx, 0.35, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
  }
}

/** Open-wheel Formula car. Exposed tyres sit at the track faces the wall clamp covers (see FORMULA_WHEELS). */
function buildFormulaOpenWheel(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const redMat = makePaintMat(ctx, '#E10600', { roughness: 0.3, metalness: 0.2 });
  const whiteMat = makePaintMat(ctx, '#F5F5F5', { roughness: 0.3, metalness: 0.2 });
  const carbonMat = makeTrimMat(ctx, '#15151A', 0.6);
  const p = partsOf(bodyGroup);
  const { tubFrontM, tubBackM, tubTopM, tubHalfWidthM, noseTipM, haloFrontM, haloBackM, haloTopM, haloHalfWidthM } = FORMULA_BODY;
  const tubLen = tubFrontM - tubBackM;

  // Monocoque tub, sidepods and a pointed nose
  p.box(redMat, tubHalfWidthM * 2, tubTopM - 0.12, tubLen, 0, (tubTopM + 0.12) / 2, (tubFrontM + tubBackM) / 2);
  for (const s of [-1, 1]) p.box(redMat, 0.42, 0.22, 1.6, s * 0.42, 0.22, -0.5);
  p.box(redMat, 0.36, FORMULA_BODY.noseTopM - 0.1, noseTipM - tubFrontM, 0, (FORMULA_BODY.noseTopM + 0.1) / 2, (noseTipM + tubFrontM) / 2);
  p.box(whiteMat, 0.2, 0.05, 0.9, 0, tubTopM + 0.02, 0.2);

  // Halo: front bar and two uprights to the tub
  p.box(carbonMat, haloHalfWidthM * 2, 0.05, 0.05, 0, haloTopM, haloFrontM);
  for (const s of [-1, 1]) p.rod(carbonMat, 0.022, [s * haloHalfWidthM, haloTopM, haloFrontM], [s * haloHalfWidthM, tubTopM, haloBackM]);

  // Front wing with endplates, rear wing on two uprights
  p.box(carbonMat, 1.8, 0.04, 0.2, 0, FORMULA_BODY.frontWingTopM - 0.02, noseTipM - 0.1);
  for (const s of [-1, 1]) {
    p.box(redMat, 0.02, 0.2, 0.22, s * 0.9, 0.1, noseTipM - 0.1);
    p.box(carbonMat, 1.0, 0.03, 0.3, 0, FORMULA_BODY.rearWingTopM - 0.015, -2.6);
    p.rod(carbonMat, 0.02, [s * 0.1, 0.4, -1.9], [s * 0.1, FORMULA_BODY.rearWingTopM - 0.03, -2.45]);
  }

  // Four exposed wheels, positions and sizes from FORMULA_WHEELS
  const { frontTrackM, rearTrackM, wheelbaseM, front, rear } = FORMULA_WHEELS;
  for (const [track, z, tyre, isFront] of [
    [frontTrackM, wheelbaseM / 2, front, true],
    [rearTrackM, -wheelbaseM / 2, rear, false],
  ] as const) {
    for (const s of [-1, 1]) {
      const w = buildWheel(ctx, tyre.radiusM, tyre.widthM, '#cfd6e2', '#FFD60A');
      w.pivot.position.set(s * track / 2, tyre.radiusM, z);
      bodyGroup.add(w.pivot);
      if (isFront) refs.frontSteerPivots.push(w.pivot);
      wheels.push(w.spinGroup);
      refs.driftRims.push(w.driftRimMat);
    }
  }
}

function buildSoundHoreg(
  ctx: BuildCtx,
  bodyGroup: THREE.Group,
  wheels: THREE.Object3D[],
  refs: VehicleInternalRefs,
): void {
  const redMat = makePaintMat(ctx, '#EE352A');
  const yellowMat = makePaintMat(ctx, '#F7CE08');
  const darkMat = makeTrimMat(ctx, '#18151F', 0.65, 0.22);
  const glassMat = makeGlassMat(ctx, true, 0.74);
  const chromeMat = makeChromeMat(ctx);
  const p = partsOf(bodyGroup);

  // Truck cab
  p.soft(redMat, 2.08, 1.48, 1.65, 0.16, 0, 1.16, 1.62);
  p.soft(yellowMat, 2.12, 0.24, 1.68, 0.06, 0, 0.84, 1.62);
  p.box(glassMat, 1.78, 0.56, 0.1, 0, 1.48, 2.46);
  const driver = buildDriverBust(ctx, { shirtColor: '#FFD60A', headgear: 'headphones' });
  driver.position.set(-0.42, 1.04, 1.88);
  bodyGroup.add(driver);

  // Flatbed, chassis and speaker tower
  p.soft(yellowMat, 2.22, 0.44, 3.35, 0.06, 0, 0.72, -0.88);
  for (const s of [-1, 1]) p.box(darkMat, 0.16, 0.18, 3.8, s * 0.55, 0.45, -0.2);
  p.box(darkMat, 2.14, 2.25, 1.75, 0, 2.02, -0.92);

  const horegCones: THREE.Object3D[] = [];
  const cyanLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#00F5FF' }));
  const magLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF2EE6' }));
  const goldLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFE600' }));

  for (const sx of [-1.09, 1.09]) {
    for (const sz of [-0.04, -1.8]) p.box(sz < -1 ? magLedMat : cyanLedMat, 0.1, 2.34, 0.1, sx, 2.04, sz);
  }
  p.box(goldLedMat, 2.24, 0.1, 0.1, 0, 3.18, -1.8);
  p.box(cyanLedMat, 2.24, 0.1, 0.1, 0, 3.18, -0.04);

  // 6 pulsing subwoofers facing the chase camera
  const ringGeo = trackGeo(ctx, new THREE.TorusGeometry(0.32, 0.055, 8, 18));
  const coneGeo = trackGeo(ctx, new THREE.ConeGeometry(0.28, 0.22, 16).rotateX(Math.PI / 2));
  const capGeo = trackGeo(ctx, new THREE.SphereGeometry(0.11, 10, 8));
  const coneMat = makeTrimMat(ctx, '#2B2638', 0.7);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const sx = col === 0 ? -0.52 : 0.52;
      const sy = 1.26 + row * 0.72;
      const ledMat = (row + col) % 2 === 0 ? cyanLedMat : magLedMat;
      const speakerGroup = new THREE.Group();
      speakerGroup.position.set(sx, sy, -1.82);
      const s = partsOf(speakerGroup);
      s.put(ringGeo, ledMat, 0, 0, 0);
      s.put(coneGeo, coneMat, 0, 0, 0.04);
      s.put(capGeo, ledMat, 0, 0, -0.04);
      for (const part of speakerGroup.children) part.castShadow = false;
      bodyGroup.add(speakerGroup);
      horegCones.push(speakerGroup);
    }
  }
  // Tweeter horns between the woofers
  for (const y of [1.62, 2.34]) p.put(new THREE.ConeGeometry(0.11, 0.16, 10).rotateX(Math.PI / 2), chromeMat, 0, y, -1.85);

  const banner = stickerPaint(['HOREG 100KW'], '#150C14', '#00F5FF', '#FF2EE6');
  ctx.decals.add(bodyGroup, 1.6, 0.36, 0, 3.42, -0.92, banner);
  ctx.decals.add(bodyGroup, 1.6, 0.36, 0, 3.42, -0.91, banner, 0);

  // Truck-art tailboard, striped underrun bar, triple lamps, plate, mudflaps
  ctx.decals.add(bodyGroup, 1.56, 0.3, 0, 0.73, -2.562, stickerPaint(['PULANG MALU', 'TAK PULANG RINDU'], '#1B4FA8', '#FFE600'));
  for (const s of [-1, 1]) {
    p.box(chromeMat, 0.03, 0.3, 0.02, s * 0.84, 0.74, -2.565);
    p.box(makePaintMat(ctx, '#E8332A'), 0.16, 0.3, 0.03, s * 0.99, 0.72, -2.565);
  }
  p.box(darkMat, 2.2, 0.16, 0.12, 0, 0.36, -2.52);
  for (let i = -5; i <= 5; i++) p.box(i % 2 ? yellowMat : redMat, 0.19, 0.12, 0.02, i * 0.2, 0.36, -2.59);
  const headMat = makeHeadLightMat(ctx);
  const tailMat = makeTailLightMat(ctx, refs);
  const amber = makePaintMat(ctx, '#FF9A1F');
  for (const s of [-1, 1]) {
    p.box(headMat, 0.28, 0.2, 0.08, s * 0.74, 0.86, 2.47);
    p.box(darkMat, 0.52, 0.2, 0.1, s * 0.76, 0.54, -2.53);
    p.disc(tailMat, 0.075, 0.05, s * 0.93, 0.54, -2.59);
    p.disc(tailMat, 0.075, 0.05, s * 0.76, 0.54, -2.59);
    p.disc(amber, 0.075, 0.05, s * 0.59, 0.54, -2.59);
    mudflap(ctx, bodyGroup, s * 1.08, 0.34, -1.9, 0.38, 0.42);
    ctx.decals.add(bodyGroup, 0.3, 0.1, s * 1.08, 0.4, -1.921, stickerPaint(['HOREG'], '#121318', '#FFE600'));
    exhaustPipe(ctx, bodyGroup, s * 0.36, 0.3, -2.52, 0.09);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(s * 0.36, 0.3, -2.64), 0.22, 1.5);
  }
  ctx.decals.add(bodyGroup, 0.6, 0.2, 0, 0.45, -2.605, platePaint('N 100 HRG', 'black'));

  refs.horegCones = horegCones;
  refs.horegLedMats = [cyanLedMat, magLedMat, goldLedMat];

  for (const [sx, sz, isFront] of [
    [-1.05, 1.55, true],
    [1.05, 1.55, true],
    [-1.05, -1.35, false],
    [1.05, -1.35, false],
  ] as const) {
    const w = buildWheel(ctx, 0.46, 0.34, '#FFD60A', '#FF3B30');
    w.pivot.position.set(sx, 0.46, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
  }
}

// ============================================================================
// PUBLIC FACTORY FUNCTIONS
// ============================================================================

const COLOR_YELLOW_OUT = new THREE.Color('#FF9F0A');
const COLOR_YELLOW_IN = new THREE.Color('#FFF7B0');
const COLOR_SACRED_OUT = new THREE.Color('#FF5500');
const COLOR_SACRED_IN = new THREE.Color('#FFE066');
const COLOR_PERFECT_OUT = new THREE.Color('#00D9FF');
const COLOR_PERFECT_IN = new THREE.Color('#E0FFFF');
const COLOR_BLUE_OUT = new THREE.Color('#00C8FF');
const COLOR_BLUE_IN = new THREE.Color('#9BF6FF');
const COLOR_SHOCK_OUT = new THREE.Color('#C026D3');
const COLOR_SHOCK_IN = new THREE.Color('#5EEAD4');

const COLOR_DRIFT_1 = new THREE.Color('#FFE047');
const COLOR_DRIFT_2 = new THREE.Color('#FF6D00');
const COLOR_DRIFT_3 = new THREE.Color('#00F0FF');

const COLOR_AMBER_ON = new THREE.Color('#FFB703');
const COLOR_AMBER_OFF = new THREE.Color('#4A2C00');

const COLOR_TAIL_IDLE = new THREE.Color('#A81414');
const COLOR_TAIL_BRAKE = new THREE.Color('#FF4242');

export function buildVehicleMesh(vehicleId: VehicleId): VehicleVisualRig {
  const def = VEHICLES_BY_ID[vehicleId];
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  const bodyGroup = new THREE.Group();
  bodyGroup.rotation.order = 'YXZ';
  root.add(bodyGroup);

  const wheels: THREE.Object3D[] = [];
  const disposables: VehicleInternalRefs['disposables'] = {
    geometries: [],
    materials: [],
    textures: [],
  };

  const decals = createDecalSheet();
  disposables.materials.push(decals.material);
  disposables.textures.push(decals.texture);

  const ctx: BuildCtx = {
    inkColor: def.colors.ink,
    disposables,
    decals,
  };

  const statusEffects = buildSharedStatusEffects(ctx, bodyGroup, def.physicsTuning.chassisSize);

  // Soft ground contact shadow blob
  const shadowTex = makeShadowBlobTexture(ctx);
  const shadowMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  const shadowW = def.physicsTuning.chassisSize.x * 1.45;
  const shadowL = def.physicsTuning.chassisSize.z * 1.22;
  const contactShadow = new THREE.Mesh(trackGeo(ctx, new THREE.PlaneGeometry(shadowW, shadowL)), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  const refs: VehicleInternalRefs = {
    frontSteerPivots: [],
    tailLightMats: [],
    exhaustFlames: [],
    driftRims: [],
    ...statusEffects,
    contactShadow,
    prevYaw: 0,
    hasPrevYaw: false,
    smoothedSteer: 0,
    smoothedDriftAngle: 0,
    smoothedSuspensionY: 0,
    wheelSpinAngle: 0,
    wasGrounded: true,
    maxAirborneMs: 0,
    landingSquash: 0,
    disposables,
  };

  switch (vehicleId) {
    case 'bajaj-turbo':
      buildBajajTurbo(ctx, bodyGroup, wheels, refs);
      break;
    case 'angkot-lyn':
      buildAngkotLyn(ctx, bodyGroup, wheels, refs);
      break;
    case 'tahu-bulat':
      buildTahuBulat(ctx, bodyGroup, wheels, refs);
      break;
    case 'matic-emak':
      buildMaticEmak(ctx, bodyGroup, wheels, refs);
      break;
    case 'pajeroner-strobo':
      buildPajeronerStrobo(ctx, bodyGroup, wheels, refs);
      break;
    case 'ojol-gacor':
      buildOjolGacor(ctx, bodyGroup, wheels, refs);
      break;
    case 'lcgc-scbd':
      buildLcgcScbd(ctx, bodyGroup, wheels, refs);
      break;
    case 'sound-horeg':
      buildSoundHoreg(ctx, bodyGroup, wheels, refs);
      break;
    case 'formula-openwheel':
      buildFormulaOpenWheel(ctx, bodyGroup, wheels, refs);
      break;
  }

  // Merge static geometry: everything that animates on its own stays separate.
  const animated = new Set<THREE.Object3D>([
    contactShadow,
    ...refs.frontSteerPivots,
    ...wheels.map((w) => w.parent!),
  ]);
  for (const o of [refs.cargo, refs.angkotDoor, refs.toaHorn, refs.emakRiderPivot, refs.stroboRedFlare, refs.stroboBlueFlare, refs.emakLeftHalo, refs.emakRightHalo]) {
    if (o) animated.add(o);
  }
  for (const o of refs.horegCones ?? []) animated.add(o);
  for (const o of [refs.cargo, refs.angkotDoor, refs.toaHorn, refs.emakRiderPivot, ...(refs.horegCones ?? [])]) {
    if (o) disposables.geometries.push(...bakeStatic(o, animated));
  }
  disposables.geometries.push(...bakeStatic(bodyGroup, animated));

  let wheelie = 0;
  let dive = 0;
  let boxOffset = 0;
  let boxVelocity = 0;
  const ballPose = new THREE.Object3D();

  const updateRig = (state: VehicleSimState, dt: number, elapsedSec: number): void => {
    const safeDt = clamp(dt, 0.001, 0.05);

    // 1. Sync root transform (local +Z = forward, YXZ Euler)
    root.position.set(state.pos.x, state.pos.y, state.pos.z);
    root.rotation.y = state.yaw;
    root.rotation.x = -(state.pitch + state.stuntPitchAngle);
    root.rotation.z = -(state.roll + state.stuntRollAngle);

    // 2. Accurate visual steering: prefer live state.steerVisual when available, else infer from yaw rate
    let yawRate = 0;
    if (refs.hasPrevYaw) {
      yawRate = shortestAngleDiff(refs.prevYaw, state.yaw) / safeDt;
    }
    refs.prevYaw = state.yaw;
    refs.hasPrevYaw = true;

    const targetSteer =
      state.steerVisual !== undefined
        ? clamp(-state.steerVisual * 0.42, -0.45, 0.45)
        : clamp(yawRate * 0.26, -0.45, 0.45);
    refs.smoothedSteer += (targetSteer - refs.smoothedSteer) * clamp(safeDt * 14, 0, 1);

    for (const pivot of refs.frontSteerPivots) {
      pivot.rotation.y = refs.smoothedSteer;
    }

    // 2b. Reactive brake lights! Brighten taillights vividly when braking
    const isBraking = (state.brake ?? 0) > 0.1;
    const targetTailIntensity = isBraking ? 3.2 : 0.75;
    const targetTailCol = isBraking ? COLOR_TAIL_BRAKE : COLOR_TAIL_IDLE;
    for (let i = 0; i < refs.tailLightMats.length; i++) {
      const tm = refs.tailLightMats[i]!;
      tm.emissiveIntensity = targetTailIntensity;
      tm.color.copy(targetTailCol);
    }

    // 3. Spin all wheels forward along +Z
    const spinRate = state.speedMs / 0.38;
    refs.wheelSpinAngle += spinRate * safeDt;
    for (const wheel of wheels) {
      wheel.rotation.x = refs.wheelSpinAngle;
    }

    // 4. Landing squash-and-stretch (only after real airtime, no artificial road bouncing)
    if (!state.grounded) {
      refs.maxAirborneMs = Math.max(refs.maxAirborneMs, state.airborneTimeMs);
    } else {
      if (!refs.wasGrounded && refs.maxAirborneMs >= 160) {
        refs.landingSquash = 1.0;
      }
      refs.maxAirborneMs = 0;
    }
    refs.wasGrounded = state.grounded;
    refs.landingSquash = Math.max(0, refs.landingSquash - safeDt * 5.2);

    const squashAmt = Math.sin(refs.landingSquash * Math.PI) * 0.08;
    bodyGroup.scale.set(1 + squashAmt * 0.55, 1 - squashAmt, 1 + squashAmt * 0.35);
    bodyGroup.position.y = 0;

    // 5. Visual CTR drift slip angle, 360 flat-spin, and stun wobble
    const targetDriftAngle = state.drifting ? -state.driftDir * 0.24 : 0;
    refs.smoothedDriftAngle += (targetDriftAngle - refs.smoothedDriftAngle) * clamp(safeDt * 9, 0, 1);

    let extraYaw = refs.smoothedDriftAngle;
    if (state.spin360TimerMs > 0) {
      const spinProgress = 1 - clamp(state.spin360TimerMs / 650, 0, 1);
      extraYaw += spinProgress * Math.PI * 2;
    }
    if (state.stunTimerMs > 0) {
      extraYaw += Math.sin(elapsedSec * 22) * 0.45;
    }
    bodyGroup.rotation.y = extraYaw;

    // Body roll leaning into corner / drift
    const targetCornerRoll = clamp(-refs.smoothedSteer * 0.28 + (state.drifting ? state.driftDir * 0.12 : 0), -0.26, 0.26);
    bodyGroup.rotation.z += (targetCornerRoll - bodyGroup.rotation.z) * clamp(safeDt * 10, 0, 1);

    // Subtle pitch-up wheelie on Shockwave / Blue Fire boost
    const boostWheelie =
      state.nitroMode === 'shockwave'
        ? -0.09
        : state.fireTier === 3
          ? -0.055
          : state.nitroMode !== 'none'
            ? -0.035
            : 0;
    wheelie += (boostWheelie - wheelie) * clamp(dt * 8, 0, 1);
    bodyGroup.rotation.x = wheelie;

    // Pivot about the front contact patch. The chassis already has pitch from the sim.
    if (wheels.length === 2) {
      const target = state.grounded && !state.drifting
        ? clamp(((state.brake ?? 0) - 0.65) / 0.35, 0, 1) * clamp((state.speedMs - 6) / 16, 0, 1)
        : 0;
      const previous = dive;
      dive += (target - dive) * (1 - Math.exp(-dt * 13));
      if (!state.grounded) dive = 0;
      bodyGroup.rotation.x += dive * 0.135;
      bodyGroup.position.y += 0.94 * (dive * 0.135 + Math.max(0, -state.pitch) * dive);
      if (refs.cargo) {
        // The rack drops away on release. Integrate the sprung load in short steps.
        boxVelocity += (previous - dive) * 1.7;
        for (let left = dt; left > 0; left -= 1 / 120) {
          const h = Math.min(left, 1 / 120);
          boxVelocity -= (240 * boxOffset + 8 * boxVelocity) * h;
          boxOffset = clamp(boxOffset + boxVelocity * h, -0.012, 0.11);
          if (boxOffset <= -0.012 && boxVelocity < 0) boxVelocity *= -0.48;
        }
        refs.cargo.position.y = boxOffset;
      }
    }

    // 6. Contact shadow hides smoothly while airborne
    const airFade = state.grounded ? 1 : clamp(1 - state.airborneTimeMs / 650, 0.12, 0.65);
    (refs.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.7 * airFade;
    refs.contactShadow.scale.setScalar(0.85 + 0.15 * airFade);

    // 7. Exhaust Flames (Yellow -> Orange -> Electric Blue Fire -> Purple Shockwave!)
    const hasBoost =
      state.nitroMode !== 'none' || state.fireTier > 0 || state.speedMs > 46;
    let outColor = COLOR_YELLOW_OUT;
    let inColor = COLOR_YELLOW_IN;
    let lengthScale = 0.55;

    if (state.nitroMode === 'shockwave') {
      outColor = COLOR_SHOCK_OUT;
      inColor = COLOR_SHOCK_IN;
      lengthScale = 2.15;
    } else if (state.fireTier === 3) {
      outColor = COLOR_BLUE_OUT;
      inColor = COLOR_BLUE_IN;
      lengthScale = 1.65;
    } else if (state.nitroMode === 'perfect') {
      outColor = COLOR_PERFECT_OUT;
      inColor = COLOR_PERFECT_IN;
      lengthScale = 1.45;
    } else if (state.fireTier === 2) {
      outColor = COLOR_SACRED_OUT;
      inColor = COLOR_SACRED_IN;
      lengthScale = 1.25;
    } else if (state.fireTier === 1 || state.nitroMode === 'yellow') {
      outColor = COLOR_YELLOW_OUT;
      inColor = COLOR_YELLOW_IN;
      lengthScale = 0.95;
    }

    const flicker = 0.82 + Math.sin(elapsedSec * 52 + state.slot * 2.1) * 0.22;
    for (const flame of refs.exhaustFlames) {
      flame.outer.visible = hasBoost;
      flame.inner.visible = hasBoost;
      if (hasBoost) {
        flame.outerMat.color.copy(outColor);
        flame.innerMat.color.copy(inColor);
        const sZ = lengthScale * flicker;
        const sXY = 0.78 + lengthScale * 0.26;
        flame.outer.scale.set(sXY, sXY, sZ);
        flame.inner.scale.set(sXY * 0.9, sXY * 0.9, sZ * 0.95);
      }
    }

    // 8. CTR Drift Glow Rims
    const driftColor =
      state.driftStage >= 3
        ? COLOR_DRIFT_3
        : state.driftStage === 2
          ? COLOR_DRIFT_2
          : COLOR_DRIFT_1;
    const driftOpacity = state.drifting
      ? (0.35 + state.driftStage * 0.2) * (0.8 + 0.2 * Math.sin(elapsedSec * 30))
      : 0;
    for (const rimMat of refs.driftRims) {
      rimMat.opacity = driftOpacity;
      rimMat.visible = driftOpacity > 0;
      if (driftOpacity > 0) rimMat.color.copy(driftColor);
    }

    // 9. Strobo Shield Dome
    const shieldOn = state.shieldTimerMs > 0;
    refs.shieldGroup.visible = shieldOn;
    if (shieldOn) {
      const pulse = 1 + Math.sin(elapsedSec * 14) * 0.04;
      refs.shieldGroup.scale.setScalar(pulse);
      refs.shieldRingA.rotation.y = elapsedSec * 5.2;
      refs.shieldRingB.rotation.y = -elapsedSec * 4.4;
      refs.shieldMat.opacity = 0.18 + 0.1 * Math.sin(elapsedSec * 18);
    }

    // 10. Emak Curse & Jukir Halos
    refs.curseHalo.visible = state.emakCurseTimerMs > 0;
    if (refs.curseHalo.visible) {
      refs.curseHalo.rotation.y = -elapsedSec * 7.5;
      refs.curseHalo.position.y = def.physicsTuning.chassisSize.y + 0.62 + Math.sin(elapsedSec * 12) * 0.08;
    }
    refs.jukirHalo.visible = state.jukirTimerMs > 0;
    if (refs.jukirHalo.visible) {
      refs.jukirHalo.rotation.y = elapsedSec * 6;
      const jp = 0.92 + Math.sin(elapsedSec * 16) * 0.12;
      refs.jukirHalo.scale.setScalar(jp);
    }

    // 11. BESPOKE PER-VEHICLE ANIMATED QUIRKS!
    // (a) Angkot Lyn: side sliding door physically slides & flaps open during drifts!
    if (refs.angkotDoor) {
      const wantOpen = state.drifting || !state.grounded ? 1 : 0;
      const targetZ = -0.2 - wantOpen * 0.68;
      const targetX = 0.95 + wantOpen * 0.16;
      const targetFlapY = wantOpen * (0.18 + Math.sin(elapsedSec * 20) * 0.08);
      refs.angkotDoor.position.z += (targetZ - refs.angkotDoor.position.z) * clamp(safeDt * 10, 0, 1);
      refs.angkotDoor.position.x += (targetX - refs.angkotDoor.position.x) * clamp(safeDt * 10, 0, 1);
      refs.angkotDoor.rotation.y += (targetFlapY - refs.angkotDoor.rotation.y) * clamp(safeDt * 12, 0, 1);
    }

    // (b) Tahu Bulat: bouncing golden tofu balls in the hot wok + pulsing TOA megaphone!
    if (refs.tahuBalls) {
      const sizzleAmp = 0.06 + clamp(Math.abs(state.speedMs) / 48, 0, 1) * 0.16 + (state.grounded ? 0 : 0.18);
      const { mesh, balls } = refs.tahuBalls;
      balls.forEach((b, i) => {
        const bounce = Math.abs(Math.sin(elapsedSec * 11 + b.phase)) * sizzleAmp;
        ballPose.position.set(b.basePos.x, b.basePos.y + bounce, b.basePos.z);
        ballPose.rotation.x = elapsedSec * 4 + b.phase;
        ballPose.updateMatrix();
        mesh.setMatrixAt(i, ballPose.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (refs.toaHorn) {
        const hornPulse = 1 + Math.sin(elapsedSec * 18) * 0.045;
        refs.toaHorn.scale.set(hornPulse, hornPulse, 1 + (hornPulse - 1) * 1.4);
      }
    }

    // (c) Matic Emak & Ojol lean + EMAK OPPOSITE BLINKER QUIRK!
    if (refs.emakRiderPivot) {
      const lean = clamp(-refs.smoothedSteer * 0.72, -0.34, 0.34);
      refs.emakRiderPivot.rotation.z += (lean - refs.emakRiderPivot.rotation.z) * clamp(safeDt * 10, 0, 1);
    }
    if (refs.emakLeftLamp && refs.emakRightLamp && refs.emakLeftHalo && refs.emakRightHalo) {
      // Blink at crisp 3.5 Hz
      const blinkOn = Math.sin(elapsedSec * Math.PI * 7) > 0;
      // Turning LEFT (yawRate > 0) -> blink RIGHT lamp!
      // Turning RIGHT (yawRate < 0) -> blink LEFT lamp!
      // Driving straight -> mischievous permanent left blinker ("Sein Kiri Jalan Terus!")
      let blinkLeft = false;
      let blinkRight = false;
      if (refs.smoothedSteer > 0.04) {
        blinkRight = true;
      } else if (refs.smoothedSteer < -0.04) {
        blinkLeft = true;
      } else {
        blinkLeft = true;
      }
      const leftLit = blinkLeft && blinkOn;
      const rightLit = blinkRight && blinkOn;
      refs.emakLeftLamp.color.copy(leftLit ? COLOR_AMBER_ON : COLOR_AMBER_OFF);
      refs.emakRightLamp.color.copy(rightLit ? COLOR_AMBER_ON : COLOR_AMBER_OFF);
      refs.emakLeftHalo.visible = leftLit;
      refs.emakRightHalo.visible = rightLit;
    }

    // (d) Pajeroner Strobo: alternating flashing red & blue strobo roof lightbar!
    if (refs.stroboRedMat && refs.stroboBlueMat && refs.stroboRedFlare && refs.stroboBlueFlare) {
      const phase = Math.floor(elapsedSec * 12) % 4;
      const redFlash = phase === 0 || phase === 1;
      const blueFlash = phase === 2 || phase === 3;
      refs.stroboRedMat.color.setHex(redFlash ? 0xff1e3c : 0x3b0812);
      refs.stroboBlueMat.color.setHex(blueFlash ? 0x1e7bff : 0x071b40);
      refs.stroboRedFlare.visible = redFlash;
      refs.stroboBlueFlare.visible = blueFlash;
    }

    // (e) Truk Sound Horeg: 132 BPM subwoofer thump + Shockwave mega-bass pulse!
    if (refs.horegCones && refs.horegLedMats) {
      const bpmFreq = state.nitroMode === 'shockwave' ? 18 : 13.8;
      const beat = Math.pow(0.5 + 0.5 * Math.sin(elapsedSec * bpmFreq), 3);
      const shockBoost = state.nitroMode === 'shockwave' ? 0.24 : 0.11;
      for (let i = 0; i < refs.horegCones.length; i++) {
        const cone = refs.horegCones[i]!;
        const s = 1 + beat * shockBoost * (i % 2 === 0 ? 1 : 0.85);
        cone.scale.set(s, s, 1 + beat * shockBoost * 2.2);
      }
      // Subtle color strobe on Shockwave
      if (state.nitroMode === 'shockwave') {
        const hueShift = (elapsedSec * 2.2) % 1;
        refs.horegLedMats[0]!.color.setHSL(hueShift, 1, 0.58);
        refs.horegLedMats[1]!.color.setHSL((hueShift + 0.5) % 1, 1, 0.58);
      } else {
        refs.horegLedMats[0]!.color.setHex(0x00f5ff);
        refs.horegLedMats[1]!.color.setHex(0xff2ee6);
      }
    }
  };

  const dispose = (): void => {
    for (const g of disposables.geometries) g.dispose();
    for (const m of disposables.materials) m.dispose();
    for (const t of disposables.textures) t.dispose();
  };

  return {
    vehicleId,
    root,
    bodyGroup,
    wheels,
    updateRig,
    rearLift: () => dive,
    dispose,
  };
}

/**
 * Sleek translucent cyan/gold holographic paper-ghost mesh for racing your Personal Best!
 */
export function createGhostVehicleMesh(vehicleId: VehicleId): VehicleVisualRig {
  const rig = buildVehicleMesh(vehicleId);

  const ghostBodyMat = new THREE.MeshStandardMaterial({
    color: '#00F0FF',
    emissive: '#00C8FF',
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.35,
    envMapIntensity: 1.2,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    flatShading: false,
  });

  rig.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.material = ghostBodyMat;
    }
  });

  const baseDispose = rig.dispose;
  rig.dispose = () => {
    ghostBodyMat.dispose();
    baseDispose();
  };

  return rig;
}
