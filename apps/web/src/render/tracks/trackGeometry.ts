import * as THREE from 'three';
import type { BoostPadDef, CircuitDef, RampDef, SurfaceType, TrackSpline, TunnelZoneDef } from '@brum/shared';
import {
  addPaperCutEdge,
  createPaperMaterial,
  createSignTexture,
  getAsphaltNormalTexture,
  getGritNoiseTexture,
} from '../materials/paperMaterials';

export interface TrackRoadMeshResult {
  group: THREE.Group;
  roadMesh: THREE.Mesh;
  rampMeshes: THREE.Mesh[];
  boostPadMeshes: THREE.Mesh[];
}

/**
 * Places an upright 3D object cleanly along the track spline.
 * - Within road width (`|lateralX| <= halfWidth`), follows exact road banking elevation.
 * - Outside road width (`|lateralX| > halfWidth`), extends horizontally flat from the curb edge
 *   so buildings, sidewalks, and trees never float or sink on banked curves.
 * - Aligns local +Z with `sample.yaw + extraYaw` while keeping +Y strictly upright.
 */
export function placeOnSpline(
  obj: THREE.Object3D,
  spline: TrackSpline,
  s: number,
  lateralX: number,
  heightOffset: number = 0,
  extraYaw: number = 0,
): THREE.Object3D {
  const smp = spline.sample(s);
  const onRoadX = Math.max(-smp.halfWidth, Math.min(smp.halfWidth, lateralX));
  const extraX = lateralX - onRoadX;

  // Horizontal right vector = normalize(tangent x worldUp) = normalize(-tangent.z, 0, tangent.x)
  const fx = -smp.tangent.z;
  const fz = smp.tangent.x;
  const fLen = Math.hypot(fx, fz) || 1;
  const flatRx = fx / fLen;
  const flatRz = fz / fLen;

  const px = smp.pos.x + smp.right.x * onRoadX + flatRx * extraX;
  const py = smp.pos.y + smp.right.y * onRoadX + heightOffset;
  const pz = smp.pos.z + smp.right.z * onRoadX + flatRz * extraX;

  obj.position.set(px, py, pz);
  obj.rotation.set(0, smp.yaw + extraYaw, 0);
  return obj;
}

/**
 * Lush, grounded 3D tropical tree (Jakarta Angsana / Surabaya flowering Tabebuya):
 * smooth tapered woody trunk with root flare & branches + 6 sculpted organic overlapping canopy clusters
 * transitioning from deep shaded lower foliage to sunlit mid-crown and vibrant accent upper blossoms.
 */
export function buildSlottedCrossTree(
  foliageColor: string,
  accentColor: string,
  trunkColor: string = '#6D4C37',
  scale: number = 1.0,
): THREE.Group {
  const group = new THREE.Group();

  const trunkMat = createPaperMaterial(trunkColor, {
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });

  // Smooth tapered woody trunk + subtle organic root flare
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 0.6, 8), trunkMat);
  flare.position.y = 0.3;
  flare.castShadow = true;
  flare.receiveShadow = true;
  group.add(flare);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 3.0, 8), trunkMat);
  trunk.position.y = 1.65;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // 3 short angled structural limbs cradling the canopy
  const limbGeom = new THREE.CylinderGeometry(0.08, 0.14, 1.35, 6);
  const limbSpecs: Array<[number, number, number, number, number]> = [
    [0.36, 2.95, 0.18, -0.45, 0.32],
    [-0.34, 3.0, 0.24, 0.42, 0.36],
    [0.05, 3.05, -0.36, 0.08, -0.46],
  ];
  for (const [lx, ly, lz, rz, rx] of limbSpecs) {
    const limb = new THREE.Mesh(limbGeom, trunkMat);
    limb.position.set(lx, ly, lz);
    limb.rotation.set(rx, 0, rz);
    limb.castShadow = true;
    group.add(limb);
  }

  // Sculpted 3-tier organic foliage materials (deep shaded lower, rich mid, sunlit/blossom crown)
  const deepCol = new THREE.Color(foliageColor).multiplyScalar(0.76);
  const deepMat = createPaperMaterial(`#${deepCol.getHexString()}`, {
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.34,
  });
  const midMat = createPaperMaterial(foliageColor, {
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.38,
  });
  const accentMat = createPaperMaterial(accentColor, {
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.44,
  });

  // 6 sculpted organic overlapping canopy clusters (smooth shaded IcosahedronGeometry detail 1)
  const clusterSpecs: Array<{
    r: number;
    pos: [number, number, number];
    sc: [number, number, number];
    rot: [number, number, number];
    mat: THREE.MeshStandardMaterial;
  }> = [
    { r: 1.55, pos: [-0.88, 3.55, 0.55], sc: [1.14, 0.78, 1.05], rot: [0.2, 0.5, 0.1], mat: deepMat },
    { r: 1.5, pos: [0.92, 3.6, -0.42], sc: [1.08, 0.8, 1.15], rot: [-0.15, 1.4, 0.2], mat: deepMat },
    { r: 1.72, pos: [0.12, 4.35, 0.15], sc: [1.18, 0.84, 1.14], rot: [0.1, 0.9, -0.1], mat: midMat },
    { r: 1.42, pos: [-0.72, 4.45, -0.68], sc: [1.08, 0.82, 1.04], rot: [0.3, 2.1, 0.15], mat: midMat },
    { r: 1.32, pos: [0.68, 4.78, 0.62], sc: [1.1, 0.78, 1.06], rot: [-0.2, 0.3, 0.25], mat: accentMat },
    { r: 1.28, pos: [-0.18, 5.25, -0.1], sc: [1.16, 0.74, 1.1], rot: [0.18, 1.8, -0.14], mat: accentMat },
  ];

  for (const c of clusterSpecs) {
    const geo = new THREE.IcosahedronGeometry(c.r, 1);
    const puff = new THREE.Mesh(geo, c.mat);
    puff.position.set(c.pos[0], c.pos[1], c.pos[2]);
    puff.scale.set(c.sc[0], c.sc[1], c.sc[2]);
    puff.rotation.set(c.rot[0], c.rot[1], c.rot[2]);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  }

  group.scale.setScalar(scale);
  return group;
}

// ---------------------------------------------------------------------------
// Procedural Stylized Road, Curb, Sidewalk, Ramp & Boost Pad Textures
// ---------------------------------------------------------------------------

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeRoadRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createRoadSurfaceTexture(
  baseAsphalt: string,
  surface: SurfaceType,
  accentNeon: string,
  isFormulaTrack: boolean = false,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = makeRoadRand(surface.length * 1337 + 90210);

    // Base surface tone
    let baseHex = baseAsphalt;
    if (surface === 'cobble') baseHex = '#6C645C';
    else if (surface === 'bridge') baseHex = '#3D434D';
    else if (surface === 'tunnel') baseHex = '#272C36';

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);

    // Layer 1: Subtle asphalt cross-profile shading (crown slightly lighter, gutters darker)
    const crownGrad = ctx.createLinearGradient(0, 0, w, 0);
    crownGrad.addColorStop(0, 'rgba(10, 12, 16, 0.22)');
    crownGrad.addColorStop(0.12, 'rgba(255, 255, 255, 0.02)');
    crownGrad.addColorStop(0.5, 'rgba(255, 252, 245, 0.05)');
    crownGrad.addColorStop(0.88, 'rgba(255, 255, 255, 0.02)');
    crownGrad.addColorStop(1, 'rgba(10, 12, 16, 0.22)');
    ctx.fillStyle = crownGrad;
    ctx.fillRect(0, 0, w, h);

    // Layer 2: Multi-scale fine mineral aggregate grain (zero blocky pixel squares!)
    const imgData = ctx.getImageData(0, 0, w, h);
    const px = imgData.data;
    for (let i = 0; i < w * h; i++) {
      const fine = (rand() - 0.5) * 16 + (rand() - 0.5) * 10;
      const speck = rand() > 0.965 ? 16 : rand() < 0.025 ? -14 : 0;
      const delta = fine + speck;
      const idx = i * 4;
      px[idx] = Math.max(0, Math.min(255, px[idx]! + delta));
      px[idx + 1] = Math.max(0, Math.min(255, px[idx + 1]! + delta));
      px[idx + 2] = Math.max(0, Math.min(255, px[idx + 2]! + delta));
    }
    ctx.putImageData(imgData, 0, 0);

    // Subtle longitudinal weathered tar / aggregate micro-streaks
    for (let i = 0; i < 65; i++) {
      const sx = rand() * w;
      const sw = 1.5 + rand() * 5;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 252, 242, 0.018)' : 'rgba(8, 10, 14, 0.032)';
      ctx.fillRect(sx, 0, sw, h);
    }

    if (surface === 'cobble') {
      // Realistic beveled Indonesian heritage stone cobbles (Blok M & Kranggan!)
      const rows = 28;
      const cols = 18;
      const bh = h / rows;
      const bw = w / cols;
      const cobblePalette = ['#817568', '#756A5F', '#8B7D6F', '#6B6158', '#7A7066'];
      ctx.fillStyle = '#3B3530';
      ctx.fillRect(0, 0, w, h);
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * bw + offset;
          const y = r * bh;
          ctx.fillStyle = cobblePalette[Math.floor(rand() * cobblePalette.length)]!;
          ctx.fillRect(x + 2.5, y + 2.5, bw - 5, bh - 5);
          // Soft top sunlit stone bevel & bottom shadow bevel
          ctx.fillStyle = 'rgba(255, 248, 236, 0.14)';
          ctx.fillRect(x + 2.5, y + 2.5, bw - 5, 3);
          ctx.fillStyle = 'rgba(20, 16, 12, 0.22)';
          ctx.fillRect(x + 2.5, y + bh - 5.5, bw - 5, 3);
        }
      }
    }

    if (surface === 'busway') {
      // Authentic Jakarta TransJakarta Busway terracotta-red dedicated BRT corridor on LEFT lane!
      const stripX = Math.round(w * 0.055);
      const stripW = Math.round(w * 0.34);
      ctx.fillStyle = 'rgba(168, 62, 44, 0.88)';
      ctx.fillRect(stripX, 0, stripW, h);

      // Subtle weathered rubber wheel tracks inside Busway strip
      const brtTrack = (cx: number) => {
        const g = ctx.createLinearGradient(cx - 48, 0, cx + 48, 0);
        g.addColorStop(0, 'rgba(30, 12, 10, 0)');
        g.addColorStop(0.5, 'rgba(30, 12, 10, 0.22)');
        g.addColorStop(1, 'rgba(30, 12, 10, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - 48, 0, 96, h);
      };
      brtTrack(stripX + stripW * 0.26);
      brtTrack(stripX + stripW * 0.74);

      // Bold solid yellow-white Busway separator double line
      ctx.fillStyle = 'rgba(244, 202, 68, 0.92)';
      ctx.fillRect(stripX + stripW, 0, 16, h);
      ctx.fillStyle = 'rgba(248, 246, 238, 0.92)';
      ctx.fillRect(stripX + stripW + 22, 0, 10, h);

      // Painted directional chevron + BUSWAY stenciled lettering
      ctx.fillStyle = 'rgba(252, 246, 234, 0.82)';
      ctx.beginPath();
      ctx.moveTo(stripX + stripW * 0.5, 110);
      ctx.lineTo(stripX + stripW * 0.78, 246);
      ctx.lineTo(stripX + stripW * 0.62, 246);
      ctx.lineTo(stripX + stripW * 0.5, 186);
      ctx.lineTo(stripX + stripW * 0.38, 246);
      ctx.lineTo(stripX + stripW * 0.22, 246);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.translate(stripX + stripW * 0.5, 640);
      ctx.font = '900 62px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(252, 248, 236, 0.82)';
      ctx.fillText('BUSWAY', 0, 0);
      ctx.restore();
    }

    if (surface === 'bridge') {
      // Crisp steel expansion joint transverse strips with subtle metallic lip
      for (const jy of [0, h * 0.5]) {
        ctx.fillStyle = 'rgba(18, 22, 30, 0.6)';
        ctx.fillRect(0, jy, w, 10);
        ctx.fillStyle = 'rgba(215, 225, 240, 0.22)';
        ctx.fillRect(0, jy + 10, w, 4);
      }
    }

    // Realistic smooth worn rubber wheel tracks along traffic lanes
    const drawWheelTrack = (cx: number, halfSpan: number) => {
      const tg = ctx.createLinearGradient(cx - halfSpan, 0, cx + halfSpan, 0);
      tg.addColorStop(0, 'rgba(12, 14, 18, 0)');
      tg.addColorStop(0.5, 'rgba(12, 14, 18, 0.16)');
      tg.addColorStop(1, 'rgba(12, 14, 18, 0)');
      ctx.fillStyle = tg;
      ctx.fillRect(cx - halfSpan, 0, halfSpan * 2, h);
    };
    if (surface !== 'cobble') {
      drawWheelTrack(w * 0.21, 56);
      drawWheelTrack(w * 0.35, 52);
      drawWheelTrack(w * 0.65, 52);
      drawWheelTrack(w * 0.79, 56);
    }

    // Solid outer shoulder edge lines (crisp weathered thermoplast paint; FIA white limits on Formula circuits)
    ctx.fillStyle = surface === 'tunnel' ? accentNeon : isFormulaTrack ? 'rgba(248, 248, 246, 0.94)' : 'rgba(244, 241, 232, 0.88)';
    ctx.fillRect(isFormulaTrack ? 18 : 26, 0, isFormulaTrack ? 22 : 16, h);
    ctx.fillRect(w - (isFormulaTrack ? 40 : 42), 0, isFormulaTrack ? 22 : 16, h);

    // Multi-lane dashed white stripes (street circuits only; FIA Formula tracks keep clean racing tarmac)
    if (!isFormulaTrack) {
      ctx.fillStyle = 'rgba(248, 245, 238, 0.84)';
      const dashPositions = surface === 'busway' ? [0.68] : [0.34, 0.66];
      for (const u of dashPositions) {
        const lx = Math.round(w * u) - 7;
        ctx.fillRect(lx, 60, 14, 340);
        ctx.fillRect(lx, 572, 14, 340);
      }
    }

    if (surface === 'asphalt' && !isFormulaTrack) {
      // Saw-cut utility repairs with tar seams and worn shoulders.
      for(const u of [.13,.82]){
        const y=u<.5?h*.22:h*.76;
        ctx.fillStyle='rgba(0,0,0,.34)';
        ctx.fillRect(w*u,y,w*.085,h*.042);
        ctx.fillStyle='rgba(135,131,120,.36)';
        ctx.fillRect(w*u+2,y+2,w*.085-4,h*.042-4);
        for(let n=0;n<7;n++){
          ctx.fillStyle='rgba(10,14,17,.55)';
          ctx.fillRect(w*(u+.009+n*.01),y+h*.01,w*.004,h*.021);
        }
      }
    }
    // Crisp weathered yellow dashed centerline on main asphalt/bridge/tunnel street roads
    if (!isFormulaTrack && surface !== 'busway' && surface !== 'cobble') {
      ctx.fillStyle = surface === 'tunnel' ? '#FFD54F' : 'rgba(245, 206, 84, 0.76)';
      ctx.fillRect(w * 0.5 - 6, 48, 12, 384);
      ctx.fillRect(w * 0.5 - 6, 560, 12, 384);
    }

    // Subtle aggregate micro-weathering over paint so markings sit organically INTO the asphalt
    ctx.fillStyle = 'rgba(40, 44, 52, 0.16)';
    for (let i = 0; i < 420; i++) {
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 3, 2 + rand() * 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createCurbTexture(curbA: string, curbB: string): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = curbA;
    ctx.fillRect(0, 0, w, h * 0.5);
    ctx.fillStyle = curbB;
    ctx.fillRect(0, h * 0.5, w, h * 0.5);
    // Subtle concrete expansion joint & light surface wear
    ctx.fillStyle = 'rgba(24, 24, 28, 0.25)';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, h * 0.5 - 1, w, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, 2, w, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createSidewalkTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = makeRoadRand(314159);
    // Clean honed Indonesian pedestrian concrete paving stone
    ctx.fillStyle = '#CFC9BE';
    ctx.fillRect(0, 0, w, h);

    // Subtle tile tone variation
    for (let y = 0; y < h; y += 64) {
      for (let x = 0; x < w; x += 64) {
        const shade = (rand() - 0.5) * 14;
        const c = Math.round(204 + shade);
        ctx.fillStyle = `rgb(${c}, ${c - 4}, ${c - 12})`;
        ctx.fillRect(x + 1, y + 1, 62, 62);
      }
    }

    // Fine stone paving seams
    ctx.strokeStyle = 'rgba(84, 80, 74, 0.24)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Authentic Indonesian bright yellow tactile blind-guiding block strip
    const tx = Math.round(w * 0.28);
    const tw = Math.round(w * 0.16);
    ctx.fillStyle = '#E5B91C';
    ctx.fillRect(tx, 0, tw, h);
    ctx.fillStyle = '#C49910';
    for (let rx = tx + 6; rx < tx + tw - 4; rx += 9) {
      ctx.fillRect(rx, 0, 3, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createRampDeckTexture(kind: RampDef['kind']): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const isBarrel = kind === 'barrel';
    const isMega = kind === 'mega';
    const bg = isBarrel ? '#17132B' : isMega ? '#1B1A28' : '#252630';
    const mainGlow = isBarrel ? '#00E5FF' : isMega ? '#FF7A00' : '#FFD21F';
    const subGlow = isBarrel ? '#FF3D9A' : isMega ? '#00E5FF' : '#FF5C2B';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Side glowing hazard rails
    ctx.fillStyle = subGlow;
    ctx.fillRect(0, 0, 22, h);
    ctx.fillRect(w - 22, 0, 22, h);
    ctx.fillStyle = '#12101A';
    for (let y = 0; y < h; y += 44) {
      ctx.fillRect(0, y, 22, 18);
      ctx.fillRect(w - 22, y, 22, 18);
    }

    // Bold upward-pointing glowing launch chevrons (v=0 base -> v=1 launch lip)
    const chevCount = 5;
    for (let i = 0; i < chevCount; i++) {
      const cy = h - 55 - i * 94;
      ctx.fillStyle = i === chevCount - 1 ? '#FFFFFF' : i % 2 === 0 ? mainGlow : subGlow;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, cy - 36);
      ctx.lineTo(w - 38, cy + 16);
      ctx.lineTo(w - 38, cy + 44);
      ctx.lineTo(w * 0.5, cy - 8);
      ctx.lineTo(38, cy + 44);
      ctx.lineTo(38, cy + 16);
      ctx.closePath();
      ctx.fill();
    }

    // Launch lip hot edge strip at top
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(22, 0, w - 44, 14);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBoostPadTexture(tier: BoostPadDef['tier']): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const isBlue = tier === 'blue';
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    if (isBlue) {
      grad.addColorStop(0, '#002855');
      grad.addColorStop(0.5, '#0077B6');
      grad.addColorStop(1, '#002855');
    } else {
      grad.addColorStop(0, '#5A1E00');
      grad.addColorStop(0.5, '#D95300');
      grad.addColorStop(1, '#5A1E00');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Glowing borders
    ctx.fillStyle = isBlue ? '#7CFFFF' : '#FFE44D';
    ctx.fillRect(0, 0, 14, h);
    ctx.fillRect(w - 14, 0, 14, h);

    // Repeating luminous forward chevrons (tileable along V for seamless animation!)
    const chevrons = 4;
    const step = h / chevrons;
    for (let i = 0; i < chevrons; i++) {
      const y = i * step + step * 0.5;
      ctx.fillStyle = isBlue ? '#00F0FF' : '#FFAA00';
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y - 42);
      ctx.lineTo(w - 28, y + 18);
      ctx.lineTo(w - 28, y + 48);
      ctx.lineTo(w * 0.5, y - 10);
      ctx.lineTo(28, y + 48);
      ctx.lineTo(28, y + 18);
      ctx.closePath();
      ctx.fill();

      // Inner white-hot core chevron
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y - 34);
      ctx.lineTo(w - 58, y + 14);
      ctx.lineTo(w - 58, y + 28);
      ctx.lineTo(w * 0.5, y - 18);
      ctx.lineTo(58, y + 28);
      ctx.lineTo(58, y + 14);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCheckeredStripTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#FFFDF7' : '#181822';
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
    ctx.fillStyle = '#FF5C2B';
    ctx.fillRect(0, 0, w, 8);
    ctx.fillRect(0, h - 8, w, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Ribbon Geometry Builders
// ---------------------------------------------------------------------------

function buildRoadDeckAndGroups(
  circuit: CircuitDef,
  spline: TrackSpline,
  segments: number,
): THREE.Mesh {
  const surfaceList: SurfaceType[] = ['asphalt', 'busway', 'cobble', 'bridge', 'tunnel'];
  const surfaceToIdx = new Map<SurfaceType, number>();
  surfaceList.forEach((st, idx) => surfaceToIdx.set(st, idx));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  // Per-vertex metric coordinates: (lateralM, chainageS, halfWidthM) for Astra-style metric asphalt detail
  const roadMetrics: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const s = (i / segments) * spline.length;
    const smp = spline.sample(s);
    const hw = smp.halfWidth;
    const v = s / 16.0;

    // Left edge (u=0)
    positions.push(
      smp.pos.x - smp.right.x * hw,
      smp.pos.y - smp.right.y * hw,
      smp.pos.z - smp.right.z * hw,
    );
    normals.push(smp.up.x, smp.up.y, smp.up.z);
    uvs.push(0, v);
    roadMetrics.push(-hw, s, hw);

    // Right edge (u=1)
    positions.push(
      smp.pos.x + smp.right.x * hw,
      smp.pos.y + smp.right.y * hw,
      smp.pos.z + smp.right.z * hw,
    );
    normals.push(smp.up.x, smp.up.y, smp.up.z);
    uvs.push(1, v);
    roadMetrics.push(hw, s, hw);
  }

  // Bucket quad indices by surface type so we get 1 clean draw call per active surface
  const buckets: number[][] = surfaceList.map(() => []);
  for (let i = 0; i < segments; i++) {
    const midS = ((i + 0.5) / segments) * spline.length;
    const surf = spline.sample(midS).surface;
    const matIdx = surfaceToIdx.get(surf) ?? 0;
    const b = buckets[matIdx]!;

    const l0 = i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;

    // Verified CCW winding facing +up: (L0, R0, R1) and (L0, R1, L1)
    b.push(l0, r0, r1, l0, r1, l1);
  }

  const indices: number[] = [];
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('roadMetric', new THREE.Float32BufferAttribute(roadMetrics, 3));

  let offset = 0;
  for (let m = 0; m < buckets.length; m++) {
    const b = buckets[m]!;
    if (b.length === 0) continue;
    for (let k = 0; k < b.length; k++) indices.push(b[k]!);
    geom.addGroup(offset, b.length, m);
    offset += b.length;
  }
  geom.setIndex(indices);

  const isFormulaTrack = circuit.wallFaceInset !== undefined;
  const asphaltNormal = getAsphaltNormalTexture();
  const gritNoise = getGritNoiseTexture();
  const materials = surfaceList.map((surf) => {
    const tex = createRoadSurfaceTexture(
      circuit.palette.asphalt,
      surf,
      circuit.palette.accentNeon,
      isFormulaTrack,
    );
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: surf === 'cobble' ? 0.88 : 0.78,
      metalness: 0.05,
      envMapIntensity: 0.58,
      normalMap: asphaltNormal,
      normalScale: new THREE.Vector2(surf === 'cobble' ? 0.95 : 0.68, surf === 'cobble' ? 0.95 : 0.68),
    });

    if (surf !== 'cobble') {
      // Monaco Astra-inspired metric asphalt micro-grit, bitumen blotches, rubbered racing line & gutter edge
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uGritNoise = { value: gritNoise };
        shader.vertexShader =
          'attribute vec3 roadMetric;\nvarying vec3 vRoadMetric;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvRoadMetric = roadMetric;',
          );
        shader.fragmentShader =
          'uniform sampler2D uGritNoise;\nvarying vec3 vRoadMetric;\n' +
          shader.fragmentShader
            .replace(
              '#include <map_fragment>',
              `#include <map_fragment>
              vec2 rmP = vRoadMetric.xy;
              float rmHw = max(4.0, vRoadMetric.z);
              vec4 rmFleck = texture2D(uGritNoise, rmP * vec2(0.18, 0.09));
              vec4 rmBroad = texture2D(uGritNoise, rmP * vec2(0.018, 0.008));
              float rmFine = texture2D(uGritNoise, rmP * vec2(0.85, 0.65)).r;
              float rmEdge = 1.0 - smoothstep(0.05, 1.15, rmHw - abs(rmP.x));
              float rmTrackL = exp(-pow((abs(rmP.x) - rmHw * 0.34) * 0.68, 2.0));
              float rmRubber = rmTrackL * (0.45 + 0.55 * rmBroad.a);
              float rmSeam = 1.0 - smoothstep(0.01, 0.055, abs(rmP.x - 0.15 * (rmBroad.g - 0.5)));
              float rmMod = clamp(0.92 + 0.16 * (rmBroad.a - 0.5) + 0.10 * (rmFleck.r - 0.5) + 0.08 * (rmFine - 0.5), 0.74, 1.18);
              rmMod *= 1.0 - 0.16 * rmRubber - 0.18 * rmEdge - 0.14 * rmSeam * ${isFormulaTrack ? '0.35' : '0.85'};
              diffuseColor.rgb *= rmMod;`,
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
              float rmPolished = clamp(rmRubber * 0.42 + (rmBroad.a - 0.5) * 0.22 - (rmFine - 0.5) * 0.09, -0.18, 0.24);
              roughnessFactor = clamp(roughnessFactor - rmPolished + rmEdge * 0.08, 0.14, 0.96);`,
            );
      };
      mat.customProgramCacheKey = () => `brum-asphalt-pbr-${isFormulaTrack ? 'f' : 's'}`;
    }
    return mat;
  });

  const roadMesh = new THREE.Mesh(geom, materials);
  roadMesh.name = 'track-road-deck';
  roadMesh.receiveShadow = true;
  return roadMesh;
}

/**
 * Builds alternating curbs, raised sidewalks (with yellow Indonesian tactile blocks),
 * elevated bridge parapets, and the solid underside concrete box-girder deck.
 */
function buildCurbsSidewalksAndUnderside(
  circuit: CircuitDef,
  spline: TrackSpline,
  segments: number,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'track-curbs-sidewalks-deck';

  // Helper to build a ribbon between two lateral profile curves along the closed spline
  const buildRibbon = (
    offsetA: (hw: number, isBridge: boolean) => number,
    heightA: (isBridge: boolean) => number,
    offsetB: (hw: number, isBridge: boolean) => number,
    heightB: (isBridge: boolean) => number,
    vRepeatMeters: number,
    flipWinding: boolean = false,
    useFlatRightOuter: boolean = false,
  ): THREE.BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];

    for (let i = 0; i <= segments; i++) {
      const s = (i / segments) * spline.length;
      const smp = spline.sample(s);
      const isBridge = smp.surface === 'bridge' || smp.pos.y > 2.2;
      const hw = smp.halfWidth;
      const v = s / vRepeatMeters;

      const latA = offsetA(hw, isBridge);
      const hA = heightA(isBridge);
      const latB = offsetB(hw, isBridge);
      const hB = heightB(isBridge);

      const fx = -smp.tangent.z;
      const fz = smp.tangent.x;
      const fLen = Math.hypot(fx, fz) || 1;
      const flatRx = fx / fLen;
      const flatRz = fz / fLen;

      const evalPt = (lat: number, h: number): [number, number, number] => {
        if (!useFlatRightOuter) {
          return [
            smp.pos.x + smp.right.x * lat + smp.up.x * h,
            smp.pos.y + smp.right.y * lat + smp.up.y * h,
            smp.pos.z + smp.right.z * lat + smp.up.z * h,
          ];
        }
        const onRoad = Math.max(-hw, Math.min(hw, lat));
        const extra = lat - onRoad;
        return [
          smp.pos.x + smp.right.x * onRoad + flatRx * extra + smp.up.x * h,
          smp.pos.y + smp.right.y * onRoad + smp.up.y * h,
          smp.pos.z + smp.right.z * onRoad + flatRz * extra + smp.up.z * h,
        ];
      };

      const a = evalPt(latA, hA);
      const b = evalPt(latB, hB);
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      uv.push(0, v, 1, v);
    }

    for (let i = 0; i < segments; i++) {
      const a0 = i * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      if (flipWinding) {
        idx.push(a0, b1, b0, a0, a1, b1);
      } else {
        idx.push(a0, b0, b1, a0, b1, a1);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // 1. Alternating Curbs (Left & Right) — FIA red-white racing kerbs on Formula circuits, city palette on Arcade
  const isFormulaTrack = circuit.wallFaceInset !== undefined;
  const curbTex = createCurbTexture(
    isFormulaTrack ? '#D62828' : circuit.palette.curbA,
    isFormulaTrack ? '#F4F2EC' : circuit.palette.curbB,
  );
  const curbMat = createPaperMaterial('#FFFFFF', {
    map: curbTex,
    roughness: isFormulaTrack ? 0.72 : 0.9,
    flatShading: false,
  });
  const curbRepeat = isFormulaTrack ? 3.2 : 4.0;

  // Left curb inner riser + top cap
  const leftCurbRiser = new THREE.Mesh(
    buildRibbon((hw) => -(hw + 0.14), () => 0.2, (hw) => -hw, () => 0.0, curbRepeat),
    curbMat,
  );
  const leftCurbTop = new THREE.Mesh(
    buildRibbon((hw) => -(hw + 0.65), () => 0.2, (hw) => -(hw + 0.14), () => 0.2, curbRepeat),
    curbMat,
  );
  // Right curb inner riser + top cap
  const rightCurbRiser = new THREE.Mesh(
    buildRibbon((hw) => hw, () => 0.0, (hw) => hw + 0.14, () => 0.2, curbRepeat),
    curbMat,
  );
  const rightCurbTop = new THREE.Mesh(
    buildRibbon((hw) => hw + 0.14, () => 0.2, (hw) => hw + 0.65, () => 0.2, curbRepeat),
    curbMat,
  );
  for (const m of [leftCurbRiser, leftCurbTop, rightCurbRiser, rightCurbTop]) {
    m.receiveShadow = true;
    group.add(m);
  }

  // 2. Wide Indonesian Raised Sidewalks with Yellow Tactile Guiding Blocks
  //    (narrows cleanly on elevated bridge decks so Semanggi / Jembatan Merah look sleek!)
  const sidewalkTex = createSidewalkTexture();
  const sidewalkMat = createPaperMaterial('#FFFFFF', {
    map: sidewalkTex,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.38,
    flatShading: false,
  });

  const leftSidewalk = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => -(hw + (isBr ? 1.55 : 4.2)),
      (isBr) => (isBr ? 0.3 : 0.2),
      (hw) => -(hw + 0.65),
      () => 0.2,
      6.0,
      false,
      true,
    ),
    sidewalkMat,
  );
  const rightSidewalk = new THREE.Mesh(
    buildRibbon(
      (hw) => hw + 0.65,
      () => 0.2,
      (hw, isBr) => hw + (isBr ? 1.55 : 4.2),
      (isBr) => (isBr ? 0.3 : 0.2),
      6.0,
      false,
      true,
    ),
    sidewalkMat,
  );
  leftSidewalk.receiveShadow = true;
  rightSidewalk.receiveShadow = true;
  group.add(leftSidewalk, rightSidewalk);

  // 3. Solid Underside Box-Girder Support Deck & Outer Fascia Walls
  //    Makes elevated flyovers (Semanggi +9.4m, Jembatan Merah +4.8m) look completely solid from below!
  const deckMat = createPaperMaterial('#C8C3BC', { roughness: 0.94, flatShading: false });
  const fasciaMat = createPaperMaterial('#A9A49E', { roughness: 0.94, flatShading: false });

  // Outer vertical fascia skirts (Left & Right)
  const leftFascia = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => -(hw + (isBr ? 1.55 : 4.2)),
      (isBr) => (isBr ? -1.35 : -0.65),
      (hw, isBr) => -(hw + (isBr ? 1.55 : 4.2)),
      (isBr) => (isBr ? 0.95 : 0.2),
      12.0,
      false,
      true,
    ),
    fasciaMat,
  );
  const rightFascia = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => hw + (isBr ? 1.55 : 4.2),
      (isBr) => (isBr ? 0.95 : 0.2),
      (hw, isBr) => hw + (isBr ? 1.55 : 4.2),
      (isBr) => (isBr ? -1.35 : -0.65),
      12.0,
      false,
      true,
    ),
    fasciaMat,
  );

  // Inner bridge parapet faces so drivers on Semanggi / Jembatan Merah see crisp safety concrete parapets
  const leftParapetInner = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => -(hw + (isBr ? 1.15 : 4.2)),
      (isBr) => (isBr ? 0.95 : 0.2),
      (hw, isBr) => -(hw + (isBr ? 1.15 : 4.2)),
      (isBr) => (isBr ? 0.25 : 0.2),
      10.0,
      false,
      true,
    ),
    deckMat,
  );
  const leftParapetCap = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => -(hw + (isBr ? 1.55 : 4.2)),
      (isBr) => (isBr ? 0.95 : 0.2),
      (hw, isBr) => -(hw + (isBr ? 1.15 : 4.2)),
      (isBr) => (isBr ? 0.95 : 0.2),
      10.0,
      false,
      true,
    ),
    deckMat,
  );
  const rightParapetInner = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => hw + (isBr ? 1.15 : 4.2),
      (isBr) => (isBr ? 0.25 : 0.2),
      (hw, isBr) => hw + (isBr ? 1.15 : 4.2),
      (isBr) => (isBr ? 0.95 : 0.2),
      10.0,
      false,
      true,
    ),
    deckMat,
  );
  const rightParapetCap = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => hw + (isBr ? 1.15 : 4.2),
      (isBr) => (isBr ? 0.95 : 0.2),
      (hw, isBr) => hw + (isBr ? 1.55 : 4.2),
      (isBr) => (isBr ? 0.95 : 0.2),
      10.0,
      false,
      true,
    ),
    deckMat,
  );

  // Solid underside belly facing DOWN (flipWinding = true!)
  const undersideDeck = new THREE.Mesh(
    buildRibbon(
      (hw, isBr) => -(hw + (isBr ? 1.3 : 2.0)),
      (isBr) => (isBr ? -1.35 : -0.65),
      (hw, isBr) => hw + (isBr ? 1.3 : 2.0),
      (isBr) => (isBr ? -1.35 : -0.65),
      16.0,
      true,
      true,
    ),
    fasciaMat,
  );
  undersideDeck.castShadow = true;

  group.add(
    leftFascia,
    rightFascia,
    leftParapetInner,
    leftParapetCap,
    rightParapetInner,
    rightParapetCap,
    undersideDeck,
  );

  return group;
}

/**
 * Builds physical 3D Ramps curved smoothly along the track spline:
 * standard kicker, shortcut jump, Mega Jump, and banked twisted Asphalt Barrel-Roll Ramps!
 */
function buildRampMesh(ramp: RampDef, spline: TrackSpline): THREE.Mesh {
  const lenSteps = 12;
  const widthSteps = 6;
  const sStart = ramp.s - ramp.length * 0.5;
  const halfW = ramp.width * 0.5;
  const isBarrel = ramp.kind === 'barrel';
  const bankAngle = ramp.bankAngle ?? (isBarrel ? 0.42 : 0);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const evalRampSurface = (u: number, t: number): [number, number, number] => {
    const s = sStart + t * ramp.length;
    const smp = spline.sample(s);
    const localX = (u - 0.5) * ramp.width;
    const lateral = ramp.x + localX;

    let h: number;
    if (isBarrel) {
      // Curved Asphalt barrel-roll wing: rises longitudinally AND curls sharply on one side!
      const baseRise = ramp.height * Math.pow(t, 1.25);
      const sideFactor = bankAngle >= 0 ? u : 1 - u; // 0..1 toward lifted side
      const curl = Math.pow(sideFactor, 1.85) * Math.abs(bankAngle) * ramp.width * 0.62 * Math.pow(t, 1.05);
      h = baseRise * 0.52 + curl;
    } else if (ramp.kind === 'mega') {
      h = ramp.height * Math.pow(t, 1.4);
    } else {
      h = ramp.height * Math.pow(t, 1.3);
    }

    const p = spline.worldPos(s, lateral, h + 0.04);
    return [p.x, p.y, p.z];
  };

  // Top drivable ramp surface
  for (let iz = 0; iz <= lenSteps; iz++) {
    const t = iz / lenSteps;
    for (let ix = 0; ix <= widthSteps; ix++) {
      const u = ix / widthSteps;
      const p = evalRampSurface(u, t);
      positions.push(p[0], p[1], p[2]);
      uvs.push(u, 1 - t);
    }
  }

  const stride = widthSteps + 1;
  for (let iz = 0; iz < lenSteps; iz++) {
    for (let ix = 0; ix < widthSteps; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  // Add solid side cheek walls & back vertical launch face so ramp reads as a chunky 3D papercraft block
  const addQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
  ) => {
    const base = positions.length / 3;
    positions.push(...p0, ...p1, ...p2, ...p3);
    uvs.push(0.02, 0.02, 0.08, 0.02, 0.08, 0.08, 0.02, 0.08);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let iz = 0; iz < lenSteps; iz++) {
    const t0 = iz / lenSteps;
    const t1 = (iz + 1) / lenSteps;
    const s0 = sStart + t0 * ramp.length;
    const s1 = sStart + t1 * ramp.length;

    // Left cheek (facing -right)
    const lt0 = evalRampSurface(0, t0);
    const lt1 = evalRampSurface(0, t1);
    const lb0 = spline.worldPos(s0, ramp.x - halfW, -0.05);
    const lb1 = spline.worldPos(s1, ramp.x - halfW, -0.05);
    addQuad(lt0, lt1, [lb1.x, lb1.y, lb1.z], [lb0.x, lb0.y, lb0.z]);

    // Right cheek (facing +right)
    const rt0 = evalRampSurface(1, t0);
    const rt1 = evalRampSurface(1, t1);
    const rb0 = spline.worldPos(s0, ramp.x + halfW, -0.05);
    const rb1 = spline.worldPos(s1, ramp.x + halfW, -0.05);
    addQuad(rt1, rt0, [rb0.x, rb0.y, rb0.z], [rb1.x, rb1.y, rb1.z]);
  }

  // Back launch lip vertical plate
  const sEnd = sStart + ramp.length;
  for (let ix = 0; ix < widthSteps; ix++) {
    const u0 = ix / widthSteps;
    const u1 = (ix + 1) / widthSteps;
    const t0 = evalRampSurface(u0, 1);
    const t1 = evalRampSurface(u1, 1);
    const b0 = spline.worldPos(sEnd, ramp.x + (u0 - 0.5) * ramp.width, -0.05);
    const b1 = spline.worldPos(sEnd, ramp.x + (u1 - 0.5) * ramp.width, -0.05);
    addQuad(t0, [b0.x, b0.y, b0.z], [b1.x, b1.y, b1.z], t1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const tex = createRampDeckTexture(ramp.kind);
  const emissiveColor =
    ramp.kind === 'barrel' ? '#00D9FF' : ramp.kind === 'mega' ? '#FF7A00' : '#FFB800';
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(emissiveColor),
    emissiveMap: tex,
    emissiveIntensity: 0.52,
    roughness: 0.42,
    metalness: 0.22,
    envMapIntensity: 0.9,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = `ramp-${ramp.id}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { rampId: ramp.id, kind: ramp.kind, label: ramp.label };
  addPaperCutEdge(mesh, '#14121E', 0.5);

  return mesh;
}

/**
 * Builds glowing animated Sacred Fire (orange-gold) & Blue Fire (electric cyan) Boost Pads.
 */
function buildBoostPadMesh(
  pad: BoostPadDef,
  spline: TrackSpline,
  sharedTex: THREE.CanvasTexture,
  sharedMat: THREE.MeshStandardMaterial,
  scrollSpeed: number,
  lastTickRef: { t: number },
): THREE.Mesh {
  const lenSteps = 6;
  const sStart = pad.s - pad.length * 0.5;
  const halfW = pad.width * 0.5;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lenSteps; i++) {
    const t = i / lenSteps;
    const s = sStart + t * pad.length;
    const smp = spline.sample(s);
    const pL = spline.worldPos(s, pad.x - halfW, 0.06);
    const pR = spline.worldPos(s, pad.x + halfW, 0.06);

    positions.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
    normals.push(smp.up.x, smp.up.y, smp.up.z, smp.up.x, smp.up.y, smp.up.z);
    uvs.push(0, 1 - t * 2.0, 1, 1 - t * 2.0);
  }

  for (let i = 0; i < lenSteps; i++) {
    const l0 = i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    indices.push(l0, r0, r1, l0, r1, l1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);

  const mesh = new THREE.Mesh(geom, sharedMat);
  mesh.name = `boost-pad-${pad.id}`;
  mesh.renderOrder = 2;
  mesh.userData = { boostPadId: pad.id, tier: pad.tier };

  // Animate chevron glow scroll once per frame automatically on whichever track uses buildTrackRoadMesh!
  mesh.onBeforeRender = () => {
    const now = performance.now() * 0.001;
    if (now - lastTickRef.t > 0.008) {
      lastTickRef.t = now;
      sharedTex.offset.y = (now * scrollSpeed) % 1;
      sharedMat.emissiveIntensity = 1.15 + Math.sin(now * 6.0) * 0.25;
    }
  };

  return mesh;
}

/**
 * Builds the checkered Start/Finish road line + bold folded-cardstock Start/Finish Gantry at s = 0.
 */
function buildStartFinishGantry(circuit: CircuitDef, spline: TrackSpline): THREE.Group {
  const group = new THREE.Group();
  group.name = 'start-finish-gantry';

  const smp0 = spline.sample(0);
  const hw = smp0.halfWidth;

  // Checkered road line at s = 0 (follows spline seamlessly)
  const stripLen = 4.6;
  const stripSteps = 4;
  const sPos: number[] = [];
  const sNorm: number[] = [];
  const sUv: number[] = [];
  const sIdx: number[] = [];
  for (let i = 0; i <= stripSteps; i++) {
    const t = i / stripSteps;
    const s = -stripLen * 0.5 + t * stripLen;
    const smp = spline.sample(s);
    const l = spline.worldPos(s, -smp.halfWidth + 0.15, 0.045);
    const r = spline.worldPos(s, smp.halfWidth - 0.15, 0.045);
    sPos.push(l.x, l.y, l.z, r.x, r.y, r.z);
    sNorm.push(smp.up.x, smp.up.y, smp.up.z, smp.up.x, smp.up.y, smp.up.z);
    sUv.push(0, t, 1, t);
  }
  for (let i = 0; i < stripSteps; i++) {
    const a = i * 2;
    sIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const stripGeom = new THREE.BufferGeometry();
  stripGeom.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  stripGeom.setAttribute('normal', new THREE.Float32BufferAttribute(sNorm, 3));
  stripGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
  stripGeom.setIndex(sIdx);

  const checkTex = createCheckeredStripTexture();
  const stripMat = new THREE.MeshStandardMaterial({
    map: checkTex,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const stripMesh = new THREE.Mesh(stripGeom, stripMat);
  stripMesh.receiveShadow = true;
  group.add(stripMesh);

  // Architectural Start/Finish Arch Gantry
  const gantry = new THREE.Group();
  const spanHalf = hw + 2.2;
  const clearH = 10.2;

  const towerMat = createPaperMaterial('#222436');
  const accentMat = createPaperMaterial(circuit.palette.accentNeon, {
    emissive: circuit.palette.accentNeon,
    emissiveIntensity: 0.45,
  });
  const secondaryMat = createPaperMaterial(circuit.palette.secondaryNeon, {
    emissive: circuit.palette.secondaryNeon,
    emissiveIntensity: 0.5,
  });
  const creamMat = createPaperMaterial('#F7F1E3');

  // Left & right folded architectural pylons
  const pylonGeom = new THREE.BoxGeometry(2.1, clearH + 3.0, 2.5);
  const footGeom = new THREE.BoxGeometry(2.8, 1.4, 3.2);
  const stripeGeom = new THREE.BoxGeometry(2.22, clearH + 1.4, 0.55);

  for (const side of [-1, 1]) {
    const x = side * spanHalf;
    const pylon = new THREE.Mesh(pylonGeom, towerMat);
    pylon.position.set(x, (clearH + 3.0) * 0.5, 0);
    pylon.castShadow = true;
    addPaperCutEdge(pylon, '#0F0E18', 0.45);
    gantry.add(pylon);

    const foot = new THREE.Mesh(footGeom, creamMat);
    foot.position.set(x, 0.7, 0);
    addPaperCutEdge(foot, '#181822', 0.4);
    gantry.add(foot);

    const stripe = new THREE.Mesh(stripeGeom, accentMat);
    stripe.position.set(x, (clearH + 1.6) * 0.5, 0);
    gantry.add(stripe);
  }

  // Main overhead gantry beam
  const beamW = spanHalf * 2 + 2.2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(beamW, 3.1, 2.0), towerMat);
  beam.position.set(0, clearH + 1.55, 0);
  beam.castShadow = true;
  addPaperCutEdge(beam, '#0F0E18', 0.48);
  gantry.add(beam);

  // Glowing top & bottom neon trim bars
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(beamW + 0.2, 0.28, 2.18), secondaryMat);
  trimTop.position.set(0, clearH + 3.16, 0);
  const trimBot = new THREE.Mesh(new THREE.BoxGeometry(beamW + 0.2, 0.26, 2.18), accentMat);
  trimBot.position.set(0, clearH - 0.02, 0);
  gantry.add(trimTop, trimBot);

  // Double-sided hero Start/Finish city banner
  const bannerTex = createSignTexture(
    `BRUM · ${circuit.city.toUpperCase()}`,
    `START / FINISH — ${circuit.name.toUpperCase()}`,
    {
      style: 'neon',
      bg: '#16132B',
      fg: '#FFF7E0',
      accent: circuit.palette.accentNeon,
      border: circuit.palette.secondaryNeon,
      width: 1024,
      height: 224,
    },
  );
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissive: new THREE.Color('#FFFFFF'),
    emissiveMap: bannerTex,
    emissiveIntensity: 0.42,
    roughness: 0.65,
  });

  const signPlaneGeom = new THREE.PlaneGeometry(beamW - 3.6, 2.55);
  // Facing approaching player (-Z in local space when yaw = sample.yaw)
  const frontSign = new THREE.Mesh(signPlaneGeom, bannerMat);
  frontSign.position.set(0, clearH + 1.55, -1.03);
  frontSign.rotation.y = Math.PI;
  // Facing departing / reverse view (+Z in local space)
  const rearSign = new THREE.Mesh(signPlaneGeom, bannerMat);
  rearSign.position.set(0, clearH + 1.55, 1.03);
  gantry.add(frontSign, rearSign);

  // 5-pod F1 arcade starting light bar suspended beneath the gantry beam
  const podHousing = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.85, 0.9), towerMat);
  podHousing.position.set(0, clearH - 0.52, -0.35);
  gantry.add(podHousing);

  const podBulbGeom = new THREE.CylinderGeometry(0.24, 0.24, 0.22, 10);
  podBulbGeom.rotateX(Math.PI * 0.5);
  const redBulbMat = createPaperMaterial('#FF2E2E', {
    emissive: '#FF2E2E',
    emissiveIntensity: 1.4,
  });
  const greenBulbMat = createPaperMaterial('#28F08A', {
    emissive: '#28F08A',
    emissiveIntensity: 1.3,
  });
  for (let i = 0; i < 5; i++) {
    const bulb = new THREE.Mesh(podBulbGeom, i === 2 ? greenBulbMat : redBulbMat);
    bulb.position.set((i - 2) * 1.85, clearH - 0.52, -0.82);
    gantry.add(bulb);
  }

  placeOnSpline(gantry, spline, 0, 0, 0, 0);
  group.add(gantry);

  return group;
}

/**
 * Builds structural concrete tunnel portals, ribbed ceiling roofs, and glowing LED lighting strips
 * for enclosed `circuit.tunnels` (while keeping open underpasses like Kolong Flyover Semanggi clear!).
 */
function buildTunnelStructures(
  circuit: CircuitDef,
  spline: TrackSpline,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'track-tunnels';

  for (const tz of circuit.tunnels) {
    const midS = tz.sStart <= tz.sEnd
      ? (tz.sStart + tz.sEnd) * 0.5
      : spline.wrapS(tz.sStart + (spline.length - tz.sStart + tz.sEnd) * 0.5);
    const midSample = spline.sample(midS);
    const ceilH = tz.ceilingHeight ?? 6.2;

    // Distinguish true enclosed tunnels (MRT Portal, Alun-Alun) from open bridge underpasses (Kolong Semanggi)
    const isEnclosedTunnel = midSample.surface === 'tunnel' || ceilH < 7.8;

    if (!isEnclosedTunnel) {
      buildOpenUnderpassMarkers(group, tz, spline, circuit);
      continue;
    }

    buildEnclosedTunnelShell(group, tz, spline, circuit, ceilH);
  }

  return group;
}

function buildOpenUnderpassMarkers(
  parent: THREE.Group,
  tz: TunnelZoneDef,
  spline: TrackSpline,
  circuit: CircuitDef,
): void {
  // Subtle clearance warning gantry frame right before the flyover shadow (stays well under 9.4m bridge deck!)
  const signTex = createSignTexture(tz.name.toUpperCase(), 'KURANGI KECEPATAN · HATI-HATI KOLONG', {
    style: 'warning',
    width: 640,
    height: 160,
  });
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.75,
  });
  const smp = spline.sample(tz.sStart - 4);
  const xPos = smp.halfWidth + 2.6;
  const post = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 5.4, 8),
    createPaperMaterial('#444A58'),
  );
  pole.position.y = 2.7;
  const board = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.15, 0.22), signMat);
  board.position.set(-1.1, 4.9, 0);
  post.add(pole, board);
  placeOnSpline(post, spline, tz.sStart - 4, xPos, 0, Math.PI);
  parent.add(post);

  // Subtle amber safety lights along underpass curb walls
  const lampMat = createPaperMaterial(circuit.palette.secondaryNeon, {
    emissive: circuit.palette.secondaryNeon,
    emissiveIntensity: 1.2,
  });
  const lampGeom = new THREE.BoxGeometry(0.35, 0.25, 3.2);
  for (let s = tz.sStart + 6; s < tz.sEnd - 4; s += 12) {
    const sp = spline.sample(s);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(lampGeom, lampMat);
      placeOnSpline(m, spline, s, side * (sp.halfWidth + 1.1), 0.7, 0);
      parent.add(m);
    }
  }
}

function buildEnclosedTunnelShell(
  parent: THREE.Group,
  tz: TunnelZoneDef,
  spline: TrackSpline,
  circuit: CircuitDef,
  ceilH: number,
): void {
  const len = tz.sEnd >= tz.sStart ? tz.sEnd - tz.sStart : spline.length - tz.sStart + tz.sEnd;
  const steps = Math.max(12, Math.round(len / 5.5));
  const wallExtra = 1.45;
  const roofThick = 1.15;

  const wallMat = createPaperMaterial('#6E7482', { roughness: 0.94, flatShading: false });
  const roofMat = createPaperMaterial('#484F5E', { roughness: 0.94, flatShading: false });
  const ribMat = createPaperMaterial('#353A47');
  const ledMat = createPaperMaterial('#E0F8FF', {
    emissive: circuit.palette.secondaryNeon,
    emissiveIntensity: 1.5,
  });

  // Build continuous inner wall + ceiling + outer shell ribbon along [sStart, sEnd]
  const buildShellStrip = (
    lat0: (hw: number) => number,
    y0: number,
    lat1: (hw: number) => number,
    y1: number,
    flip: boolean = false,
  ): THREE.BufferGeometry => {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = tz.sStart + (i / steps) * len;
      const smp = spline.sample(s);
      const a = spline.worldPos(s, lat0(smp.halfWidth), y0);
      const b = spline.worldPos(s, lat1(smp.halfWidth), y1);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    for (let i = 0; i < steps; i++) {
      const a0 = i * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      if (flip) idx.push(a0, b1, b0, a0, a1, b1);
      else idx.push(a0, b0, b1, a0, b1, a1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Inner left wall (facing +right)
  parent.add(
    new THREE.Mesh(
      buildShellStrip((hw) => -(hw + wallExtra), ceilH, (hw) => -(hw + wallExtra), -0.4, false),
      wallMat,
    ),
  );
  // Inner right wall (facing -right)
  parent.add(
    new THREE.Mesh(
      buildShellStrip((hw) => hw + wallExtra, -0.4, (hw) => hw + wallExtra, ceilH, false),
      wallMat,
    ),
  );
  // Inner ceiling (facing DOWN into tunnel)
  parent.add(
    new THREE.Mesh(
      buildShellStrip((hw) => -(hw + wallExtra), ceilH, (hw) => hw + wallExtra, ceilH, true),
      roofMat,
    ),
  );
  // Outer roof top cap (facing UP so it looks solid from above!)
  parent.add(
    new THREE.Mesh(
      buildShellStrip(
        (hw) => -(hw + wallExtra + 1.2),
        ceilH + roofThick,
        (hw) => hw + wallExtra + 1.2,
        ceilH + roofThick,
        false,
      ),
      createPaperMaterial('#8C949E'),
    ),
  );
  // Outer side walls
  parent.add(
    new THREE.Mesh(
      buildShellStrip(
        (hw) => -(hw + wallExtra + 1.2),
        -0.4,
        (hw) => -(hw + wallExtra + 1.2),
        ceilH + roofThick,
        false,
      ),
      wallMat,
    ),
  );
  parent.add(
    new THREE.Mesh(
      buildShellStrip(
        (hw) => hw + wallExtra + 1.2,
        ceilH + roofThick,
        (hw) => hw + wallExtra + 1.2,
        -0.4,
        false,
      ),
      wallMat,
    ),
  );

  // Overhead continuous glowing twin LED ceiling light rails (dramatic speed lines inside tunnel!)
  for (const xFrac of [-0.36, 0.36]) {
    parent.add(
      new THREE.Mesh(
        buildShellStrip(
          (hw) => hw * xFrac - 0.24,
          ceilH - 0.08,
          (hw) => hw * xFrac + 0.24,
          ceilH - 0.08,
          true,
        ),
        ledMat,
      ),
    );
  }

  // Structural interior concrete ceiling ribs every ~12m
  const ribSpacing = 12;
  for (let d = 6; d < len - 4; d += ribSpacing) {
    const s = tz.sStart + d;
    const smp = spline.sample(s);
    const ribW = (smp.halfWidth + wallExtra) * 2;
    const ribGroup = new THREE.Group();

    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(ribW, 0.45, 0.65), ribMat);
    topBeam.position.set(0, ceilH - 0.22, 0);
    ribGroup.add(topBeam);

    const colGeom = new THREE.BoxGeometry(0.55, ceilH, 0.65);
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(colGeom, ribMat);
      col.position.set(side * (smp.halfWidth + wallExtra - 0.25), ceilH * 0.5, 0);
      ribGroup.add(col);
    }

    placeOnSpline(ribGroup, spline, s, 0, 0, 0);
    parent.add(ribGroup);
  }

  // Dramatic architectural Entry & Exit Tunnel Portals with glowing city-matched signboards!
  const portalMat = createPaperMaterial('#D6D1C8');
  const warningTex = createSignTexture(tz.name.toUpperCase(), 'NYALAKAN LAMPU · GASPOL TEROWONGAN!', {
    style: 'rppj-blue',
    width: 768,
    height: 160,
  });
  const portalSignMat = new THREE.MeshStandardMaterial({
    map: warningTex,
    emissive: new THREE.Color('#FFFFFF'),
    emissiveMap: warningTex,
    emissiveIntensity: 0.32,
    roughness: 0.72,
  });

  for (const [portalS, facingYaw] of [
    [tz.sStart, Math.PI],
    [tz.sEnd, 0],
  ] as const) {
    const smp = spline.sample(portalS);
    const totalW = (smp.halfWidth + wallExtra + 1.5) * 2;
    const portal = new THREE.Group();

    // Heavy concrete lintel header
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(totalW, 2.3, 1.8), portalMat);
    lintel.position.set(0, ceilH + 1.1, 0);
    lintel.castShadow = true;
    addPaperCutEdge(lintel, '#232530', 0.42);
    portal.add(lintel);

    // Portal piers
    const pierGeom = new THREE.BoxGeometry(1.8, ceilH + 2.2, 2.1);
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(pierGeom, portalMat);
      pier.position.set(side * (smp.halfWidth + wallExtra + 0.65), (ceilH + 2.2) * 0.5 - 0.3, 0);
      addPaperCutEdge(pier, '#232530', 0.4);
      portal.add(pier);
    }

    // Glowing name plate facing approaching racers
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(totalW - 5.0, 1.65), portalSignMat);
    signBoard.position.set(0, ceilH + 1.15, facingYaw === Math.PI ? -0.94 : 0.94);
    signBoard.rotation.y = facingYaw;
    portal.add(signBoard);

    placeOnSpline(portal, spline, portalS, 0, 0, 0);
    parent.add(portal);
  }
}

/**
 * Builds the complete continuous 3D road deck ribbon, alternating curbs, raised sidewalks
 * with Indonesian tactile blocks, underside bridge support deck, physical 3D ramps
 * (kicker, mega, barrel-roll), animated Sacred & Blue Fire boost pads, Start/Finish gantry,
 * and tunnel structural roofs for any Brum circuit.
 */
export function buildTrackRoadMesh(
  circuit: CircuitDef,
  spline: TrackSpline,
): TrackRoadMeshResult {
  const group = new THREE.Group();
  group.name = `track-road-root-${circuit.id}`;

  const segments = Math.max(480, Math.ceil(spline.length / 3));

  // 1. Continuous 3D Road Deck Ribbon (asphalt, Busway BRT, cobblestone, bridge, tunnel)
  const roadMesh = buildRoadDeckAndGroups(circuit, spline, segments);
  group.add(roadMesh);

  // 2. Alternating Curbs, Wide Indonesian Sidewalks, Bridge Parapets & Underside Box-Girder Deck
  const curbsAndDeck = buildCurbsSidewalksAndUnderside(circuit, spline, segments);
  group.add(curbsAndDeck);

  // 3. Physical 3D Ramps (kicker, shortcut, mega, curved banked barrel-roll)
  const rampMeshes: THREE.Mesh[] = [];
  for (const ramp of circuit.ramps) {
    const rMesh = buildRampMesh(ramp, spline);
    rampMeshes.push(rMesh);
    group.add(rMesh);
  }

  // 4. Glowing Animated Sacred Fire & Blue Fire Boost Pads
  const boostPadMeshes: THREE.Mesh[] = [];
  const sacredTex = createBoostPadTexture('sacred');
  const blueTex = createBoostPadTexture('blue');

  const sacredMat = new THREE.MeshStandardMaterial({
    map: sacredTex,
    emissive: new THREE.Color('#FF8800'),
    emissiveMap: sacredTex,
    emissiveIntensity: 1.2,
    roughness: 0.35,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const blueMat = new THREE.MeshStandardMaterial({
    map: blueTex,
    emissive: new THREE.Color('#00E5FF'),
    emissiveMap: blueTex,
    emissiveIntensity: 1.35,
    roughness: 0.3,
    metalness: 0.15,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const sacredTick = { t: 0 };
  const blueTick = { t: 0 };

  for (const pad of circuit.boostPads) {
    const isBlue = pad.tier === 'blue';
    const bMesh = buildBoostPadMesh(
      pad,
      spline,
      isBlue ? blueTex : sacredTex,
      isBlue ? blueMat : sacredMat,
      isBlue ? -2.4 : -1.7,
      isBlue ? blueTick : sacredTick,
    );
    boostPadMeshes.push(bMesh);
    group.add(bMesh);
  }

  // 5. Checkered Start/Finish Gantry at s = 0
  group.add(buildStartFinishGantry(circuit, spline));

  // 6. Tunnel & Underpass Structural Roofs
  group.add(buildTunnelStructures(circuit, spline));

  return {
    group,
    roadMesh,
    rampMeshes,
    boostPadMeshes,
  };
}
