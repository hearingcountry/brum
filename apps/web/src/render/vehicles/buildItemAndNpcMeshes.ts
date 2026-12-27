import * as THREE from 'three';
import type { DestructibleKind, HazardKind, ItemId } from '@brum/shared';
import type { ActiveNpcVehicle } from '../../contracts';
import { createPaperMaterial } from '../materials/paperMaterials';
import { addRider, bakeStatic, createDecalSheet, partsOf, platePaint, stickerPaint, windowPaint } from './buildVehicleMesh';

/**
 * Shared ink outline material & cached textures/materials so spawning dozens of
 * item boxes, tokens, destructibles, debris, projectiles, traps, and NPCs stays
 * ultra-fast with minimal draw-call & memory overhead.
 */

let sharedInkMat: THREE.MeshBasicMaterial | null = null;
let sharedCodTex: THREE.CanvasTexture | null = null;
let sharedWarnTex: THREE.CanvasTexture | null = null;
let sharedStripeTex: THREE.CanvasTexture | null = null;
let sharedTjTex: THREE.CanvasTexture | null = null;
let sharedSuroboyoTex: THREE.CanvasTexture | null = null;
let sharedStarTex: THREE.CanvasTexture | null = null;

function getInkMat(): THREE.MeshBasicMaterial {
  if (!sharedInkMat) {
    sharedInkMat = new THREE.MeshBasicMaterial({
      color: '#141720',
      side: THREE.BackSide,
    });
  }
  return sharedInkMat;
}

function addHullOutline(
  mesh: THREE.Mesh,
  scaleX = 1.07,
  scaleY = 1.07,
  scaleZ = 1.07,
): THREE.Mesh {
  const hull = new THREE.Mesh(mesh.geometry, getInkMat());
  hull.scale.set(scaleX, scaleY, scaleZ);
  hull.castShadow = false;
  hull.receiveShadow = false;
  mesh.add(hull);
  return mesh;
}

function getPaketCodTexture(): THREE.CanvasTexture {
  if (sharedCodTex) return sharedCodTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;

  // Kraft cardboard cardstock base
  g.fillStyle = '#CFA064';
  g.fillRect(0, 0, 256, 256);

  // Subtle cardboard flap seam
  g.strokeStyle = '#9C703B';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 240, 240);

  // Iconic Indonesian red-and-white fragile parcel tape cross!
  g.fillStyle = '#E63946';
  g.fillRect(0, 108, 256, 40);
  g.fillStyle = '#FFF8F0';
  for (let x = -20; x < 280; x += 48) {
    g.beginPath();
    g.moveTo(x, 108);
    g.lineTo(x + 22, 108);
    g.lineTo(x + 6, 148);
    g.lineTo(x - 16, 148);
    g.closePath();
    g.fill();
  }

  // Shipping label patch + bold "?"
  g.fillStyle = '#FFFDF5';
  g.strokeStyle = '#141720';
  g.lineWidth = 7;
  g.fillRect(62, 54, 132, 148);
  g.strokeRect(62, 54, 132, 148);

  g.fillStyle = '#FF5C2B';
  g.font = '900 108px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', 128, 122);
  g.strokeStyle = '#141720';
  g.lineWidth = 4;
  g.strokeText('?', 128, 122);

  g.fillStyle = '#141720';
  g.font = '900 22px system-ui, sans-serif';
  g.fillText('PAKET COD', 128, 184);

  sharedCodTex = new THREE.CanvasTexture(c);
  sharedCodTex.colorSpace = THREE.SRGBColorSpace;
  return sharedCodTex;
}

function getWarningSignTexture(): THREE.CanvasTexture {
  if (sharedWarnTex) return sharedWarnTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);

  g.beginPath();
  g.moveTo(64, 10);
  g.lineTo(118, 114);
  g.lineTo(10, 114);
  g.closePath();
  g.fillStyle = '#FFD60A';
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = '#141720';
  g.stroke();

  g.fillStyle = '#141720';
  g.font = '900 68px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('!', 64, 80);

  sharedWarnTex = new THREE.CanvasTexture(c);
  sharedWarnTex.colorSpace = THREE.SRGBColorSpace;
  return sharedWarnTex;
}

function getHazardStripeTexture(): THREE.CanvasTexture {
  if (sharedStripeTex) return sharedStripeTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFD60A';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#181A22';
  for (let x = -64; x < 320; x += 64) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 10, 64);
    g.lineTo(x - 22, 64);
    g.closePath();
    g.fill();
  }
  sharedStripeTex = new THREE.CanvasTexture(c);
  sharedStripeTex.wrapS = THREE.RepeatWrapping;
  sharedStripeTex.wrapT = THREE.RepeatWrapping;
  sharedStripeTex.colorSpace = THREE.SRGBColorSpace;
  return sharedStripeTex;
}

function getStarTokenTexture(): THREE.CanvasTexture {
  if (sharedStarTex) return sharedStarTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFD60A';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#FF7B00';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);

  // Crisp 5-point star
  g.fillStyle = '#FFFDF0';
  g.strokeStyle = '#9A3412';
  g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 44 : 20;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  g.stroke();

  sharedStarTex = new THREE.CanvasTexture(c);
  sharedStarTex.colorSpace = THREE.SRGBColorSpace;
  return sharedStarTex;
}

function getBusBannerTexture(kind: 'transjakarta' | 'suroboyo-bus'): THREE.CanvasTexture {
  if (kind === 'transjakarta' && sharedTjTex) return sharedTjTex;
  if (kind === 'suroboyo-bus' && sharedSuroboyoTex) return sharedSuroboyoTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  if (kind === 'transjakarta') {
    g.fillStyle = '#0056A6';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#FFFFFF';
    g.font = '900 28px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('TRANSJAKARTA', 128, 34);
    sharedTjTex = new THREE.CanvasTexture(c);
    sharedTjTex.colorSpace = THREE.SRGBColorSpace;
    return sharedTjTex;
  }
  g.fillStyle = '#D62828';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#FFD60A';
  g.font = '900 28px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SUROBOYO BUS', 128, 34);
  sharedSuroboyoTex = new THREE.CanvasTexture(c);
  sharedSuroboyoTex.colorSpace = THREE.SRGBColorSpace;
  return sharedSuroboyoTex;
}

// ============================================================================
// 1. FLOATING PAKET COD ITEM BOX
// ============================================================================

let itemBoxGeo: THREE.BoxGeometry | null = null;
let itemBoxMat: THREE.MeshStandardMaterial | null = null;
let itemAuraGeo: THREE.TorusGeometry | null = null;
let itemAuraMat: THREE.MeshBasicMaterial | null = null;

export function createItemBoxMesh(): THREE.Group {
  const group = new THREE.Group();
  if (!itemBoxGeo) itemBoxGeo = new THREE.BoxGeometry(1.45, 1.45, 1.45);
  if (!itemBoxMat) {
    itemBoxMat = createPaperMaterial('#FFFFFF', {
      map: getPaketCodTexture(),
      emissive: '#FF8A3D',
      emissiveIntensity: 0.16,
      roughness: 0.85,
    });
  }
  if (!itemAuraGeo) itemAuraGeo = new THREE.TorusGeometry(1.18, 0.06, 6, 20);
  if (!itemAuraMat) {
    itemAuraMat = new THREE.MeshBasicMaterial({
      color: '#FFE066',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }

  const cube = addHullOutline(new THREE.Mesh(itemBoxGeo, itemBoxMat), 1.07, 1.07, 1.07);
  cube.rotation.set(0.32, 0, 0.28);
  cube.castShadow = true;
  cube.name = 'spinCube';

  const aura = new THREE.Mesh(itemAuraGeo, itemAuraMat);
  aura.rotation.x = Math.PI / 2;
  aura.position.y = -0.85;
  aura.name = 'groundRing';

  group.add(cube, aura);
  return group;
}

// ============================================================================
// 2. FLOATING ⭐ TOKEN
// ============================================================================

let tokenGeo: THREE.CylinderGeometry | null = null;
let tokenMat: THREE.MeshStandardMaterial | null = null;
let tokenRimMat: THREE.MeshStandardMaterial | null = null;

export function createTokenMesh(): THREE.Group {
  const group = new THREE.Group();
  if (!tokenGeo) {
    tokenGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.22, 6);
    tokenGeo.rotateX(Math.PI / 2);
  }
  if (!tokenMat) {
    tokenMat = createPaperMaterial('#FFD60A', {
      map: getStarTokenTexture(),
      emissive: '#FFA200',
      emissiveIntensity: 0.35,
      roughness: 0.55,
      metalness: 0.2,
    });
  }
  if (!tokenRimMat) {
    tokenRimMat = createPaperMaterial('#FF7B00', {
      emissive: '#FF7B00',
      emissiveIntensity: 0.25,
    });
  }

  const badge = addHullOutline(new THREE.Mesh(tokenGeo, [tokenRimMat, tokenMat, tokenMat]), 1.1, 1.1, 1.18);
  badge.name = 'spinBadge';
  group.add(badge);
  return group;
}

// ============================================================================
// 3. DESTRUCTIBLE STREET PROPS (Gultik, Cones, Planters, Es Degan, Barriers...)
// ============================================================================

const destructibleMaterials: Record<string, THREE.MeshStandardMaterial> = {};
function getCachedMat(key: string, color: string, opts?: Parameters<typeof createPaperMaterial>[1]): THREE.MeshStandardMaterial {
  if (!destructibleMaterials[key]) {
    destructibleMaterials[key] = createPaperMaterial(color, opts);
  }
  return destructibleMaterials[key]!;
}

export function createDestructibleMesh(kind: DestructibleKind): THREE.Group {
  const group = new THREE.Group();

  switch (kind) {
    case 'gultik-stools': {
      // Iconic stacked red & blue Indonesian plastic stools!
      const redMat = getCachedMat('stool-red', '#E63946');
      const blueMat = getCachedMat('stool-blue', '#1D70B8');
      const seatGeo = new THREE.BoxGeometry(0.56, 0.1, 0.56);
      const legGeo = new THREE.CylinderGeometry(0.04, 0.03, 0.52, 6);
      for (let stack = 0; stack < 2; stack++) {
        const yOff = stack * 0.22;
        const mat = stack === 0 ? redMat : blueMat;
        const seat = addHullOutline(new THREE.Mesh(seatGeo, mat), 1.09, 1.25, 1.09);
        seat.position.y = 0.52 + yOff;
        seat.rotation.y = stack * 0.22;
        group.add(seat);
        if (stack === 0) {
          for (const [lx, lz] of [
            [-0.2, -0.2],
            [0.2, -0.2],
            [-0.2, 0.2],
            [0.2, 0.2],
          ] as const) {
            const leg = new THREE.Mesh(legGeo, mat);
            leg.position.set(lx, 0.26, lz);
            group.add(leg);
          }
        }
      }
      break;
    }

    case 'cones': {
      const orangeMat = getCachedMat('cone-orange', '#FF5C00');
      const whiteMat = getCachedMat('cone-white', '#FFFFFF', { emissive: '#FFFFFF', emissiveIntensity: 0.12 });
      const baseMat = getCachedMat('cone-base', '#1C1F26');

      const base = addHullOutline(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.62), baseMat), 1.08, 1.2, 1.08);
      base.position.y = 0.05;
      const body = addHullOutline(new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.85, 10), orangeMat), 1.1, 1.06, 1.1);
      body.position.y = 0.48;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.18, 10), whiteMat);
      band.position.y = 0.52;
      group.add(base, body, band);
      break;
    }

    case 'planters': {
      const potMat = getCachedMat('planter-pot', '#C7B8A1');
      const leafMatA = getCachedMat('planter-leaf-a', '#2D9348');
      const leafMatB = getCachedMat('planter-leaf-b', '#52B788');
      const pot = addHullOutline(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.56, 0.72), potMat), 1.06, 1.09, 1.08);
      pot.position.y = 0.28;
      const bush1 = addHullOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), leafMatA), 1.09, 1.09, 1.09);
      bush1.position.set(-0.22, 0.84, 0);
      const bush2 = addHullOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), leafMatB), 1.09, 1.09, 1.09);
      bush2.position.set(0.26, 0.78, 0.05);
      group.add(pot, bush1, bush2);
      break;
    }

    case 'es-degan': {
      // Fresh green young coconut mound (Surabaya heat cooler!)
      const crateMat = getCachedMat('degan-crate', '#B07D4F');
      const cocoMat = getCachedMat('degan-coco', '#4CAF50', { emissive: '#22C55E', emissiveIntensity: 0.14 });
      const strawMat = getCachedMat('degan-straw', '#FF4D8D');

      const crate = addHullOutline(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.95), crateMat), 1.07, 1.12, 1.07);
      crate.position.y = 0.18;
      group.add(crate);
      const cocoGeo = new THREE.SphereGeometry(0.24, 9, 8);
      for (const [cx, cy, cz] of [
        [-0.22, 0.52, -0.18],
        [0.22, 0.52, -0.18],
        [-0.18, 0.52, 0.22],
        [0.22, 0.52, 0.2],
        [0, 0.84, 0],
      ] as const) {
        const coco = addHullOutline(new THREE.Mesh(cocoGeo, cocoMat), 1.1, 1.1, 1.1);
        coco.position.set(cx, cy, cz);
        group.add(coco);
      }
      const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), strawMat);
      straw.position.set(0.06, 1.14, 0);
      straw.rotation.z = -0.25;
      group.add(straw);
      break;
    }

    case 'galian-barriers': {
      const stripeMat = getCachedMat('galian-stripe', '#FFFFFF', { map: getHazardStripeTexture() });
      const legMat = getCachedMat('galian-leg', '#333844');
      const board = addHullOutline(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.46, 0.14), stripeMat), 1.05, 1.1, 1.25);
      board.position.y = 0.82;
      group.add(board);
      const legGeo = new THREE.BoxGeometry(0.12, 1.02, 0.12);
      for (const lx of [-0.58, 0.58]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(lx, 0.5, 0);
        group.add(leg);
      }
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 6),
        new THREE.MeshBasicMaterial({ color: '#FF9500' }),
      );
      beacon.position.set(0, 1.15, 0);
      group.add(beacon);
      break;
    }

    case 'cafe-tables': {
      const clothMat = getCachedMat('cafe-cloth', '#FFF4E0');
      const legMat = getCachedMat('cafe-leg', '#3E2F28');
      const cupMat = getCachedMat('cafe-cup', '#00E5FF');
      const top = addHullOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 12), clothMat), 1.08, 1.2, 1.08);
      top.position.y = 0.84;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.82, 8), legMat);
      pole.position.y = 0.41;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 10), legMat);
      base.position.y = 0.04;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.18, 8), cupMat);
      cup.position.set(0.14, 0.99, 0.06);
      group.add(top, pole, base, cup);
      break;
    }

    case 'plastic-bottles': {
      const tealMat = getCachedMat('bot-teal', '#38BDF8', { transparent: true, opacity: 0.88 });
      const orangeMat = getCachedMat('bot-orange', '#FB923C', { transparent: true, opacity: 0.88 });
      const capMat = getCachedMat('bot-cap', '#E63946');
      const bodyGeo = new THREE.CylinderGeometry(0.12, 0.14, 0.52, 8);
      const capGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.09, 8);
      for (const [bx, bz, isTeal] of [
        [-0.22, -0.1, true],
        [0.2, 0.12, false],
        [0, -0.22, true],
      ] as const) {
        const bot = addHullOutline(new THREE.Mesh(bodyGeo, isTeal ? tealMat : orangeMat), 1.12, 1.08, 1.12);
        bot.position.set(bx, 0.26, bz);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.set(bx, 0.56, bz);
        group.add(bot, cap);
      }
      break;
    }
  }

  return group;
}

let debrisBoxGeo: THREE.BoxGeometry | null = null;
let debrisSphereGeo: THREE.DodecahedronGeometry | null = null;

export function createDebrisMesh(kind: DestructibleKind, color: string): THREE.Mesh {
  if (!debrisBoxGeo) debrisBoxGeo = new THREE.BoxGeometry(0.42, 0.24, 0.42);
  if (!debrisSphereGeo) debrisSphereGeo = new THREE.DodecahedronGeometry(0.24, 0);

  const geo = kind === 'es-degan' || kind === 'planters' ? debrisSphereGeo : debrisBoxGeo;
  const mat = getCachedMat(`debris-${color}`, color);
  const mesh = new THREE.Mesh(geo, mat);
  addHullOutline(mesh, 1.14, 1.18, 1.14);
  return mesh;
}

// ============================================================================
// 4. ROAD HAZARDS (Pothole, Polisi Tidur, Angkot Ngetem, Pak Ogah, Puddle)
// ============================================================================

export function createHazardMesh(
  kind: HazardKind,
  width: number,
  length: number,
): THREE.Group {
  const group = new THREE.Group();
  group.userData.hazardKind = kind;

  switch (kind) {
    case 'pothole': {
      // Cracked jagged dark pit + floating yellow "!" warning sign!
      const pitGeo = new THREE.CylinderGeometry(Math.max(1.1, width * 0.48), Math.max(1.2, width * 0.52), 0.08, 9);
      const pitMat = getCachedMat('haz-pit', '#12131A', { roughness: 0.98 });
      const rimMat = getCachedMat('haz-pit-rim', '#5A5550');
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(1.0, width * 0.44), Math.max(1.3, width * 0.58), 9),
        rimMat,
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.04;
      const pit = new THREE.Mesh(pitGeo, pitMat);
      pit.position.y = 0.02;
      group.add(rim, pit);

      // Floating "!" warning triangle sign beside the pit
      const signGroup = new THREE.Group();
      signGroup.name = 'bobWarn';
      signGroup.position.set(0, 1.55, 0);
      const signMat = new THREE.MeshBasicMaterial({
        map: getWarningSignTexture(),
        transparent: true,
        side: THREE.DoubleSide,
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), signMat);
      signGroup.add(sign);
      group.add(signGroup);
      break;
    }

    case 'polisi-tidur': {
      // Rounded yellow-and-black striped Indonesian speed bump!
      const stripeTex = getHazardStripeTexture().clone();
      stripeTex.repeat.set(Math.max(2, Math.round(width / 2.2)), 1);
      stripeTex.needsUpdate = true;
      const bumpGeo = new THREE.CylinderGeometry(0.28, 0.36, Math.max(3, width), 10, 1, false, 0, Math.PI);
      bumpGeo.rotateZ(Math.PI / 2);
      const bumpMat = createPaperMaterial('#FFFFFF', { map: stripeTex, roughness: 0.88 });
      const bump = addHullOutline(new THREE.Mesh(bumpGeo, bumpMat), 1.01, 1.12, 1.08);
      bump.scale.set(1, 0.85, Math.max(1, length / 1.6));
      bump.position.y = 0.02;
      group.add(bump);
      break;
    }

    case 'angkot-ngetem': {
      // Stationary faded angkot parked aggressively with blinking hazards!
      const npcAngkot = createNpcVehicleMesh('angkot-npc', '#2B80B8');
      group.add(npcAngkot);

      const blinkMat = new THREE.MeshBasicMaterial({ color: '#FF9F0A' });
      const blinkGroup = new THREE.Group();
      blinkGroup.name = 'hazardBlinkers';
      const bGeo = new THREE.SphereGeometry(0.2, 8, 6);
      for (const [bx, bz] of [
        [-0.86, 1.85],
        [0.86, 1.85],
        [-0.86, -1.85],
        [0.86, -1.85],
      ] as const) {
        const b = new THREE.Mesh(bGeo, blinkMat);
        b.position.set(bx, 0.92, bz);
        blinkGroup.add(b);
      }
      group.add(blinkGroup);
      break;
    }

    case 'pak-ogah': {
      // Traffic cone + animated neon-yellow stop flag post!
      const cone = createDestructibleMesh('cones');
      cone.scale.setScalar(1.35);
      group.add(cone);

      const polePivot = new THREE.Group();
      polePivot.name = 'waveFlag';
      polePivot.position.set(0, 0.95, 0);
      const pole = addHullOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), getCachedMat('ogah-pole', '#6E4B2B')),
        1.15,
        1.03,
        1.15,
      );
      pole.position.y = 0.65;
      const flag = addHullOutline(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.56, 0.06),
          getCachedMat('ogah-flag', '#FFE000', { emissive: '#FF8C00', emissiveIntensity: 0.25 }),
        ),
        1.06,
        1.1,
        1.5,
      );
      flag.position.set(0.48, 1.18, 0);
      polePivot.add(pole, flag);
      group.add(polePivot);
      break;
    }

    case 'flood-puddle': {
      // Shimmering glossy turquoise-blue Jakarta/Surabaya flood puddle with ripple!
      const puddleMat = new THREE.MeshStandardMaterial({
        color: '#22B8CF',
        emissive: '#0B7285',
        emissiveIntensity: 0.25,
        roughness: 0.14,
        metalness: 0.55,
        transparent: true,
        opacity: 0.76,
      });
      const puddleGeo = new THREE.CircleGeometry(1, 18);
      puddleGeo.rotateX(-Math.PI / 2);
      const puddle = new THREE.Mesh(puddleGeo, puddleMat);
      puddle.scale.set(Math.max(1.5, width * 0.52), 1, Math.max(2.0, length * 0.48));
      puddle.position.y = 0.05;
      group.add(puddle);

      const rippleMat = new THREE.MeshBasicMaterial({
        color: '#A5F3FC',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ripple = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 18), rippleMat);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.07;
      ripple.name = 'puddleRipple';
      ripple.userData.baseScaleX = Math.max(1.2, width * 0.44);
      ripple.userData.baseScaleZ = Math.max(1.6, length * 0.4);
      group.add(ripple);
      break;
    }
  }

  return group;
}

// ============================================================================
// 5. BATTLE PROJECTILES & TRAPS
// ============================================================================

export function createProjectileMesh(itemId: ItemId, juiced: boolean): THREE.Group {
  const group = new THREE.Group();
  const s = juiced ? 1.32 : 1.0;

  if (itemId === 'gas-melon') {
    // ICONIC BRIGHT-GREEN TABUNG GAS MELON 3KG WITH FIERY ROCKET TAIL!
    const melonMat = getCachedMat('gas-melon-green', '#22C55E', {
      emissive: '#16A34A',
      emissiveIntensity: 0.28,
      roughness: 0.45,
    });
    const collarMat = getCachedMat('gas-melon-collar', '#FACC15');
    const brassMat = getCachedMat('gas-melon-brass', '#EAB308', { foil: true });

    const body = addHullOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.72, 14), melonMat), 1.09, 1.07, 1.09);
    body.rotation.x = Math.PI / 2;
    const capF = addHullOutline(new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 8), melonMat), 1.09, 1.09, 1.09);
    capF.position.z = 0.34;
    const capR = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 8), melonMat);
    capR.position.z = -0.34;
    const collar = addHullOutline(new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 6, 12), collarMat), 1.15, 1.15, 1.15);
    collar.position.z = 0.76;
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.24, 8), brassMat);
    valve.rotation.x = Math.PI / 2;
    valve.position.z = 0.78;

    // Fiery rocket tail pointing -Z
    const tailGeo = new THREE.ConeGeometry(0.36, 1.45, 8, 1, true);
    tailGeo.rotateX(-Math.PI / 2);
    tailGeo.translate(0, 0, -1.25);
    const tail = new THREE.Mesh(
      tailGeo,
      new THREE.MeshBasicMaterial({
        color: juiced ? '#00F0FF' : '#FF6B00',
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    tail.name = 'rocketTail';
    group.add(body, capF, capR, collar, valve, tail);
  } else if (itemId === 'tahu-bulat-shot') {
    // Bouncing golden crispy Tahu Bulat shot!
    const tahuMat = getCachedMat('proj-tahu', '#FFB703', {
      emissive: '#FF7B00',
      emissiveIntensity: 0.35,
    });
    const sphere = addHullOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 1), tahuMat), 1.1, 1.1, 1.1);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.07, 6, 16),
      new THREE.MeshBasicMaterial({ color: '#FF5C2B', transparent: true, opacity: 0.82 }),
    );
    ring.name = 'spinRing';
    group.add(sphere, ring);
  } else if (itemId === 'emak-curse') {
    // Swooping holographic pink/gold Emak-Emak rocket!
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#FF3E7F',
      transparent: true,
      opacity: 0.88,
    });
    const nose = addHullOutline(new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.7, 8), coreMat), 1.09, 1.06, 1.09);
    nose.rotation.x = Math.PI / 2;
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.09, 8, 18),
      new THREE.MeshBasicMaterial({ color: '#FFBF00', blending: THREE.AdditiveBlending, transparent: true, opacity: 0.9 }),
    );
    halo.name = 'spinRing';
    group.add(nose, halo);
  } else {
    // Telolet Basuri / generic sonic wave projectile
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.14, 8, 20),
      new THREE.MeshBasicMaterial({
        color: '#EC4899',
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  if (juiced) {
    const gacorRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.06, 6, 18),
      new THREE.MeshBasicMaterial({
        color: '#FFD60A',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
      }),
    );
    gacorRing.rotation.x = Math.PI / 2;
    group.add(gacorRing);
  }

  group.scale.setScalar(s);
  return group;
}

export function createTrapMesh(kind: 'jukir-gaib' | 'oil-slick', radius: number): THREE.Group {
  const group = new THREE.Group();
  group.userData.trapKind = kind;

  if (kind === 'jukir-gaib') {
    // Juru Parkir Gaib: Glowing neon-orange safety vest + whistle + pulsing trap ring!
    const vestMat = getCachedMat('jukir-vest', '#FF6B00', {
      emissive: '#FF5400',
      emissiveIntensity: 0.35,
    });
    const stripMat = getCachedMat('jukir-strip', '#D9F99D', {
      emissive: '#BEF264',
      emissiveIntensity: 0.55,
    });
    const silverMat = getCachedMat('jukir-whistle', '#E2E8F0', { foil: true });

    const avatar = new THREE.Group();
    avatar.name = 'jukirFloat';
    avatar.position.y = 0.85;

    const vest = addHullOutline(new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.96, 0.42), vestMat), 1.08, 1.07, 1.12);
    const strip1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.46), stripMat);
    strip1.position.y = 0.15;
    const strip2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.46), stripMat);
    strip2.position.y = -0.18;

    // Silver pea-whistle floating at top
    const whistle = addHullOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 10), silverMat), 1.14, 1.1, 1.14);
    whistle.rotation.z = Math.PI / 2;
    whistle.position.set(0, 0.74, 0.12);

    avatar.add(vest, strip1, strip2, whistle);
    group.add(avatar);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.9, radius * 0.72), Math.max(1.2, radius * 0.92), 20),
      new THREE.MeshBasicMaterial({
        color: '#FF7B00',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.name = 'trapRing';
    group.add(ring);
  } else {
    // Sizzling dark-iridescent oil slick with comic bubbles!
    const oilMat = new THREE.MeshStandardMaterial({
      color: '#1A1128',
      emissive: '#5B21B6',
      emissiveIntensity: 0.25,
      roughness: 0.1,
      metalness: 0.75,
      transparent: true,
      opacity: 0.88,
    });
    const slick = new THREE.Mesh(new THREE.CircleGeometry(Math.max(1.4, radius), 18), oilMat);
    slick.rotation.x = -Math.PI / 2;
    slick.position.y = 0.05;
    group.add(slick);

    const bubGeo = new THREE.SphereGeometry(0.16, 8, 6);
    const bubMat = getCachedMat('oil-bub', '#A855F7', { emissive: '#7E22CE', emissiveIntensity: 0.4 });
    for (const [bx, bz] of [
      [-0.5, 0.4],
      [0.6, -0.3],
      [0.1, 0.7],
    ] as const) {
      const b = new THREE.Mesh(bubGeo, bubMat);
      b.position.set(bx, 0.14, bz);
      group.add(b);
    }
  }

  return group;
}

// ============================================================================
// 6. NPC TRAFFIC VEHICLES (TransJakarta, Suroboyo Bus, Angkot, Ojol)
// ============================================================================

/** One baked prototype per kind/colour: clones share geometry and materials. */
const npcPrototypes = new Map<string, THREE.Group>();

export function createNpcVehicleMesh(
  kind: ActiveNpcVehicle['kind'],
  color?: string,
): THREE.Group {
  const key = `${kind}|${color ?? ''}`;
  let proto = npcPrototypes.get(key);
  if (!proto) npcPrototypes.set(key, (proto = buildNpcPrototype(kind, color)));
  const group = proto.clone();
  group.userData.wheels = group.children.filter((c) => c.name === 'wheel');
  return group;
}

function buildNpcPrototype(kind: ActiveNpcVehicle['kind'], color?: string): THREE.Group {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const p = partsOf(group);
  const decals = createDecalSheet();

  const darkTireMat = getCachedMat('npc-tire', '#1A1D24');
  const rimMat = getCachedMat('npc-rim', '#CBD5E1');
  const glassMat = getCachedMat('npc-glass', '#1F3654', { foil: true, roughness: 0.22 });
  const trimMat = getCachedMat('npc-trim', '#20242C');
  const amberMat = getCachedMat('npc-amber', '#FF9F1C');
  const headMat = new THREE.MeshBasicMaterial({ color: '#FFF7CC' });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#FF2A2A' });

  const addNpcWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const wg = new THREE.Group();
    wg.name = 'wheel';
    wg.position.set(x, y, z);
    const part = partsOf(wg);
    const drum = (radius: number, len: number) => new THREE.CylinderGeometry(radius, radius, len, 16).rotateZ(Math.PI / 2);
    part.put(drum(r, w), darkTireMat, 0, 0, 0);
    part.put(drum(r * 0.6, w + 0.02), rimMat, 0, 0, 0);
    part.box(trimMat, w + 0.04, r * 0.16, r * 0.9, 0, 0, 0);
    bakeStatic(wg, new Set(), 'wheel');
    for (const part of wg.children) part.castShadow = false; // traffic wheels: not worth a shadow call each
    group.add(wg);
    wheels.push(wg);
  };

  if (kind === 'transjakarta' || kind === 'suroboyo-bus') {
    const isTJ = kind === 'transjakarta';
    const primaryMat = getCachedMat(`bus-${kind}-${color ?? 'def'}`, color ?? (isTJ ? '#0062B8' : '#D62828'));
    const secondaryMat = getCachedMat(`bus-sec-${kind}`, isTJ ? '#F8FAFC' : '#FFD60A');
    const acMat = getCachedMat('bus-ac', '#E2E8F0');

    // Long BRT Bus Hull (2.5m wide x 3.0m tall x 9.6m long)
    const lower = addHullOutline(p.soft(primaryMat, 2.55, 1.35, 9.6, 0.14, 0, 1.08, 0), 1.03, 1.04, 1.015);
    addHullOutline(p.soft(secondaryMat, 2.52, 1.42, 9.5, 0.2, 0, 2.42, 0), 1.03, 1.04, 1.015);
    lower.castShadow = true;
    p.box(glassMat, 2.58, 0.92, 8.6, 0, 2.38, 0.1);
    p.box(glassMat, 2.26, 1.1, 0.14, 0, 2.32, 4.76);
    for (const z of [1.6, -1.8]) addHullOutline(p.soft(acMat, 1.65, 0.34, 2.4, 0.1, 0, 3.26, z), 1.05, 1.15, 1.04);

    const front = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.42), new THREE.MeshBasicMaterial({ map: getBusBannerTexture(kind) }));
    front.position.set(0, 2.94, 4.82);
    group.add(front);

    // Rear: route board, passenger window, engine louvres, lamp stacks, bumper
    p.soft(trimMat, 1.74, 0.34, 0.1, 0.04, 0, 2.94, -4.74);
    decals.add(group, 1.6, 0.26, 0, 2.94, -4.8, stickerPaint([isTJ ? '1  BLOK M – KOTA' : 'R1  PURABAYA – PERAK'], '#10131A', '#FFC83D', '#10131A'));
    decals.add(group, 1.86, 0.68, 0, 2.3, -4.76, windowPaint([[0.18, 'hijab'], [0.42, 'hair'], [0.64, 'cap'], [0.84, 'hair']]));
    decals.add(group, 1.3, 0.24, 0, 1.55, -4.81, stickerPaint([isTJ ? 'transjakarta' : 'SUROBOYO BUS'], '#F8FAFC', isTJ ? '#0062B8' : '#D62828'));
    p.soft(trimMat, 1.5, 0.6, 0.06, 0.025, 0, 1.03, -4.8);
    for (let i = 0; i < 6; i++) p.box(rimMat, 1.38, 0.03, 0.04, 0, 0.83 + i * 0.08, -4.83);
    p.soft(trimMat, 2.6, 0.26, 0.22, 0.08, 0, 0.5, -4.8);
    decals.add(group, 0.62, 0.2, 0, 0.5, -4.92, platePaint(isTJ ? 'B 7001 TGJ' : 'L 7001 UE', 'yellow'));
    for (const s of [-1, 1]) {
      p.box(headMat, 0.42, 0.24, 0.12, s * 0.92, 0.92, 4.82);
      p.soft(trimMat, 0.32, 0.86, 0.08, 0.035, s * 1.02, 1.18, -4.78);
      p.box(tailMat, 0.22, 0.36, 0.05, s * 1.02, 1.36, -4.83);
      p.box(amberMat, 0.22, 0.2, 0.05, s * 1.02, 1.05, -4.83);
      p.box(rimMat, 0.22, 0.14, 0.05, s * 1.02, 0.86, -4.83);
      p.box(trimMat, 0.46, 0.34, 0.04, s * 1.0, 0.28, -3.62);
    }

    for (const [wx, wz] of [
      [-1.24, 3.1],
      [1.24, 3.1],
      [-1.24, -2.9],
      [1.24, -2.9],
    ] as const) {
      addNpcWheel(wx, 0.52, wz, 0.52, 0.36);
    }
  } else if (kind === 'angkot-npc') {
    const bodyMat = getCachedMat(`npc-angkot-${color ?? '#0096C7'}`, color ?? '#0096C7');
    const roofMat = getCachedMat('npc-angkot-roof', '#FFD60A');
    const hull = addHullOutline(p.soft(bodyMat, 1.82, 1.52, 3.7, 0.16, 0, 1.06, 0), 1.04, 1.04, 1.03);
    hull.castShadow = true;
    addHullOutline(p.soft(roofMat, 1.76, 0.18, 3.55, 0.08, 0, 1.9, 0), 1.04, 1.18, 1.03);
    p.box(glassMat, 1.86, 0.52, 2.85, 0, 1.44, 0.08);
    p.box(glassMat, 1.58, 0.52, 0.1, 0, 1.44, 1.86);
    decals.add(group, 1.3, 0.46, 0, 1.44, -1.856, windowPaint([[0.3, 'hijab'], [0.7, 'cap']], 'DOA IBU'));
    decals.add(group, 0.9, 0.16, 0, 1.8, -1.87, stickerPaint(['LYN · TRAYEK KOTA'], '#FFCB2B', '#151924'));
    decals.add(group, 0.56, 0.18, 0, 0.66, -1.856, platePaint('N 1208 UA', 'yellow'));
    p.box(trimMat, 1.4, 0.02, 0.02, 0, 1.08, -1.85);
    p.soft(trimMat, 1.88, 0.2, 0.22, 0.07, 0, 0.42, -1.82);
    for (const s of [-1, 1]) {
      p.box(headMat, 0.24, 0.16, 0.1, s * 0.62, 0.78, 1.87);
      p.soft(trimMat, 0.19, 0.44, 0.08, 0.035, s * 0.72, 0.9, -1.82);
      p.box(tailMat, 0.13, 0.22, 0.05, s * 0.72, 0.98, -1.87);
      p.box(amberMat, 0.13, 0.12, 0.05, s * 0.72, 0.78, -1.87);
      p.box(trimMat, 0.28, 0.24, 0.035, s * 0.8, 0.22, -1.56);
    }
    for (const [wx, wz] of [
      [-0.88, 1.1],
      [0.88, 1.1],
      [-0.88, -1.1],
      [0.88, -1.1],
    ] as const) {
      addNpcWheel(wx, 0.34, wz, 0.34, 0.24);
    }
  } else {
    // ojol-npc: nimble green Ojol traffic scooter
    const greenMat = getCachedMat('npc-ojol-green', color ?? '#00AA13');
    const darkMat = getCachedMat('npc-ojol-dark', '#1F242C');
    p.soft(darkMat, 0.32, 0.34, 1.0, 0.1, 0, 0.55, 0);
    p.soft(greenMat, 0.44, 0.5, 0.3, 0.13, 0, 0.98, 0.66).rotation.x = 0.2;
    p.soft(greenMat, 0.34, 0.26, 0.85, 0.11, 0, 0.76, -0.55);
    p.soft(darkMat, 0.32, 0.12, 0.9, 0.055, 0, 0.89, -0.3);
    p.rod(rimMat, 0.035, [0, 0.32, 0.8], [0, 1.15, 0.6]);
    p.rod(darkMat, 0.035, [-0.42, 1.16, 0.56], [0.42, 1.16, 0.56]);
    addRider(group, {
      jacket: greenMat,
      pants: getCachedMat('npc-ojol-pants', '#2B3040'),
      helmet: greenMat,
      trim: getCachedMat('npc-ojol-lime', '#B0FA28'),
      skin: getCachedMat('npc-skin', '#C98D62'),
      dark: darkMat,
    });
    addHullOutline(p.soft(greenMat, 0.52, 0.42, 0.42, 0.06, 0, 1.15, -0.78), 1.06, 1.06, 1.06);
    p.soft(darkMat, 0.55, 0.09, 0.45, 0.035, 0, 1.38, -0.78);
    decals.add(group, 0.44, 0.17, 0, 1.17, -1.01, stickerPaint(['ANTAR CEPAT'], '#00AA13', '#FFFFFF', '#B6FF2E'));
    decals.add(group, 0.36, 0.13, 0, 0.6, -1.09, platePaint('B 3112 TRF', 'white'));
    p.box(tailMat, 0.16, 0.09, 0.05, 0, 0.77, -1.04);
    addNpcWheel(0, 0.32, 0.78, 0.32, 0.13);
    addNpcWheel(0, 0.32, -0.72, 0.32, 0.16);
  }

  bakeStatic(group, new Set(wheels));
  return group;
}
