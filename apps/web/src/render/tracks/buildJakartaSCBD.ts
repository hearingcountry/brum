import * as THREE from 'three';
import type { CircuitDef, TrackSpline, WeatherId } from '@brum/shared';
import type { PopUpPiece, WorldTrackBuild } from '../../contracts';
import {
  addPaperCutEdge,
  createBakedToonMesh,
  createBillboardSliceTexture,
  createPaperMaterial,
  createSignTexture,
  createSkyscraperFacadeTexture,
  getPaperGrainTexture,
  isSharedTexture,
} from '../materials/paperMaterials';
import {
  buildSlottedCrossTree,
  buildTrackRoadMesh,
  placeOnSpline,
} from './trackGeometry';

const BILLBOARDS_JKT = '/assets/art/billboards-sheet.jpg';
const BILLBOARDS_SBY = '/assets/art/billboards-surabaya.jpg';

/** Deterministic PRNG for repeatable skyline & palm layout. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Checks whether world point (x, z) maintains at least `clearance` meters from every road edge
 * across the entire spline (preventing filler skyscrapers or trees from intruding on any sector).
 */
function buildTrackClearanceChecker(spline: TrackSpline): (x: number, z: number, extraMargin: number) => boolean {
  const step = 4;
  const pts: Array<{ x: number; z: number; hw: number }> = [];
  for (let i = 0; i < spline.sampleCount; i += step) {
    const s = spline.samples[i]!;
    pts.push({ x: s.pos.x, z: s.pos.z, hw: s.halfWidth });
  }
  return (x: number, z: number, extraMargin: number): boolean => {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const dx = x - p.x;
      const dz = z - p.z;
      const minR = p.hw + extraMargin;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    return true;
  };
}

/**
 * Procedural realistic Jakarta urban city terrain texture (warm concrete plazas, subtle sidewalk blocks,
 * tarmac access lanes, and tropical park grass patches — zero board-game fold lines!).
 */
function createDioramaGroundTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = seededRandom(20260419);
    // Warm sunlit urban concrete base
    ctx.fillStyle = '#6A6D70';
    ctx.fillRect(0, 0, size, size);

    const cell = 128;
    const urbanBlocks = ['#737678', '#666A6F', '#7B7973', '#60646B', '#6E7275'];
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const bx = x / cell;
        const by = y / cell;
        const isPark = (bx + by * 3) % 5 === 0;
        if (isPark) {
          // Landscaped tropical park lawn with concrete walkway border
          ctx.fillStyle = '#82807A';
          ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          ctx.fillStyle = '#4B7847';
          ctx.fillRect(x + 12, y + 12, cell - 24, cell - 24);
          ctx.fillStyle = '#5A8B52';
          ctx.fillRect(x + 20, y + 20, cell - 40, cell - 40);
        } else {
          // Sunlit concrete plaza block with subtle sidewalk trim
          ctx.fillStyle = '#87857E';
          ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          ctx.fillStyle = urbanBlocks[(bx * 3 + by * 5) % urbanBlocks.length]!;
          ctx.fillRect(x + 9, y + 9, cell - 18, cell - 18);

          // Subtle architectural plaza tile lines inside block
          ctx.strokeStyle = 'rgba(255, 250, 240, 0.06)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 24, y + 24, cell - 48, cell - 48);
        }
      }
    }

    // Subtle organic surface micro-variation across concrete & grass
    for (let i = 0; i < 3200; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const r = 1.5 + rand() * 3.5;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 252, 244, 0.03)' : 'rgba(20, 22, 26, 0.04)';
      ctx.fillRect(gx, gy, r, r);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 13);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Vertex-deformed matte cardstock diorama base that cleanly dips below the sunken MRT tunnel
 * (s=1670..1830, y=-2.6m) so terrain never clips through subterranean track sections.
 */
function buildDioramaGround(spline: TrackSpline): THREE.Mesh {
  const width = 1280;
  const depth = 1380;
  const geom = new THREE.PlaneGeometry(width, depth, 92, 98);
  geom.rotateX(-Math.PI * 0.5);

  const centerX = -25;
  const centerZ = -85;
  geom.translate(centerX, -0.36, centerZ);

  // Collect sunken spline samples (y < -0.05) to carve a clean depression around the MRT tunnel
  const sunkenPts: Array<{ x: number; y: number; z: number; hw: number }> = [];
  for (let i = 0; i < spline.sampleCount; i += 2) {
    const smp = spline.samples[i]!;
    if (smp.pos.y < -0.05) {
      sunkenPts.push({ x: smp.pos.x, y: smp.pos.y, z: smp.pos.z, hw: smp.halfWidth });
    }
  }

  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vz = pos.getZ(i);
    let vy = -0.36;

    for (let k = 0; k < sunkenPts.length; k++) {
      const sp = sunkenPts[k]!;
      const d = Math.hypot(vx - sp.x, vz - sp.z);
      const innerR = sp.hw + 8;
      const outerR = sp.hw + 26;
      if (d < outerR) {
        const t = d <= innerR ? 1 : 1 - (d - innerR) / (outerR - innerR);
        const smooth = t * t * (3 - 2 * t);
        const targetY = sp.y - 1.15;
        vy = Math.min(vy, -0.36 + (targetY - -0.36) * smooth);
      }
    }
    pos.setY(i, vy);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();

  const groundTex = createDioramaGroundTexture();
  const mat = createPaperMaterial('#FFFFFF', {
    map: groundTex,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.36,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'jakarta-diorama-ground';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Helper to create a crisp Comic Pop-Up Billboard structure backed by Nano Banana art.
 */
function buildNanoBananaBillboard(
  sheetUrl: string,
  col: number,
  row: number,
  headline: string,
  subline: string,
  boardW: number,
  boardH: number,
  poleH: number,
  frameColor: string = '#1F2233',
): THREE.Group {
  const group = new THREE.Group();

  const tex = createBillboardSliceTexture(sheetUrl, col, row, 2, 2, headline, subline);
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color('#FFFFFF'),
    emissiveMap: tex,
    emissiveIntensity: 0.42,
    roughness: 0.55,
    metalness: 0.05,
  });
  const steelMat = createPaperMaterial(frameColor);
  const lampMat = createPaperMaterial('#FFE9B8', {
    emissive: '#FFD07A',
    emissiveIntensity: 1.4,
  });

  // Twin steel legs
  const legGeom = new THREE.BoxGeometry(0.65, poleH + boardH * 0.5, 0.65);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeom, steelMat);
    leg.position.set(side * (boardW * 0.34), (poleH + boardH * 0.5) * 0.5, -0.35);
    leg.castShadow = true;
    addPaperCutEdge(leg, '#0E0D16', 0.45);
    group.add(leg);
  }

  // Backing cardstock panel box
  const backing = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.7, boardH + 0.7, 0.55), steelMat);
  backing.position.set(0, poleH + boardH * 0.5, -0.1);
  backing.castShadow = true;
  addPaperCutEdge(backing, '#0D0C14', 0.55);
  group.add(backing);

  // Art panel on front (+Z)
  const face = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), faceMat);
  face.position.set(0, poleH + boardH * 0.5, 0.2);
  group.add(face);

  // Overhanging spotlight hoods
  for (let i = -1; i <= 1; i++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.3), steelMat);
    arm.position.set(i * (boardW * 0.3), poleH + boardH + 0.35, 0.6);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.35), lampMat);
    bulb.position.set(i * (boardW * 0.3), poleH + boardH + 0.25, 1.15);
    group.add(arm, bulb);
  }

  return group;
}

/**
 * Scales BoxGeometry side UVs proportionally to real-world meters so architectural glass windows
 * maintain realistic ~3.6m floor heights on every skyscraper without duplicating GPU textures.
 */
function scaleTowerBoxUVs(geom: THREE.BoxGeometry, w: number, h: number, d: number): void {
  const uv = geom.getAttribute('uv');
  const norm = geom.getAttribute('normal');
  const tileW = 24; // 8 window bays ~ 24m
  const tileH = 42; // 12 stories ~ 42m
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) continue;
    const faceWidth = nx > 0.5 ? d : w;
    uv.setXY(i, uv.getX(i) * (faceWidth / tileW), uv.getY(i) * (h / tileH));
  }
  uv.needsUpdate = true;
}

/**
 * Helper to create a realistic Jakarta SCBD glass curtain-wall skyscraper with reflective sky glass,
 * aluminum mullions, warm illuminated interior offices, rooftop parapet & mechanical penthouse.
 */
function buildFoilTower(
  w: number,
  h: number,
  d: number,
  wallColor: string,
  foilColor: string,
  _shadowTint: string,
  bands: number = 6,
): THREE.Group {
  const g = new THREE.Group();

  // Derive deterministic cached glass curtain-wall variant from tower colors
  const tintCol = new THREE.Color(foilColor).lerp(new THREE.Color('#2F5B78'), 0.48);
  const frameCol = new THREE.Color(wallColor).lerp(new THREE.Color('#B8C2CE'), 0.45);
  const variantSeed = (bands % 4) + 1;
  const facade = createSkyscraperFacadeTexture(
    `#${tintCol.getHexString()}`,
    `#${frameCol.getHexString()}`,
    0.32,
    variantSeed,
  );

  const glassFacadeMat = createPaperMaterial('#FFFFFF', {
    map: facade.map,
    emissive: '#FFE8BA',
    emissiveMap: facade.emissiveMap,
    emissiveIntensity: 0.58,
    roughness: 0.18,
    metalness: 0.55,
    envMapIntensity: 1.35,
  });

  const roofMat = createPaperMaterial(wallColor, {
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.5,
  });

  const bodyGeom = new THREE.BoxGeometry(w, h, d);
  bodyGeom.translate(0, h * 0.5, 0);
  scaleTowerBoxUVs(bodyGeom, w, h, d);

  const body = new THREE.Mesh(bodyGeom, [
    glassFacadeMat,
    glassFacadeMat,
    roofMat,
    roofMat,
    glassFacadeMat,
    glassFacadeMat,
  ]);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Architectural corner structural piers / stone framing mullions
  const pierW = Math.min(1.4, w * 0.09);
  const pierGeom = new THREE.BoxGeometry(pierW, h + 0.4, pierW);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pier = new THREE.Mesh(pierGeom, roofMat);
      pier.position.set(sx * (w * 0.5 - pierW * 0.35), h * 0.5, sz * (d * 0.5 - pierW * 0.35));
      g.add(pier);
    }
  }

  // Rooftop parapet trim + recessed mechanical penthouse
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 1.1, d + 0.5), roofMat);
  parapet.position.y = h + 0.55;
  g.add(parapet);

  const mech = new THREE.Mesh(new THREE.BoxGeometry(w * 0.54, 3.2, d * 0.54), roofMat);
  mech.position.y = h + 2.2;
  g.add(mech);

  return g;
}

// ---------------------------------------------------------------------------
// Hero Landmark Builders (9 Authentic Jakarta Sectors!)
// ---------------------------------------------------------------------------

/** S1: Pacific Place curved glass-foil atrium + Twin Ritz-Carlton Towers */
function buildPacificPlace(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-pacific-place';

  // Curved podium drum + foil mullions
  const podiumGeom = new THREE.CylinderGeometry(16, 17, 16, 40);
  podiumGeom.translate(0, 8, 0);
  const podium = createBakedToonMesh(podiumGeom, '#F0E4D2', shadowTint);
  addPaperCutEdge(podium, '#231D30', 0.42);
  g.add(podium);

  const atriumFoil = new THREE.Mesh(
    new THREE.CylinderGeometry(16.5, 17.1, 11.5, 36, 1, true, -1.35, 2.7),
    createPaperMaterial('#CBE6EC', {
      map: createSkyscraperFacadeTexture('#23576A', '#B9CFCC', 0.28, 3).map,
      metalness: 0.46, roughness: 0.22, envMapIntensity: 1.1,
    }),
  );
  atriumFoil.position.y = 8.4;
  g.add(atriumFoil);

  // Radial bronze fins and floor reveals follow the curved mall frontage.
  const trim = createPaperMaterial('#E6C899', { metalness: 0.5, roughness: 0.32 });
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 11.7, 0.72), trim, 31);
  const rib = new THREE.Object3D();
  for (let i = 0; i < fins.count; i++) {
    const a = (i - 15) * 0.088;
    rib.rotation.set(-0.052, a, 0, 'YXZ');
    rib.position.set(17 * Math.sin(a), 8.4, 17 * Math.cos(a));
    rib.updateMatrix();
    fins.setMatrixAt(i, rib.matrix);
  }
  g.add(fins);
  for (const y of [3, 7, 11, 14.2]) {
    const radius = 17.3 - (y - 3) * 0.052;
    const ledge = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.24, 40), trim);
    ledge.position.y = y;
    g.add(ledge);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.44, 4), trim);
  canopy.position.set(0, 4.5, 17.9);
  g.add(canopy);

  // Twin Ritz-Carlton SCBD towers rising behind podium
  const towerL = buildFoilTower(15, 66, 15, '#EAE0CF', '#4BB5C9', shadowTint, 9);
  towerL.position.set(-10, 0, -9);
  const towerR = buildFoilTower(14, 58, 14, '#E0D5C5', '#E8B85C', shadowTint, 8);
  towerR.position.set(11, 0, -7);

  // Glowing golden rooftop crowns
  const crownMat = createPaperMaterial('#FFD466', {
    emissive: '#FFAA33',
    emissiveIntensity: 0.9,
    foil: true,
  });
  const crownL = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.8, 15.6), crownMat);
  crownL.position.set(-10, 66.5, -9);
  const crownR = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.6, 14.6), crownMat);
  crownR.position.set(11, 58.5, -7);
  g.add(towerL, towerR, crownL, crownR);

  // Bold PACIFIC PLACE sign
  const signTex = createSignTexture('PACIFIC PLACE', 'SCBD · RITZ-CARLTON JAKARTA', {
    style: 'heritage',
    bg: '#1D2238',
    fg: '#FFE08A',
    accent: '#4DD0E1',
    border: '#FFD466',
    width: 512,
    height: 144,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 4.4),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.35,
      roughness: 0.6,
    }),
  );
  sign.position.set(0, 14.5, 17.6);
  g.add(sign);

  return g;
}

/** S1: Equity Tower — iconic razor-sharp diagonally-sloped glass curtain-wall roofline! */
function buildEquityTower(_shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-equity-tower';

  // Extruded profile with dramatic 40-degree angled roof peak
  const shape = new THREE.Shape();
  shape.moveTo(-10, 0);
  shape.lineTo(10, 0);
  shape.lineTo(10, 76);
  shape.lineTo(-10, 58);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, { depth: 17, bevelEnabled: false });
  geom.translate(0, 0, -8.5);
  // Normalize extruded UVs to world-meter architectural curtain-wall scale (~24m x 42m)
  const uv = geom.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / 24, uv.getY(i) / 42);
  }
  uv.needsUpdate = true;

  const equityFacade = createSkyscraperFacadeTexture('#2D6D8A', '#C8D3E0', 0.34, 5);
  const glassMat = createPaperMaterial('#FFFFFF', {
    map: equityFacade.map,
    emissive: '#FFE8BC',
    emissiveMap: equityFacade.emissiveMap,
    emissiveIntensity: 0.58,
    roughness: 0.16,
    metalness: 0.58,
    envMapIntensity: 1.4,
  });

  const mainMesh = new THREE.Mesh(geom, glassMat);
  mainMesh.castShadow = true;
  mainMesh.receiveShadow = true;
  g.add(mainMesh);

  // Sleek vertical brushed-aluminum architectural fins accenting Equity Tower's silhouette
  const finMat = createPaperMaterial('#CFD8E3', { roughness: 0.34, metalness: 0.6, envMapIntensity: 1.1 });
  for (const fx of [-9.9, -3.3, 3.3, 9.9]) {
    const finH = 58 + ((fx + 10) / 20) * 18;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.65, finH, 17.5), finMat);
    fin.position.set(fx, finH * 0.5, 0);
    g.add(fin);
  }

  // Glowing golden-sunset accent along the diagonal roofline!
  const roofLen = Math.hypot(20, 18);
  const roofBeam = new THREE.Mesh(
    new THREE.BoxGeometry(roofLen + 0.6, 1.1, 17.8),
    createPaperMaterial('#FF9C54', { emissive: '#FF6B2B', emissiveIntensity: 0.95, foil: true }),
  );
  roofBeam.position.set(0, 67, 0);
  roofBeam.rotation.z = Math.atan2(18, 20);
  g.add(roofBeam);

  // Base corporate plaque
  const signTex = createSignTexture('EQUITY TOWER', 'SCBD LOT 9 · JAKARTA', {
    style: 'neon',
    bg: '#131A2E',
    fg: '#FFFFFF',
    accent: '#00E5FF',
    border: '#FF8A4C',
    width: 512,
    height: 140,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 3.6),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.35,
    }),
  );
  sign.position.set(0, 9.5, 8.9);
  g.add(sign);

  return g;
}

/** S1: IDX / BEI Twin Pentagonal Towers + Glowing Skybridge */
function buildIDXTwinTowers(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-idx-towers';

  const makePentTower = (h: number): THREE.Group => {
    const tg = new THREE.Group();
    const cyl = new THREE.CylinderGeometry(9.2, 9.8, h, 5);
    cyl.translate(0, h * 0.5, 0);
    const body = createBakedToonMesh(cyl, '#36466B', shadowTint);
    addPaperCutEdge(body, '#10121F', 0.48);
    tg.add(body);

    const foilMat = createPaperMaterial('#E8C068', {
      foil: true,
      emissive: '#C99838',
      emissiveIntensity: 0.22,
    });
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.7, 2.2, 5), foilMat);
      ring.position.y = 8 + i * (h * 0.13);
      tg.add(ring);
    }

    // Crown pyramid cap
    const capGeom = new THREE.ConeGeometry(9.4, 7.5, 5);
    capGeom.translate(0, h + 3.75, 0);
    const cap = createBakedToonMesh(capGeom, '#4C6291', shadowTint);
    addPaperCutEdge(cap, '#111320', 0.45);
    tg.add(cap);
    return tg;
  };

  const t1 = makePentTower(58);
  t1.position.set(-12, 0, 0);
  const t2 = makePentTower(62);
  t2.position.set(12, 0, 0);
  g.add(t1, t2);

  // Connecting elevated glass skybridge
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(20, 4.8, 6.2),
    createPaperMaterial('#55D2E8', { foil: true, emissive: '#00C8E6', emissiveIntensity: 0.35 }),
  );
  bridge.position.set(0, 26, 0);
  addPaperCutEdge(bridge, '#131624', 0.45);
  g.add(bridge);

  // Glowing green/gold IDX stock ticker sign
  const tickerTex = createSignTexture('IDX · BURSA EFEK', 'IHSG +999% · GASPOL SAHAM BRUM!', {
    style: 'neon',
    bg: '#0E1A2B',
    fg: '#4EFFA1',
    accent: '#FFD54F',
    border: '#00E5FF',
    width: 640,
    height: 150,
  });
  const ticker = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 4.2),
    new THREE.MeshStandardMaterial({
      map: tickerTex,
      emissive: '#FFFFFF',
      emissiveMap: tickerTex,
      emissiveIntensity: 0.45,
    }),
  );
  ticker.position.set(0, 26, 3.3);
  g.add(ticker);

  return g;
}

/** S1: Energy Building with Iconic Glowing Crown Spire */
function buildEnergyBuilding(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-energy-building';

  const base = new THREE.CylinderGeometry(10.5, 11.5, 58, 8);
  base.translate(0, 29, 0);
  const mesh = createBakedToonMesh(base, '#E5DAC8', shadowTint);
  addPaperCutEdge(mesh, '#1D1829', 0.45);
  g.add(mesh);

  const foilMat = createPaperMaterial('#D9A955', {
    foil: true,
    emissive: '#B8842E',
    emissiveIntensity: 0.22,
  });
  for (let i = 0; i < 7; i++) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(11.0, 11.1, 2.3, 8), foilMat);
    band.position.y = 7 + i * 7.2;
    g.add(band);
  }

  // Faceted glowing golden crown + spire reaching 80m!
  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 10.6, 12, 8),
    createPaperMaterial('#FFD268', { foil: true, emissive: '#FF9E2C', emissiveIntensity: 0.65 }),
  );
  crown.position.y = 64;
  addPaperCutEdge(crown, '#22170E', 0.4);
  const spire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.9, 14, 6),
    createPaperMaterial('#FFF3C4', { emissive: '#FFBE42', emissiveIntensity: 1.2 }),
  );
  spire.position.y = 76;
  g.add(crown, spire);

  return g;
}

/** S1: ASHTA District 8 Green Terraced Luxury Podium */
function buildAshtaDistrict8(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-ashta-district8';

  const tiers = [
    { w: 28, h: 7, d: 18, color: '#EFE5D5' },
    { w: 23, h: 6.5, d: 15, color: '#E4D2BE' },
    { w: 18, h: 6, d: 12, color: '#D9C2AC' },
  ];
  let curY = 0;
  const foilMat = createPaperMaterial('#46B4C8', { foil: true, emissive: '#227D91', emissiveIntensity: 0.2 });
  const hedgeMat = createPaperMaterial('#3D8B52');

  for (const t of tiers) {
    const geom = new THREE.BoxGeometry(t.w, t.h, t.d);
    geom.translate(0, curY + t.h * 0.5, 0);
    const tierMesh = createBakedToonMesh(geom, t.color, shadowTint);
    addPaperCutEdge(tierMesh, '#211B2B', 0.4);
    g.add(tierMesh);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.3, t.h * 0.45, t.d + 0.3), foilMat);
    glass.position.y = curY + t.h * 0.46;
    g.add(glass);

    // Lush terrace greenery strip on each balcony edge
    const hedge = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.6, 1.35, 1.8), hedgeMat);
    hedge.position.set(0, curY + t.h + 0.65, t.d * 0.46);
    addPaperCutEdge(hedge, '#183620', 0.35);
    g.add(hedge);

    curY += t.h;
  }

  // Two slotted-cross terrace trees crowning ASHTA!
  const treeL = buildSlottedCrossTree('#3A8F53', '#82C96E', '#6B4C35', 1.25);
  treeL.position.set(-5.5, curY, 0);
  const treeR = buildSlottedCrossTree('#2F7C49', '#6BC263', '#6B4C35', 1.15);
  treeR.position.set(5.5, curY, 0);
  g.add(treeL, treeR);

  const signTex = createSignTexture('ASHTA DISTRICT 8', 'SCBD TERRACE · NGOPI DULU BOS!', {
    style: 'heritage',
    bg: '#23202E',
    fg: '#F7E7C6',
    accent: '#76D68E',
    border: '#E8B85C',
    width: 512,
    height: 140,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 3.8),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.32,
    }),
  );
  sign.position.set(0, 6.2, 9.35);
  g.add(sign);

  return g;
}

/** S2: Iconic JPO Phinisi Karet Sudirman — blazing high-gloss orange curved ship-ribs arching over Sudirman! */
function buildJPOPhinisi(halfWidth: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-jpo-phinisi';

  const spanHalf = halfWidth + 3.4;
  const deckY = 9.4;

  // High-gloss vivid orange Phinisi steel ribs (signature Jakarta icon!)
  const orangeMat = createPaperMaterial('#FF5C2B', {
    foil: true,
    roughness: 0.28,
    metalness: 0.42,
    emissive: '#CC320A',
    emissiveIntensity: 0.24,
  });
  const woodDeckMat = createPaperMaterial('#B67948');
  const pierMat = createPaperMaterial('#EAE2D6');
  const railLightMat = createPaperMaterial('#FFE9B0', {
    emissive: '#FFBE55',
    emissiveIntensity: 1.4,
  });

  // Flanking sculptural elevator towers
  const pierGeom = new THREE.BoxGeometry(3.4, deckY + 4.8, 6.8);
  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(pierGeom, pierMat);
    pier.position.set(side * (spanHalf + 1.4), (deckY + 4.8) * 0.5, 0);
    pier.castShadow = true;
    addPaperCutEdge(pier, '#261D2A', 0.45);
    g.add(pier);

    const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.4, 7.0), orangeMat);
    accentStripe.position.set(side * (spanHalf + 1.4), deckY + 3.8, 0);
    g.add(accentStripe);
  }

  // Teak-wood curved ship deck spanning cleanly across the road
  const deckW = spanHalf * 2 + 2.4;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.85, 5.4), woodDeckMat);
  deck.position.set(0, deckY, 0);
  deck.castShadow = true;
  addPaperCutEdge(deck, '#3B2314', 0.45);
  g.add(deck);

  // Glowing golden deck handrail strips
  for (const zOff of [-2.6, 2.6]) {
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(deckW - 1.5, 0.28, 0.28), railLightMat);
    lightBar.position.set(0, deckY + 1.15, zOff);
    g.add(lightBar);
  }

  // Dramatic protruding Phinisi Ship-Bow Viewing Prow jutting toward oncoming traffic (-Z)!
  const prowShape = new THREE.Shape();
  prowShape.moveTo(-4.8, 0);
  prowShape.lineTo(4.8, 0);
  prowShape.lineTo(0, -6.8);
  prowShape.closePath();
  const prowGeom = new THREE.ExtrudeGeometry(prowShape, { depth: 0.75, bevelEnabled: false });
  prowGeom.rotateX(Math.PI * 0.5);
  const prow = new THREE.Mesh(prowGeom, woodDeckMat);
  prow.position.set(0, deckY + 0.4, -2.5);
  addPaperCutEdge(prow, '#3B2314', 0.45);
  g.add(prow);

  // Sweeping orange ship-prow railing rim
  const prowRimL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.25, 8.4), orangeMat);
  prowRimL.position.set(-2.4, deckY + 0.85, -5.8);
  prowRimL.rotation.y = 0.6;
  const prowRimR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.25, 8.4), orangeMat);
  prowRimR.position.set(2.4, deckY + 0.85, -5.8);
  prowRimR.rotation.y = -0.6;
  g.add(prowRimL, prowRimR);

  // 7 iconic curving bright-orange Phinisi ship-ribs arching smoothly across & around the bridge!
  const ribCount = 7;
  for (let i = 0; i < ribCount; i++) {
    const frac = (i / (ribCount - 1)) * 2 - 1; // -1 .. +1
    const zPos = frac * 2.55;
    const archHeight = 7.4 - Math.abs(frac) * 1.4;
    const pts: THREE.Vector3[] = [];
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI;
      const x = -Math.cos(a) * (spanHalf + 0.4);
      const y = deckY - 0.5 + Math.sin(a) * archHeight;
      // Subtle Phinisi hull flare outward at the mid-section
      const hullFlare = Math.sin(a) * frac * 1.65;
      pts.push(new THREE.Vector3(x, y, zPos + hullFlare));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeom = new THREE.TubeGeometry(curve, 20, 0.34, 6, false);
    const rib = new THREE.Mesh(tubeGeom, orangeMat);
    rib.castShadow = true;
    g.add(rib);
  }

  // Spine keel beam linking the orange arch ribs at the zenith
  const spine = new THREE.Mesh(new THREE.BoxGeometry(spanHalf * 1.35, 0.48, 0.55), orangeMat);
  spine.position.set(0, deckY + 6.95, 0);
  g.add(spine);

  // Iconic orange plaque facing oncoming racers (-Z)
  const signTex = createSignTexture('JPO PHINISI KARET SUDIRMAN', 'SELAMAT DATANG DI JALUR BUSWAY!', {
    style: 'warung',
    bg: '#FF5C2B',
    fg: '#FFF9EC',
    accent: '#1E1A2E',
    border: '#FFF2CC',
    width: 768,
    height: 150,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 2.8),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.38,
    }),
  );
  sign.position.set(0, deckY + 2.5, -3.2);
  sign.rotation.y = Math.PI;
  g.add(sign);

  return g;
}

/** S2: Indonesian Green RPPJ Highway Overhead Gantry */
function buildRPPJGantry(halfWidth: number, mainTitle: string, subTitle: string, busway = true): THREE.Group {
  const g = new THREE.Group();
  const spanHalf = halfWidth + 2.4;
  const beamY = 9.6;

  const steelMat = createPaperMaterial('#8C96A6');
  const postGeom = new THREE.CylinderGeometry(0.32, 0.38, beamY + 1.2, 8);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeom, steelMat);
    post.position.set(side * spanHalf, (beamY + 1.2) * 0.5, 0);
    post.castShadow = true;
    g.add(post);
  }

  const truss = new THREE.Mesh(new THREE.BoxGeometry(spanHalf * 2 + 1.2, 0.72, 0.72), steelMat);
  truss.position.set(0, beamY, 0);
  g.add(truss);

  // Primary Green RPPJ Plate
  const greenTex = createSignTexture(mainTitle, subTitle, {
    style: 'rppj-green',
    width: 768,
    height: 224,
  });
  const greenMat = new THREE.MeshStandardMaterial({
    map: greenTex,
    emissive: '#FFFFFF',
    emissiveMap: greenTex,
    emissiveIntensity: 0.25,
    roughness: 0.72,
  });
  const plateMain = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.2, 0.28), greenMat);
  plateMain.position.set(2.4, beamY + 0.5, -0.45);
  plateMain.rotation.y = Math.PI;
  g.add(plateMain);

  // Companion Blue Busway Plate on the left lane!
  const blueTex = createSignTexture(busway ? '← JALUR BUSWAY' : 'SCBD', busway ? 'KHUSUS TRANSJAKARTA' : 'KAV. 52–53', {
    style: 'rppj-blue',
    width: 512,
    height: 192,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    map: blueTex,
    emissive: '#FFFFFF',
    emissiveMap: blueTex,
    emissiveIntensity: 0.28,
    roughness: 0.72,
  });
  const plateBlue = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.5, 0.28), blueMat);
  plateBlue.position.set(-7.6, beamY + 0.45, -0.45);
  plateBlue.rotation.y = Math.PI;
  g.add(plateBlue);

  return g;
}

/** S3: Halte TransJakarta Bundaran HI Astra (curved white boat-prow deck!) */
function buildHalteBundaranHI(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-halte-bundaran-hi';

  const whiteMat = createPaperMaterial('#F7F4EC');
  const glassMat = createPaperMaterial('#2B5D7C', {
    foil: true,
    emissive: '#1D5C82',
    emissiveIntensity: 0.25,
  });
  const blueTrimMat = createPaperMaterial('#0072CE', {
    emissive: '#0062B8',
    emissiveIntensity: 0.45,
  });

  // Lower transit concourse
  const lowerGeom = new THREE.BoxGeometry(8.2, 4.2, 22);
  lowerGeom.translate(0, 2.1, 0);
  const lower = createBakedToonMesh(lowerGeom, '#E9E5DC', shadowTint);
  addPaperCutEdge(lower, '#1F2233', 0.4);
  g.add(lower);

  const lowerGlass = new THREE.Mesh(new THREE.BoxGeometry(8.5, 2.5, 19.5), glassMat);
  lowerGlass.position.y = 2.2;
  g.add(lowerGlass);

  // Iconic sweeping white boat-prow upper observation deck!
  const prowShape = new THREE.Shape();
  prowShape.moveTo(-5.2, -13);
  prowShape.lineTo(5.2, -13);
  prowShape.lineTo(6.2, 7);
  prowShape.lineTo(0, 17.5); // pointed ship prow pointing toward Bundaran HI!
  prowShape.lineTo(-6.2, 7);
  prowShape.closePath();

  const deckGeom = new THREE.ExtrudeGeometry(prowShape, { depth: 1.4, bevelEnabled: false });
  deckGeom.rotateX(Math.PI * 0.5);
  const upperDeck = new THREE.Mesh(deckGeom, whiteMat);
  upperDeck.position.y = 5.6;
  upperDeck.castShadow = true;
  addPaperCutEdge(upperDeck, '#1F2333', 0.45);
  g.add(upperDeck);

  // Sweeping white roof canopy fin
  const canopy = new THREE.Mesh(deckGeom, whiteMat);
  canopy.scale.set(0.92, 0.75, 0.92);
  canopy.position.y = 9.4;
  g.add(canopy);

  // Glowing TransJakarta blue fascia accent
  const trim = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.55, 24), blueTrimMat);
  trim.position.set(0, 4.45, -1.5);
  g.add(trim);

  const signTex = createSignTexture('HALTE BUNDARAN HI · ASTRA', 'TRANSJAKARTA KORIDOR 1', {
    style: 'rppj-blue',
    width: 640,
    height: 140,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 3.0),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.35,
    }),
  );
  sign.position.set(5.45, 7.2, -2);
  sign.rotation.y = Math.PI * 0.5;
  g.add(sign);

  return g;
}

/**
 * S3: Bundaran HI Circular Turquoise Fountain Basin + Patung Selamat Datang + Animated Water Jets!
 */
interface FountainAnimRefs {
  jets: THREE.Mesh[];
  ripples: THREE.Mesh[];
}

export function buildBundaranHIFountain(shadowTint: string): { group: THREE.Group; anim: FountainAnimRefs } {
  const g = new THREE.Group();
  g.name = 'landmark-bundaran-hi-fountain';

  const jets: THREE.Mesh[] = [];
  const ripples: THREE.Mesh[] = [];

  // Lush circular emerald plaza apron around the basin
  const plaza = new THREE.Mesh(
    new THREE.CylinderGeometry(44, 45, 0.6, 28),
    createPaperMaterial('#3B8654'),
  );
  plaza.position.y = 0.25;
  plaza.receiveShadow = true;
  g.add(plaza);

  // Outer white stone basin wall
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(35.5, 36.8, 1.85, 64, 1, true),
    createPaperMaterial('#F2ECE0'),
  );
  rim.position.y = 0.95;
  addPaperCutEdge(rim, '#2B2438', 0.35);
  g.add(rim);
  const lip = new THREE.Mesh(new THREE.RingGeometry(33.65,35.6,96),createPaperMaterial('#ebe2cd'));
  lip.rotation.x=-Math.PI/2;
  lip.position.y=1.88;
  g.add(lip);

  // Glowing turquoise water pool surface
  const waterMat = createPaperMaterial('#1CD4E0', {
    foil: true,
    roughness: 0.18,
    metalness: 0.25,
    emissive: '#0CA6BC',
    emissiveIntensity: 0.45,
  });
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(33.8, 33.8, 1.5, 28), waterMat);
  pool.position.y = 1.01;
  g.add(pool);

  // Animated glowing concentric water ripples
  const rippleMat = createPaperMaterial('#A8FFFF', {
    emissive: '#5CF2FF',
    emissiveIntensity: 1.0,
    transparent: true,
    opacity: 0.55,
  });
  for (let i = 0; i < 3; i++) {
    const r = 10 + i * 8.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.32, 6, 32), rippleMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 1.76;
    ripples.push(ring);
    g.add(ring);
  }

  // Tall iconic tapered ribbed white pedestal of Monumen Selamat Datang
  const baseTier = createBakedToonMesh(
    new THREE.CylinderGeometry(7.2, 9.2, 3.2, 12).translate(0, 2.8, 0),
    '#F5EFE3',
    shadowTint,
  );
  const shaft = createBakedToonMesh(
    new THREE.CylinderGeometry(2.3, 4.2, 18.5, 8).translate(0, 13.6, 0),
    '#FAF4E8',
    shadowTint,
  );
  addPaperCutEdge(shaft, '#2E263D', 0.4);

  const cap = createBakedToonMesh(
    new THREE.CylinderGeometry(3.8, 2.5, 1.8, 8).translate(0, 23.6, 0),
    '#EFE7D6',
    shadowTint,
  );
  g.add(baseTier, shaft, cap);

  // Stylized origami/papercraft Patung Selamat Datang — waving couple in warm bronze-gold!
  const statueMat = createPaperMaterial('#C99A4E', {
    foil: true,
    roughness: 0.42,
    metalness: 0.55,
    emissive: '#7A541C',
    emissiveIntensity: 0.18,
  });

  const buildWavingFigure = (xOffset: number, mirror: number): THREE.Group => {
    const fig = new THREE.Group();
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 3.6, 6), statueMat);
    legs.position.y = 1.8;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.5, 0.72), statueMat);
    torso.position.y = 4.6;
    addPaperCutEdge(torso, '#2B1D0A', 0.4);
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), statueMat);
    head.position.y = 6.45;
    // Waving uplifted arm!
    const armWave = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.5, 0.36), statueMat);
    armWave.position.set(mirror * 0.95, 6.4, 0.25);
    armWave.rotation.z = -mirror * 0.45;
    armWave.rotation.x = -0.35;
    // Bouquet / greeting hand
    const armOther = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.9, 0.34), statueMat);
    armOther.position.set(-mirror * 0.78, 5.2, 0.45);
    armOther.rotation.x = -0.7;
    fig.add(legs, torso, head, armWave, armOther);
    fig.position.set(xOffset, 24.4, 0);
    return fig;
  };

  // Orient couple facing north (-Z) toward approaching racers
  const couple = new THREE.Group();
  couple.add(buildWavingFigure(-1.15, -1), buildWavingFigure(1.15, 1));
  couple.rotation.y = Math.PI;
  g.add(couple);

  // Animated rising turquoise-white water jet plumes (ring around pedestal + north jump curtain!)
  const jetMat = createPaperMaterial('#D8FFFF', {
    emissive: '#4CEEFF',
    emissiveIntensity: 1.05,
    transparent: true,
    opacity: 0.78,
  });

  // 14 main fountain plumes ringing the pedestal
  const mainJetGeom = new THREE.ConeGeometry(0.95, 11.5, 6);
  mainJetGeom.translate(0, 5.75, 0);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const jet = new THREE.Mesh(mainJetGeom, jetMat);
    jet.position.set(Math.cos(a) * 14.5, 1.7, Math.sin(a) * 14.5);
    jet.rotation.z = Math.cos(a) * 0.22;
    jet.rotation.x = Math.sin(a) * 0.22;
    jet.userData = { phase: i * 0.52, baseScaleY: 0.85 + (i % 3) * 0.22 };
    jets.push(jet);
    g.add(jet);
  }

  // Dramatic tall arc of 6 outer fountain jets right beside the north apex jump (z ≈ -32 local -> world z ≈ -518)!
  const jumpJetGeom = new THREE.ConeGeometry(1.15, 15.5, 6);
  jumpJetGeom.translate(0, 7.75, 0);
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI * 0.72 + (i / 5) * Math.PI * 0.44;
    const jet = new THREE.Mesh(jumpJetGeom, jetMat);
    jet.position.set(Math.cos(a) * 30.5, 1.7, Math.sin(a) * 30.5);
    jet.userData = { phase: i * 0.7 + 1.1, baseScaleY: 1.05 };
    jets.push(jet);
    g.add(jet);
  }

  return { group: g, anim: { jets, ripples } };
}

/** S3: Hotel Indonesia Kempinski — iconic curved cream modernist hotel! */
function buildHotelKempinski(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-hotel-kempinski';

  // Curved modernist cream wing built from 3 smoothly angled segments
  const wingMat = '#F2E7D3';
  const glassMat = createPaperMaterial('#FFC56B', {
    foil: true,
    emissive: '#E89B35',
    emissiveIntensity: 0.35,
  });
  const finMat = createPaperMaterial('#FAF3E4');

  for (let i = -1; i <= 1; i++) {
    const seg = new THREE.Group();
    const geom = new THREE.BoxGeometry(20, 34, 12);
    geom.translate(0, 17, 0);
    const body = createBakedToonMesh(geom, wingMat, shadowTint);
    addPaperCutEdge(body, '#281F2F', 0.4);
    seg.add(body);

    // Warm sunset modernist window bands + crisp horizontal sun-breakers (brise-soleil)
    for (let f = 0; f < 6; f++) {
      const y = 5.5 + f * 4.7;
      const win = new THREE.Mesh(new THREE.BoxGeometry(19.2, 2.2, 12.3), glassMat);
      win.position.y = y;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.55, 13.0), finMat);
      fin.position.y = y + 1.4;
      seg.add(win, fin);
    }

    seg.position.set(i * 19.2, 0, Math.abs(i) * 3.4);
    seg.rotation.y = -i * 0.24;
    g.add(seg);
  }

  // Rooftop heritage HOTEL INDONESIA KEMPINSKI sign
  const signTex = createSignTexture('HOTEL INDONESIA', 'KEMPINSKI · BUNDARAN HI', {
    style: 'heritage',
    bg: '#F4E9D2',
    fg: '#2B1F1B',
    accent: '#A62828',
    border: '#C89A3D',
    width: 640,
    height: 150,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 5.2),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.28,
    }),
  );
  sign.position.set(0, 37.2, 6.2);
  g.add(sign);

  return g;
}

/** S3: Grand Indonesia & Menara BCA */
function buildGrandIndonesiaBCA(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-grand-indonesia-bca';

  // Wide luxury mall podium
  const mallGeom = new THREE.BoxGeometry(44, 18, 18);
  mallGeom.translate(0, 9, 0);
  const mall = createBakedToonMesh(mallGeom, '#DDD6CE', shadowTint);
  addPaperCutEdge(mall, '#1D1829', 0.42);
  g.add(mall);

  const mallNeon = new THREE.Mesh(
    new THREE.BoxGeometry(44.5, 1.1, 18.4),
    createPaperMaterial('#FF5C8D', { emissive: '#FF3D7F', emissiveIntensity: 0.85 }),
  );
  mallNeon.position.y = 17.5;
  g.add(mallNeon);

  // Soaring Menara BCA tapered foil skyscraper behind mall
  const bca = buildFoilTower(20, 76, 18, '#2C3D63', '#56C8E8', shadowTint, 10);
  bca.position.set(4, 0, -6);
  // Signature Menara BCA top sail fin
  const finGeom = new THREE.BoxGeometry(20.5, 10, 3.2);
  finGeom.translate(0, 81, -1);
  const fin = createBakedToonMesh(finGeom, '#38548A', shadowTint);
  addPaperCutEdge(fin, '#12182A', 0.45);
  bca.add(fin);
  g.add(bca);

  const signTex = createSignTexture('GRAND INDONESIA', 'MENARA BCA · BUNDARAN HI', {
    style: 'neon',
    bg: '#141B36',
    fg: '#FFFFFF',
    accent: '#00E5FF',
    border: '#FF5C8D',
    width: 640,
    height: 150,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 4.8),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.4,
    }),
  );
  sign.position.set(0, 12.5, 9.35);
  g.add(sign);

  return g;
}

/** S4: Eternal Minimarket Trio — INDO-NGARET + WARUNG MADURA 25 JAM + ALFA-NGEBUT! */
function buildEternalMinimarketTrio(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-minimarket-trio';

  const makeMinimarket = (
    name: string,
    sub: string,
    stripes: [string, string, string],
    xPos: number,
  ): THREE.Group => {
    const mg = new THREE.Group();
    const boxGeom = new THREE.BoxGeometry(11.5, 8.8, 9.5);
    boxGeom.translate(0, 4.4, 0);
    const body = createBakedToonMesh(boxGeom, '#F5F2EB', shadowTint);
    addPaperCutEdge(body, '#221E2B', 0.42);
    mg.add(body);

    // Bright glass storefront window
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 4.2),
      createPaperMaterial('#B3F0FF', {
        foil: true,
        emissive: '#7CE4FF',
        emissiveIntensity: 0.48,
      }),
    );
    win.position.set(0, 2.6, 4.82);
    mg.add(win);

    // Iconic 3-color fascia stripes
    for (let i = 0; i < 3; i++) {
      const st = new THREE.Mesh(
        new THREE.BoxGeometry(11.8, 0.52, 9.8),
        createPaperMaterial(stripes[i]!, { emissive: stripes[i]!, emissiveIntensity: 0.3 }),
      );
      st.position.y = 6.2 + i * 0.56;
      mg.add(st);
    }

    const tex = createSignTexture(name, sub, {
      style: 'warung',
      bg: stripes[0],
      fg: '#FFFFFF',
      accent: stripes[1],
      border: '#181822',
      width: 512,
      height: 140,
    });
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 2.5),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: '#FFFFFF',
        emissiveMap: tex,
        emissiveIntensity: 0.4,
      }),
    );
    sign.position.set(0, 7.6, 4.96);
    mg.add(sign);

    mg.position.set(xPos, 0, 0);
    return mg;
  };

  // Left: INDO-NGARET (Blue-Red-Yellow)
  g.add(makeMinimarket('INDO-NGARET', 'PARKIR GRATIS (TAPI ADA JUKIR)', ['#0B55A8', '#E32B2B', '#F5C400'], -13.5));

  // Center: WARUNG MADURA "BUKA 25 JAM" with Nano Banana Gas Melon art + green 3kg gas cylinders!
  const warung = new THREE.Group();
  const wGeom = new THREE.BoxGeometry(12.2, 8.2, 9.2);
  wGeom.translate(0, 4.1, 0);
  const wBody = createBakedToonMesh(wGeom, '#FFE6A8', shadowTint);
  addPaperCutEdge(wBody, '#2B1A12', 0.45);
  warung.add(wBody);

  // Striped red-yellow warung awning
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(12.8, 0.55, 3.2),
    createPaperMaterial('#E63226'),
  );
  awning.position.set(0, 5.2, 5.8);
  awning.rotation.x = 0.28;
  addPaperCutEdge(awning, '#1F1310', 0.45);
  warung.add(awning);

  // Nano Banana Warung Madura 25 Jam billboard perched right atop the warung!
  const wmTex = createBillboardSliceTexture(
    BILLBOARDS_JKT,
    0,
    1,
    2,
    2,
    'WARUNG MADURA · BUKA 25 JAM!',
    'TUTUP CUMA PAS KIAMAT · GAS MELON READY!',
  );
  const wmSign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 6.6),
    new THREE.MeshStandardMaterial({
      map: wmTex,
      emissive: '#FFFFFF',
      emissiveMap: wmTex,
      emissiveIntensity: 0.45,
    }),
  );
  wmSign.position.set(0, 11.4, 4.7);
  warung.add(wmSign);

  // Stack of iconic bright-green 3kg Gas Melon cylinders displayed out front!
  const gasMat = createPaperMaterial('#4CC43B', { emissive: '#2A7A1E', emissiveIntensity: 0.25 });
  const gasGeom = new THREE.CylinderGeometry(0.45, 0.45, 0.92, 8);
  for (let i = 0; i < 4; i++) {
    const cyl = new THREE.Mesh(gasGeom, gasMat);
    cyl.position.set(-4.2 + i * 1.15, 0.46, 5.6);
    addPaperCutEdge(cyl, '#143012', 0.45);
    warung.add(cyl);
  }
  g.add(warung);

  // Right: ALFA-NGEBUT (Red-Yellow-Blue)
  g.add(makeMinimarket('ALFA-NGEBUT', 'SELAMAT DATANG · PULSA SEKALIAN?', ['#D92626', '#F7C931', '#0B4DA2'], 13.5));

  return g;
}

/** S5: Simpang Susun Semanggi — Sculpted Y-Piers & Animated Continuous RGBW LED Parapet Strips! */
interface SemanggiAnimRefs {
  ledGeometries: THREE.BufferGeometry[];
  ledCount: number;
}

function buildSemanggiFlyoverDetails(
  spline: TrackSpline,
  shadowTint: string,
): { group: THREE.Group; anim: SemanggiAnimRefs } {
  const g = new THREE.Group();
  g.name = 'landmark-semanggi-rgb';

  // 1. Sculpted Concrete Y-Piers supporting the elevated Semanggi Sky-Loop (s=1015..1395)
  //    CRITICAL: Skip s=1158..1220 so NOTHING blocks the lower S1 roadway passing underneath!
  const pierMat = createPaperMaterial('#CFC8BE');
  const pierCapMat = createPaperMaterial('#A8A198');

  const placePier = (s: number, isWidePortal: boolean) => {
    const smp = spline.sample(s);
    const deckUnderY = smp.pos.y - 1.3;
    if (deckUnderY < 1.2) return;

    const pier = new THREE.Group();
    const h = deckUnderY + 0.6;
    if (isWidePortal) {
      // Twin portal columns flanking wide outside the lower road clearance
      const colGeom = new THREE.BoxGeometry(2.1, h, 2.4);
      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(colGeom, pierMat);
        col.position.set(side * (smp.halfWidth + 0.5), h * 0.5 - 0.6, 0);
        col.castShadow = true;
        addPaperCutEdge(col, '#262330', 0.4);
        pier.add(col);
      }
      const crossCap = new THREE.Mesh(new THREE.BoxGeometry((smp.halfWidth + 1.6) * 2, 1.3, 2.8), pierCapMat);
      crossCap.position.set(0, h - 0.65, 0);
      addPaperCutEdge(crossCap, '#262330', 0.4);
      pier.add(crossCap);
    } else {
      // Iconic Semanggi fluted central Y-pier
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 2.1, h * 0.72, 6), pierMat);
      stem.position.y = h * 0.36 - 0.6;
      stem.castShadow = true;
      addPaperCutEdge(stem, '#262330', 0.4);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(smp.halfWidth * 1.8, 1.5, 2.5), pierCapMat);
      cap.position.y = h - 0.75;
      addPaperCutEdge(cap, '#262330', 0.4);
      pier.add(stem, cap);
    }

    placeOnSpline(pier, spline, s, 0, -smp.pos.y, 0);
    g.add(pier);
  };

  for (let s = 1020; s <= 1390; s += 36) {
    if (s >= 1152 && s <= 1226) continue; // Keep S1 underpass completely clear!
    placePier(s, false);
  }
  // Twin heroic portal piers cleanly framing the S1 underpass span
  placePier(1148, true);
  placePier(1228, true);

  // 2. Continuous Animated RGBW LED Parapet Light Strips on BOTH sides of Semanggi Sky-Loop!
  const sStart = 1005;
  const sEnd = 1405;
  const segs = 72;
  const ledGeometries: THREE.BufferGeometry[] = [];

  for (const side of [-1, 1]) {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const s = sStart + t * (sEnd - sStart);
      const smp = spline.sample(s);
      const lat = side * (smp.halfWidth + 1.25);
      const pBot = spline.worldPos(s, lat, 0.72);
      const pTop = spline.worldPos(s, lat, 1.22);

      pos.push(pBot.x, pBot.y, pBot.z, pTop.x, pTop.y, pTop.z);
      col.push(0, 0.9, 1, 0, 0.9, 1);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Double-sided strip via BasicMaterial with DoubleSide so both racers & underpass view see the glow!
      idx.push(a, b, d, a, d, c);
    }

    const ledGeom = new THREE.BufferGeometry();
    ledGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ledGeom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    ledGeom.setIndex(idx);
    ledGeometries.push(ledGeom);

    const ledMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const ledMesh = new THREE.Mesh(ledGeom, ledMat);
    ledMesh.name = `semanggi-rgb-strip-${side > 0 ? 'R' : 'L'}`;
    g.add(ledMesh);
  }

  // 3. Sculptural curved glowing RGB light masts marching along the outer Semanggi rim
  const mastMat = createPaperMaterial('#2B3042');
  const orbMat = createPaperMaterial('#00F0FF', {
    emissive: '#00E5FF',
    emissiveIntensity: 1.5,
  });
  for (let s = 1040; s <= 1370; s += 55) {
    const smp = spline.sample(s);
    const mast = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.2, 0.45), mastMat);
    pole.position.set(0, 3.6, 0);
    pole.rotation.z = -0.18;
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.4, 0.65), orbMat);
    beacon.position.set(0.65, 7.1, 0);
    mast.add(pole, beacon);
    placeOnSpline(mast, spline, s, smp.halfWidth + 1.5, 0.4, 0);
    g.add(mast);
  }

  // Iconic Simpang Susun Semanggi signage arch at climb start
  const signTex = createSignTexture('SIMPANG SUSUN SEMANGGI', 'SKY-LOOP +9.4M · RGBW BARREL ROLL!', {
    style: 'neon',
    bg: '#14112B',
    fg: '#FFF7E0',
    accent: '#FF3D9A',
    border: '#00E5FF',
    width: 768,
    height: 160,
  });
  const arch = new THREE.Group();
  const sArch = 1045;
  const hwArch = spline.sample(sArch).halfWidth;
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry((hwArch + 2.2) * 2, 0.65, 0.65),
    createPaperMaterial('#2A2F42'),
  );
  beam.position.y = 8.4;
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 3.0),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.5,
    }),
  );
  banner.position.set(0, 8.6, -0.4);
  banner.rotation.y = Math.PI;
  for (const side of [-1, 1]) {
    const leg = createBakedToonMesh(
      new THREE.BoxGeometry(0.85, 8.6, 0.85).translate(0, 4.3, 0),
      '#3A4158',
      shadowTint,
    );
    leg.position.x = side * (hwArch + 1.8);
    arch.add(leg);
  }
  arch.add(beam, banner);
  placeOnSpline(arch, spline, sArch, 0, 0, 0);
  g.add(arch);

  return { group: g, anim: { ledGeometries, ledCount: segs + 1 } };
}

/** S6: Colossal GBK Stadion Utama — Iconic white circular "Temu-Gelang" ring roof! */
function buildGBKStadium(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-gbk-stadium';

  // Lush Senayan park lawn pad
  const lawn = new THREE.Mesh(
    new THREE.CylinderGeometry(52, 54, 0.45, 32),
    createPaperMaterial('#3A8A52'),
  );
  lawn.position.y = 0.1;
  lawn.receiveShadow = true;
  g.add(lawn);

  // Lower stepped stadium bowl
  const bowlGeom = new THREE.CylinderGeometry(40, 35, 13, 24);
  bowlGeom.translate(0, 6.5, 0);
  const bowl = createBakedToonMesh(bowlGeom, '#DDD3C4', shadowTint);
  addPaperCutEdge(bowl, '#251F30', 0.38);
  g.add(bowl);

  // Glowing emerald football pitch inside the stadium bowl!
  const pitch = new THREE.Mesh(
    new THREE.CylinderGeometry(24, 24, 0.6, 24),
    createPaperMaterial('#35B85A', { emissive: '#1E823C', emissiveIntensity: 0.42 }),
  );
  pitch.position.y = 13.1;
  g.add(pitch);

  // Colossal Iconic White Circular "Temu-Gelang" Roof Ring!
  const ringShape = new THREE.Shape();
  ringShape.absarc(0, 0, 44.5, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 24.5, 0, Math.PI * 2, true);
  ringShape.holes.push(hole);

  const roofGeom = new THREE.ExtrudeGeometry(ringShape, {
    depth: 2.2,
    bevelEnabled: false,
    curveSegments: 28,
  });
  roofGeom.rotateX(Math.PI * 0.5);
  const roof = new THREE.Mesh(roofGeom, createPaperMaterial('#FAF6EE'));
  roof.position.y = 22.8;
  roof.castShadow = true;
  addPaperCutEdge(roof, '#262333', 0.42);
  g.add(roof);

  // Warm glowing underside stadium ring illumination
  const glowRing = new THREE.Mesh(
    new THREE.TorusGeometry(30.5, 0.85, 6, 32),
    createPaperMaterial('#FFF3CC', { emissive: '#FFD475', emissiveIntensity: 1.35 }),
  );
  glowRing.rotation.x = Math.PI * 0.5;
  glowRing.position.y = 20.1;
  g.add(glowRing);

  // 20 angled white structural outer V-ribs cradling the temu-gelang ring
  const ribMat = createPaperMaterial('#F0EAE0');
  const ribGeom = new THREE.BoxGeometry(1.1, 14.5, 2.2);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeom, ribMat);
    rib.position.set(Math.cos(a) * 39.5, 14.8, Math.sin(a) * 39.5);
    rib.rotation.y = -a;
    rib.rotation.z = -0.26;
    g.add(rib);
  }

  // 4 towering stadium floodlight pylons
  const poleMat = createPaperMaterial('#D6D3CE');
  const floodMat = createPaperMaterial('#FFF8DC', { emissive: '#FFE8A0', emissiveIntensity: 1.6 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + i * (Math.PI * 0.5);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(1.4, 34, 1.4), poleMat);
    pole.position.set(Math.cos(a) * 44, 17, Math.sin(a) * 44);
    const head = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.2, 1.2), floodMat);
    head.position.set(Math.cos(a) * 43, 34.5, Math.sin(a) * 43);
    head.lookAt(0, 14, 0);
    g.add(pole, head);
  }

  return g;
}

/** S6: fX Sudirman Vertical-Greenery Mall */
function buildFxSudirman(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-fx-sudirman';

  const body = createBakedToonMesh(
    new THREE.BoxGeometry(28, 22, 15).translate(0, 11, 0),
    '#EFE8DB',
    shadowTint,
  );
  addPaperCutEdge(body, '#221C2E', 0.42);
  g.add(body);

  // Lush vertical greenery living-wall columns
  const greenMat = createPaperMaterial('#3C9454');
  const brightGreenMat = createPaperMaterial('#67BD68');
  for (let i = -2; i <= 2; i++) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 18.5, 0.9),
      i % 2 === 0 ? greenMat : brightGreenMat,
    );
    strip.position.set(i * 5.2, 11.2, 7.8);
    addPaperCutEdge(strip, '#16381E', 0.35);
    g.add(strip);
  }

  const signTex = createSignTexture('fX SUDIRMAN', 'SENAYAN · NONGKRONG & LARI SORE!', {
    style: 'neon',
    bg: '#1E152E',
    fg: '#FFFFFF',
    accent: '#FF4B91',
    border: '#72E683',
    width: 512,
    height: 144,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 3.8),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.45,
    }),
  );
  sign.position.set(0, 23.6, 7.6);
  g.add(sign);

  return g;
}

/** S6: Patung Pemuda Membangun ("Pizza Man") holding his glowing golden flame! */
function buildPatungPemuda(shadowTint: string): { group: THREE.Group; flame: THREE.Mesh } {
  const g = new THREE.Group();
  g.name = 'landmark-patung-pemuda';

  // Roundabout tiered concrete pedestal
  const base1 = createBakedToonMesh(
    new THREE.CylinderGeometry(8.5, 9.5, 1.8, 12).translate(0, 0.9, 0),
    '#ECE4D5',
    shadowTint,
  );
  const base2 = createBakedToonMesh(
    new THREE.CylinderGeometry(4.2, 5.8, 6.4, 8).translate(0, 5.0, 0),
    '#F4EDE0',
    shadowTint,
  );
  addPaperCutEdge(base2, '#282032', 0.4);
  g.add(base1, base2);

  // Stylized heroic cream-terrazzo youth statue ("Pizza Man") holding flaming plate aloft!
  const statMat = createPaperMaterial('#EFE8DC');
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.3, 4.6, 6), statMat);
  legs.position.y = 10.4;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.6, 1.3), statMat);
  torso.position.y = 14.3;
  torso.rotation.x = -0.18;
  addPaperCutEdge(torso, '#2D2638', 0.42);
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), statMat);
  head.position.set(0, 16.9, -0.35);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.2, 0.55), statMat);
  armL.position.set(-1.35, 16.6, -0.1);
  armL.rotation.z = 0.25;
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.2, 0.55), statMat);
  armR.position.set(1.35, 16.6, -0.1);
  armR.rotation.z = -0.25;

  // The legendary "Pizza" dish + glowing golden flame!
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.4, 0.65, 8), createPaperMaterial('#D9A443', { foil: true }));
  dish.position.set(0, 18.4, -0.1);
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(1.55, 4.4, 7),
    createPaperMaterial('#FF8A1F', {
      emissive: '#FF5A00',
      emissiveIntensity: 1.55,
    }),
  );
  flame.position.set(0, 20.8, -0.1);

  g.add(legs, torso, head, armL, armR, dish, flame);
  return { group: g, flame };
}

/** S7: Elevated MRT Viaduct + Animated White-and-Blue Ratangga MRT Train + CSW-ASEAN Glowing Disc! */
interface MrtCswAnimRefs {
  mrtTrain: THREE.Group;
  mrtCurve: THREE.CatmullRomCurve3;
  cswGlowRingMat: THREE.MeshStandardMaterial;
}

function buildMrtAndCSWDisc(
  spline: TrackSpline,
  shadowTint: string,
): { group: THREE.Group; cswDisc: THREE.Group; anim: MrtCswAnimRefs } {
  const g = new THREE.Group();
  g.name = 'landmark-mrt-csw';

  // 1. Elevated MRT concrete viaduct spanning smoothly over S7 exit (s=1808..1916)
  const mrtPts: THREE.Vector3[] = [];
  for (let s = 1806; s <= 1918; s += 14) {
    const smp = spline.sample(s);
    // Offset slightly right-of-centerline until s=1852, soaring cleanly at +11.6m above road!
    const p = spline.worldPos(s, 0, 11.6);
    mrtPts.push(new THREE.Vector3(p.x, p.y, p.z));
  }
  const mrtCurve = new THREE.CatmullRomCurve3(mrtPts);

  // Clean aligned viaduct girder boxes along curve
  const viaductSegs = 18;
  const segMat = createPaperMaterial('#CBC5BC');
  const trackBedMat = createPaperMaterial('#464B57');
  for (let i = 0; i < viaductSegs; i++) {
    const t0 = i / viaductSegs;
    const t1 = (i + 1) / viaductSegs;
    const p0 = mrtCurve.getPoint(t0);
    const p1 = mrtCurve.getPoint(t1);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const len = p0.distanceTo(p1) + 0.35;

    const seg = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.45, len), segMat);
    seg.position.copy(mid);
    seg.lookAt(p1);
    seg.castShadow = true;
    addPaperCutEdge(seg, '#272532', 0.35);
    g.add(seg);

    const railBed = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.25, len), trackBedMat);
    railBed.position.copy(mid).add(new THREE.Vector3(0, 0.8, 0));
    railBed.lookAt(p1.clone().add(new THREE.Vector3(0, 0.8, 0)));
    g.add(railBed);
  }

  // Tall portal viaduct piers flanking the roadway cleanly (outside ±(halfWidth + 3.2))
  for (const sPier of [1822, 1878, 1906]) {
    const smp = spline.sample(sPier);
    const span = smp.halfWidth + 3.0;
    const pierGroup = new THREE.Group();
    const legGeom = new THREE.BoxGeometry(1.8, 12.2, 2.0);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeom, segMat);
      leg.position.set(side * span, 5.8, 0);
      addPaperCutEdge(leg, '#262330', 0.38);
      pierGroup.add(leg);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 2.2, 1.5, 2.4), segMat);
    lintel.position.set(0, 11.4, 0);
    addPaperCutEdge(lintel, '#262330', 0.38);
    pierGroup.add(lintel);
    placeOnSpline(pierGroup, spline, sPier, 0, 0, 0);
    g.add(pierGroup);
  }

  // 2. Animated 4-Car White-and-Blue Ratangga MRT Jakarta Train!
  const mrtTrain = new THREE.Group();
  mrtTrain.name = 'animated-ratangga-mrt';
  const trainWhite = createPaperMaterial('#F7F9FC');
  const trainBlue = createPaperMaterial('#0052A5', { foil: true, emissive: '#00428A', emissiveIntensity: 0.3 });
  const trainTeal = createPaperMaterial('#00B8D4', { emissive: '#00A8C4', emissiveIntensity: 0.45 });
  const trainGlass = createPaperMaterial('#1A2A42', { foil: true });
  const headLampMat = createPaperMaterial('#FFFCE0', { emissive: '#FFF5AA', emissiveIntensity: 1.8 });

  const carLen = 9.2;
  for (let c = 0; c < 4; c++) {
    const zCar = (c - 1.5) * (carLen + 0.65);
    const car = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.1, carLen), trainWhite);
    hull.position.y = 2.45;
    addPaperCutEdge(hull, '#1B2233', 0.42);
    const blueBand = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.65, carLen + 0.05), trainBlue);
    blueBand.position.y = 1.6;
    const tealStripe = new THREE.Mesh(new THREE.BoxGeometry(3.24, 0.24, carLen + 0.06), trainTeal);
    tealStripe.position.y = 2.08;
    const windows = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, carLen - 1.2), trainGlass);
    windows.position.y = 2.85;
    car.add(hull, blueBand, tealStripe, windows);

    if (c === 0 || c === 3) {
      const noseZ = c === 3 ? carLen * 0.5 + 0.08 : -carLen * 0.5 - 0.08;
      for (const lx of [-0.95, 0.95]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.32, 0.16), headLampMat);
        lamp.position.set(lx, 1.75, noseZ);
        car.add(lamp);
      }
    }
    car.position.z = zCar;
    mrtTrain.add(car);
  }
  g.add(mrtTrain);

  // 3. Futuristic CSW-ASEAN Circular RGB Glowing Disc Skybridge (spanning cleanly at s = 1852!)
  const cswDisc = new THREE.Group();
  cswDisc.name = 'landmark-csw-asean-disc';
  const sCsw = 1852;
  const hwCsw = spline.sample(sCsw).halfWidth;

  const cswRoofMat = createPaperMaterial('#F4F6FA');
  const cswGlassMat = createPaperMaterial('#3CA8D0', {
    foil: true,
    emissive: '#1D749E',
    emissiveIntensity: 0.32,
  });
  const cswGlowRingMat = createPaperMaterial('#00F0FF', {
    emissive: '#00E5FF',
    emissiveIntensity: 1.45,
  });

  // Sculptural twin concrete piers straddling road cleanly
  const legGeom = new THREE.CylinderGeometry(1.4, 1.8, 9.6, 8);
  for (const side of [-1, 1]) {
    const leg = createBakedToonMesh(legGeom.clone().translate(0, 4.8, 0), '#DCD9D2', shadowTint);
    leg.position.x = side * (hwCsw + 4.2);
    addPaperCutEdge(leg, '#222432', 0.4);
    cswDisc.add(leg);
  }

  // Futuristic giant circular hovering disc roof (outer r=22m, inner oculus r=7.5m!)
  const discShape = new THREE.Shape();
  discShape.absarc(0, 0, 22, 0, Math.PI * 2, false);
  const oculus = new THREE.Path();
  oculus.absarc(0, 0, 7.5, 0, Math.PI * 2, true);
  discShape.holes.push(oculus);

  const discGeom = new THREE.ExtrudeGeometry(discShape, {
    depth: 1.5,
    bevelEnabled: false,
    curveSegments: 28,
  });
  discGeom.rotateX(Math.PI * 0.5);

  const upperDisc = new THREE.Mesh(discGeom, cswRoofMat);
  upperDisc.position.y = 16.5;
  upperDisc.castShadow = true;
  addPaperCutEdge(upperDisc, '#1D2030', 0.42);

  const lowerDisc = new THREE.Mesh(discGeom, cswRoofMat);
  lowerDisc.scale.set(0.92, 0.8, 0.92);
  lowerDisc.position.y = 9.4;

  // Wraparound cyan metallic-foil skybridge glass gallery ring
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(19.2, 19.2, 5.4, 24, 1, true),
    cswGlassMat,
  );
  drum.position.y = 12.2;

  // Animated RGB LED halo edge around the entire CSW circular disc!
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(22.1, 0.55, 8, 36), cswGlowRingMat);
  glowRing.rotation.x = Math.PI * 0.5;
  glowRing.position.y = 15.6;

  const cswSignTex = createSignTexture('CSW · ASEAN SKYBRIDGE', 'INTEGRASI MRT ↔ TRANSJAKARTA', {
    style: 'neon',
    bg: '#101830',
    fg: '#FFFFFF',
    accent: '#00E5FF',
    border: '#FF5CA8',
    width: 640,
    height: 140,
  });
  const cswSign = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 3.2),
    new THREE.MeshStandardMaterial({
      map: cswSignTex,
      emissive: '#FFFFFF',
      emissiveMap: cswSignTex,
      emissiveIntensity: 0.45,
    }),
  );
  cswSign.position.set(0, 12.2, -19.5);
  cswSign.rotation.y = Math.PI;

  cswDisc.add(upperDisc, lowerDisc, drum, glowRing, cswSign);
  placeOnSpline(cswDisc, spline, sCsw, 0, 0, 0);
  g.add(cswDisc);

  return { group: g, cswDisc, anim: { mrtTrain, mrtCurve, cswGlowRingMat } };
}

/** S8: M Bloc Space Heritage Pitched-Roof Warehouses + Mural Walls + Festoon String Lights */
function buildMBlocWarehouse(
  wallColor: string,
  roofColor: string,
  title: string,
  subtitle: string,
  shadowTint: string,
): THREE.Group {
  const g = new THREE.Group();

  const body = createBakedToonMesh(
    new THREE.BoxGeometry(15, 7.2, 11).translate(0, 3.6, 0),
    wallColor,
    shadowTint,
  );
  addPaperCutEdge(body, '#221C24', 0.45);
  g.add(body);

  // Folded-paper pitched heritage gable roof
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-8.2, 0);
  roofShape.lineTo(8.2, 0);
  roofShape.lineTo(0, 4.2);
  roofShape.closePath();
  const roofGeom = new THREE.ExtrudeGeometry(roofShape, { depth: 12.0, bevelEnabled: false });
  roofGeom.translate(0, 7.1, -6.0);
  const roof = createBakedToonMesh(roofGeom, roofColor, shadowTint);
  addPaperCutEdge(roof, '#1F181C', 0.45);
  g.add(roof);

  // Warm illuminated creative café windows
  const winMat = createPaperMaterial('#FFD480', {
    emissive: '#FFA838',
    emissiveIntensity: 0.72,
  });
  for (const wx of [-4.2, 0, 4.2]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 3.2), winMat);
    win.position.set(wx, 2.8, 5.56);
    g.add(win);
  }

  // Colorful street-art geometric mural stripe & retro sign
  const signTex = createSignTexture(title, subtitle, {
    style: 'warung',
    bg: '#1E1A2A',
    fg: '#FFE066',
    accent: '#FF5C2B',
    border: '#66D99A',
    width: 512,
    height: 150,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.2, 3.1),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: '#FFFFFF',
      emissiveMap: signTex,
      emissiveIntensity: 0.35,
    }),
  );
  sign.position.set(0, 6.2, 5.65);
  g.add(sign);

  return g;
}

/** S8: Little Tokyo Melawai Neon Izakaya Block + Glowing Vertical Signboxes + Red Lanterns */
function buildLittleTokyoBlock(
  neonTitle: string,
  neonSub: string,
  accentHex: string,
  borderHex: string,
  shadowTint: string,
): THREE.Group {
  const g = new THREE.Group();

  const body = createBakedToonMesh(
    new THREE.BoxGeometry(13.5, 11.5, 9.5).translate(0, 5.75, 0),
    '#282538',
    shadowTint,
  );
  addPaperCutEdge(body, '#0E0C18', 0.48);
  g.add(body);

  // Timber overhanging eaves
  const eave = new THREE.Mesh(
    new THREE.BoxGeometry(14.2, 0.55, 2.4),
    createPaperMaterial('#78452C'),
  );
  eave.position.set(0, 4.6, 5.5);
  eave.rotation.x = 0.22;
  g.add(eave);

  // Warm izakaya glowing shoji entrance window
  const shoji = new THREE.Mesh(
    new THREE.PlaneGeometry(10.5, 3.4),
    createPaperMaterial('#FFE29C', { emissive: '#FFAA3B', emissiveIntensity: 0.78 }),
  );
  shoji.position.set(0, 2.2, 4.82);
  g.add(shoji);

  // Row of glowing red Japanese paper lanterns (chochin)!
  const lanternMat = createPaperMaterial('#FF3228', {
    emissive: '#FF2A1F',
    emissiveIntensity: 1.25,
  });
  const lanternGeom = new THREE.CylinderGeometry(0.38, 0.38, 0.92, 7);
  for (let i = -2; i <= 2; i++) {
    const lan = new THREE.Mesh(lanternGeom, lanternMat);
    lan.position.set(i * 2.4, 3.85, 6.1);
    g.add(lan);
  }

  // Horizontal glowing neon shop fascia
  const fasciaTex = createSignTexture(neonTitle, neonSub, {
    style: 'neon',
    bg: '#100C22',
    fg: '#FFFFFF',
    accent: accentHex,
    border: borderHex,
    width: 512,
    height: 160,
  });
  const fascia = new THREE.Mesh(
    new THREE.PlaneGeometry(11.8, 3.4),
    new THREE.MeshStandardMaterial({
      map: fasciaTex,
      emissive: '#FFFFFF',
      emissiveMap: fasciaTex,
      emissiveIntensity: 0.65,
    }),
  );
  fascia.position.set(0, 7.6, 4.88);
  g.add(fascia);

  // Protruding vertical neon kanji/izakaya signbox jutting streetward!
  const vTex = createSignTexture(neonTitle.slice(0, 8), 'BLOK M', {
    style: 'neon',
    bg: '#120C24',
    fg: '#FFE866',
    accent: borderHex,
    border: accentHex,
    width: 256,
    height: 512,
  });
  const vBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 5.8, 2.4),
    new THREE.MeshStandardMaterial({
      map: vTex,
      emissive: '#FFFFFF',
      emissiveMap: vTex,
      emissiveIntensity: 0.7,
    }),
  );
  vBox.position.set(-5.6, 8.2, 6.2);
  g.add(vBox);

  return g;
}

/** S8: Gultik Mahakam Cart Row + Glowing Pecel Lele Mas Brum Tent! */
function buildGultikAndPecelLele(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-gultik-pecel-lele';

  // Main Pecel Lele street tent stall frame
  const poleMat = createPaperMaterial('#D6D3CE');
  const tarpTopMat = createPaperMaterial('#FF7A1A', {
    emissive: '#CC4E00',
    emissiveIntensity: 0.25,
  });

  const tentW = 14.5;
  const tentH = 5.4;
  const tentD = 7.2;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, tentH, 6), poleMat);
      p.position.set(sx * (tentW * 0.48), tentH * 0.5, sz * (tentD * 0.46));
      g.add(p);
    }
  }

  const tarpRoof = createBakedToonMesh(
    new THREE.BoxGeometry(tentW + 0.8, 0.5, tentD + 0.8).translate(0, tentH + 0.2, 0),
    '#FF7A1A',
    shadowTint,
  );
  tarpRoof.rotation.x = 0.08;
  addPaperCutEdge(tarpRoof, '#2A140A', 0.45);
  g.add(tarpRoof);

  // Giant glowing Nano Banana PECEL LELE MAS BRUM banner tarp (sunglasses catfish on chili wave!)
  const pecelTex = createBillboardSliceTexture(
    BILLBOARDS_JKT,
    1,
    1,
    2,
    2,
    'PECEL LELE MAS BRUM',
    'SAMBEL TERASI LEVEL BLUE FIRE · GULTIK READY!',
  );
  const pecelBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(tentW - 0.6, 8.2),
    new THREE.MeshStandardMaterial({
      map: pecelTex,
      emissive: '#FFFFFF',
      emissiveMap: pecelTex,
      emissiveIntensity: 0.55,
      side: THREE.DoubleSide,
    }),
  );
  pecelBanner.position.set(0, tentH + 3.6, tentD * 0.45);
  g.add(pecelBanner);

  // Warm bare-bulb string lights under the tent + wooden Gultik gerobak carts!
  const bulbMat = createPaperMaterial('#FFF2B2', { emissive: '#FFCA45', emissiveIntensity: 1.6 });
  const woodMat = createPaperMaterial('#8C5A34');
  const potMat = createPaperMaterial('#BFC7D4', { foil: true });

  for (let i = -1; i <= 1; i++) {
    const cart = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.7, 1.5), woodMat);
    box.position.y = 1.1;
    addPaperCutEdge(box, '#24160C', 0.45);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 0.7, 8), potMat);
    pot.position.set(0, 2.25, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), bulbMat);
    bulb.position.set(0, 4.5, 0.4);
    cart.add(box, pot, bulb);
    cart.position.set(i * 4.5, 0, 1.4);
    g.add(cart);
  }

  // Secondary warm tent roof accent
  const valance = new THREE.Mesh(new THREE.BoxGeometry(tentW + 0.6, 0.65, 0.35), tarpTopMat);
  valance.position.set(0, tentH - 0.25, tentD * 0.48);
  g.add(valance);

  return g;
}

/** S9: Senopati Cozy Boutique Bistro */
function buildSenopatiBistro(name: string, sub: string, wallHex: string, shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  const body = createBakedToonMesh(
    new THREE.BoxGeometry(15, 10.5, 10).translate(0, 5.25, 0),
    wallHex,
    shadowTint,
  );
  addPaperCutEdge(body, '#1E1A26', 0.42);
  g.add(body);

  // Warm golden café glass & dark iron awning
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(12.2, 4.4),
    createPaperMaterial('#FFE09E', { emissive: '#FFAE42', emissiveIntensity: 0.68 }),
  );
  win.position.set(0, 2.8, 5.06);
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(13.4, 0.45, 2.8),
    createPaperMaterial('#232634'),
  );
  awning.position.set(0, 5.4, 6.0);
  awning.rotation.x = 0.22;
  g.add(win, awning);

  const tex = createSignTexture(name, sub, {
    style: 'heritage',
    bg: '#1E202E',
    fg: '#F7E7C6',
    accent: '#E8A848',
    border: '#E8A848',
    width: 512,
    height: 136,
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 3.0),
    new THREE.MeshStandardMaterial({
      map: tex,
      emissive: '#FFFFFF',
      emissiveMap: tex,
      emissiveIntensity: 0.35,
    }),
  );
  sign.position.set(0, 7.8, 5.12);
  g.add(sign);

  return g;
}

/** S9: Treasury Tower District 8 — Soaring tapered champagne-gold & navy skyscraper framing the Finish! */
function buildTreasuryTower(shadowTint: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmark-treasury-tower';

  const t1 = buildFoilTower(20, 48, 18, '#28334E', '#E8BD66', shadowTint, 7);
  const t2 = buildFoilTower(15, 26, 14, '#324163', '#52C8E0', shadowTint, 4);
  t2.position.y = 48;
  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 9.5, 12, 4),
    createPaperMaterial('#FFE082', { foil: true, emissive: '#FFB732', emissiveIntensity: 0.72 }),
  );
  crown.rotation.y = Math.PI * 0.25;
  crown.position.y = 80;
  addPaperCutEdge(crown, '#22180C', 0.42);

  g.add(t1, t2, crown);
  return g;
}

// ---------------------------------------------------------------------------
// InstancedMesh Batch Builders (Skyline, Royal Palms, Streetlamps, Bike Bollards)
// ---------------------------------------------------------------------------

function buildInstancedSkyline(
  spline: TrackSpline,
  isClear: (x: number, z: number, margin: number) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'jakarta-instanced-skyline';

  const rand = seededRandom(19450817);
  const placements: Array<{
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    yaw: number;
    color: THREE.Color;
    foilColor: THREE.Color;
  }> = [];

  const wallPalette = ['#DCE6F2', '#E8E2D8', '#CBD9EA', '#E0D9CE', '#D2DCE8', '#E5DED3', '#CAD6E2'];
  const foilPalette = ['#68C7DC', '#E8C476', '#FF9F6E', '#8AD6E8', '#F2D494'];

  // Candidate rings around SCBD, Sudirman, Bundaran HI, and distant outer Jakarta skyline
  const attempts = 240;
  for (let i = 0; i < attempts && placements.length < 78; i++) {
    const s = rand() * spline.length;
    const smp = spline.sample(s);
    const side = rand() > 0.5 ? 1 : -1;
    const dist = 48 + rand() * 145;

    const fx = -smp.tangent.z;
    const fz = smp.tangent.x;
    const fl = Math.hypot(fx, fz) || 1;
    const x = smp.pos.x + (fx / fl) * side * dist;
    const z = smp.pos.z + (fz / fl) * side * dist;

    // Keep clear of Bundaran HI fountain bowl (-145, -486) and GBK stadium (80, 74)!
    if (Math.hypot(x - -145, z - -486) < 62) continue;
    if (Math.hypot(x - 80, z - 74) < 64) continue;
    if (!isClear(x, z, 34)) continue;

    // Ensure filler towers don't stack on top of each other
    let tooClose = false;
    for (let k = 0; k < placements.length; k++) {
      const o = placements[k]!;
      if (Math.hypot(x - o.x, z - o.z) < 24) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const w = 12 + rand() * 14;
    const d = 12 + rand() * 14;
    // Taller towers around SCBD/Sudirman/HI (z < -60), slightly lower around Blok M (z > 220)
    const heightScale = z > 200 ? 0.55 : 1.0;
    const h = (24 + rand() * 54) * heightScale;

    placements.push({
      x,
      z,
      w,
      h,
      d,
      yaw: rand() * Math.PI * 0.5,
      color: new THREE.Color(wallPalette[Math.floor(rand() * wallPalette.length)]!),
      foilColor: new THREE.Color(foilPalette[Math.floor(rand() * foilPalette.length)]!),
    });
  }

  const count = placements.length;
  const bodyGeom = new THREE.BoxGeometry(1, 1, 1);
  bodyGeom.translate(0, 0.5, 0);
  // Tile skyscraper windows naturally across instanced high-rises
  const bUv = bodyGeom.getAttribute('uv');
  const bNorm = bodyGeom.getAttribute('normal');
  for (let i = 0; i < bUv.count; i++) {
    if (Math.abs(bNorm.getY(i)) > 0.5) continue;
    bUv.setXY(i, bUv.getX(i) * 1.15, bUv.getY(i) * 1.45);
  }
  bUv.needsUpdate = true;

  const skylineFacade = createSkyscraperFacadeTexture('#3A6082', '#9BA9BA', 0.34, 7);
  const bodyMat = createPaperMaterial('#FFFFFF', {
    map: skylineFacade.map,
    emissive: '#FFE4AE',
    emissiveMap: skylineFacade.emissiveMap,
    emissiveIntensity: 0.48,
    roughness: 0.2,
    metalness: 0.52,
    envMapIntensity: 1.3,
  });
  const bodies = new THREE.InstancedMesh(bodyGeom, bodyMat, count);
  bodies.castShadow = false;
  bodies.receiveShadow = true;

  // Sleek illuminated rooftop architectural parapet crowns (2 draw calls total for 78 skyline towers!)
  const bandGeom = new THREE.BoxGeometry(1.03, 0.032, 1.03);
  const bandMat = createPaperMaterial('#FFFFFF', {
    foil: true,
    roughness: 0.24,
    metalness: 0.65,
    emissive: '#FFE099',
    emissiveIntensity: 0.42,
  });
  const bands = new THREE.InstancedMesh(bandGeom, bandMat, count);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = placements[i]!;
    dummy.position.set(p.x, -0.4, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(p.w, p.h, p.d);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    bodies.setColorAt(i, p.color);

    // Rooftop crown accent rim
    dummy.position.set(p.x, p.h - 0.8, p.z);
    dummy.scale.set(p.w, p.h, p.d);
    dummy.updateMatrix();
    bands.setMatrixAt(i, dummy.matrix);
    bands.setColorAt(i, p.foilColor);
  }

  bodies.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  bands.instanceMatrix.needsUpdate = true;
  if (bands.instanceColor) bands.instanceColor.needsUpdate = true;

  // Recessed mechanical floors break up the flat skyline in one draw call.
  const crowns = new THREE.InstancedMesh(bodyGeom, bodyMat, count);
  placements.forEach((p, i) => {
    dummy.rotation.set(0, p.yaw, 0);
    dummy.position.set(p.x, p.h - 0.45, p.z);
    dummy.scale.set(p.w * (i % 2 ? 0.64 : 0.82), 2.4 + i % 6, p.d * 0.7);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
    crowns.setColorAt(i, p.color.clone().multiplyScalar(0.64));
  });
  group.add(bodies, bands, crowns);
  return group;
}

/** Instanced Royal Palms (Palem Raja) lining SCBD, Sudirman, Bundaran HI, Senayan, & Senopati */
function buildInstancedRoyalPalms(
  spline: TrackSpline,
  isClear: (x: number, z: number, margin: number) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'jakarta-instanced-palms';

  const spots: Array<{ x: number; y: number; z: number; scale: number; yaw: number }> = [];
  const rand = seededRandom(778899);

  for (let s = 22; s < spline.length - 15; s += 26) {
    const smp = spline.sample(s);
    // Skip bridges, tunnels, and tight Blok M cobble canyon
    if (smp.surface === 'bridge' || smp.surface === 'tunnel' || smp.pos.y > 2.0 || smp.pos.y < -0.5) continue;
    if (s > 1880 && s < 2095) continue;

    for (const side of [-1, 1]) {
      // Skip inner curb at Bundaran HI ramp & fountain rim where water sits
      if (s > 540 && s < 700 && side === -1) continue;
      // Skip right side right at minimarket trio
      if (s > 815 && s < 880 && side === 1) continue;

      const lat = side * (smp.halfWidth + 5.6);
      const fx = -smp.tangent.z;
      const fz = smp.tangent.x;
      const fl = Math.hypot(fx, fz) || 1;
      const onRoad = side * smp.halfWidth;
      const extra = lat - onRoad;
      const px = smp.pos.x + smp.right.x * onRoad + (fx / fl) * extra;
      const py = smp.pos.y + smp.right.y * onRoad;
      const pz = smp.pos.z + smp.right.z * onRoad + (fz / fl) * extra;

      if (!isClear(px, pz, 2.5)) continue;
      spots.push({ x: px, y: py, z: pz, scale: 0.88 + rand() * 0.34, yaw: rand() * Math.PI * 2 });
    }
  }

  const count = spots.length;
  if (count === 0) return group;

  const trunkGeom = new THREE.CylinderGeometry(0.22, 0.42, 7.6, 8);
  trunkGeom.translate(0, 3.8, 0);
  const trunkMat = createPaperMaterial('#7C6A58', { roughness: 0.88, envMapIntensity: 0.35 });

  // Lush 3D organic tropical crown clusters (replaces flat cone party hats!)
  const crownGeom = new THREE.IcosahedronGeometry(2.35, 1);
  crownGeom.scale(1.18, 0.62, 1.18);
  crownGeom.translate(0, 7.8, 0);
  const crownMat = createPaperMaterial('#317A45', { roughness: 0.82, envMapIntensity: 0.36 });

  const upperCrownGeom = new THREE.IcosahedronGeometry(1.75, 1);
  upperCrownGeom.scale(1.15, 0.68, 1.15);
  upperCrownGeom.translate(0.25, 8.95, -0.15);
  const upperCrownMat = createPaperMaterial('#51A158', { roughness: 0.78, envMapIntensity: 0.42 });

  const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, count);
  const crowns = new THREE.InstancedMesh(crownGeom, crownMat, count);
  const uppers = new THREE.InstancedMesh(upperCrownGeom, upperCrownMat, count);
  trunks.castShadow = true;
  crowns.castShadow = true;
  crowns.receiveShadow = true;
  uppers.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = spots[i]!;
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    uppers.setMatrixAt(i, dummy.matrix);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  uppers.instanceMatrix.needsUpdate = true;

  group.add(trunks, crowns, uppers);
  return group;
}

/** Instanced Modern Jakarta Curved Streetlamps + Sector 4 Green Jalur Sepeda Bollards */
function buildInstancedStreetlampsAndBollards(spline: TrackSpline): THREE.Group {
  const group = new THREE.Group();
  group.name = 'jakarta-instanced-streetlamps';

  const lampSpots: Array<{ pos: THREE.Vector3; yaw: number }> = [];
  for (let s = 18; s < spline.length - 12; s += 38) {
    const smp = spline.sample(s);
    if (smp.surface === 'tunnel') continue;
    const side = Math.floor(s / 38) % 2 === 0 ? 1 : -1;
    const lat = side * (smp.halfWidth + (smp.surface === 'bridge' ? 1.4 : 2.2));
    const p = spline.worldPos(s, lat, 0.15);
    lampSpots.push({
      pos: new THREE.Vector3(p.x, p.y, p.z),
      yaw: smp.yaw + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
    });
  }

  const lCount = lampSpots.length;
  const poleGeom = new THREE.CylinderGeometry(0.12, 0.18, 8.2, 6);
  poleGeom.translate(0, 4.1, 0);
  const armGeom = new THREE.BoxGeometry(0.18, 0.18, 2.3);
  armGeom.translate(0, 8.05, 1.0);
  const headGeom = new THREE.BoxGeometry(0.55, 0.24, 1.05);
  headGeom.translate(0, 7.92, 1.95);

  const poleMat = createPaperMaterial('#2B2F3D');
  const headMat = createPaperMaterial('#FFE6A3', {
    emissive: '#FFC25C',
    emissiveIntensity: 1.5,
  });

  const poles = new THREE.InstancedMesh(poleGeom, poleMat, lCount);
  const arms = new THREE.InstancedMesh(armGeom, poleMat, lCount);
  const heads = new THREE.InstancedMesh(headGeom, headMat, lCount);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < lCount; i++) {
    const ls = lampSpots[i]!;
    dummy.position.copy(ls.pos);
    dummy.rotation.set(0, ls.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    arms.setMatrixAt(i, dummy.matrix);
    heads.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  group.add(poles, arms, heads);

  // Sector 4 Green Jalur Sepeda Sudirman Planter Bollards (s=760..960 along right shoulder!)
  const bollardPositions: THREE.Vector3[] = [];
  for (let s = 762; s <= 958; s += 8) {
    const smp = spline.sample(s);
    const p = spline.worldPos(s, smp.halfWidth + 0.9, 0.2);
    bollardPositions.push(new THREE.Vector3(p.x, p.y, p.z));
  }
  const bGeom = new THREE.CylinderGeometry(0.28, 0.34, 1.05, 6);
  bGeom.translate(0, 0.52, 0);
  const bMat = createPaperMaterial('#1DB863', { emissive: '#107D42', emissiveIntensity: 0.3 });
  const bollards = new THREE.InstancedMesh(bGeom, bMat, bollardPositions.length);
  for (let i = 0; i < bollardPositions.length; i++) {
    dummy.position.copy(bollardPositions[i]!);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bollards.setMatrixAt(i, dummy.matrix);
  }
  bollards.instanceMatrix.needsUpdate = true;
  group.add(bollards);

  return group;
}

// ---------------------------------------------------------------------------
// Master Export: buildJakartaSCBD
// ---------------------------------------------------------------------------

export function buildJakartaSCBD(circuit: CircuitDef, spline: TrackSpline): WorldTrackBuild {
  const root = new THREE.Group();
  root.name = 'world-jakarta-scbd';

  const popUpPieces: PopUpPiece[] = [];
  const shadowTint = circuit.palette.shadowTint || '#36285A';

  const registerPopUp = (
    object: THREE.Object3D,
    kind: 'rise' | 'hinge',
    delay01: number,
  ): void => {
    popUpPieces.push({
      object,
      targetScaleY: object.scale.y || 1,
      targetRotX: object.rotation.x,
      delay01: Math.max(0, Math.min(0.85, delay01)),
      kind,
    });
  };

  // 1. Folded-Cardstock Diorama Base (dips cleanly beneath MRT tunnel!)
  root.add(buildDioramaGround(spline));

  // 2. Full 3D Road Deck, Busway Strip, Curbs, Sidewalks, Bridges, Ramps, Boost Pads, Gantry & Tunnels
  const roadBuild = buildTrackRoadMesh(circuit, spline);
  root.add(roadBuild.group);

  // =========================================================================
  // SECTOR 1: SCBD Corporate Canyon (s = 0..225)
  // =========================================================================
  const pacificPlace = buildPacificPlace(shadowTint);
  placeOnSpline(pacificPlace, spline, 42, 33, -0.1, Math.PI * 0.5);
  root.add(pacificPlace);
  registerPopUp(pacificPlace, 'rise', 0.04);

  const equityTower = buildEquityTower(shadowTint);
  placeOnSpline(equityTower, spline, 56, -31, -0.1, -Math.PI * 0.5);
  root.add(equityTower);
  registerPopUp(equityTower, 'rise', 0.09);

  const districtGate = buildRPPJGantry(spline.sample(102).halfWidth,
    'SCBD  ·  JEND. SUDIRMAN  ↑', 'BURSA EFEK INDONESIA  ·  SEMANGGI', false);
  placeOnSpline(districtGate, spline, 102, 0);
  root.add(districtGate);

  // Nano Banana SCBD Tumbler / Latte / Padel Billboard!
  const scbdBillboard = buildNanoBananaBillboard(
    BILLBOARDS_JKT,
    0,
    0,
    'BURNOUT? BELI TUMBLER 800RB & MAIN PADEL AJA!',
    'SCBD STARTER PACK · LANYARD WAJIB DIPAKAI!',
    13.5,
    7.8,
    4.6,
  );
  placeOnSpline(scbdBillboard, spline, 78, 19.5, 0, Math.PI + 0.25);
  root.add(scbdBillboard);
  registerPopUp(scbdBillboard, 'hinge', 0.14);

  const idxTowers = buildIDXTwinTowers(shadowTint);
  placeOnSpline(idxTowers, spline, 92, 35, -0.1, Math.PI * 0.5);
  root.add(idxTowers);
  registerPopUp(idxTowers, 'rise', 0.18);

  const energyBldg = buildEnergyBuilding(shadowTint);
  placeOnSpline(energyBldg, spline, 96, -33, -0.1, -Math.PI * 0.5);
  root.add(energyBldg);
  registerPopUp(energyBldg, 'rise', 0.21);

  const ashta = buildAshtaDistrict8(shadowTint);
  placeOnSpline(ashta, spline, 2286, -29, -0.1, -Math.PI * 0.5);
  root.add(ashta);
  registerPopUp(ashta, 'rise', 0.26);

  // =========================================================================
  // SECTOR 2: Sudirman Northbound & JPO Phinisi (s = 225..480)
  // =========================================================================
  const rppjGantry = buildRPPJGantry(
    spline.sample(282).halfWidth,
    'KARET  ·  DUKUH ATAS  ↑',
    'JL. JEND. SUDIRMAN  ·  BUNDARAN HI',
  );
  placeOnSpline(rppjGantry, spline, 282, 0, 0, 0);
  root.add(rppjGantry);
  registerPopUp(rppjGantry, 'hinge', 0.3);

  // Iconic bright high-gloss orange JPO Phinisi Karet Sudirman right after the ramp!
  const jpoPhinisi = buildJPOPhinisi(spline.sample(394).halfWidth);
  placeOnSpline(jpoPhinisi, spline, 394, 0, 0, 0);
  root.add(jpoPhinisi);
  registerPopUp(jpoPhinisi, 'rise', 0.34);

  // Blue Jalur Busway cantilevered signs along S2 left edge
  const buswaySignTex = createSignTexture('JALUR BUSWAY', 'NEKAT MASUK = VIRAL!', {
    style: 'rppj-blue',
    width: 448,
    height: 160,
  });
  const buswaySignMat = new THREE.MeshStandardMaterial({
    map: buswaySignTex,
    emissive: '#FFFFFF',
    emissiveMap: buswaySignTex,
    emissiveIntensity: 0.28,
  });
  for (const sBus of [246, 336, 444]) {
    const post = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 6.2, 6),
      createPaperMaterial('#4A5368'),
    );
    pole.position.y = 3.1;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.75, 0.24), buswaySignMat);
    plate.position.set(1.4, 5.5, 0);
    post.add(pole, plate);
    placeOnSpline(post, spline, sBus, -(spline.sample(sBus).halfWidth + 2.1), 0, Math.PI);
    root.add(post);
  }

  // Sudirman sleek mid-corridor foil skyscrapers flanking S2
  const sudirmanTowerE = buildFoilTower(18, 62, 16, '#4B577B', '#4AC7DF', shadowTint, 8);
  placeOnSpline(sudirmanTowerE, spline, 322, 34, -0.1, Math.PI * 0.5);
  const sudirmanTowerW = buildFoilTower(18, 56, 16, '#DDD1C3', '#E8B85C', shadowTint, 7);
  placeOnSpline(sudirmanTowerW, spline, 345, -34, -0.1, -Math.PI * 0.5);
  root.add(sudirmanTowerE, sudirmanTowerW);
  registerPopUp(sudirmanTowerE, 'rise', 0.36);

  // =========================================================================
  // SECTOR 3: Bundaran HI Fountain Bowl (s = 480..745)
  // =========================================================================
  const halteHI = buildHalteBundaranHI(shadowTint);
  placeOnSpline(halteHI, spline, 488, -19.5, -0.1, 0);
  root.add(halteHI);
  registerPopUp(halteHI, 'rise', 0.38);

  const bundaranHI = buildBundaranHIFountain(shadowTint);
  bundaranHI.group.position.set(-145, 0.2, -486);
  root.add(bundaranHI.group);
  registerPopUp(bundaranHI.group, 'rise', 0.41);

  // Plaza Indonesia (outer northeast of Bundaran HI)
  const plazaIndo = buildFoilTower(24, 54, 18, '#EFE2CE', '#E5B454', shadowTint, 7);
  placeOnSpline(plazaIndo, spline, 642, 40, -0.1, Math.PI * 0.5);
  root.add(plazaIndo);
  registerPopUp(plazaIndo, 'rise', 0.44);

  // Grand Indonesia & Menara BCA (outer north apex behind fountain)
  const grandIndo = buildGrandIndonesiaBCA(shadowTint);
  placeOnSpline(grandIndo, spline, 736, 46, -0.1, Math.PI * 0.5);
  root.add(grandIndo);
  registerPopUp(grandIndo, 'rise', 0.46);

  // Hotel Indonesia Kempinski (outer southwest sweeping curve!)
  const kempinski = buildHotelKempinski(shadowTint);
  placeOnSpline(kempinski, spline, 689, 36, -0.1, Math.PI * 0.5);
  root.add(kempinski);
  registerPopUp(kempinski, 'rise', 0.48);

  // =========================================================================
  // SECTOR 4: Sudirman Southbound Slalom (s = 745..995)
  // =========================================================================
  const minimarketTrio = buildEternalMinimarketTrio(shadowTint);
  placeOnSpline(minimarketTrio, spline, 845, 22, -0.1, Math.PI * 0.5);
  root.add(minimarketTrio);
  registerPopUp(minimarketTrio, 'rise', 0.52);

  // Nano Banana MIKSU Ruko Billboard!
  const miksuBillboard = buildNanoBananaBillboard(
    BILLBOARDS_SBY,
    1,
    0,
    'MIKSU: ADA RUKO KOSONG? KAMI HADIR!',
    'CABANG KE-99.999 · ES KRIM 8RB GASPOL!',
    13.2,
    7.6,
    4.5,
  );
  placeOnSpline(miksuBillboard, spline, 896, -21, 0, Math.PI - 0.22);
  root.add(miksuBillboard);
  registerPopUp(miksuBillboard, 'hinge', 0.54);

  // Green Jalur Sepeda overhead sign
  const sepedaGantry = buildRPPJGantry(
    spline.sample(906).halfWidth,
    'SEMANGGI  ·  SENAYAN  ↑',
    'JL. JEND. SUDIRMAN  ·  GBK',
  );
  placeOnSpline(sepedaGantry, spline, 906, 0, 0, 0);
  root.add(sepedaGantry);

  // Nano Banana PROYEK GALIAN Excavator Billboard + Hazard Barriers!
  const galianBillboard = buildNanoBananaBillboard(
    BILLBOARDS_JKT,
    1,
    0,
    'PROYEK GALIAN: SELESAI BESOK (SEJAK 2019)',
    'HARAP MAKLUM · JANGAN LUPA LOMPAT!',
    13.5,
    7.8,
    4.2,
    '#242018',
  );
  placeOnSpline(galianBillboard, spline, 962, 20.5, 0, Math.PI + 0.24);
  root.add(galianBillboard);
  registerPopUp(galianBillboard, 'hinge', 0.56);

  // Hazard yellow-black galian fence panels right beside the excavator billboard
  const hazardTex = createSignTexture('AWAS GALIAN KABEL!', 'PROYEK ABADI SUDIRMAN', {
    style: 'warning',
    width: 512,
    height: 160,
  });
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.85 });
  for (let i = 0; i < 3; i++) {
    const fence = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.5, 0.35), hazardMat);
    placeOnSpline(fence, spline, 968 + i * 9, 14.2, 0.75, Math.PI * 0.5);
    root.add(fence);
  }

  // =========================================================================
  // SECTOR 5: Simpang Susun Semanggi RGB Sky-Loop (s = 995..1415)
  // =========================================================================
  const semanggi = buildSemanggiFlyoverDetails(spline, shadowTint);
  root.add(semanggi.group);

  // =========================================================================
  // SECTOR 6: Senayan / GBK & Patung Pemuda (s = 1415..1685)
  // =========================================================================
  const gbkStadium = buildGBKStadium(shadowTint);
  gbkStadium.position.set(80, -0.2, 74);
  root.add(gbkStadium);
  registerPopUp(gbkStadium, 'rise', 0.58);

  const fxSudirman = buildFxSudirman(shadowTint);
  placeOnSpline(fxSudirman, spline, 1580, 28, -0.1, Math.PI * 0.5);
  root.add(fxSudirman);
  registerPopUp(fxSudirman, 'rise', 0.61);

  const patungPemuda = buildPatungPemuda(shadowTint);
  placeOnSpline(patungPemuda.group, spline, 1642, 23, -0.1, 0);
  root.add(patungPemuda.group);
  registerPopUp(patungPemuda.group, 'rise', 0.63);

  // =========================================================================
  // SECTOR 7: Sisingamangaraja MRT Portal & CSW Glowing Disc (s = 1685..1885)
  // =========================================================================
  const mrtCsw = buildMrtAndCSWDisc(spline, shadowTint);
  root.add(mrtCsw.group);
  registerPopUp(mrtCsw.cswDisc, 'rise', 0.65);

  // =========================================================================
  // SECTOR 8: Blok M Neon Gauntlet (s = 1885..2095)
  // =========================================================================
  // M Bloc Space retro mustard-yellow & sage-green pitched-roof warehouses
  const mblocSpecs: Array<[number, number, string, string, string, string]> = [
    [1918, -20, '#E0A82E', '#B8533E', 'M BLOC SPACE', 'CREATIVE HUB · BLOK M'],
    [1942, 20, '#4F785A', '#C9633B', 'PERURI HERITAGE', 'MUSIK · KOPI · MURAL'],
    [1966, -20, '#D49A34', '#3E634B', 'M BLOC LIVE HOUSE', 'GASPOL MALAM MINGGU!'],
  ];
  for (const [sM, latM, wallM, roofM, tM, subM] of mblocSpecs) {
    const mb = buildMBlocWarehouse(wallM, roofM, tM, subM, shadowTint);
    placeOnSpline(mb, spline, sM, latM, -0.1, latM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    root.add(mb);
    registerPopUp(mb, 'rise', 0.67);
  }

  // Overhead M Bloc warm festoon string lights criss-crossing above the cobble courtyard!
  const festoonBulbMat = createPaperMaterial('#FFE9A3', {
    emissive: '#FFBA42',
    emissiveIntensity: 1.55,
  });
  const festoonWireMat = createPaperMaterial('#221E29');
  const bulbGeom = new THREE.SphereGeometry(0.24, 6, 6);
  for (let sStr = 1916; sStr <= 1974; sStr += 14) {
    const smp = spline.sample(sStr);
    const span = (smp.halfWidth + 4.0) * 2;
    const strand = new THREE.Group();
    const wire = new THREE.Mesh(new THREE.BoxGeometry(span, 0.08, 0.08), festoonWireMat);
    wire.position.y = 8.4;
    strand.add(wire);
    for (let b = -4; b <= 4; b++) {
      const bulb = new THREE.Mesh(bulbGeom, festoonBulbMat);
      const frac = b / 4;
      const sag = (1 - frac * frac) * 0.9;
      bulb.position.set(frac * (span * 0.45), 8.25 - sag, 0);
      strand.add(bulb);
    }
    placeOnSpline(strand, spline, sStr, 0, 0, 0);
    root.add(strand);
  }

  // Little Tokyo Melawai neon izakaya blocks & glowing red lanterns!
  const tokyoSpecs: Array<[number, number, string, string, string, string]> = [
    [1994, 19, 'LITTLE TOKYO', 'MELAWAI · RAMEN & IZAKAYA', '#FF3D9A', '#00E5FF'],
    [2012, -19, 'IZAKAYA 24H', 'KARAOKE BLOK M · GASPOL!', '#00E5FF', '#FFD54F'],
    [2032, 19, 'MELAWAI NEON', 'YAKITORI · BAR & SUSHI', '#FF6B35', '#FF3D9A'],
  ];
  for (const [sT, latT, tT, subT, accT, borT] of tokyoSpecs) {
    const blk = buildLittleTokyoBlock(tT, subT, accT, borT, shadowTint);
    placeOnSpline(blk, spline, sT, latT, -0.1, latT > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    root.add(blk);
    registerPopUp(blk, 'rise', 0.69);
  }

  // Little Tokyo Neon Entry Arch over the road at s = 1986
  const tokyoArch = new THREE.Group();
  const hwTok = spline.sample(1986).halfWidth;
  const toriiRed = createPaperMaterial('#D62B2B', { emissive: '#991414', emissiveIntensity: 0.35 });
  for (const side of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 9.6, 8), toriiRed);
    col.position.set(side * (hwTok + 1.8), 4.8, 0);
    tokyoArch.add(col);
  }
  const topBar = new THREE.Mesh(new THREE.BoxGeometry((hwTok + 3.4) * 2, 0.9, 1.1), toriiRed);
  topBar.position.y = 9.4;
  const tokArchTex = createSignTexture('LITTLE TOKYO · MELAWAI', 'BLOK M NEON GAUNTLET', {
    style: 'neon',
    bg: '#120A22',
    fg: '#FFE866',
    accent: '#FF3D9A',
    border: '#00E5FF',
    width: 640,
    height: 140,
  });
  const tokArchSign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 2.5),
    new THREE.MeshStandardMaterial({
      map: tokArchTex,
      emissive: '#FFFFFF',
      emissiveMap: tokArchTex,
      emissiveIntensity: 0.6,
    }),
  );
  tokArchSign.position.set(0, 9.5, -0.62);
  tokArchSign.rotation.y = Math.PI;
  tokyoArch.add(topBar, tokArchSign);
  placeOnSpline(tokyoArch, spline, 1986, 0, 0, 0);
  root.add(tokyoArch);

  // Gultik Mahakam & Nano Banana PECEL LELE MAS BRUM Neon Tarp!
  const pecelLele = buildGultikAndPecelLele(shadowTint);
  placeOnSpline(pecelLele, spline, 2068, -19.5, -0.1, -Math.PI * 0.5);
  root.add(pecelLele);
  registerPopUp(pecelLele, 'hinge', 0.71);

  // =========================================================================
  // SECTOR 9: Senopati / District 8 Final Dash (s = 2095..2331)
  // =========================================================================
  const senopatiL = buildSenopatiBistro('KOPI SENOPATI', '65RB · ES BATU 80%', '#E5D8C5', shadowTint);
  placeOnSpline(senopatiL, spline, 2138, -21, -0.1, -Math.PI * 0.5);
  const senopatiR = buildSenopatiBistro('BISTRO SENOPATI', 'VALET MEGA-JUMP AHEAD!', '#383A4E', shadowTint);
  placeOnSpline(senopatiR, spline, 2172, 21, -0.1, Math.PI * 0.5);
  root.add(senopatiL, senopatiR);
  registerPopUp(senopatiL, 'rise', 0.16);
  registerPopUp(senopatiR, 'rise', 0.22);

  // Towering Treasury Tower & District 8 framing the final launch into SCBD Start/Finish!
  const treasuryR = buildTreasuryTower(shadowTint);
  placeOnSpline(treasuryR, spline, 2224, 33, -0.1, Math.PI * 0.5);
  const district8L = buildFoilTower(20, 68, 17, '#344161', '#54CBE3', shadowTint, 9);
  placeOnSpline(district8L, spline, 2236, -32, -0.1, -Math.PI * 0.5);
  root.add(treasuryR, district8L);
  registerPopUp(treasuryR, 'rise', 0.08);
  registerPopUp(district8L, 'rise', 0.12);

  // =========================================================================
  // Hero Slotted-Cross Papercraft Trees + Instanced Skyline, Palms & Streetlamps
  // =========================================================================
  const isClear = buildTrackClearanceChecker(spline);

  const heroTreeSpecs: Array<[number, number, string, string, number]> = [
    [24, -19, '#328A52', '#7CD672', 1.35],
    [182, 21, '#2D7D4B', '#72CA68', 1.3],
    [474, 21, '#368E56', '#85DA78', 1.4],
    [742, -21, '#2E7E4C', '#6FC966', 1.35],
    [1465, 22, '#359454', '#8AE07E', 1.45],
    [1515, 22, '#2B7D48', '#73CE6C', 1.5],
    [1602, -21, '#338C50', '#80D876', 1.35],
    [2115, 19, '#398A54', '#7CD470', 1.3],
    [2202, -20, '#32854E', '#76CE6A', 1.35],
    [2292, 20, '#389056', '#86DC7A', 1.4],
    [2292, -20, '#30824C', '#72CA68', 1.4],
  ];
  for (let i = 0; i < heroTreeSpecs.length; i++) {
    const [sT, latT, c1, c2, sc] = heroTreeSpecs[i]!;
    const tree = buildSlottedCrossTree(c1, c2, '#6A4935', sc);
    placeOnSpline(tree, spline, sT, latT, 0, i * 0.7);
    root.add(tree);
    registerPopUp(tree, 'hinge', 0.1 + (i % 5) * 0.11);
  }

  // Batched InstancedMesh city environment for locked 60 FPS
  root.add(buildInstancedSkyline(spline, isClear));
  root.add(buildInstancedRoyalPalms(spline, isClear));
  root.add(buildInstancedStreetlampsAndBollards(spline));

  // =========================================================================
  // Per-Frame Landmark Animations (Semanggi RGBW, MRT Ratangga, Bundaran HI Jets, CSW Halo)
  // =========================================================================
  const tmpColor = new THREE.Color();
  const tmpPos = new THREE.Vector3();
  const tmpAhead = new THREE.Vector3();

  const update = (
    _dt: number,
    elapsedSec: number,
    _playerS: number,
    _playerPos: THREE.Vector3,
    _weatherId: WeatherId,
  ): void => {
    // 1. Animate Bundaran HI fountain water jets & concentric turquoise ripples
    const { jets, ripples } = bundaranHI.anim;
    for (let i = 0; i < jets.length; i++) {
      const jet = jets[i]!;
      const phase = (jet.userData.phase as number) || 0;
      const baseScaleY = (jet.userData.baseScaleY as number) || 1;
      const pulse = 0.72 + 0.34 * Math.sin(elapsedSec * 3.8 + phase);
      jet.scale.set(0.92 + 0.1 * Math.cos(elapsedSec * 4.5 + phase), baseScaleY * pulse, 0.92 + 0.1 * Math.cos(elapsedSec * 4.5 + phase));
    }
    for (let i = 0; i < ripples.length; i++) {
      const ring = ripples[i]!;
      const wave = 1.0 + 0.055 * Math.sin(elapsedSec * 2.6 - i * 1.4);
      ring.scale.set(wave, wave, 1);
    }

    // 2. Animate Simpang Susun Semanggi RGBW LED parapet rainbow wave (cyan -> magenta -> gold -> emerald!)
    const { ledGeometries, ledCount } = semanggi.anim;
    for (let gIdx = 0; gIdx < ledGeometries.length; gIdx++) {
      const colAttr = ledGeometries[gIdx]!.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < ledCount; i++) {
        const hue = (elapsedSec * 0.24 - i * 0.035 + gIdx * 0.18) % 1;
        tmpColor.setHSL(hue < 0 ? hue + 1 : hue, 0.95, 0.62);
        const v0 = i * 2;
        const v1 = v0 + 1;
        colAttr.setXYZ(v0, tmpColor.r, tmpColor.g, tmpColor.b);
        colAttr.setXYZ(v1, tmpColor.r, tmpColor.g, tmpColor.b);
      }
      colAttr.needsUpdate = true;
    }

    // 3. Animate White-and-Blue Ratangga MRT Train gliding smoothly along elevated S7 viaduct!
    const { mrtTrain, mrtCurve, cswGlowRingMat } = mrtCsw.anim;
    const mrtT = 0.5 + 0.42 * Math.sin(elapsedSec * 0.28);
    const aheadT = Math.min(0.995, mrtT + 0.015);
    mrtCurve.getPointAt(mrtT, tmpPos);
    mrtCurve.getPointAt(aheadT, tmpAhead);
    mrtTrain.position.copy(tmpPos).add(new THREE.Vector3(0, 0.45, 0));
    mrtTrain.lookAt(tmpAhead.x, tmpAhead.y + 0.45, tmpAhead.z);

    // 4. Animate CSW-ASEAN glowing circular disc RGB rim & Patung Pemuda flame flicker
    const cswHue = (elapsedSec * 0.16) % 1;
    tmpColor.setHSL(cswHue, 0.95, 0.58);
    cswGlowRingMat.color.copy(tmpColor);
    cswGlowRingMat.emissive.copy(tmpColor);

    const flameFlicker = 0.92 + 0.14 * Math.sin(elapsedSec * 11.5) + 0.06 * Math.cos(elapsedSec * 19.0);
    patungPemuda.flame.scale.set(1, flameFlicker, 1);
  };

  // =========================================================================
  // Clean GPU Resource Disposal (preserving global cached paper grain texture!)
  // =========================================================================
  const dispose = (): void => {
    const sharedGrain = getPaperGrainTexture();
    const disposedGeoms = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    const disposeMaterial = (mat: THREE.Material) => {
      if (disposedMats.has(mat)) return;
      disposedMats.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      for (const tex of [std.map, std.emissiveMap, std.bumpMap, std.roughnessMap, std.alphaMap]) {
        if (tex && tex !== sharedGrain && !isSharedTexture(tex) && !disposedTexs.has(tex)) {
          disposedTexs.add(tex);
          tex.dispose();
        }
      }
      mat.dispose();
    };

    root.traverse((obj) => {
      const renderable = obj as THREE.Mesh;
      if (renderable.geometry && !disposedGeoms.has(renderable.geometry)) {
        disposedGeoms.add(renderable.geometry);
        renderable.geometry.dispose();
      }
      if (renderable.material) {
        if (Array.isArray(renderable.material)) {
          for (const m of renderable.material) disposeMaterial(m);
        } else {
          disposeMaterial(renderable.material);
        }
      }
    });
  };

  return {
    root,
    popUpPieces,
    update,
    dispose,
  };
}
