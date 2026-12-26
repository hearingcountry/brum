import * as THREE from 'three';
import { VEHICLES_BY_ID, type VehicleId, type VehicleSimState } from '@brum/shared';
import { createPaperMaterial } from '../materials/paperMaterials';

export interface VehicleVisualRig {
  vehicleId: VehicleId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  updateRig: (state: VehicleSimState, dt: number, elapsedSec: number) => void;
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
  angkotDoor?: THREE.Object3D;
  tahuBalls?: { mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number }[];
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
function curvedPanel(w:number,h:number,d:number,r:number) {
  const geo=new THREE.BoxGeometry(w,h,d,10,6,10);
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

function makePlateTexture(
  ctx: BuildCtx,
  plateText: string,
  subText = '08 · 29',
  bg = '#161920',
  fg = '#F7F8FA',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const g = canvas.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(5, 5, 246, 86);
  g.fillStyle = fg;
  g.font = '900 42px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(plateText, 128, 38);
  g.font = '700 20px system-ui, sans-serif';
  g.globalAlpha = 0.85;
  g.fillText(subText, 128, 72);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return trackTex(ctx, tex);
}

function makeBadgeTexture(
  ctx: BuildCtx,
  text: string,
  bg: string,
  fg: string,
  border = '#141720',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const g = canvas.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = border;
  g.lineWidth = 8;
  g.strokeRect(4, 4, 248, 88);
  g.fillStyle = fg;
  g.font = '900 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return trackTex(ctx, tex);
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

  // Realistic matte dark rubber tire (smooth 20-segment profile)
  const tireMat = trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1A1D22'),
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.3,
      flatShading: false,
    }),
  );
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = makeOutlinedMesh(ctx, tireGeo, tireMat, 0, true);
  spinGroup.add(tire);

  // Bright metallic alloy rim disc
  const rimMat = trackMat(
    ctx,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(rimColor),
      roughness: 0.25,
      metalness: 0.78,
      envMapIntensity: 1.25,
      flatShading: false,
    }),
  );
  const rimGeo = trackGeo(ctx, new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  spinGroup.add(rim);

  // Crisp metallic cross-spokes so wheel rotation reads vividly at speed!
  const spokeMat = makePaintMat(ctx, hubAccent, { roughness: 0.32, metalness: 0.55 });
  const spokeGeo = trackGeo(ctx, new THREE.BoxGeometry(width + 0.04, radius * 0.94, radius * 0.16));
  const spokeA = new THREE.Mesh(spokeGeo, spokeMat);
  const spokeB = new THREE.Mesh(spokeGeo, spokeMat);
  spokeB.rotation.x = Math.PI / 2;
  spinGroup.add(spokeA, spokeB);

  // CTR Drift Glow Ring flanking the rim
  const driftRimMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFD60A',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const ringGeo = trackGeo(ctx, new THREE.TorusGeometry(radius * 0.72, 0.042, 8, 20));
  ringGeo.rotateY(Math.PI / 2);
  const ringL = new THREE.Mesh(ringGeo, driftRimMat);
  ringL.position.x = width * 0.54;
  const ringR = new THREE.Mesh(ringGeo, driftRimMat);
  ringR.position.x = -width * 0.54;
  spinGroup.add(ringL, ringR);

  return { pivot, spinGroup, driftRimMat };
}

function buildDriverBust(
  ctx: BuildCtx,
  opts: {
    skinColor?: string;
    shirtColor: string;
    headgear: 'cap' | 'headband' | 'helmet-green' | 'helmet-floral' | 'peci' | 'shades' | 'headphones' | 'hair-lanyard';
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
  } else if (opts.headgear === 'helmet-green' || opts.headgear === 'helmet-floral') {
    const helmMat = trackMat(ctx, createPaperMaterial(hgColor, { roughness: 0.55 }));
    const helm = makeOutlinedMesh(ctx, new THREE.SphereGeometry(0.22, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.72), helmMat, 0.025, false);
    helm.position.set(0, 0.5, 0);
    const visorMat = trackMat(ctx, createPaperMaterial('#161B26', { foil: true, roughness: 0.25 }));
    const visor = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.32, 0.1, 0.12)), visorMat);
    visor.position.set(0, 0.5, 0.16);
    group.add(helm, visor);
    if (opts.headgear === 'helmet-floral') {
      // Cute yellow & pink floral dots on Bu Rina's helmet!
      const dotMatA = trackMat(ctx, createPaperMaterial('#FFE066'));
      const dotMatB = trackMat(ctx, createPaperMaterial('#FF7EB3'));
      const dotGeo = trackGeo(ctx, new THREE.SphereGeometry(0.042, 8, 6));
      for (const [x, y, z, isA] of [
        [0.14, 0.62, 0.05, true],
        [-0.14, 0.6, 0.06, false],
        [0, 0.71, -0.02, true],
        [0.09, 0.65, -0.14, false],
      ] as const) {
        const dot = new THREE.Mesh(dotGeo, isA ? dotMatA : dotMatB);
        dot.position.set(x, y, z);
        group.add(dot);
      }
    }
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

function addHeadlightsAndTaillights(
  ctx: BuildCtx,
  refs: VehicleInternalRefs,
  parent: THREE.Group,
  halfX: number,
  frontY: number,
  frontZ: number,
  rearY: number,
  rearZ: number,
  size = 0.16,
): void {
  const headMat = makeHeadLightMat(ctx);
  const headHaloMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFF2B8',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tailMat = makeTailLightMat(ctx, refs);
  const headGeo = trackGeo(ctx, new THREE.BoxGeometry(size * 1.4, size, 0.08));
  const haloGeo = trackGeo(ctx, new THREE.SphereGeometry(size * 1.15, 8, 6));
  const tailGeo = trackGeo(ctx, new THREE.BoxGeometry(size * 1.5, size * 0.9, 0.08));
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(headGeo, headMat);
    hl.position.set(s * halfX, frontY, frontZ);
    const halo = new THREE.Mesh(haloGeo, headHaloMat);
    halo.scale.set(1.2, 0.85, 0.5);
    halo.position.set(s * halfX, frontY, frontZ + 0.05);
    parent.add(hl, halo);

    const tl = new THREE.Mesh(tailGeo, tailMat);
    tl.position.set(s * halfX, rearY, rearZ);
    parent.add(tl);
  }
}

function addLicensePlate(
  ctx: BuildCtx,
  parent: THREE.Group,
  plateText: string,
  pos: THREE.Vector3,
  width = 0.56,
  height = 0.2,
): void {
  const tex = makePlateTexture(ctx, plateText);
  const mat = trackMat(ctx, new THREE.MeshBasicMaterial({ map: tex }));
  const plate = new THREE.Mesh(trackGeo(ctx, new THREE.PlaneGeometry(width, height)), mat);
  plate.position.copy(pos);
  plate.rotation.y = Math.PI; // facing rear (-Z)
  parent.add(plate);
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
  const roofMat = makePaintMat(ctx, '#F2BE00', { roughness: 0.42, metalness: 0.18 });
  const accentMat = makePaintMat(ctx, '#FF5C2B');
  const chromeMat = makeChromeMat(ctx, '#DCE4EE');
  const glassMat = makeGlassMat(ctx, true, 0.62);

  // Lower rounded tub
  const lowerTub = makeOutlinedMesh(ctx, curvedPanel(1.56, 0.68, 2.2, .18), bodyMat, 0.045);
  lowerTub.position.set(0, 0.66, -0.15);
  bodyGroup.add(lowerTub);

  // Tapered front nose cowl + curved fender over single front wheel
  const nose = makeOutlinedMesh(ctx, new THREE.CylinderGeometry(0.46, 0.68, 0.92, 8), bodyMat, 0.04);
  nose.position.set(0, 0.78, 0.95);
  bodyGroup.add(nose);

  const frontFender = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.48, 0.24, 0.78), accentMat, 0.032);
  frontFender.position.set(0, 0.56, 1.24);
  bodyGroup.add(frontFender);

  // Iconic big round central headlight + chrome bezel
  const bezel = makeOutlinedMesh(ctx, new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), chromeMat, 0.02);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0, 0.88, 1.38);
  const lamp = new THREE.Mesh(
    trackGeo(ctx, new THREE.CircleGeometry(0.15, 12)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFF8CC' })),
  );
  lamp.position.set(0, 0.88, 1.46);
  bodyGroup.add(bezel, lamp);

  // Windshield frame + glass
  const wsFrame = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.16, 0.68, 0.12), bodyMat, 0.03);
  wsFrame.position.set(0, 1.35, 0.86);
  wsFrame.rotation.x = -0.18;
  const wsGlass = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.96, 0.52, 0.15)), glassMat);
  wsGlass.position.copy(wsFrame.position);
  wsGlass.rotation.copy(wsFrame.rotation);
  bodyGroup.add(wsFrame, wsGlass);

  // Sunny marigold-yellow curved canopy roof + rear backrest wall
  const canopy = makeOutlinedMesh(ctx, curvedPanel(1.62, 0.26, 2.25, .125), roofMat, 0.045);
  canopy.position.set(0, 1.76, -0.18);
  const canopyRidge = makeOutlinedMesh(ctx, curvedPanel(1.22, 0.14, 2.0, .069), roofMat, 0.035);
  canopyRidge.position.set(0, 1.92, -0.2);
  const rearWall = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.52, 0.92, 0.22), bodyMat, 0.04);
  rearWall.position.set(0, 1.26, -1.16);
  bodyGroup.add(canopy, canopyRidge, rearWall);

  // Roof pillars
  const pillarGeo = trackGeo(ctx, new THREE.CylinderGeometry(0.045, 0.045, 0.86, 6));
  const pillarMat = trackMat(ctx, createPaperMaterial('#1E222B'));
  for (const sx of [-0.66, 0.66]) {
    const pMid = new THREE.Mesh(pillarGeo, pillarMat);
    pMid.position.set(sx, 1.34, 0.05);
    bodyGroup.add(pMid);
  }

  // Cute white jasmine ("melati") flower stickers on sides!
  const jasmineMat = trackMat(ctx, createPaperMaterial('#FFFFFF'));
  const centerMat = trackMat(ctx, createPaperMaterial('#FFD60A'));
  const petalGeo = trackGeo(ctx, new THREE.SphereGeometry(0.065, 7, 6));
  for (const sx of [-0.8, 0.8]) {
    for (const sz of [-0.55, -0.15, 0.25]) {
      const f = new THREE.Mesh(petalGeo, jasmineMat);
      f.scale.set(0.3, 1, 1);
      f.position.set(sx, 0.72, sz);
      const c = new THREE.Mesh(petalGeo, centerMat);
      c.scale.set(0.35, 0.45, 0.45);
      c.position.set(sx + Math.sign(sx) * 0.015, 0.72, sz);
      bodyGroup.add(f, c);
    }
  }

  // Driver Bang Jali
  const driver = buildDriverBust(ctx, { shirtColor: '#FF5C2B', headgear: 'cap', headgearColor: '#0095D9' });
  driver.position.set(0, 0.88, 0.12);
  bodyGroup.add(driver);

  // Laminated rear window, weather seals and horizontal engine cooling slots.
  const trim = makeChromeMat(ctx, '#bcc8cd');
  const seal = trackMat(ctx, createPaperMaterial('#17232b'));
  const rearDetail = (w:number,h:number,y:number,z:number,mat:THREE.Material) => {
    const piece = new THREE.Mesh(trackGeo(ctx,new THREE.BoxGeometry(w,h,0.045)),mat);
    piece.position.set(0,y,z);
    bodyGroup.add(piece);
  };
  rearDetail(1.57,.105,1.69,-1.28,roofMat);
  rearDetail(1.55,.12,.4,-1.34,seal);
  for(const side of [-1,1]){
    const pillar=new THREE.Mesh(trackGeo(ctx,new THREE.BoxGeometry(.13,.68,.16)),bodyMat);
    pillar.position.set(side*.708,1.32,-1.22);
    const bezel=new THREE.Mesh(trackGeo(ctx,new THREE.BoxGeometry(.29,.24,.06)),seal);
    bezel.position.set(side*.58,.86,-1.26);
    const indicator=new THREE.Mesh(trackGeo(ctx,new THREE.BoxGeometry(.21,.052,.065)),accentMat);
    indicator.position.set(side*.58,.962,-1.3);
    bodyGroup.add(pillar,bezel,indicator);
  }
  rearDetail(1.29,.49,1.34,-1.28,seal);
  rearDetail(1.21,.41,1.34,-1.31,glassMat);
  rearDetail(1.53,.045,1.045,-1.3,trim);
  rearDetail(1.53,.07,.49,-1.39,trim);
  for(let i=0;i<3;i++) rearDetail(.68,.034,.83+i*.064,-1.34,seal);

  // Rear turbo twin exhausts + plate B 2026 BRM
  const pipeMat = makeChromeMat(ctx, '#8A96A8');
  const pipeGeo = trackGeo(ctx, new THREE.CylinderGeometry(0.09, 0.12, 0.5, 10));
  pipeGeo.rotateX(Math.PI / 2);
  for (const sx of [-0.42, 0.42]) {
    const pipe = makeOutlinedMesh(ctx, pipeGeo.clone(), pipeMat, 0, false);
    pipe.position.set(sx, 0.42, -1.36);
    bodyGroup.add(pipe);
    addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(sx, 0.42, -1.58), 0.16, 1.1);
  }
  addLicensePlate(ctx, bodyGroup, 'B 2026 BRM', new THREE.Vector3(0, 0.64, -1.31));

  // Reactive rear brake/taillights
  const tailMat = makeTailLightMat(ctx, refs);
  for (const sx of [-0.58, 0.58]) {
    const tl = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.22, 0.14, 0.08)), tailMat);
    tl.position.set(sx, 0.86, -1.29);
    bodyGroup.add(tl);
  }

  // 3 Wheels: 1 front + 2 rear
  const frontW = buildWheel(ctx, 0.34, 0.24, '#F5C400', '#FF5C2B');
  frontW.pivot.position.set(0, 0.34, 1.18);
  bodyGroup.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  for (const sx of [-0.78, 0.78]) {
    const rw = buildWheel(ctx, 0.36, 0.28, '#F5C400', '#FF5C2B');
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

  // Main boxy lower van body
  const lower = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.86, 0.86, 3.85), blueMat, 0.048);
  lower.position.set(0, 0.76, 0);
  bodyGroup.add(lower);

  // Cream livery stripe band
  const stripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.9, 0.24, 3.88)), creamMat);
  stripe.position.set(0, 0.84, 0);
  bodyGroup.add(stripe);

  // Upper cabin box (recessed slightly at top)
  const upper = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.78, 0.82, 3.65), blueMat, 0.044);
  upper.position.set(0, 1.56, -0.05);
  bodyGroup.add(upper);

  // Yellow roof cap + roof rack
  const roof = makeOutlinedMesh(ctx, curvedPanel(1.74, 0.16, 3.5, .075), yellowMat, 0.036);
  roof.position.set(0, 2.02, -0.06);
  bodyGroup.add(roof);

  // Roof rack bars + luggage crate
  const rackFrame = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.45, 0.12, 1.8), darkMat, 0.022, false);
  rackFrame.position.set(0, 2.16, -0.45);
  const crate = makeOutlinedMesh(
    ctx,
    new THREE.BoxGeometry(0.75, 0.28, 0.65),
    trackMat(ctx, createPaperMaterial('#E07A35')),
    0.024,
    false,
  );
  crate.position.set(0.2, 2.3, -0.6);
  bodyGroup.add(rackFrame, crate);

  // Front windshield + route badge ("LYN C")
  const ws = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.56, 0.56, 0.08)), glassMat);
  ws.position.set(0, 1.54, 1.78);
  const sideWinR = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.08, 0.48, 2.7)), glassMat);
  sideWinR.position.set(-0.88, 1.56, -0.15);
  bodyGroup.add(ws, sideWinR);

  const badgeTex = makeBadgeTexture(ctx, 'LYN C · GAS', '#FFCB2B', '#151924');
  const badge = new THREE.Mesh(
    trackGeo(ctx, new THREE.PlaneGeometry(1.1, 0.28)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ map: badgeTex })),
  );
  badge.position.set(0, 1.92, 1.83);
  bodyGroup.add(badge);

  // ICONIC QUIRK: Animated Left-Side (+X) Sliding Door that flaps open during drifts!
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.95, 1.18, -0.2); // hinges/slides from rear edge on left curbside
  const doorPanel = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.12, 1.28, 1.22), blueMat, 0.032, false);
  const doorStripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.15, 0.24, 1.24)), yellowMat);
  doorStripe.position.y = -0.3;
  const doorWindow = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.15, 0.46, 0.92)), glassMat);
  doorWindow.position.y = 0.32;
  doorPanel.add(doorStripe, doorWindow);
  doorPivot.add(doorPanel);
  bodyGroup.add(doorPivot);
  refs.angkotDoor = doorPivot;

  // Interior dark doorway recess revealed when door slides open!
  const doorway = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.1, 1.2, 1.15)), darkMat);
  doorway.position.set(0.91, 1.16, -0.2);
  bodyGroup.add(doorway);

  // Driver Cak Tono peeking inside windshield
  const driver = buildDriverBust(ctx, { shirtColor: '#FFCB2B', headgear: 'headband' });
  driver.position.set(-0.38, 1.05, 1.22);
  bodyGroup.add(driver);

  // Bumpers, headlights, taillights, plate
  const bumperF = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.94, 0.24, 0.24), darkMat, 0.025);
  bumperF.position.set(0, 0.42, 1.95);
  const bumperR = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.94, 0.24, 0.24), darkMat, 0.025);
  bumperR.position.set(0, 0.42, -1.95);
  bodyGroup.add(bumperF, bumperR);

  addHeadlightsAndTaillights(ctx, refs, bodyGroup, 0.64, 0.78, 1.94, 0.78, -1.94, 0.18);
  addLicensePlate(ctx, bodyGroup, 'L 1945 LYN', new THREE.Vector3(0, 0.62, -1.97));
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(-0.52, 0.36, -2.06), 0.17, 1.15);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(0.52, 0.36, -2.06), 0.17, 1.15);

  // 4 Wheels
  for (const [sx, sz, isFront] of [
    [-0.92, 1.18, true],
    [0.92, 1.18, true],
    [-0.92, -1.18, false],
    [0.92, -1.18, false],
  ] as const) {
    const w = buildWheel(ctx, 0.36, 0.26, '#F8F6F0', '#1E78C8');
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
  const glassMat = makeGlassMat(ctx, true, 0.72);

  // Forward cab
  const cab = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.88, 1.38, 1.56), blueMat, 0.046);
  cab.position.set(0, 1.1, 1.25);
  bodyGroup.add(cab);

  const cabStripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.92, 0.26, 1.6)), orangeMat);
  cabStripe.position.set(0, 0.85, 1.25);
  bodyGroup.add(cabStripe);

  const ws = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.62, 0.56, 0.08)), glassMat);
  ws.position.set(0, 1.42, 2.04);
  bodyGroup.add(ws);

  // Open pickup bed with wooden side rails
  const bedFloor = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.92, 0.42, 2.52), orangeMat, 0.044);
  bedFloor.position.set(0, 0.68, -0.82);
  bodyGroup.add(bedFloor);

  for (const sx of [-0.9, 0.9]) {
    const rail = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.12, 0.52, 2.46), woodMat, 0.025);
    rail.position.set(sx, 1.12, -0.82);
    bodyGroup.add(rail);
  }
  const tailgate = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.92, 0.52, 0.12), orangeMat, 0.028);
  tailgate.position.set(0, 1.12, -2.04);
  bodyGroup.add(tailgate);

  // Banner on bed side
  const bannerTex = makeBadgeTexture(ctx, 'TAHU BULAT 500', '#FFE566', '#B91C1C');
  const bannerMat = trackMat(ctx, new THREE.MeshBasicMaterial({ map: bannerTex, side: THREE.DoubleSide }));
  for (const sx of [-0.98, 0.98]) {
    const sign = new THREE.Mesh(trackGeo(ctx, new THREE.PlaneGeometry(2.1, 0.44)), bannerMat);
    sign.position.set(sx, 1.14, -0.82);
    sign.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    bodyGroup.add(sign);
  }

  // GIANT GLOWING HOT WOK (Wajan) + BOUNCING GOLDEN TAHU BULAT BALLS!
  const stoveGlow = new THREE.Mesh(
    trackGeo(ctx, new THREE.CylinderGeometry(0.55, 0.62, 0.24, 12)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF5400' })),
  );
  stoveGlow.position.set(0, 1.0, -0.86);
  bodyGroup.add(stoveGlow);

  const wok = makeOutlinedMesh(
    ctx,
    new THREE.SphereGeometry(0.84, 14, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
    ironMat,
    0.032,
  );
  wok.position.set(0, 1.62, -0.86);
  bodyGroup.add(wok);

  const oilSurf = new THREE.Mesh(
    trackGeo(ctx, new THREE.CircleGeometry(0.76, 14)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFB703' })),
  );
  oilSurf.rotation.x = -Math.PI / 2;
  oilSurf.position.set(0, 1.38, -0.86);
  bodyGroup.add(oilSurf);

  const tahuMat = trackMat(
    ctx,
    createPaperMaterial('#FFC83D', { emissive: '#FF8C00', emissiveIntensity: 0.22, roughness: 0.78 }),
  );
  const tahuBalls: { mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const rad = i === 0 ? 0 : i < 5 ? 0.34 : 0.52;
    const basePos = new THREE.Vector3(
      Math.cos(angle) * rad,
      1.54 + (i % 2) * 0.1,
      -0.86 + Math.sin(angle) * rad,
    );
    const ball = makeOutlinedMesh(ctx, new THREE.SphereGeometry(0.18, 9, 8), tahuMat, 0.022, false);
    ball.position.copy(basePos);
    bodyGroup.add(ball);
    tahuBalls.push({ mesh: ball, basePos, phase: i * 1.15 });
  }
  refs.tahuBalls = tahuBalls;

  // ICONIC ROOF TOA MEGAPHONE HORN!
  const toaGroup = new THREE.Group();
  toaGroup.position.set(0, 1.98, 1.35);
  const toaMat = trackMat(ctx, createPaperMaterial('#F4F1E8'));
  const toaStem = makeOutlinedMesh(ctx, new THREE.CylinderGeometry(0.06, 0.07, 0.26, 8), ironMat, 0.015, false);
  toaStem.position.y = -0.1;
  const toaBell = makeOutlinedMesh(ctx, new THREE.ConeGeometry(0.32, 0.62, 12, 1, false), toaMat, 0.028, false);
  toaBell.rotation.x = -Math.PI / 2;
  toaBell.position.set(0, 0.14, 0.12);
  const toaCore = new THREE.Mesh(
    trackGeo(ctx, new THREE.SphereGeometry(0.12, 8, 8)),
    trackMat(ctx, createPaperMaterial('#FF5C2B')),
  );
  toaCore.position.set(0, 0.14, 0.28);
  toaGroup.add(toaStem, toaBell, toaCore);
  bodyGroup.add(toaGroup);
  refs.toaHorn = toaGroup;

  // Driver Mang Ujang
  const driver = buildDriverBust(ctx, { shirtColor: '#F29F05', headgear: 'peci' });
  driver.position.set(-0.36, 1.0, 1.48);
  bodyGroup.add(driver);

  addHeadlightsAndTaillights(ctx, refs, bodyGroup, 0.66, 0.82, 2.05, 0.72, -2.11, 0.18);
  addLicensePlate(ctx, bodyGroup, 'D 500 TAHU', new THREE.Vector3(0, 0.62, -2.12));
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(-0.56, 0.42, -2.18), 0.19, 1.25);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(0.56, 0.42, -2.18), 0.19, 1.25);

  for (const [sx, sz, isFront] of [
    [-0.96, 1.25, true],
    [0.96, 1.25, true],
    [-0.96, -1.15, false],
    [0.96, -1.15, false],
  ] as const) {
    const w = buildWheel(ctx, 0.38, 0.28, '#FFE566', '#2B59C3');
    w.pivot.position.set(sx, 0.38, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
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
  const goldMat = makePaintMat(ctx, '#F5B800', { roughness: 0.45, metalness: 0.3 });

  // Lean pivot for scooter + Emak rider
  const riderPivot = new THREE.Group();
  bodyGroup.add(riderPivot);
  refs.emakRiderPivot = riderPivot;

  // Step-through floorboard
  const floor = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.68, 0.16, 1.45), darkMat, 0.03);
  floor.position.set(0, 0.36, 0.05);
  riderPivot.add(floor);

  // Rear scooter body cowl (classic Indonesian Matic curve)
  const rearBody = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.76, 0.56, 1.32), redMat, 0.04);
  rearBody.position.set(0, 0.68, -0.52);
  const seat = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.54, 0.18, 1.05), darkMat, 0.025);
  seat.position.set(0, 1.02, -0.45);
  riderPivot.add(rearBody, seat);

  // Front shield apron + cream center tie
  const apron = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.72, 0.88, 0.42), redMat, 0.04);
  apron.position.set(0, 0.78, 0.72);
  apron.rotation.x = -0.18;
  const frontTie = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.24, 0.76, 0.45)), creamMat);
  frontTie.position.copy(apron.position);
  frontTie.rotation.copy(apron.rotation);
  riderPivot.add(apron, frontTie);

  // Handlebar cowl + headlight + mirrors
  const barCowl = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.82, 0.22, 0.32), redMat, 0.028);
  barCowl.position.set(0, 1.24, 0.64);
  const hl = new THREE.Mesh(
    trackGeo(ctx, new THREE.BoxGeometry(0.32, 0.16, 0.08)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFF8CC' })),
  );
  hl.position.set(0, 1.24, 0.82);
  riderPivot.add(barCowl, hl);

  // Mini shopping basket on front with veggies
  const basket = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.46, 0.26, 0.28), creamMat, 0.02, false);
  basket.position.set(0, 0.94, 1.02);
  const veg = new THREE.Mesh(
    trackGeo(ctx, new THREE.SphereGeometry(0.12, 8, 6)),
    trackMat(ctx, createPaperMaterial('#22C55E')),
  );
  veg.position.set(0.08, 1.08, 1.02);
  riderPivot.add(basket, veg);

  // ICONIC EMAK-EMAK RIDER (floral helmet + oversized shades + fluttering daster/scarf!)
  const emak = buildDriverBust(ctx, {
    shirtColor: '#F472B6',
    headgear: 'helmet-floral',
    headgearColor: '#FF4D8D',
  });
  emak.position.set(0, 1.05, -0.22);
  emak.scale.setScalar(1.15);
  riderPivot.add(emak);

  // Fluttering scarf behind helmet
  const scarf = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.24, 0.08, 0.56), goldMat, 0.015, false);
  scarf.position.set(0, 1.42, -0.58);
  scarf.rotation.x = 0.22;
  riderPivot.add(scarf);

  // LEGENDARY QUIRK: Oversized Glowing Rear Amber Turn-Signal Lamps (blink OPPOSITE of steering!!)
  const lampGeo = trackGeo(ctx, new THREE.SphereGeometry(0.14, 10, 8));
  const haloGeo = trackGeo(ctx, new THREE.SphereGeometry(0.28, 10, 8));

  const leftLampMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#5A3800' }));
  const rightLampMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#5A3800' }));
  const leftHaloMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFBF00',
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const rightHaloMat = trackMat(
    ctx,
    new THREE.MeshBasicMaterial({
      color: '#FFBF00',
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  // +X is Left, -X is Right!
  const leftLamp = new THREE.Mesh(lampGeo, leftLampMat);
  leftLamp.position.set(0.42, 0.84, -1.16);
  const leftHalo = new THREE.Mesh(haloGeo, leftHaloMat);
  leftHalo.position.copy(leftLamp.position);
  leftHalo.visible = false;

  const rightLamp = new THREE.Mesh(lampGeo, rightLampMat);
  rightLamp.position.set(-0.42, 0.84, -1.16);
  const rightHalo = new THREE.Mesh(haloGeo, rightHaloMat);
  rightHalo.position.copy(rightLamp.position);
  rightHalo.visible = false;

  // Center reactive brake lamp
  const tailCenter = new THREE.Mesh(
    trackGeo(ctx, new THREE.BoxGeometry(0.32, 0.16, 0.1)),
    makeTailLightMat(ctx, refs),
  );
  tailCenter.position.set(0, 0.84, -1.19);
  riderPivot.add(leftLamp, leftHalo, rightLamp, rightHalo, tailCenter);

  refs.emakLeftLamp = leftLampMat;
  refs.emakRightLamp = rightLampMat;
  refs.emakLeftHalo = leftHalo;
  refs.emakRightHalo = rightHalo;

  addLicensePlate(ctx, riderPivot, 'L 5E1N EMK', new THREE.Vector3(0, 0.56, -1.2), 0.44, 0.17);
  addExhaustFlame(ctx, riderPivot, refs, new THREE.Vector3(-0.34, 0.42, -1.28), 0.15, 1.05);

  // 2 Scooter wheels (chunky stylized)
  const frontW = buildWheel(ctx, 0.34, 0.22, '#FFF3E6', '#E63963');
  frontW.pivot.position.set(0, 0.34, 0.92);
  riderPivot.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  const rearW = buildWheel(ctx, 0.34, 0.26, '#FFF3E6', '#E63963');
  rearW.pivot.position.set(0, 0.34, -0.82);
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

  // Muscular wide SUV lower body
  const lower = makeOutlinedMesh(ctx, new THREE.BoxGeometry(2.08, 0.82, 4.55), hullMat, 0.05);
  lower.position.set(0, 0.82, 0);
  bodyGroup.add(lower);

  // Tall intimidating hood bulge
  const hood = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.94, 0.22, 1.48), hullMat, 0.036);
  hood.position.set(0, 1.28, 1.38);
  bodyGroup.add(hood);

  // Chunky dark cabin greenhouse
  const cabin = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.88, 0.72, 2.55), hullMat, 0.044);
  cabin.position.set(0, 1.56, -0.35);
  bodyGroup.add(cabin);

  // Tinted VIP wrap-around glass
  const ws = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.72, 0.56, 0.12)), glassMat);
  ws.position.set(0, 1.54, 0.94);
  ws.rotation.x = -0.22;
  const sideWin = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.92, 0.48, 2.15)), glassMat);
  sideWin.position.set(0, 1.56, -0.38);
  bodyGroup.add(ws, sideWin);

  // Aggressive chrome grille + skid plate
  const grille = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.32, 0.44, 0.16), chromeMat, 0.02);
  grille.position.set(0, 0.92, 2.28);
  const skid = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.62, 0.24, 0.2), skidMat, 0.02);
  skid.position.set(0, 0.46, 2.3);
  bodyGroup.add(grille, skid);

  // Angry cyan-white DRL headlights + bold reactive red brake/taillights
  const drlMat = makeHeadLightMat(ctx, '#E4F8FF');
  for (const sx of [-0.74, 0.74]) {
    const drl = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.42, 0.14, 0.12)), drlMat);
    drl.position.set(sx, 1.06, 2.28);
    bodyGroup.add(drl);
  }
  const tailMat = makeTailLightMat(ctx, refs);
  for (const sx of [-0.78, 0.78]) {
    const tl = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.32, 0.46, 0.1)), tailMat);
    tl.position.set(sx, 0.96, -2.28);
    bodyGroup.add(tl);
  }

  // ICONIC QUIRK: Roof Flashing Red-and-Blue STROBO LIGHTBAR ("Tot-Tot Wuk-Wuk")!
  const barBase = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.24, 0.1, 0.28), hullMat, 0.02, false);
  barBase.position.set(0, 1.98, 0.15);
  bodyGroup.add(barBase);

  const stroboRedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF1E3C' }));
  const stroboBlueMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#1E7BFF' }));
  const podGeo = trackGeo(ctx, new THREE.BoxGeometry(0.48, 0.18, 0.24));
  const redPod = new THREE.Mesh(podGeo, stroboRedMat);
  redPod.position.set(0.32, 2.08, 0.15);
  const bluePod = new THREE.Mesh(podGeo, stroboBlueMat);
  bluePod.position.set(-0.32, 2.08, 0.15);

  const flareGeo = trackGeo(ctx, new THREE.SphereGeometry(0.34, 10, 8));
  const redFlare = new THREE.Mesh(
    flareGeo,
    trackMat(
      ctx,
      new THREE.MeshBasicMaterial({
        color: '#FF2A4B',
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  redFlare.position.copy(redPod.position);
  const blueFlare = new THREE.Mesh(
    flareGeo,
    trackMat(
      ctx,
      new THREE.MeshBasicMaterial({
        color: '#2B7BFF',
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  blueFlare.position.copy(bluePod.position);

  bodyGroup.add(redPod, bluePod, redFlare, blueFlare);
  refs.stroboRedMat = stroboRedMat;
  refs.stroboBlueMat = stroboBlueMat;
  refs.stroboRedFlare = redFlare;
  refs.stroboBlueFlare = blueFlare;

  // Rear B 1 BOS plate + dual exhausts
  addLicensePlate(ctx, bodyGroup, 'B 1 BOS', new THREE.Vector3(0, 0.72, -2.31), 0.62, 0.22);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(-0.62, 0.44, -2.36), 0.2, 1.35);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(0.62, 0.44, -2.36), 0.2, 1.35);

  // 4 Big SUV Tires
  for (const [sx, sz, isFront] of [
    [-1.02, 1.4, true],
    [1.02, 1.4, true],
    [-1.02, -1.35, false],
    [1.02, -1.35, false],
  ] as const) {
    const w = buildWheel(ctx, 0.46, 0.34, '#C8D1DC', '#2B7BFF');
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

  const bikePivot = new THREE.Group();
  bodyGroup.add(bikePivot);
  refs.emakRiderPivot = bikePivot; // reuse lean-into-turns!

  // Sporty commuter frame & tank
  const chassis = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.56, 0.46, 1.78), darkMat, 0.036);
  chassis.position.set(0, 0.62, 0);
  const tank = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.62, 0.38, 0.85), greenMat, 0.034);
  tank.position.set(0, 0.94, 0.38);
  const frontCowl = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.52, 0.54, 0.48), greenMat, 0.032);
  frontCowl.position.set(0, 0.98, 0.92);
  frontCowl.rotation.x = 0.24;
  bikePivot.add(chassis, tank, frontCowl);

  // Headlight + lime sport stripe
  const hl = new THREE.Mesh(
    trackGeo(ctx, new THREE.BoxGeometry(0.32, 0.16, 0.1)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#EEFFF0' })),
  );
  hl.position.set(0, 0.96, 1.18);
  const stripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.66, 0.1, 0.72)), limeMat);
  stripe.position.set(0, 0.98, 0.38);
  bikePivot.add(hl, stripe);

  // Ojol Driver Mas Dika in iconic green jacket & helmet
  const rider = buildDriverBust(ctx, {
    shirtColor: '#00AA13',
    headgear: 'helmet-green',
    headgearColor: '#00AA13',
  });
  rider.position.set(0, 1.0, 0.1);
  rider.rotation.x = 0.22; // sporty forward tuck!
  rider.scale.setScalar(1.12);
  bikePivot.add(rider);

  // ICONIC QUIRK: Boxy Green Thermal Delivery Rack ("GO-NGEBUT") on back!
  const box = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.76, 0.68, 0.74), greenMat, 0.038);
  box.position.set(0, 1.24, -0.78);
  const boxLid = makeOutlinedMesh(ctx, new THREE.BoxGeometry(0.8, 0.12, 0.78), darkMat, 0.024, false);
  boxLid.position.set(0, 1.6, -0.78);
  const boxStripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.8, 0.1, 0.78)), limeMat);
  boxStripe.position.set(0, 1.28, -0.78);
  bikePivot.add(box, boxLid, boxStripe);

  const labelTex = makeBadgeTexture(ctx, 'GO-NGEBUT', '#00AA13', '#FFFFFF', '#B6FF2E');
  const labelMat = trackMat(ctx, new THREE.MeshBasicMaterial({ map: labelTex }));
  const backLabel = new THREE.Mesh(trackGeo(ctx, new THREE.PlaneGeometry(0.66, 0.26)), labelMat);
  backLabel.position.set(0, 1.28, -1.16);
  backLabel.rotation.y = Math.PI;
  bikePivot.add(backLabel);

  // Rear reactive taillight + plate + sport muffler flame
  const tl = new THREE.Mesh(
    trackGeo(ctx, new THREE.BoxGeometry(0.28, 0.12, 0.08)),
    makeTailLightMat(ctx, refs),
  );
  tl.position.set(0, 0.84, -1.12);
  bikePivot.add(tl);
  addLicensePlate(ctx, bikePivot, 'B 5000 OJL', new THREE.Vector3(0, 0.62, -1.12), 0.42, 0.16);
  addExhaustFlame(ctx, bikePivot, refs, new THREE.Vector3(-0.28, 0.45, -1.2), 0.15, 1.15);

  const frontW = buildWheel(ctx, 0.36, 0.2, '#1B1F23', '#B6FF2E');
  frontW.pivot.position.set(0, 0.36, 0.96);
  bikePivot.add(frontW.pivot);
  refs.frontSteerPivots.push(frontW.pivot);
  wheels.push(frontW.spinGroup);
  refs.driftRims.push(frontW.driftRimMat);

  const rearW = buildWheel(ctx, 0.38, 0.26, '#1B1F23', '#B6FF2E');
  rearW.pivot.position.set(0, 0.38, -0.84);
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
  const glassMat = makeGlassMat(ctx, true, 0.72);

  // Compact modern city hatchback lower body
  const lower = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.84, 0.66, 3.78), whiteMat, 0.044);
  lower.position.set(0, 0.66, 0);
  bodyGroup.add(lower);

  // Sloped hood nose
  const nose = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.76, 0.24, 1.15), whiteMat, 0.032);
  nose.position.set(0, 0.96, 1.22);
  nose.rotation.x = 0.16;
  bodyGroup.add(nose);

  // Hatchback greenhouse + blacked-out roof
  const cabin = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.66, 0.56, 2.08), darkMat, 0.038);
  cabin.position.set(0, 1.24, -0.24);
  const ws = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.52, 0.48, 0.1)), glassMat);
  ws.position.set(0, 1.24, 0.82);
  ws.rotation.x = -0.34;
  bodyGroup.add(cabin, ws);

  // TINY LANYARD + ICED-COFFEE TUMBLER SILHOUETTE ON DASHBOARD!
  const tumbler = new THREE.Mesh(
    trackGeo(ctx, new THREE.CylinderGeometry(0.06, 0.045, 0.2, 8)),
    trackMat(ctx, createPaperMaterial('#00E5FF')),
  );
  tumbler.position.set(0.32, 1.12, 0.68);
  const straw = new THREE.Mesh(
    trackGeo(ctx, new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6)),
    trackMat(ctx, createPaperMaterial('#FF5C2B')),
  );
  straw.position.set(0.32, 1.26, 0.68);
  bodyGroup.add(tumbler, straw);

  const driver = buildDriverBust(ctx, { shirtColor: '#334155', headgear: 'hair-lanyard' });
  driver.position.set(-0.34, 0.85, 0.15);
  bodyGroup.add(driver);

  // MINIATURE CARBON RACING GT WING ON HATCH!
  const wingStrutGeo = trackGeo(ctx, new THREE.BoxGeometry(0.08, 0.34, 0.14));
  for (const sx of [-0.52, 0.52]) {
    const strut = makeOutlinedMesh(ctx, wingStrutGeo.clone(), darkMat, 0.016, false);
    strut.position.set(sx, 1.62, -1.48);
    bodyGroup.add(strut);
  }
  const wingBlade = makeOutlinedMesh(ctx, new THREE.BoxGeometry(1.78, 0.09, 0.34), darkMat, 0.025, false);
  wingBlade.position.set(0, 1.8, -1.56);
  wingBlade.rotation.x = 0.14;
  const wingTipL = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.08, 0.22, 0.38)), cyanMat);
  wingTipL.position.set(0.9, 1.8, -1.56);
  const wingTipR = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(0.08, 0.22, 0.38)), cyanMat);
  wingTipR.position.set(-0.9, 1.8, -1.56);
  bodyGroup.add(wingBlade, wingTipL, wingTipR);

  // FAKE BLUE EV STICKER & ACCENT STRIPE ON BUMPER!
  const evStripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.88, 0.1, 0.24)), cyanMat);
  evStripe.position.set(0, 0.42, 1.84);
  const evRearStripe = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.88, 0.1, 0.24)), cyanMat);
  evRearStripe.position.set(0, 0.42, -1.84);
  bodyGroup.add(evStripe, evRearStripe);

  const evBadgeTex = makeBadgeTexture(ctx, '⚡ FAKE EV', '#00E5FF', '#0F172A');
  const evBadge = new THREE.Mesh(
    trackGeo(ctx, new THREE.PlaneGeometry(0.58, 0.2)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ map: evBadgeTex })),
  );
  evBadge.position.set(0.55, 0.84, -1.91);
  evBadge.rotation.y = Math.PI;
  bodyGroup.add(evBadge);

  addHeadlightsAndTaillights(ctx, refs, bodyGroup, 0.66, 0.78, 1.9, 0.82, -1.9, 0.16);
  addLicensePlate(ctx, bodyGroup, 'B 999 SCBD', new THREE.Vector3(-0.2, 0.62, -1.91));
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(-0.56, 0.38, -1.98), 0.17, 1.25);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(0.56, 0.38, -1.98), 0.17, 1.25);

  for (const [sx, sz, isFront] of [
    [-0.9, 1.18, true],
    [0.9, 1.18, true],
    [-0.9, -1.16, false],
    [0.9, -1.16, false],
  ] as const) {
    const w = buildWheel(ctx, 0.35, 0.26, '#1D2230', '#00E5FF');
    w.pivot.position.set(sx, 0.35, sz);
    bodyGroup.add(w.pivot);
    if (isFront) refs.frontSteerPivots.push(w.pivot);
    wheels.push(w.spinGroup);
    refs.driftRims.push(w.driftRimMat);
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

  // Rugged East Java truck cab
  const cab = makeOutlinedMesh(ctx, new THREE.BoxGeometry(2.08, 1.48, 1.65), redMat, 0.05);
  cab.position.set(0, 1.16, 1.62);
  const cabTrim = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(2.12, 0.26, 1.68)), yellowMat);
  cabTrim.position.set(0, 0.84, 1.62);
  const ws = new THREE.Mesh(trackGeo(ctx, new THREE.BoxGeometry(1.78, 0.56, 0.1)), glassMat);
  ws.position.set(0, 1.48, 2.46);
  bodyGroup.add(cab, cabTrim, ws);

  // Driver Mas Brewog with headphones
  const driver = buildDriverBust(ctx, { shirtColor: '#FFD60A', headgear: 'headphones' });
  driver.position.set(-0.42, 1.04, 1.88);
  bodyGroup.add(driver);

  // Heavy extended flatbed
  const bed = makeOutlinedMesh(ctx, new THREE.BoxGeometry(2.22, 0.44, 3.35), yellowMat, 0.048);
  bed.position.set(0, 0.72, -0.88);
  bodyGroup.add(bed);

  // ICONIC QUIRK: TOWERING 3-METER GLOWING NEON CYAN & MAGENTA SUBWOOFER SPEAKER WALL!
  const stackBox = makeOutlinedMesh(ctx, new THREE.BoxGeometry(2.14, 2.25, 1.75), darkMat, 0.052);
  stackBox.position.set(0, 2.02, -0.92);
  bodyGroup.add(stackBox);

  // Rear bass horn array + 6 massive pulsing subwoofer cones facing rear & sides!
  const horegCones: THREE.Object3D[] = [];
  const horegLedMats: THREE.MeshBasicMaterial[] = [];

  const cyanLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#00F5FF' }));
  const magLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FF2EE6' }));
  const goldLedMat = trackMat(ctx, new THREE.MeshBasicMaterial({ color: '#FFE600' }));
  horegLedMats.push(cyanLedMat, magLedMat, goldLedMat);

  // Neon frame rails around speaker tower
  const railGeoV = trackGeo(ctx, new THREE.BoxGeometry(0.1, 2.34, 0.1));
  const railGeoH = trackGeo(ctx, new THREE.BoxGeometry(2.24, 0.1, 0.1));
  for (const sx of [-1.09, 1.09]) {
    for (const sz of [-0.04, -1.8]) {
      const r = new THREE.Mesh(railGeoV, sz < -1 ? magLedMat : cyanLedMat);
      r.position.set(sx, 2.04, sz);
      bodyGroup.add(r);
    }
  }
  const topBar = new THREE.Mesh(railGeoH, goldLedMat);
  topBar.position.set(0, 3.18, -1.8);
  const topBarF = new THREE.Mesh(railGeoH, cyanLedMat);
  topBarF.position.set(0, 3.18, -0.04);
  bodyGroup.add(topBar, topBarF);

  // 6 Giant Subwoofer Cones on rear face (-Z) so the player stares directly into pulsing bass glory!
  const ringGeo = trackGeo(ctx, new THREE.TorusGeometry(0.32, 0.055, 8, 18));
  const coneGeo = trackGeo(ctx, new THREE.ConeGeometry(0.28, 0.22, 14));
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = trackMat(ctx, createPaperMaterial('#2B2638', { roughness: 0.7 }));

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const sx = col === 0 ? -0.52 : 0.52;
      const sy = 1.26 + row * 0.72;
      const ledMat = (row + col) % 2 === 0 ? cyanLedMat : magLedMat;

      const speakerGroup = new THREE.Group();
      speakerGroup.position.set(sx, sy, -1.82);

      const ledRing = new THREE.Mesh(ringGeo, ledMat);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.z = 0.04;
      const dustCap = new THREE.Mesh(trackGeo(ctx, new THREE.SphereGeometry(0.11, 8, 8)), ledMat);
      dustCap.position.z = -0.04;

      speakerGroup.add(ledRing, cone, dustCap);
      bodyGroup.add(speakerGroup);
      horegCones.push(speakerGroup);
    }
  }

  // Side tweeters + glowing banner on top
  const bannerTex = makeBadgeTexture(ctx, 'HOREG 100KW', '#150C14', '#00F5FF', '#FF2EE6');
  const topSign = new THREE.Mesh(
    trackGeo(ctx, new THREE.PlaneGeometry(1.9, 0.44)),
    trackMat(ctx, new THREE.MeshBasicMaterial({ map: bannerTex, side: THREE.DoubleSide })),
  );
  topSign.position.set(0, 3.44, -0.92);
  topSign.rotation.y = Math.PI;
  bodyGroup.add(topSign);

  refs.horegCones = horegCones;
  refs.horegLedMats = horegLedMats;

  addHeadlightsAndTaillights(ctx, refs, bodyGroup, 0.74, 0.86, 2.47, 0.72, -2.57, 0.2);
  addLicensePlate(ctx, bodyGroup, 'N 100 HRG', new THREE.Vector3(0, 0.58, -2.58), 0.64, 0.22);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(-0.74, 0.48, -2.62), 0.24, 1.5);
  addExhaustFlame(ctx, bodyGroup, refs, new THREE.Vector3(0.74, 0.48, -2.62), 0.24, 1.5);

  for (const [sx, sz, isFront] of [
    [-1.08, 1.55, true],
    [1.08, 1.55, true],
    [-1.08, -1.35, false],
    [1.08, -1.35, false],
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

  const ctx: BuildCtx = {
    inkColor: def.colors.ink,
    disposables,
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
  }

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

    // 4. Landing squash-and-stretch + engine idle vibration
    if (state.grounded && !refs.wasGrounded) {
      refs.landingSquash = 1.0;
    }
    refs.wasGrounded = state.grounded;
    refs.landingSquash = Math.max(0, refs.landingSquash - safeDt * 5.2);

    const idleBob =
      state.grounded
        ? Math.sin(elapsedSec * (16 + Math.min(24, Math.abs(state.speedMs) * 0.4))) *
          (0.012 + Math.min(0.018, Math.abs(state.speedMs) * 0.0004))
        : 0;
    const squashAmt = Math.sin(refs.landingSquash * Math.PI) * 0.14;
    bodyGroup.scale.set(1 + squashAmt * 0.55, 1 - squashAmt, 1 + squashAmt * 0.35);
    bodyGroup.position.y = idleBob;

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
    bodyGroup.rotation.x += (boostWheelie - bodyGroup.rotation.x) * clamp(safeDt * 8, 0, 1);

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
      for (const b of refs.tahuBalls) {
        const bounce = Math.abs(Math.sin(elapsedSec * 11 + b.phase)) * sizzleAmp;
        b.mesh.position.set(b.basePos.x, b.basePos.y + bounce, b.basePos.z);
        b.mesh.rotation.x = elapsedSec * 4 + b.phase;
      }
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
