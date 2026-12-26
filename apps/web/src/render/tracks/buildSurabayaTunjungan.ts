import * as THREE from 'three';
import type { CircuitDef, TrackSpline, WeatherId } from '@brum/shared';
import type { PopUpPiece, WorldTrackBuild } from '../../contracts';
import {
  addPaperCutEdge,
  createBakedToonMesh,
  createBillboardSliceTexture,
  createColonialFacadeTexture,
  createPaperMaterial,
  createSignTexture,
  createSkyscraperFacadeTexture,
  isSharedTexture,
} from '../materials/paperMaterials';
import {
  buildSlottedCrossTree,
  buildTrackRoadMesh,
  placeOnSpline,
} from './trackGeometry';

/** Warm natural sunlit umber-slate shadow tint for Surabaya's grounded sunlit look */
const SHADOW_TINT = '#4A433D';
const EDGE_DARK = '#3B231D';

const SHEET_SURABAYA = '/assets/art/billboards-surabaya.jpg';
const SHEET_SHARED = '/assets/art/billboards-sheet.jpg';

const PAL = {
  cream: '#F3E8D2',
  creamBright: '#FAF4E6',
  ochre: '#D9A45B',
  terracotta: '#C46B48',
  terracottaRoof: '#B54832',
  butter: '#EED69C',
  sageShutter: '#2E473B',
  darkIron: '#222126',
  lampGlow: '#FFB85C',
  tpSlate: '#394658',
  tpConcrete: '#DCE4EE',
  tpGlassA: '#4BA4E6',
  tpGlassB: '#73CBF7',
  crimson: '#C8232C',
  zangrandiRed: '#9B1B24',
  zangrandiCream: '#F5EBD6',
  bambooA: '#2D6E3E',
  bambooB: '#3B8147',
  bambooC: '#4A934A',
  parkGrass: '#639C52',
  parkGrassDeep: '#4B8242',
  riverTurquoise: '#25B3B8',
  riverDeep: '#198A96',
  subSteel: '#3E464E',
  subLower: '#272C33',
  sharkBlue: '#4888B5',
  crocGreen: '#2D7B47',
  bronzeGold: '#B88A3E',
  tuguWhite: '#FBF8F1',
  stonePlinth: '#CFC4B3',
  tabPink: '#F7A8C4',
  tabMagenta: '#E05A94',
  tabYellow: '#F6C936',
  tabWhite: '#FFF6EE',
  asphaltEdge: '#C7B8A1',
};

interface FlagAnimState {
  geometry: THREE.PlaneGeometry;
  basePositions: Float32Array;
  width: number;
}

interface MistParticle {
  origin: THREE.Vector3;
  vel: THREE.Vector3;
  phase: number;
  maxLife: number;
  baseScale: number;
}

interface WaterJetDrop {
  phase: number;
  lateralJitter: number;
  scale: number;
}

interface PetalParticle {
  s: number;
  lateralX: number;
  baseY: number;
  driftSpeedS: number;
  swayFreq: number;
  swayAmp: number;
  phase: number;
  rotSpeedX: number;
  rotSpeedY: number;
  scale: number;
  worldPos: THREE.Vector3;
  gustY: number;
}

interface LanternSwayItem {
  obj: THREE.Object3D;
  phase: number;
  amp: number;
}

interface ResourceTracker {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
}

function createResourceTracker(): ResourceTracker {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  return {
    geometries,
    materials,
    textures,
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      geometries.add(g);
      return g;
    },
    trackMat<T extends THREE.Material>(m: T): T {
      materials.add(m);
      return m;
    },
    trackTex<T extends THREE.Texture>(t: T): T {
      textures.add(t);
      return t;
    },
  };
}

/** Deterministic PRNG so Surabaya's diorama layout is 100% consistent across runs */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function attachCutEdge(
  mesh: THREE.Mesh,
  edgeColor: string | number = EDGE_DARK,
  opacity: number = 0.0,
): THREE.LineSegments {
  // Clean architectural look: zero black wireframe edges attached to buildings/props
  return addPaperCutEdge(mesh, edgeColor, opacity);
}

/**
 * Place a roadside object whose front facade faces local +Z so that it cleanly faces the track.
 * In TrackSpline: local +Z aligns with +tangent, local +X is driver's left (lateralX < 0),
 * local -X is driver's right (lateralX > 0).
 */
function placeFacingRoad(
  obj: THREE.Object3D,
  spline: TrackSpline,
  s: number,
  lateralX: number,
  heightOffset: number = 0,
  extraYawOffset: number = 0,
): THREE.Object3D {
  const faceYaw = lateralX < 0 ? -Math.PI / 2 : Math.PI / 2;
  return placeOnSpline(obj, spline, s, lateralX, heightOffset, faceYaw + extraYawOffset);
}

/**
 * Place a roadside billboard (front face at local +Z) angled toward oncoming drivers (-tangent).
 */
function placeFacingOncoming(
  obj: THREE.Object3D,
  spline: TrackSpline,
  s: number,
  lateralX: number,
  heightOffset: number = 0,
  inwardAngle: number = 0.24,
): THREE.Object3D {
  const yaw = lateralX > 0 ? Math.PI - inwardAngle : Math.PI + inwardAngle;
  return placeOnSpline(obj, spline, s, lateralX, heightOffset, yaw);
}

function registerPopUp(
  popUpPieces: PopUpPiece[],
  object: THREE.Object3D,
  delay01: number,
  kind: 'rise' | 'hinge' = 'rise',
): void {
  popUpPieces.push({
    object,
    targetScaleY: object.scale.y || 1,
    targetRotX: object.rotation.x,
    delay01: Math.max(0, Math.min(0.95, delay01)),
    kind,
  });
}

function createRiverWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = PAL.riverTurquoise;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle paper-printed current bands
    ctx.fillStyle = 'rgba(20, 126, 138, 0.35)';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(i * 44, 0, 18, 256);
    }

    // Stylized papercraft ripple chevrons
    ctx.strokeStyle = 'rgba(232, 252, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let y = 16; y < 256; y += 32) {
      for (let x = 12; x < 256; x += 48) {
        const ox = (y % 64 === 16 ? 0 : 22) + x;
        ctx.beginPath();
        ctx.moveTo(ox % 256, y);
        ctx.quadraticCurveTo((ox + 12) % 256, y - 6, (ox + 24) % 256, y);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFlagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#D61F26';
    ctx.fillRect(0, 0, 256, 80);
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, 80, 256, 80);
    // Subtle paper fiber lines
    ctx.fillStyle = 'rgba(122, 62, 54, 0.08)';
    for (let y = 0; y < 160; y += 6) {
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAwningTexture(stripeA: string, stripeB: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const stripes = 8;
    const sw = canvas.width / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
      ctx.fillRect(i * sw, 0, sw + 1, canvas.height);
    }
    ctx.fillStyle = 'rgba(40, 22, 18, 0.16)';
    ctx.fillRect(0, canvas.height - 6, canvas.width, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSurabayaTunjungan(
  circuit: CircuitDef,
  spline: TrackSpline,
): WorldTrackBuild {
  const root = new THREE.Group();
  root.name = 'SurabayaTunjunganDiorama';

  const popUpPieces: PopUpPiece[] = [];
  const res = createResourceTracker();
  const rng = makeRng(10111945);

  const glowMats: Array<{ mat: THREE.MeshStandardMaterial; dayIntensity: number; duskIntensity: number }> = [];
  const lanternSways: LanternSwayItem[] = [];
  let majapahitFlag: FlagAnimState | null = null;

  const trackMat = <T extends THREE.Material>(m: T): T => res.trackMat(m);
  const paperMat = (
    color: string | number,
    options?: Parameters<typeof createPaperMaterial>[1],
  ): THREE.MeshStandardMaterial => trackMat(createPaperMaterial(color, options));

  const registerGlow = (
    mat: THREE.MeshStandardMaterial,
    dayIntensity: number,
    duskIntensity: number,
  ): THREE.MeshStandardMaterial => {
    glowMats.push({ mat, dayIntensity, duskIntensity });
    return mat;
  };

  const makeToonBox = (
    w: number,
    h: number,
    d: number,
    color: string | number,
    withEdge: boolean = true,
  ): THREE.Mesh => {
    const geo = res.trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = createBakedToonMesh(geo, color, SHADOW_TINT);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (withEdge) attachCutEdge(mesh, EDGE_DARK, 0.36);
    return mesh;
  };

  // Shared core materials (cuts draw-call state switches drastically)
  const matCream = paperMat(PAL.cream);
  const matCreamBright = paperMat(PAL.creamBright);
  const matOchre = paperMat(PAL.ochre);
  const matTerracotta = paperMat(PAL.terracotta);
  const matTerracottaRoof = paperMat(PAL.terracottaRoof);
  const matSageShutter = paperMat(PAL.sageShutter);
  const matDarkIron = paperMat(PAL.darkIron, { roughness: 0.85 });
  const matWarmWindow = registerGlow(
    paperMat('#FFE29A', {
      emissive: '#FFAE42',
      emissiveIntensity: 0.45,
      roughness: 0.72,
    }),
    0.45,
    1.15,
  );
  const matLampGlobe = registerGlow(
    paperMat('#FFF3D1', {
      emissive: PAL.lampGlow,
      emissiveIntensity: 0.85,
      roughness: 0.55,
    }),
    0.75,
    1.55,
  );
  const matCrimson = paperMat(PAL.crimson);
  const matCrimsonGlow = registerGlow(
    paperMat('#FF4D4D', {
      emissive: '#FF2A2A',
      emissiveIntensity: 0.65,
    }),
    0.6,
    1.35,
  );
  const matTpConcrete = paperMat(PAL.tpConcrete);
  const matTpSlate = paperMat(PAL.tpSlate);
  const matTpGlassA = paperMat(PAL.tpGlassA, {
    foil: true,
    roughness: 0.22,
    metalness: 0.55,
    emissive: '#1D5E8F',
    emissiveIntensity: 0.22,
  });
  const matTpGlassB = paperMat(PAL.tpGlassB, {
    foil: true,
    roughness: 0.2,
    metalness: 0.5,
    emissive: '#2878B5',
    emissiveIntensity: 0.25,
  });
  const matSkylightGlass = paperMat('#8BE6F5', {
    foil: true,
    transparent: true,
    opacity: 0.72,
    roughness: 0.18,
    metalness: 0.35,
    emissive: '#44C8E8',
    emissiveIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  const matSkylightBeam = registerGlow(
    paperMat('#FFF7DF', {
      emissive: '#FFE4A8',
      emissiveIntensity: 0.9,
    }),
    0.8,
    1.45,
  );
  const matConcreteWall = paperMat('#D8D0C3');
  const matParkGrass = paperMat(PAL.parkGrass);
  const matParkGrassDeep = paperMat(PAL.parkGrassDeep);
  const matStonePlinth = paperMat('#CFC4B3');
  const matBronze = paperMat(PAL.bronzeGold, { roughness: 0.65, metalness: 0.25 });
  const matAwningRed = paperMat('#FFFFFF', {
    map: res.trackTex(createAwningTexture('#C8232C', '#F9F2E4')),
    side: THREE.DoubleSide,
  });
  const matAwningGreen = paperMat('#FFFFFF', {
    map: res.trackTex(createAwningTexture('#2E6A4E', '#F9F2E4')),
    side: THREE.DoubleSide,
  });
  const matAwningAmber = paperMat('#FFFFFF', {
    map: res.trackTex(createAwningTexture('#D97A2B', '#FAF0DC')),
    side: THREE.DoubleSide,
  });

  // Cached realistic colonial stucco + louvered krepyak-shutter facade materials per wall tone
  const facadeMatCache = new Map<string, THREE.MeshStandardMaterial>();
  let facadeVariantIdx = 1;
  const getKrepyakFacadeMat = (wallColor: string): THREE.MeshStandardMaterial => {
    const existing = facadeMatCache.get(wallColor);
    if (existing) return existing;
    const facade = createColonialFacadeTexture(wallColor, PAL.sageShutter, facadeVariantIdx++);
    const mat = registerGlow(
      paperMat('#FFFFFF', {
        map: facade.map,
        emissive: '#FFD68A',
        emissiveMap: facade.emissiveMap,
        emissiveIntensity: 0.25,
        roughness: 0.78,
        metalness: 0.03,
        envMapIntensity: 0.52,
      }),
      0.22,
      0.72,
    );
    facadeMatCache.set(wallColor, mat);
    return mat;
  };

  // ---------------------------------------------------------------------------
  // 0. CORE TRACK ROAD MESH (road deck, curbs, ramps, boost pads, basic tunnel)
  // ---------------------------------------------------------------------------
  const roadBuild = buildTrackRoadMesh(circuit, spline);
  root.add(roadBuild.group);

  // ---------------------------------------------------------------------------
  // 0.5 SCULPTED PAPERCRAFT DIORAMA GROUND MAT + KALIMAS RIVER
  // ---------------------------------------------------------------------------
  // Build a contoured ground mat that automatically dips beneath the Alun-Alun tunnel (-3.2m)
  // and along the Kalimas River channel (-1.5m), while staying cleanly below all road segments.
  const riverControlPoints = [
    new THREE.Vector3(505, -1.15, 165),
    new THREE.Vector3(472, -1.15, 78),
    new THREE.Vector3(435, -1.15, 5),
    new THREE.Vector3(414, -1.15, -75),
    new THREE.Vector3(394, -1.15, -158),
    new THREE.Vector3(346, -1.15, -218),
    new THREE.Vector3(292, -1.15, -288), // Directly underneath Jembatan Merah (+4.8m)!
    new THREE.Vector3(276, -1.15, -365),
    new THREE.Vector3(260, -1.15, -455),
  ];
  const riverCurve = new THREE.CatmullRomCurve3(riverControlPoints);
  const riverLookupPts = riverCurve.getPoints(90);

  {
    const groundGeo = res.trackGeo(new THREE.PlaneGeometry(1180, 1120, 68, 64));
    groundGeo.rotateX(-Math.PI / 2);
    const centerX = 210;
    const centerZ = 55;
    groundGeo.translate(centerX, 0, centerZ);

    const posAttr = groundGeo.attributes.position as THREE.BufferAttribute;
    const colorArr = new Float32Array(posAttr.count * 3);
    const colBase = new THREE.Color('#B5AC9C'); // Realistic sunlit Surabaya urban stone/terrazzo ground
    const colPark = new THREE.Color('#5A8D4C');
    const colRiverBed = new THREE.Color('#4B7278');
    const colOldTown = new THREE.Color('#A89E8E');
    const tmpCol = new THREE.Color();

    const samples = spline.samples;
    const sampleStride = 4;

    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);

      // Find nearest spline point (fast coarse check)
      let minDistSq = Infinity;
      let nearestIdx = 0;
      for (let k = 0; k < samples.length; k += sampleStride) {
        const sp = samples[k]!.pos;
        const dx = vx - sp.x;
        const dz = vz - sp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDistSq) {
          minDistSq = d2;
          nearestIdx = k;
        }
      }
      const nearest = samples[nearestIdx]!;
      const roadDist = Math.sqrt(minDistSq);

      // Distance to Kalimas River centerline
      let minRivSq = Infinity;
      for (let r = 0; r < riverLookupPts.length; r++) {
        const rp = riverLookupPts[r]!;
        const dx = vx - rp.x;
        const dz = vz - rp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minRivSq) minRivSq = d2;
      }
      const rivDist = Math.sqrt(minRivSq);

      let y = -0.35;
      tmpCol.copy(colBase);

      // Park lawns around Tugu Pahlawan (-10..65, -280..-200) and Bambu Runcing (480..600, 120..360)
      const distTugu = Math.hypot(vx - 8, vz + 255);
      const distBambu = Math.hypot(vx - 540, vz - 245);
      if (distTugu < 75 || distBambu < 95) {
        tmpCol.lerp(colPark, 0.72);
      } else if (vx < 160 && vz < -80) {
        tmpCol.lerp(colOldTown, 0.5);
      }

      // Alun-Alun subterranean tunnel depression (x: 245..455, z: 365..455)
      if (nearest.s >= 565 && nearest.s <= 795 && roadDist < 34) {
        const blend = Math.max(0, 1 - Math.max(0, roadDist - 12) / 22);
        y = Math.min(y, THREE.MathUtils.lerp(y, nearest.pos.y - 0.65, blend));
      }

      // River channel excavation
      if (rivDist < 26) {
        const rBlend = Math.max(0, 1 - Math.max(0, rivDist - 13) / 13);
        y = Math.min(y, THREE.MathUtils.lerp(y, -1.85, rBlend));
        tmpCol.lerp(colRiverBed, rBlend * 0.85);
      }

      // Guarantee terrain NEVER pokes above ANY road segment or ramp!
      if (roadDist < nearest.halfWidth + 8.5) {
        const safeRoadY = nearest.surface === 'bridge' ? Math.min(y, -0.5) : nearest.pos.y - 0.52;
        y = Math.min(y, safeRoadY);
      }

      posAttr.setY(i, y);
      colorArr[i * 3] = tmpCol.r;
      colorArr[i * 3 + 1] = tmpCol.g;
      colorArr[i * 3 + 2] = tmpCol.b;
    }

    groundGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
    groundGeo.computeVertexNormals();

    const groundMat = paperMat('#FFFFFF', {
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.36,
      flatShading: false,
    });
    groundMat.vertexColors = true;
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    root.add(groundMesh);
  }

  // Build stylized Kalimas River ribbon + raised stone embankments + moored perahu boats
  const riverTex = res.trackTex(createRiverWaterTexture());
  {
    const segs = 110;
    const riverHalfW = 13.5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const bankLeftPositions: number[] = [];
    const bankRightPositions: number[] = [];
    const bankIndices: number[] = [];

    const up = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = riverCurve.getPoint(t);
      riverCurve.getTangent(t, tangent);
      side.crossVectors(tangent, up).normalize();

      const lx = p.x - side.x * riverHalfW;
      const lz = p.z - side.z * riverHalfW;
      const rx = p.x + side.x * riverHalfW;
      const rz = p.z + side.z * riverHalfW;

      positions.push(lx, p.y, lz, rx, p.y, rz);
      uvs.push(0, t, 1, t);

      // Embankment walls along left and right river edges
      const blOuterX = p.x - side.x * (riverHalfW + 1.8);
      const blOuterZ = p.z - side.z * (riverHalfW + 1.8);
      bankLeftPositions.push(lx, p.y - 0.3, lz, lx, 0.25, lz, blOuterX, 0.25, blOuterZ);

      const brOuterX = p.x + side.x * (riverHalfW + 1.8);
      const brOuterZ = p.z + side.z * (riverHalfW + 1.8);
      bankRightPositions.push(rx, p.y - 0.3, rz, rx, 0.25, rz, brOuterX, 0.25, brOuterZ);

      if (i < segs) {
        const row = i * 2;
        indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);

        const bRow = i * 3;
        const bNext = (i + 1) * 3;
        // Wall face + top cap
        bankIndices.push(
          bRow, bRow + 1, bNext,
          bRow + 1, bNext + 1, bNext,
          bRow + 1, bRow + 2, bNext + 1,
          bRow + 2, bNext + 2, bNext + 1,
        );
      }
    }

    const riverGeo = res.trackGeo(new THREE.BufferGeometry());
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();

    const riverMat = paperMat('#FFFFFF', {
      map: riverTex,
      foil: true,
      roughness: 0.14,
      metalness: 0.36,
      envMapIntensity: 1.45,
      emissive: '#0C4A56',
      emissiveIntensity: 0.16,
      side: THREE.DoubleSide,
    });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.receiveShadow = true;
    root.add(riverMesh);

    const makeBank = (pts: number[]) => {
      const bg = res.trackGeo(new THREE.BufferGeometry());
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      bg.setIndex(bankIndices);
      bg.computeVertexNormals();
      const bm = new THREE.Mesh(bg, matStonePlinth);
      bm.receiveShadow = true;
      return bm;
    };
    root.add(makeBank(bankLeftPositions));
    root.add(makeBank(bankRightPositions));

    // Cute moored papercraft Kalimas tourist perahu boats with festive canopies
    const boatFracs = [0.22, 0.38, 0.56, 0.78];
    const boatColors = ['#D94A38', '#E6A732', '#2E7D9B', '#C94E78'];
    boatFracs.forEach((f, idx) => {
      const p = riverCurve.getPoint(f);
      const tan = riverCurve.getTangent(f);
      const boat = new THREE.Group();
      const hull = makeToonBox(2.2, 0.7, 6.4, boatColors[idx % boatColors.length]!, true);
      hull.position.y = 0.25;
      boat.add(hull);
      const bow = createBakedToonMesh(
        res.trackGeo(new THREE.ConeGeometry(1.25, 2.2, 4)),
        boatColors[idx % boatColors.length]!,
        SHADOW_TINT,
      );
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(0, 0.3, 4.2);
      boat.add(bow);
      const canopy = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(2.0, 0.12, 3.6)),
        idx % 2 === 0 ? matAwningRed : matAwningAmber,
      );
      canopy.position.set(0, 1.55, -0.3);
      boat.add(canopy);
      const lantern = new THREE.Mesh(res.trackGeo(new THREE.SphereGeometry(0.24, 6, 6)), matLampGlobe);
      lantern.position.set(0, 1.25, 1.7);
      boat.add(lantern);

      boat.position.set(p.x, p.y + 0.08, p.z);
      boat.rotation.y = Math.atan2(tan.x, tan.z);
      root.add(boat);
    });
  }

  // ---------------------------------------------------------------------------
  // REUSABLE HERO BUILDERS (Billboards, Gantries, Colonial Shophouses, Arches)
  // ---------------------------------------------------------------------------
  function buildBillboard(
    sheetUrl: string,
    col: number,
    row: number,
    headline: string,
    subline: string,
    width: number = 14,
    height: number = 8.4,
    poleHeight: number = 5.5,
    frameColor: string = PAL.darkIron,
  ): THREE.Group {
    const group = new THREE.Group();
    const tex = res.trackTex(
      createBillboardSliceTexture(sheetUrl, col, row, 2, 2, headline, subline),
    );
    const faceMat = paperMat('#FFFFFF', {
      map: tex,
      emissive: '#FFFFFF',
      emissiveIntensity: 0.14,
      roughness: 0.78,
    });

    // Twin steel support columns
    const poleGeo = res.trackGeo(new THREE.BoxGeometry(0.65, poleHeight + 1.2, 0.65));
    for (const px of [-width * 0.32, width * 0.32]) {
      const pole = createBakedToonMesh(poleGeo, frameColor, SHADOW_TINT);
      pole.position.set(px, (poleHeight + 1.2) * 0.5, -0.35);
      group.add(pole);
    }

    // Thick cardstock board backing with cut edges
    const backing = makeToonBox(width + 0.7, height + 0.7, 0.65, frameColor, true);
    backing.position.set(0, poleHeight + height * 0.5, 0);
    group.add(backing);

    // Front artwork face (+Z)
    const frontPlane = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(width, height)), faceMat);
    frontPlane.position.set(0, poleHeight + height * 0.5, 0.35);
    group.add(frontPlane);

    // Back painted panel
    const backTrim = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(width - 0.6, height - 0.6)),
      matCream,
    );
    backTrim.rotation.y = Math.PI;
    backTrim.position.set(0, poleHeight + height * 0.5, -0.35);
    group.add(backTrim);

    // Overhead spotlight bar
    for (const lx of [-width * 0.3, 0, width * 0.3]) {
      const lamp = new THREE.Mesh(res.trackGeo(new THREE.BoxGeometry(0.9, 0.25, 0.45)), matLampGlobe);
      lamp.position.set(lx, poleHeight + height + 0.5, 0.75);
      group.add(lamp);
    }

    return group;
  }

  function buildRppjGantry(
    title: string,
    subtitle: string,
    spanWidth: number,
    clearanceY: number = 7.6,
    style: 'rppj-green' | 'rppj-blue' | 'heritage' = 'rppj-green',
  ): THREE.Group {
    const group = new THREE.Group();
    const halfSpan = spanWidth * 0.5;
    const pillarH = clearanceY + 2.6;

    // Steel truss legs on both curbs
    for (const sideSign of [-1, 1]) {
      const leg = makeToonBox(0.85, pillarH, 0.85, '#4A525C', true);
      leg.position.set(sideSign * halfSpan, pillarH * 0.5, 0);
      group.add(leg);
      const base = makeToonBox(1.5, 1.1, 1.5, '#C4B7A4', true);
      base.position.set(sideSign * halfSpan, 0.55, 0);
      group.add(base);
    }

    // Overhead cross-beam
    const beam = makeToonBox(spanWidth + 1.0, 0.85, 0.85, '#59636E', true);
    beam.position.set(0, clearanceY + 0.55, 0);
    group.add(beam);

    // Crisp Indonesian RPPJ Signboard facing oncoming drivers (-Z) AND mirrored back
    const signW = Math.min(spanWidth - 3.6, 17.5);
    const signH = 2.9;
    const signTex = res.trackTex(
      createSignTexture(title, subtitle, { style, width: 1024, height: 256 }),
    );
    const signMat = paperMat('#FFFFFF', {
      map: signTex,
      emissive: '#FFFFFF',
      emissiveIntensity: 0.16,
    });
    const signBox = makeToonBox(signW + 0.4, signH + 0.4, 0.4, '#24332C', true);
    signBox.position.set(0, clearanceY + 1.4, 0);
    group.add(signBox);

    const frontFace = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(signW, signH)), signMat);
    frontFace.rotation.y = Math.PI; // Faces -Z (oncoming drivers!)
    frontFace.position.set(0, clearanceY + 1.4, -0.22);
    group.add(frontFace);

    const backFace = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(signW, signH)), signMat);
    backFace.position.set(0, clearanceY + 1.4, 0.22);
    group.add(backFace);

    return group;
  }

  /**
   * Handcrafted Art Deco Tunjungan Romansa colonial shophouse with recessed ground arcade,
   * deep sage-green louvered krepyak shutters, stepped Dutch gable, and retro striped awning.
   * Lean 8-mesh assembly per building for silky 60 FPS WebGL draw budgets!
   */
  function buildArtDecoShophouse(
    width: number,
    height: number,
    depth: number,
    wallColor: string,
    awningStyle: 'red' | 'green' | 'amber',
    signTitle?: string,
    signSub?: string,
  ): THREE.Group {
    const g = new THREE.Group();

    // Main recessed ground-to-roof building block
    const upperH = height - 4.0;
    const mainBody = makeToonBox(width, height, depth - 1.6, wallColor, true);
    mainBody.position.set(0, height * 0.5, -0.8);
    g.add(mainBody);

    // Upper protruding facade over ground-floor recessed colonnade arcade
    const upperFront = makeToonBox(width, upperH, 1.8, wallColor, true);
    upperFront.position.set(0, 4.0 + upperH * 0.5, depth * 0.5 - 0.9);
    g.add(upperFront);

    // Crisp louvered krepyak shutter facade relief plane on protruding upper front
    const shutterPanel = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(width * 0.96, upperH * 0.92)),
      getKrepyakFacadeMat(wallColor),
    );
    shutterPanel.position.set(0, 4.0 + upperH * 0.5, depth * 0.5 + 0.04);
    g.add(shutterPanel);

    // Ground-floor arcade end piers (2 bold colonial corner pillars framing the recessed arcade)
    const arcadeColGeo = res.trackGeo(new THREE.BoxGeometry(0.75, 4.0, 0.75));
    for (const px of [-width * 0.44, 0, width * 0.44]) {
      const col = new THREE.Mesh(arcadeColGeo, matCreamBright);
      col.position.set(px, 2.0, depth * 0.5 - 0.35);
      g.add(col);
    }

    // Recessed warm glowing ground shopfront windows
    const shopWin = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(width * 0.82, 2.5)),
      matWarmWindow,
    );
    shopWin.position.set(0, 1.9, depth * 0.5 - 1.55);
    g.add(shopWin);

    // Retro striped cafe awning
    const awningMat =
      awningStyle === 'red' ? matAwningRed : awningStyle === 'green' ? matAwningGreen : matAwningAmber;
    const awning = new THREE.Mesh(res.trackGeo(new THREE.BoxGeometry(width * 0.92, 0.14, 2.1)), awningMat);
    awning.position.set(0, 3.85, depth * 0.5 + 0.8);
    awning.rotation.x = 0.28;
    g.add(awning);

    // Raised horizontal stucco bands, framed shop bays and a stepped roofline.
    const trim = new THREE.InstancedMesh(res.trackGeo(new THREE.BoxGeometry(1, 1, 1)), matCreamBright, 9);
    const detail = new THREE.Object3D();
    const strip = (index: number, x: number, y: number, w: number, h: number, z: number) => {
      detail.scale.set(w, h, 0.32);
      detail.position.set(x, y, z);
      detail.updateMatrix();
      trim.setMatrixAt(index, detail.matrix);
    };
    const front = depth / 2;
    strip(0, 0, height, width + 0.3, 0.38, front);
    strip(1, 0, height - 0.57, width, 0.14, front);
    strip(2, 0, height + 1.78, width * 0.49, 0.24, front);
    strip(3, 0, 4.08, width, 0.26, front);
    for (let k = 0; k < 5; k++) {
      strip(4 + k, (k - 2) * width * 0.2, 1.9, 0.12, 2.55, front - 1.47);
    }
    g.add(trim);

    // Stepped Art Deco parapet gable + hipped terracotta roof behind it
    const gable = makeToonBox(width * 0.46, 1.8, 0.7, wallColor, true);
    gable.position.set(0, height + 0.9, depth * 0.5 - 0.3);
    g.add(gable);

    const roof = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(Math.max(width, depth) * 0.62, 3.2, 4)),
      PAL.terracottaRoof,
      SHADOW_TINT,
    );
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(width / Math.max(width, depth), 1, depth / Math.max(width, depth));
    roof.position.set(0, height + 1.6, -0.4);
    attachCutEdge(roof, EDGE_DARK, 0.35);
    g.add(roof);

    if (signTitle) {
      const sTex = res.trackTex(
        createSignTexture(signTitle, signSub, { style: 'heritage', width: 512, height: 144 }),
      );
      const sMesh = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(Math.min(width * 0.85, 9.2), 1.6)),
        paperMat('#FFFFFF', { map: sTex, emissive: '#FFFFFF', emissiveIntensity: 0.18 }),
      );
      sMesh.position.set(0, 4.45, depth * 0.5 + 0.16);
      g.add(sMesh);
    }

    return g;
  }

  // ===========================================================================
  // SECTOR 1: TUNJUNGAN ROMANSA STRAIGHT (s: 0..265)
  // Gedung Siola, Siola Skybridge, Art Deco Shophouses, Hotel Majapahit + Flag
  // ===========================================================================
  {
    // 1A. GEDUNG SIOLA — iconic curved-corner heritage museum right at the S9->S1 corner!
    const siola = new THREE.Group();
    const siolaMain = makeToonBox(24, 15.5, 16, PAL.creamBright, true);
    siolaMain.position.set(0, 7.75, 0);
    siola.add(siolaMain);

    // Signature curved chamfered Art Deco corner drum facing the Tunjungan intersection
    const cornerDrum = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(6.8, 7.0, 17.2, 12, 1, false)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    cornerDrum.position.set(-10.5, 8.6, 5.5);
    attachCutEdge(cornerDrum, EDGE_DARK, 0.35);
    siola.add(cornerDrum);

    // Horizontal Art Deco relief speed-bands & crimson roof trim
    for (const bandY of [4.8, 9.6, 14.5, 16.4]) {
      const band = new THREE.Mesh(
        res.trackGeo(new THREE.CylinderGeometry(7.15, 7.15, 0.45, 12)),
        bandY > 15 ? matCrimson : matTerracotta,
      );
      band.position.set(-10.5, bandY, 5.5);
      siola.add(band);
    }

    // Recessed deep sage-green vertical window bays
    for (let i = -3; i <= 3; i++) {
      const bay = new THREE.Mesh(res.trackGeo(new THREE.BoxGeometry(1.7, 8.2, 0.3)), matSageShutter);
      bay.position.set(i * 3.1, 9.2, 8.1);
      siola.add(bay);
      const glow = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(1.1, 7.2)), matWarmWindow);
      glow.position.set(i * 3.1, 9.2, 8.28);
      siola.add(glow);
    }

    // Bold Red-White MUSEUM SURABAYA · SIOLA rooftop & facade heritage sign
    const siolaSignTex = res.trackTex(
      createSignTexture('MUSEUM SURABAYA · SIOLA', 'GEDUNG CAGAR BUDAYA · TUNJUNGAN', {
        bg: '#C8232C',
        fg: '#FFFDF8',
        accent: '#FFD466',
        border: '#FFFDF8',
        style: 'heritage',
        width: 1024,
        height: 256,
      }),
    );
    const siolaSignMat = paperMat('#FFFFFF', {
      map: siolaSignTex,
      emissive: '#FFFFFF',
      emissiveIntensity: 0.2,
    });
    const siolaBoard = makeToonBox(17.5, 3.6, 0.7, '#FAF4E6', true);
    siolaBoard.position.set(-1.5, 17.8, 7.8);
    siola.add(siolaBoard);
    const siolaSignFront = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(16.8, 3.1)),
      siolaSignMat,
    );
    siolaSignFront.position.set(-1.5, 17.8, 8.2);
    siola.add(siolaSignFront);

    // Additional corner angle sign facing S9 final approach!
    const siolaApproachSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(12.5, 2.8)),
      siolaSignMat,
    );
    siolaApproachSign.position.set(-14.6, 12.2, 10.2);
    siolaApproachSign.rotation.y = -Math.PI * 0.25;
    siola.add(siolaApproachSign);

    root.add(placeFacingRoad(siola, spline, 2362, -22.5, 0, -0.06));
    registerPopUp(popUpPieces, siola, 0.02, 'rise');

    // 1B. SIOLA SKYBRIDGE — spanning Jl. Tunjungan right past the Start/Finish gantry at s = 26!
    const skybridge = new THREE.Group();
    const bridgeSpan = 27.5;
    const bridgeY = 8.0;

    for (const sideSign of [-1, 1]) {
      // Stair tower anchor
      const tower = makeToonBox(4.2, 11.4, 5.2, PAL.creamBright, true);
      tower.position.set(sideSign * (bridgeSpan * 0.5 + 1.6), 5.7, 0);
      skybridge.add(tower);
      const towerWindow = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(2.2, 6.8, 5.4)),
        matTpGlassB,
      );
      towerWindow.position.set(sideSign * (bridgeSpan * 0.5 + 1.6), 5.8, 0);
      skybridge.add(towerWindow);
      const towerCap = makeToonBox(4.8, 0.9, 5.8, PAL.terracottaRoof, true);
      towerCap.position.set(sideSign * (bridgeSpan * 0.5 + 1.6), 11.6, 0);
      skybridge.add(towerCap);
    }

    // Pedestrian bridge deck & ribbed Art Deco canopy
    const deck = makeToonBox(bridgeSpan, 0.8, 4.4, PAL.creamBright, true);
    deck.position.set(0, bridgeY, 0);
    skybridge.add(deck);

    const glassWall = new THREE.Mesh(
      res.trackGeo(new THREE.BoxGeometry(bridgeSpan - 0.8, 2.6, 3.8)),
      matSkylightGlass,
    );
    glassWall.position.set(0, bridgeY + 1.65, 0);
    skybridge.add(glassWall);

    // Repeating curved ribs along bridge
    for (let x = -bridgeSpan * 0.45; x <= bridgeSpan * 0.45; x += 2.4) {
      const rib = makeToonBox(0.32, 3.4, 4.6, PAL.crimson, false);
      rib.position.set(x, bridgeY + 1.9, 0);
      skybridge.add(rib);
    }
    const roofSlab = makeToonBox(bridgeSpan + 0.6, 0.45, 5.0, PAL.creamBright, true);
    roofSlab.position.set(0, bridgeY + 3.55, 0);
    skybridge.add(roofSlab);

    // Underside glowing finish strip
    const underGlow = new THREE.Mesh(
      res.trackGeo(new THREE.BoxGeometry(bridgeSpan - 2, 0.22, 0.8)),
      matLampGlobe,
    );
    underGlow.position.set(0, bridgeY - 0.45, 0);
    skybridge.add(underGlow);

    // Welcoming Siola banner on both sides
    const sbTex = res.trackTex(
      createSignTexture('SIOLA · TUNJUNGAN ROMANSA', 'SURABAYA GP · START / FINISH', {
        bg: '#1A3B2D',
        fg: '#FFF7E4',
        accent: '#FFB84C',
        border: '#FFB84C',
        style: 'heritage',
        width: 1024,
        height: 220,
      }),
    );
    const sbMat = paperMat('#FFFFFF', { map: sbTex, emissive: '#FFFFFF', emissiveIntensity: 0.2 });
    const sbFront = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(17.5, 2.3)), sbMat);
    sbFront.rotation.y = Math.PI;
    sbFront.position.set(0, bridgeY + 1.65, -2.36);
    skybridge.add(sbFront);
    const sbBack = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(17.5, 2.3)), sbMat);
    sbBack.position.set(0, bridgeY + 1.65, 2.36);
    skybridge.add(sbBack);

    root.add(placeOnSpline(skybridge, spline, 26, 0, 0, 0));
    registerPopUp(popUpPieces, skybridge, 0.05, 'rise');

    // 1C. CONTINUOUS TUNJUNGAN ROMANSA ART DECO SHOPHOUSES (both sides along S1)
    const rukoSpecs: Array<{
      s: number;
      side: -1 | 1;
      w: number;
      h: number;
      color: string;
      awning: 'red' | 'green' | 'amber';
      sign?: string;
      sub?: string;
    }> = [
      // Right side (West of Jl. Tunjungan) — continuous row past Siola Skybridge!
      { s: 46, side: 1, w: 18, h: 11.5, color: PAL.cream, awning: 'red', sign: 'KOPI TUNJUNGAN', sub: 'SEJAK 1954' },
      { s: 68, side: 1, w: 19, h: 12.0, color: PAL.terracotta, awning: 'amber', sign: 'TOKO BUKU ROMANSA', sub: 'KOTA PAHLAWAN' },
      { s: 90, side: 1, w: 18, h: 10.4, color: PAL.ochre, awning: 'green' },
      { s: 114, side: 1, w: 19, h: 11.8, color: PAL.butter, awning: 'green' },
      { s: 142, side: 1, w: 22, h: 11.2, color: PAL.terracotta, awning: 'red', sign: 'PASAR TUNJUNGAN', sub: 'ARCADE KULINER · SHORTCUT!' },
      { s: 170, side: 1, w: 19, h: 10.6, color: PAL.cream, awning: 'amber' },
      { s: 195, side: 1, w: 19, h: 12.4, color: PAL.ochre, awning: 'green', sign: 'CAFE ART DECO 1938', sub: 'ES KOPI SUSU REK' },
      { s: 220, side: 1, w: 18, h: 11.0, color: PAL.cream, awning: 'red' },
      { s: 244, side: 1, w: 18, h: 10.8, color: PAL.terracotta, awning: 'amber' },
      // Left side (East of Jl. Tunjungan) flanking Siola & Hotel Majapahit
      { s: 48, side: -1, w: 18, h: 11.2, color: PAL.ochre, awning: 'green', sign: 'BATIK SUROBOYO', sub: 'HERITAGE HOUSE' },
      { s: 70, side: -1, w: 19, h: 10.4, color: PAL.cream, awning: 'red' },
      { s: 92, side: -1, w: 18, h: 12.2, color: PAL.terracotta, awning: 'amber' },
      { s: 114, side: -1, w: 18, h: 10.8, color: PAL.butter, awning: 'green', sign: 'BENGKEL VESPA TUA', sub: 'TUNJUNGAN' },
      { s: 136, side: -1, w: 17, h: 10.4, color: PAL.cream, awning: 'red' },
      { s: 256, side: -1, w: 17, h: 11.5, color: PAL.ochre, awning: 'amber' },
    ];

    rukoSpecs.forEach((spec, idx) => {
      const ruko = buildArtDecoShophouse(
        spec.w,
        spec.h,
        11.5,
        spec.color,
        spec.awning,
        spec.sign,
        spec.sub,
      );
      const smp = spline.sample(spec.s);
      const lat = spec.side * (smp.halfWidth + 8.6);
      root.add(placeFacingRoad(ruko, spline, spec.s, lat, 0));
      if (idx < 10) {
        registerPopUp(popUpPieces, ruko, 0.08 + idx * 0.025, 'hinge');
      }
    });

    // 1D. HOTEL MAJAPAHIT (LEFT side s = 165..238) — Dutch Colonial Symmetrical Landmark + Waving Merah-Putih Flag!
    const majapahit = new THREE.Group();
    // Landscaped white stone front terrace wall + entry courtyard
    const terrace = makeToonBox(56, 0.8, 22, PAL.cream, false);
    terrace.position.set(0, 0.4, 2.5);
    majapahit.add(terrace);

    // Symmetrical left & right colonial wings
    for (const wx of [-17.5, 17.5]) {
      const wing = makeToonBox(21, 9.2, 13, PAL.creamBright, true);
      wing.position.set(wx, 5.0, -2.5);
      majapahit.add(wing);

      // Verandah pillars
      for (let c = -2; c <= 2; c++) {
        const col = makeToonBox(0.6, 5.2, 0.6, PAL.creamBright, false);
        col.position.set(wx + c * 4.2, 3.0, 5.2);
        majapahit.add(col);
      }
      const verandahRoof = makeToonBox(21.4, 0.6, 3.2, PAL.terracottaRoof, false);
      verandahRoof.position.set(wx, 5.7, 4.4);
      majapahit.add(verandahRoof);

      // Sage-green shutters along upper wing
      for (let c = -2; c <= 2; c++) {
        const sh = new THREE.Mesh(
          res.trackGeo(new THREE.BoxGeometry(1.7, 2.4, 0.22)),
          matSageShutter,
        );
        sh.position.set(wx + c * 4.0, 7.6, 4.1);
        majapahit.add(sh);
      }

      // Hipped terracotta tile roof over each wing
      const wingRoof = createBakedToonMesh(
        res.trackGeo(new THREE.ConeGeometry(14.8, 4.6, 4)),
        PAL.terracottaRoof,
        SHADOW_TINT,
      );
      wingRoof.rotation.y = Math.PI / 4;
      wingRoof.scale.set(1.08, 1.0, 0.68);
      wingRoof.position.set(wx, 11.9, -2.5);
      attachCutEdge(wingRoof, EDGE_DARK, 0.35);
      majapahit.add(wingRoof);
    }

    // Deep veranda shadows and slender rails along both hotel wings.
    const railing = new THREE.InstancedMesh(res.trackGeo(new THREE.BoxGeometry(1, 1, 1)), matSageShutter, 86);
    const bar = new THREE.Object3D();
    for (let side = 0; side < 2; side++) {
      const x = side === 0 ? -17.5 : 17.5;
      for (let i = 0; i < 43; i++) {
        if (i < 41) {
          bar.scale.set(0.075, 1.05, 0.09);
          bar.position.set(x - 10 + i / 2, 6.52, 5.8);
        } else {
          bar.scale.set(20.4, 0.105, 0.14);
          bar.position.set(x, i === 41 ? 6.1 : 7.05, 5.8);
        }
        bar.updateMatrix();
        railing.setMatrixAt(side * 43 + i, bar.matrix);
      }
    }
    majapahit.add(railing);

    // Grand Central Turret Pavilion (historic Yamato / Oranje Hotel flag tower!)
    const centerBlock = makeToonBox(14.5, 13.5, 15, PAL.creamBright, true);
    centerBlock.position.set(0, 7.15, -1.5);
    majapahit.add(centerBlock);

    // Grand arched entrance porte-cochere
    const porticoRoof = makeToonBox(11.5, 1.0, 6.2, PAL.creamBright, true);
    porticoRoof.position.set(0, 5.8, 7.8);
    majapahit.add(porticoRoof);
    for (const px of [-4.6, 4.6]) {
      const pCol = makeToonBox(0.9, 5.4, 0.9, PAL.creamBright, false);
      pCol.position.set(px, 3.1, 10.2);
      majapahit.add(pCol);
    }

    // Iconic stepped turret dome spire
    const turret = makeToonBox(8.6, 5.2, 8.6, PAL.creamBright, true);
    turret.position.set(0, 16.2, 1.0);
    majapahit.add(turret);
    const turretRoof = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(6.6, 4.4, 4)),
      PAL.terracottaRoof,
      SHADOW_TINT,
    );
    turretRoof.rotation.y = Math.PI / 4;
    turretRoof.position.set(0, 20.8, 1.0);
    attachCutEdge(turretRoof, EDGE_DARK, 0.38);
    majapahit.add(turretRoof);

    // Flagpole + Animated Waving MERAH-PUTIH Indonesian Flag!
    const flagpole = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 9.5, 8)),
      matCreamBright,
    );
    flagpole.position.set(0, 26.8, 1.0);
    majapahit.add(flagpole);
    const finial = new THREE.Mesh(res.trackGeo(new THREE.SphereGeometry(0.32, 8, 8)), matBronze);
    finial.position.set(0, 31.6, 1.0);
    majapahit.add(finial);

    const flagW = 5.4;
    const flagH = 3.2;
    const flagGeo = res.trackGeo(new THREE.PlaneGeometry(flagW, flagH, 14, 4));
    // Shift geometry so x = 0 attaches directly to flagpole
    flagGeo.translate(flagW * 0.5, 0, 0);
    const flagTex = res.trackTex(createFlagTexture());
    const flagMat = paperMat('#FFFFFF', {
      map: flagTex,
      side: THREE.DoubleSide,
      roughness: 0.88,
      flatShading: false,
    });
    const flagMesh = new THREE.Mesh(flagGeo, flagMat);
    flagMesh.position.set(0.12, 29.6, 1.0);
    flagMesh.castShadow = true;
    majapahit.add(flagMesh);

    majapahitFlag = {
      geometry: flagGeo,
      basePositions: new Float32Array((flagGeo.attributes.position as THREE.BufferAttribute).array),
      width: flagW,
    };

    // Hotel Majapahit golden heritage fascia sign
    const majSignTex = res.trackTex(
      createSignTexture('HOTEL MAJAPAHIT', 'HISTORIC LANDMARK · EST. 1910 · MERDEKA!', {
        bg: '#1E332B',
        fg: '#FFF5DF',
        accent: '#E3B452',
        border: '#E3B452',
        style: 'heritage',
        width: 1024,
        height: 220,
      }),
    );
    const majSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(11.0, 2.2)),
      paperMat('#FFFFFF', { map: majSignTex, emissive: '#FFFFFF', emissiveIntensity: 0.16 }),
    );
    majSign.position.set(0, 7.6, 10.95);
    majapahit.add(majSign);

    root.add(placeFacingRoad(majapahit, spline, 200, -25.5, 0));
    registerPopUp(popUpPieces, majapahit, 0.14, 'rise');

    // S1->S2 Directional Green RPPJ Gantry at s = 262
    const rppjS1 = buildRppjGantry(
      '↑ TUNJUNGAN PLAZA  ·  EMBONG MALANG',
      'JL. GUBERNUR SURYO  ·  GRAHADI  ←',
      (spline.sample(262).halfWidth + 2.8) * 2,
      7.8,
      'rppj-green',
    );
    root.add(placeOnSpline(rppjS1, spline, 262, 0, 0, 0));
    registerPopUp(popUpPieces, rppjS1, 0.18, 'rise');
  }

  // ===========================================================================
  // SECTOR 2: TUNJUNGAN PLAZA GLASS CANYON & RAWON SETAN (s: 265..560)
  // Tall foil-glass TP towers, elevated glass skybridges, Rawon Setan & Miksu!
  // ===========================================================================
  {
    const tpFacadeA = createSkyscraperFacadeTexture('#3474A8', '#C6D4E4', 0.26, 21);
    const tpFacadeB = createSkyscraperFacadeTexture('#3E86B8', '#D2DCE8', 0.3, 22);
    const tpGlassWallMatA = registerGlow(
      paperMat('#FFFFFF', {
        map: tpFacadeA.map,
        emissive: '#FFE8B8',
        emissiveMap: tpFacadeA.emissiveMap,
        emissiveIntensity: 0.28,
        roughness: 0.18,
        metalness: 0.55,
        envMapIntensity: 1.35,
      }),
      0.24,
      0.68,
    );
    const tpGlassWallMatB = registerGlow(
      paperMat('#FFFFFF', {
        map: tpFacadeB.map,
        emissive: '#FFE8B8',
        emissiveMap: tpFacadeB.emissiveMap,
        emissiveIntensity: 0.32,
        roughness: 0.16,
        metalness: 0.58,
        envMapIntensity: 1.4,
      }),
      0.26,
      0.72,
    );

    const buildTpTower = (w: number, h: number, d: number, glassMat: THREE.Material, label?: string) => {
      const g = new THREE.Group();
      const facadeMat = glassMat === matTpGlassA ? tpGlassWallMatA : tpGlassWallMatB;
      const boxGeo = res.trackGeo(new THREE.BoxGeometry(w, h, d));
      // True-to-scale architectural glass curtain-wall UV tiling
      const uv = boxGeo.getAttribute('uv');
      const norm = boxGeo.getAttribute('normal');
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(norm.getY(i)) > 0.5) continue;
        const faceW = Math.abs(norm.getX(i)) > 0.5 ? d : w;
        uv.setXY(i, uv.getX(i) * (faceW / 24), uv.getY(i) * (h / 42));
      }
      uv.needsUpdate = true;

      const core = new THREE.Mesh(boxGeo, [
        facadeMat,
        facadeMat,
        matTpConcrete,
        matTpConcrete,
        facadeMat,
        facadeMat,
      ]);
      core.position.y = h * 0.5;
      core.castShadow = true;
      core.receiveShadow = true;
      g.add(core);

      // Crisp architectural light-concrete vertical structural fins
      for (const fx of [-w * 0.46, 0, w * 0.46]) {
        const fin = makeToonBox(0.9, h + 1.2, d + 0.5, PAL.tpConcrete, false);
        fin.position.set(fx, (h + 1.2) * 0.5, 0);
        g.add(fin);
      }

      // Stepped skyscraper crown + spire
      const crown = makeToonBox(w * 0.72, 4.5, d * 0.72, PAL.tpConcrete, true);
      crown.position.y = h + 2.25;
      g.add(crown);

      const spire = new THREE.Mesh(
        res.trackGeo(new THREE.CylinderGeometry(0.15, 0.65, 9.0, 8)),
        matTpConcrete,
      );
      spire.position.y = h + 8.5;
      g.add(spire);

      if (label) {
        const tex = res.trackTex(
          createSignTexture(label, 'SUPERBLOCK SURABAYA', {
            bg: '#0E2442',
            fg: '#FFFFFF',
            accent: '#57C4FF',
            border: '#57C4FF',
            style: 'neon',
            width: 512,
            height: 160,
          }),
        );
        const sign = new THREE.Mesh(
          res.trackGeo(new THREE.PlaneGeometry(w * 0.85, 3.2)),
          paperMat('#FFFFFF', { map: tex, emissive: '#7FD6FF', emissiveIntensity: 0.3 }),
        );
        sign.position.set(0, h - 2.5, d * 0.5 + 0.42);
        g.add(sign);
      }
      return g;
    };

    const tpSpecs = [
      { s: 295, side: -1, w: 22, h: 48, d: 18, glass: matTpGlassA, label: 'TUNJUNGAN PLAZA 1' },
      { s: 330, side: -1, w: 24, h: 62, d: 20, glass: matTpGlassB, label: 'TP 5 · PEAK' },
      { s: 368, side: -1, w: 22, h: 54, d: 18, glass: matTpGlassA },
      { s: 405, side: -1, w: 20, h: 42, d: 17, glass: matTpGlassB },
      { s: 300, side: 1, w: 24, h: 56, d: 19, glass: matTpGlassB, label: 'TUNJUNGAN PLAZA 6' },
      { s: 338, side: 1, w: 22, h: 66, d: 20, glass: matTpGlassA, label: 'SHERATON · TP' },
      { s: 378, side: 1, w: 21, h: 46, d: 18, glass: matTpGlassB },
    ];

    tpSpecs.forEach((tp, idx) => {
      const tower = buildTpTower(tp.w, tp.h, tp.d, tp.glass, tp.label);
      const smp = spline.sample(tp.s);
      root.add(placeFacingRoad(tower, spline, tp.s, tp.side * (smp.halfWidth + 14.5), 0));
      registerPopUp(popUpPieces, tower, 0.2 + idx * 0.03, 'rise');
    });

    // Two Dramatic Elevated Glass Skybridges crossing TP Glass Canyon overhead!
    for (const [bIdx, sb] of [
      { s: 318, y: 9.2 },
      { s: 372, y: 11.2 },
    ].entries()) {
      const span = 29.5;
      const gBridge = new THREE.Group();
      const tube = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(span, 3.6, 4.4)),
        matSkylightGlass,
      );
      tube.position.y = sb.y + 1.8;
      gBridge.add(tube);

      const floor = makeToonBox(span + 0.4, 0.55, 4.8, PAL.tpConcrete, true);
      floor.position.y = sb.y;
      gBridge.add(floor);
      const ceiling = makeToonBox(span + 0.4, 0.5, 4.8, PAL.tpConcrete, true);
      ceiling.position.y = sb.y + 3.7;
      gBridge.add(ceiling);

      // Glowing neon edge strip
      const neonMat = registerGlow(
        paperMat('#7AD8FF', { emissive: '#38B6FF', emissiveIntensity: 0.75 }),
        0.55,
        1.4,
      );
      const trim = new THREE.Mesh(res.trackGeo(new THREE.BoxGeometry(span, 0.26, 4.9)), neonMat);
      trim.position.y = sb.y - 0.1;
      gBridge.add(trim);

      // Side piers anchored outside curbs
      for (const sideSign of [-1, 1]) {
        const pier = makeToonBox(1.8, sb.y + 3.6, 2.6, PAL.tpConcrete, true);
        pier.position.set(sideSign * (span * 0.5 + 0.5), (sb.y + 3.6) * 0.5, 0);
        gBridge.add(pier);
      }

      root.add(placeOnSpline(gBridge, spline, sb.s, 0, 0, 0));
      registerPopUp(popUpPieces, gBridge, 0.24 + bIdx * 0.04, 'rise');
    }

    // Glowing RAWON SETAN LV. MAX Corner Storefront (s = 425, right/outside of sweeper!)
    const rawonShop = new THREE.Group();
    const rawonBody = makeToonBox(19, 9.4, 11.5, '#2A1B1E', true);
    rawonBody.position.y = 4.7;
    rawonShop.add(rawonBody);
    const rawonTrim = makeToonBox(19.6, 1.2, 12.1, '#D92B2B', true);
    rawonTrim.position.y = 9.8;
    rawonShop.add(rawonTrim);
    const rawonAwning = new THREE.Mesh(
      res.trackGeo(new THREE.BoxGeometry(18.5, 0.16, 2.8)),
      matAwningRed,
    );
    rawonAwning.position.set(0, 4.1, 6.8);
    rawonAwning.rotation.x = 0.28;
    rawonShop.add(rawonAwning);
    const rawonGlowWin = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(15.5, 3.0)),
      matWarmWindow,
    );
    rawonGlowWin.position.set(0, 2.1, 5.82);
    rawonShop.add(rawonGlowWin);

    // Giant steaming black cauldron + fiery chili emblem on roof!
    const cauldron = createBakedToonMesh(
      res.trackGeo(new THREE.SphereGeometry(2.6, 10, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65)),
      '#1C191C',
      SHADOW_TINT,
    );
    cauldron.position.set(0, 12.4, 1.5);
    rawonShop.add(cauldron);
    const broth = new THREE.Mesh(
      res.trackGeo(new THREE.CircleGeometry(2.3, 10)),
      matCrimsonGlow,
    );
    broth.rotation.x = -Math.PI / 2;
    broth.position.set(0, 13.4, 1.5);
    rawonShop.add(broth);

    const rawonSignTex = res.trackTex(
      createSignTexture('RAWON SETAN LV. MAX', 'EMBONG MALANG · PEDAS NAMPOL REK!', {
        bg: '#1A0B0E',
        fg: '#FFEFB5',
        accent: '#FF3B24',
        border: '#FF542E',
        style: 'neon',
        width: 1024,
        height: 220,
      }),
    );
    const rawonSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(16.5, 2.7)),
      paperMat('#FFFFFF', { map: rawonSignTex, emissive: '#FF6B42', emissiveIntensity: 0.35 }),
    );
    rawonSign.position.set(0, 6.8, 5.85);
    rawonShop.add(rawonSign);

    root.add(placeFacingRoad(rawonShop, spline, 428, 19.5, 0));
    registerPopUp(popUpPieces, rawonShop, 0.28, 'hinge');

    // Nano Banana Billboard: RAWON SETAN (billboards-surabaya.jpg col=0, row=0)
    const rawonBillboard = buildBillboard(
      SHEET_SURABAYA,
      0,
      0,
      'RAWON SETAN LV. MAX!',
      'KUAH HITAM · KERINGAT BERCUCURAN!',
      15.5,
      9.2,
      5.5,
      '#2B1418',
    );
    root.add(placeFacingOncoming(rawonBillboard, spline, 462, 18.2, 0, 0.32));
    registerPopUp(popUpPieces, rawonBillboard, 0.31, 'hinge');

    // MIKSU Corner Ruko + Nano Banana Billboard (billboards-surabaya.jpg col=1, row=0)
    const miksuRuko = buildArtDecoShophouse(
      14,
      9.2,
      10,
      '#FFF5F5',
      'red',
      'MIKSU ICE CREAM',
      'ADA RUKO KOSONG? KAMI HADIR!',
    );
    root.add(placeFacingRoad(miksuRuko, spline, 492, -18.5, 0));

    const miksuBillboard = buildBillboard(
      SHEET_SURABAYA,
      1,
      0,
      'MIKSU: ADA RUKO KOSONG?',
      'KAMI HADIR! ES KRIM GASPOL Rp 8.000!',
      14.5,
      8.6,
      5.2,
      '#B81D24',
    );
    root.add(placeFacingOncoming(miksuBillboard, spline, 518, 18.0, 0, 0.26));
    registerPopUp(popUpPieces, miksuBillboard, 0.34, 'hinge');
  }

  // ===========================================================================
  // SECTOR 3: GRAHADI, ALUN-ALUN TUNNEL, BALAI PEMUDA & ZANGRANDI (s: 560..840)
  // ===========================================================================
  {
    // 3A. GEDUNG NEGARA GRAHADI (s = 582, LEFT side) — Stately White Indisch Empire Colonnade
    const grahadi = new THREE.Group();
    const plinth = makeToonBox(44, 1.4, 20, PAL.creamBright, false);
    plinth.position.y = 0.7;
    grahadi.add(plinth);

    const palaceBody = makeToonBox(40, 10.5, 14, PAL.tuguWhite, true);
    palaceBody.position.set(0, 6.6, -2.5);
    grahadi.add(palaceBody);

    // 8 Grand White Doric Colonnade Pillars across the portico
    for (let i = 0; i < 8; i++) {
      const cx = -16.8 + i * 4.8;
      const col = createBakedToonMesh(
        res.trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 8.8, 10)),
        PAL.tuguWhite,
        SHADOW_TINT,
      );
      col.position.set(cx, 5.8, 6.4);
      grahadi.add(col);
    }

    // Neoclassical triangular pediment + frieze
    const frieze = makeToonBox(39, 1.3, 4.5, PAL.tuguWhite, true);
    frieze.position.set(0, 10.8, 5.5);
    grahadi.add(frieze);

    const pediment = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(10.5, 4.2, 3)),
      PAL.tuguWhite,
      SHADOW_TINT,
    );
    pediment.scale.set(1.6, 1, 0.35);
    pediment.position.set(0, 13.5, 6.5);
    attachCutEdge(pediment, EDGE_DARK, 0.35);
    grahadi.add(pediment);

    // Warm terracotta hipped palace roof
    const gRoof = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(24, 6.2, 4)),
      PAL.terracottaRoof,
      SHADOW_TINT,
    );
    gRoof.rotation.y = Math.PI / 4;
    gRoof.scale.set(1.3, 1, 0.56);
    gRoof.position.set(0, 14.8, -2.2);
    attachCutEdge(gRoof, EDGE_DARK, 0.35);
    grahadi.add(gRoof);

    const gSignTex = res.trackTex(
      createSignTexture('GEDUNG NEGARA GRAHADI', 'EST. 1795 · JALAN GUBERNUR SURYO', {
        style: 'heritage',
        width: 768,
        height: 160,
      }),
    );
    const gSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(12.5, 2.1)),
      paperMat('#FFFFFF', { map: gSignTex }),
    );
    gSign.position.set(0, 10.8, 7.82);
    grahadi.add(gSign);

    root.add(placeFacingRoad(grahadi, spline, 582, -25.0, 0));
    registerPopUp(popUpPieces, grahadi, 0.37, 'rise');

    // 3B. SUBTERRANEAN ALUN-ALUN SURABAYA SKYLIGHT TUNNEL DRESSING (s: 602..775)
    // Complements buildTrackRoadMesh's structural tunnel shell cleanly:
    // - Architectural glass-skylight welcoming arch 10m before portal (s = 592, zero overlap!)
    // - Surface-level Alun-Alun glass skylight pavilion roof resting atop the tunnel roof (+7.05m)
    // - Glowing overhead skylight light-beams & warm gallery exhibition frames staggered inside!
    const alunApproachArch = new THREE.Group();
    const portalW = 26.8;
    const portalH = 7.6;
    for (const sgn of [-1, 1]) {
      const pWall = makeToonBox(2.0, portalH, 2.8, PAL.creamBright, true);
      pWall.position.set(sgn * (portalW * 0.5), portalH * 0.5, 0);
      alunApproachArch.add(pWall);
    }
    const pLintel = makeToonBox(portalW + 2.4, 1.8, 3.2, PAL.creamBright, true);
    pLintel.position.set(0, portalH + 0.7, 0);
    alunApproachArch.add(pLintel);
    const alunSignTex = res.trackTex(
      createSignTexture('ALUN-ALUN SURABAYA', 'UNDERGROUND SKYLIGHT GALLERY · BLUE FIRE!', {
        bg: '#163547',
        fg: '#FFFFFF',
        accent: '#4CE8FF',
        border: '#4CE8FF',
        style: 'rppj-blue',
        width: 1024,
        height: 220,
      }),
    );
    const alunSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(17.2, 2.3)),
      paperMat('#FFFFFF', { map: alunSignTex, emissive: '#6CE8FF', emissiveIntensity: 0.25 }),
    );
    alunSign.rotation.y = Math.PI;
    alunSign.position.set(0, portalH + 0.7, -1.66);
    alunApproachArch.add(alunSign);
    root.add(placeOnSpline(alunApproachArch, spline, 592, 0, 0, 0));

    // Glowing overhead glass skylight beams & warm art-gallery wall displays staggered cleanly inside!
    for (let ts = 614; ts <= 764; ts += 18) {
      const smp = spline.sample(ts);
      const span = smp.halfWidth * 2 + 1.8;
      const galleryBay = new THREE.Group();

      // Recessed warm illuminated gallery exhibition panels mounted along both inner tunnel walls
      for (const sgn of [-1, 1]) {
        const frameBack = new THREE.Mesh(
          res.trackGeo(new THREE.BoxGeometry(0.18, 2.6, 7.0)),
          matDarkIron,
        );
        frameBack.position.set(sgn * (smp.halfWidth + 1.32), 2.75, 0);
        galleryBay.add(frameBack);

        const artPanel = new THREE.Mesh(
          res.trackGeo(new THREE.BoxGeometry(0.22, 2.2, 6.4)),
          matWarmWindow,
        );
        artPanel.position.set(sgn * (smp.halfWidth + 1.24), 2.75, 0);
        galleryBay.add(artPanel);
      }

      // Glowing overhead glass skylight ceiling beam inset cleanly at y = 5.45m (below 5.8m shell)
      const lightTube = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(span - 4.4, 0.16, 1.35)),
        matSkylightBeam,
      );
      lightTube.position.set(0, 5.46, 0);
      galleryBay.add(lightTube);

      // Surface-level Alun-Alun glass skylight dome lantern perched atop the tunnel roof (+7.05m)
      const skylightRoof = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(span * 0.72, 1.6, 8.2)),
        matSkylightGlass,
      );
      skylightRoof.position.set(0, 7.85, 0);
      galleryBay.add(skylightRoof);

      root.add(placeOnSpline(galleryBay, spline, ts, 0, 0, 0));
    }

    // 3C. BALAI PEMUDA (s = 808, LEFT side) — Neoclassical White Arched Pavilion + Crown Central Dome!
    const balai = new THREE.Group();
    const balaiBase = makeToonBox(38, 10.2, 16, PAL.tuguWhite, true);
    balaiBase.position.y = 5.1;
    balai.add(balaiBase);

    // Arched portico bays on front face
    for (let i = -3; i <= 3; i++) {
      const archBacking = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(3.2, 5.6, 0.35)),
        matSageShutter,
      );
      archBacking.position.set(i * 4.9, 3.4, 8.1);
      balai.add(archBacking);
      const archWin = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(2.4, 4.6)),
        matWarmWindow,
      );
      archWin.position.set(i * 4.9, 3.4, 8.32);
      balai.add(archWin);
    }

    // Ornate white parapet crown
    const parapet = makeToonBox(39.2, 1.3, 17.0, PAL.creamBright, true);
    parapet.position.y = 10.8;
    balai.add(parapet);

    // Distinctive Crown Central Dome (Balai Pemuda signature!)
    const domeDrum = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(7.2, 7.6, 4.2, 8)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    domeDrum.position.set(0, 13.4, 0.5);
    attachCutEdge(domeDrum, EDGE_DARK, 0.38);
    balai.add(domeDrum);

    const crownDome = createBakedToonMesh(
      res.trackGeo(new THREE.SphereGeometry(7.4, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      PAL.cream,
      SHADOW_TINT,
    );
    crownDome.position.set(0, 15.2, 0.5);
    attachCutEdge(crownDome, EDGE_DARK, 0.4);
    balai.add(crownDome);

    // Golden-bronze lantern cupola finial atop dome
    const cupola = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(2.1, 4.2, 8)),
      PAL.bronzeGold,
      SHADOW_TINT,
    );
    cupola.position.set(0, 23.6, 0.5);
    balai.add(cupola);

    const bpTex = res.trackTex(
      createSignTexture('BALAI PEMUDA · ALUN-ALUN', 'SIMPANGSCHE SOCIETEIT 1907', {
        style: 'heritage',
        width: 768,
        height: 160,
      }),
    );
    const bpSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(13.0, 2.2)),
      paperMat('#FFFFFF', { map: bpTex }),
    );
    bpSign.position.set(0, 8.8, 8.22);
    balai.add(bpSign);

    root.add(placeFacingRoad(balai, spline, 808, -24.5, 0));
    registerPopUp(popUpPieces, balai, 0.42, 'rise');

    // 3D. ZANGRANDI ICE CREAM CORNER (s = 808, RIGHT side) — Deep Crimson Red (#9B1B24) & Cream (#F5EBD6)
    const zangrandi = new THREE.Group();
    const zBody = makeToonBox(20, 8.8, 12, PAL.zangrandiRed, true);
    zBody.position.y = 4.4;
    zangrandi.add(zBody);

    // Cream colonial trim bands & corner pilasters
    const zBand = makeToonBox(20.6, 1.3, 12.6, PAL.zangrandiCream, true);
    zBand.position.y = 9.0;
    zangrandi.add(zBand);
    const zBaseTrim = makeToonBox(20.6, 1.6, 12.6, PAL.zangrandiCream, false);
    zBaseTrim.position.y = 0.8;
    zangrandi.add(zBaseTrim);

    // Scalloped terrace awning & glowing vintage windows
    const zAwning = new THREE.Mesh(
      res.trackGeo(new THREE.BoxGeometry(18.6, 0.16, 3.0)),
      matAwningRed,
    );
    zAwning.position.set(0, 4.2, 7.2);
    zAwning.rotation.x = 0.25;
    zangrandi.add(zAwning);
    const zWin = new THREE.Mesh(res.trackGeo(new THREE.PlaneGeometry(15.2, 2.6)), matWarmWindow);
    zWin.position.set(0, 2.8, 6.08);
    zangrandi.add(zWin);

    // Giant vintage papercraft Tutti-Frutti Ice Cream Sundae rooftop emblem!
    const coneCup = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(1.8, 3.4, 8)),
      '#E2AD63',
      SHADOW_TINT,
    );
    coneCup.rotation.x = Math.PI;
    coneCup.position.set(0, 11.4, 2.5);
    zangrandi.add(coneCup);
    const scoop1 = createBakedToonMesh(
      res.trackGeo(new THREE.IcosahedronGeometry(1.5, 1)),
      PAL.tabPink,
      SHADOW_TINT,
    );
    scoop1.position.set(-0.7, 13.4, 2.5);
    zangrandi.add(scoop1);
    const scoop2 = createBakedToonMesh(
      res.trackGeo(new THREE.IcosahedronGeometry(1.4, 1)),
      PAL.zangrandiCream,
      SHADOW_TINT,
    );
    scoop2.position.set(0.8, 13.8, 2.5);
    zangrandi.add(scoop2);

    const zTex = res.trackTex(
      createSignTexture('ZANGRANDI ICE CREAM', 'TUTTI FRUTTI · MACEDONIA · EST. 1930', {
        bg: '#9B1B24',
        fg: '#F5EBD6',
        accent: '#FFD97D',
        border: '#F5EBD6',
        style: 'heritage',
        width: 768,
        height: 180,
      }),
    );
    const zSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(14.0, 2.4)),
      paperMat('#FFFFFF', { map: zTex, emissive: '#FFFFFF', emissiveIntensity: 0.16 }),
    );
    zSign.position.set(0, 6.8, 6.12);
    zangrandi.add(zSign);

    root.add(placeFacingRoad(zangrandi, spline, 808, 19.5, 0));
    registerPopUp(popUpPieces, zangrandi, 0.45, 'hinge');
  }

  // ===========================================================================
  // SECTOR 4: BAMBU RUNCING & TABEBUYA BLVD (s: 840..1145)
  // 5 Bamboo Spears + Mist Jets, Tabebuya Blossom Avenues + Swirling Petals,
  // Patung Jenderal Sudirman, "BUKAN KYOTO REK" Sign!
  // ===========================================================================
  const mistParticles: MistParticle[] = [];
  let mistInstanced: THREE.InstancedMesh | null = null;
  let bambuOriginWorld = new THREE.Vector3();

  {
    // 4A. MONUMEN BAMBU RUNCING (s = 938, right in the boulevard focal median directly ahead of ramp s=905!)
    const bambuGroup = new THREE.Group();

    // Multi-tiered octagonal terracotta & stone monument fountain basin
    const basinOuter = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(6.8, 7.4, 1.3, 12)),
      PAL.terracotta,
      SHADOW_TINT,
    );
    basinOuter.position.y = 0.65;
    attachCutEdge(basinOuter, EDGE_DARK, 0.38);
    bambuGroup.add(basinOuter);

    const poolWater = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(6.0, 6.0, 0.25, 12)),
      paperMat(PAL.riverTurquoise, {
        foil: true,
        roughness: 0.25,
        emissive: '#1D9EA8',
        emissiveIntensity: 0.25,
      }),
    );
    poolWater.position.y = 1.26;
    bambuGroup.add(poolWater);

    const plinth = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(3.8, 4.4, 1.8, 10)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    plinth.position.y = 2.1;
    attachCutEdge(plinth, EDGE_DARK, 0.38);
    bambuGroup.add(plinth);

    // 5 Towering uneven segmented BAMBOO-GREEN sharpened spear columns (#2D6E3E..#4A934A)!
    const spearConfigs = [
      { x: 0.0, z: 0.0, h: 25.0, r: 0.82, color: PAL.bambooB, leanX: 0.0, leanZ: 0.0 },
      { x: -1.85, z: 0.75, h: 20.5, r: 0.74, color: PAL.bambooA, leanX: -0.05, leanZ: 0.02 },
      { x: 1.85, z: 0.65, h: 22.0, r: 0.76, color: PAL.bambooC, leanX: 0.05, leanZ: 0.02 },
      { x: -1.2, z: -1.65, h: 16.5, r: 0.68, color: PAL.bambooC, leanX: -0.04, leanZ: -0.04 },
      { x: 1.3, z: -1.55, h: 18.2, r: 0.7, color: PAL.bambooA, leanX: 0.04, leanZ: -0.04 },
    ];

    spearConfigs.forEach((sp) => {
      const spear = new THREE.Group();
      const shaft = createBakedToonMesh(
        res.trackGeo(new THREE.CylinderGeometry(sp.r * 0.88, sp.r, sp.h, 8)),
        sp.color,
        SHADOW_TINT,
      );
      shaft.position.y = sp.h * 0.5;
      attachCutEdge(shaft, '#173A21', 0.45);
      spear.add(shaft);

      // Authentic segmented bamboo nodal rings every 3.4m
      for (let ny = 3.2; ny < sp.h - 1.5; ny += 3.4) {
        const node = new THREE.Mesh(
          res.trackGeo(new THREE.CylinderGeometry(sp.r * 1.06, sp.r * 1.06, 0.24, 8)),
          paperMat('#1F512D'),
        );
        node.position.y = ny;
        spear.add(node);
      }

      // Sharpened diagonal spear tip (crisp beveled bamboo cut!)
      const tip = createBakedToonMesh(
        res.trackGeo(new THREE.ConeGeometry(sp.r * 0.9, 3.8, 6)),
        '#5AA658',
        SHADOW_TINT,
      );
      tip.position.y = sp.h + 1.85;
      tip.rotation.z = 0.08;
      attachCutEdge(tip, '#173A21', 0.5);
      spear.add(tip);

      spear.position.set(sp.x, 2.7, sp.z);
      spear.rotation.set(sp.leanZ, 0, sp.leanX);
      bambuGroup.add(spear);
    });

    placeOnSpline(bambuGroup, spline, 938, 19.8, 0, 0);
    root.add(bambuGroup);
    registerPopUp(popUpPieces, bambuGroup, 0.48, 'rise');

    const bpPos = spline.worldPos(938, 19.8, 1.5);
    bambuOriginWorld.set(bpPos.x, bpPos.y, bpPos.z);

    // Animated Fountain Mist Jets rising around the 5 Bambu Runcing spears (36 instanced droplets!)
    const mistCount = 36;
    const mistGeo = res.trackGeo(new THREE.OctahedronGeometry(0.45, 0));
    const mistMat = paperMat('#DFFBFF', {
      transparent: true,
      opacity: 0.72,
      emissive: '#8CECF5',
      emissiveIntensity: 0.42,
      roughness: 0.4,
    });
    mistInstanced = new THREE.InstancedMesh(mistGeo, mistMat, mistCount);
    mistInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(mistInstanced);

    for (let i = 0; i < mistCount; i++) {
      const nozzleIdx = i % 6;
      const angle = (nozzleIdx / 6) * Math.PI * 2;
      const rStart = 4.6;
      mistParticles.push({
        origin: new THREE.Vector3(
          bambuOriginWorld.x + Math.cos(angle) * rStart,
          bambuOriginWorld.y + 0.3,
          bambuOriginWorld.z + Math.sin(angle) * rStart,
        ),
        vel: new THREE.Vector3(
          -Math.cos(angle) * 2.1 + (rng() - 0.5) * 0.7,
          8.2 + rng() * 3.2,
          -Math.sin(angle) * 2.1 + (rng() - 0.5) * 0.7,
        ),
        phase: (i / mistCount) * 1.4,
        maxLife: 1.35 + rng() * 0.35,
        baseScale: 0.55 + rng() * 0.55,
      });
    }

    // Matching decorative low-profile bamboo-green boulevard planter island on left apex (s = 922, lat = -17.5)
    const apexIsland = new THREE.Group();
    const islandBed = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(4.8, 5.2, 0.9, 10)),
      PAL.terracotta,
      SHADOW_TINT,
    );
    islandBed.position.y = 0.45;
    apexIsland.add(islandBed);
    const islandTree = buildSlottedCrossTree(PAL.tabPink, PAL.tabMagenta, '#6B4834', 1.55);
    islandTree.position.y = 0.8;
    apexIsland.add(islandTree);
    root.add(placeOnSpline(apexIsland, spline, 922, -18.0, 0, 0));

    // 4B. Suroboyoan Humorous Road Sign (s = 1018, RIGHT side facing oncoming drivers!)
    const kyotoSignGroup = new THREE.Group();
    for (const px of [-4.2, 4.2]) {
      const post = makeToonBox(0.38, 6.2, 0.38, PAL.darkIron, false);
      post.position.set(px, 3.1, -0.2);
      kyotoSignGroup.add(post);
    }
    const kTex = res.trackTex(
      createSignTexture('BUKAN KYOTO REK, INI SUROBOYO!', '— TAPI PANAS! GASPOL AJA! —', {
        bg: '#16663B',
        fg: '#FFFDF5',
        accent: '#FFD952',
        border: '#FFFDF5',
        style: 'rppj-green',
        width: 1024,
        height: 320,
      }),
    );
    const kFrame = makeToonBox(11.4, 3.8, 0.42, '#104A2A', true);
    kFrame.position.set(0, 5.6, 0);
    kyotoSignGroup.add(kFrame);
    const kFace = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(10.8, 3.3)),
      paperMat('#FFFFFF', { map: kTex, emissive: '#FFFFFF', emissiveIntensity: 0.15 }),
    );
    kFace.position.set(0, 5.6, 0.24);
    kyotoSignGroup.add(kFace);
    root.add(placeFacingOncoming(kyotoSignGroup, spline, 1018, 17.5, 0, 0.28));
    registerPopUp(popUpPieces, kyotoSignGroup, 0.52, 'hinge');

    // 4C. PATUNG JENDERAL SUDIRMAN SILHOUETTE (s = 1078, LEFT side)
    const sudirman = new THREE.Group();
    const sPedestal1 = makeToonBox(7.2, 1.4, 7.2, PAL.terracotta, true);
    sPedestal1.position.y = 0.7;
    sudirman.add(sPedestal1);
    const sPedestal2 = makeToonBox(4.4, 4.8, 4.4, PAL.creamBright, true);
    sPedestal2.position.y = 3.8;
    sudirman.add(sPedestal2);

    // Stylized folded-origami bronze silhouette: flowing trench coat, torso, proud head + peci, saluting arm!
    const coat = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(1.75, 4.8, 6)),
      PAL.bronzeGold,
      SHADOW_TINT,
    );
    coat.position.y = 8.4;
    attachCutEdge(coat, '#4D3617', 0.45);
    sudirman.add(coat);

    const shoulders = makeToonBox(2.5, 1.5, 1.2, PAL.bronzeGold, true);
    shoulders.position.y = 10.6;
    sudirman.add(shoulders);

    const head = createBakedToonMesh(
      res.trackGeo(new THREE.OctahedronGeometry(0.75, 1)),
      PAL.bronzeGold,
      SHADOW_TINT,
    );
    head.position.y = 12.1;
    sudirman.add(head);

    const peci = makeToonBox(1.1, 0.55, 1.3, '#222126', false);
    peci.position.set(0, 12.85, 0);
    sudirman.add(peci);

    const saluteArm = makeToonBox(0.48, 2.0, 0.48, PAL.bronzeGold, false);
    saluteArm.position.set(-1.35, 11.6, 0.45);
    saluteArm.rotation.z = -0.55;
    sudirman.add(saluteArm);

    const sSignTex = res.trackTex(
      createSignTexture('JL. PANGLIMA SUDIRMAN', 'PATUNG JENDERAL SUDIRMAN', {
        style: 'heritage',
        width: 512,
        height: 144,
      }),
    );
    const sSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(4.0, 1.15)),
      paperMat('#FFFFFF', { map: sSignTex }),
    );
    sSign.position.set(0, 4.2, 2.26);
    sudirman.add(sSign);

    root.add(placeFacingRoad(sudirman, spline, 1078, -18.5, 0));
    registerPopUp(popUpPieces, sudirman, 0.55, 'rise');

    // S4->S5 Directional RPPJ Gantry at s = 1134
    const rppjS4 = buildRppjGantry(
      '↑ MONKASEL  ·  PATUNG SURO & BOYO',
      '← KALIMAS RIVER   |   JEMBATAN MERAH →',
      (spline.sample(1134).halfWidth + 2.8) * 2,
      7.8,
      'rppj-green',
    );
    root.add(placeOnSpline(rppjS4, spline, 1134, 0, 0, 0));
  }

  // 4D. SWIRLING ANIMATED TABEBUYA PAPER BLOSSOM PETALS (260 instanced petals across S4 & S5 park!)
  const petalCount = 260;
  const petalParticles: PetalParticle[] = [];
  const petalGeo = res.trackGeo(new THREE.PlaneGeometry(0.48, 0.34));
  const petalMat = paperMat('#FFFFFF', {
    side: THREE.DoubleSide,
    roughness: 0.82,
    emissive: '#FFBFD9',
    emissiveIntensity: 0.14,
  });
  const petalInstanced = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  {
    const petalPalette = [
      new THREE.Color(PAL.tabPink),
      new THREE.Color(PAL.tabMagenta),
      new THREE.Color(PAL.tabYellow),
      new THREE.Color(PAL.tabWhite),
    ];
    for (let i = 0; i < petalCount; i++) {
      // 85% concentrated in S4 Tabebuya Blvd (840..1145), 15% floating in Suro-Boyo Park (1240..1360)
      const inBambu = i < Math.floor(petalCount * 0.85);
      const s = inBambu ? 842 + rng() * 305 : 1245 + rng() * 115;
      const lat = (rng() - 0.5) * 34;
      const baseY = 1.2 + rng() * 8.5;
      const wp = spline.worldPos(s, lat, baseY);
      petalParticles.push({
        s,
        lateralX: lat,
        baseY,
        driftSpeedS: 2.2 + rng() * 4.5,
        swayFreq: 0.8 + rng() * 1.4,
        swayAmp: 1.5 + rng() * 2.8,
        phase: rng() * Math.PI * 2,
        rotSpeedX: (rng() - 0.5) * 3.8,
        rotSpeedY: (rng() - 0.5) * 4.2,
        scale: 0.75 + rng() * 0.9,
        worldPos: new THREE.Vector3(wp.x, wp.y, wp.z),
        gustY: 0,
      });
      petalInstanced.setColorAt(i, petalPalette[i % petalPalette.length]!);
    }
    if (petalInstanced.instanceColor) petalInstanced.instanceColor.needsUpdate = true;
    root.add(petalInstanced);
  }

  // ===========================================================================
  // SECTOR 5: KALIMAS — MONKASEL SUBMARINE & PATUNG SURO-BOYO (s: 1145..1455)
  // ===========================================================================
  const waterJetDrops: WaterJetDrop[] = [];
  let waterJetInstanced: THREE.InstancedMesh | null = null;
  let waterJetCurve: THREE.QuadraticBezierCurve3 | null = null;
  let waterJetArcMat: THREE.MeshStandardMaterial | null = null;

  {
    // 5A. MONKASEL — KRI PASOPATI 410 SUBMARINE (s = 1196, LEFT side beside Kalimas River!)
    const sub = new THREE.Group();
    const hullLen = 44;

    // Concrete drydock support cradles
    for (const cz of [-14, -5, 5, 14]) {
      const cradle = makeToonBox(4.8, 2.2, 1.4, PAL.stonePlinth, true);
      cradle.position.set(0, 1.1, cz);
      sub.add(cradle);
    }

    // Main dark-grey riveted steel pressure hull (aligned along Z so length parallels the track!)
    const upperHull = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(2.85, 2.85, hullLen - 10, 12)),
      PAL.subSteel,
      SHADOW_TINT,
    );
    upperHull.rotation.x = Math.PI / 2;
    upperHull.position.set(0, 4.3, 0);
    attachCutEdge(upperHull, '#171A1F', 0.45);
    sub.add(upperHull);

    // Lower darker waterline hull keel
    const lowerHull = makeToonBox(4.4, 2.2, hullLen - 11, PAL.subLower, false);
    lowerHull.position.set(0, 2.9, 0);
    sub.add(lowerHull);

    // Tapered nose bow & conical stern
    const bow = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(2.85, 7.2, 12)),
      PAL.subSteel,
      SHADOW_TINT,
    );
    bow.rotation.x = Math.PI / 2;
    bow.position.set(0, 4.3, (hullLen - 10) * 0.5 + 3.6);
    sub.add(bow);

    const stern = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(2.85, 8.6, 12)),
      PAL.subLower,
      SHADOW_TINT,
    );
    stern.rotation.x = -Math.PI / 2;
    stern.position.set(0, 4.3, -(hullLen - 10) * 0.5 - 4.3);
    sub.add(stern);

    // Stern rudder, diving planes & brass propeller
    const rudder = makeToonBox(0.35, 5.2, 3.2, PAL.subSteel, true);
    rudder.position.set(0, 4.4, -hullLen * 0.5 + 1.5);
    sub.add(rudder);
    const planes = makeToonBox(6.4, 0.3, 2.2, PAL.subSteel, true);
    planes.position.set(0, 4.2, -hullLen * 0.5 + 2.5);
    sub.add(planes);
    const prop = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 0.4, 6)),
      matBronze,
    );
    prop.rotation.x = Math.PI / 2;
    prop.position.set(0, 4.3, -hullLen * 0.5 - 1.4);
    sub.add(prop);

    // Tall streamlined Conning Tower (Sail) + Periscope Masts + "410" Hull Number!
    const sail = makeToonBox(2.6, 5.8, 9.2, PAL.subSteel, true);
    sail.position.set(0, 8.9, 2.5);
    sub.add(sail);
    const sailFront = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(1.3, 1.3, 5.8, 8)),
      PAL.subSteel,
      SHADOW_TINT,
    );
    sailFront.position.set(0, 8.9, 7.1);
    sub.add(sailFront);

    // Periscope & radar loop masts
    const scope1 = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 4.6, 6)),
      matDarkIron,
    );
    scope1.position.set(0, 13.8, 4.2);
    sub.add(scope1);
    const scope2 = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 3.6, 6)),
      matDarkIron,
    );
    scope2.position.set(0, 13.3, 2.0);
    sub.add(scope2);

    // Crisp "410" white hull decal on the side facing the track (-X when placed on left with yaw=0!)
    const numTex = res.trackTex(
      createSignTexture('410', 'KRI PASOPATI · MONKASEL', {
        bg: '#3E464E',
        fg: '#FFFFFF',
        accent: '#FFD466',
        border: '#FFFFFF',
        style: 'heritage',
        width: 512,
        height: 200,
      }),
    );
    const numSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(5.6, 2.2)),
      paperMat('#FFFFFF', { map: numTex }),
    );
    numSign.rotation.y = -Math.PI / 2;
    numSign.position.set(-1.35, 9.1, 2.5);
    sub.add(numSign);

    root.add(placeOnSpline(sub, spline, 1196, -21.5, 0, 0));
    registerPopUp(popUpPieces, sub, 0.58, 'rise');

    // 5B. KALIMAS SKATEPARK & SCULPTED ORIGAMI PATUNG SURO & BOYO + ANIMATED TURQUOISE WATER-JET ARC!
    const skatePark = new THREE.Group();
    const concretePad = makeToonBox(24, 0.5, 38, '#C8C2B8', false);
    concretePad.position.set(-4, 0.25, 0);
    skatePark.add(concretePad);
    // Stylized curved concrete quarter-pipe ramps flanking the barrel-roll sector
    for (const qz of [-13, 13]) {
      const quarter = createBakedToonMesh(
        res.trackGeo(new THREE.CylinderGeometry(3.2, 3.2, 10, 8, 1, false, 0, Math.PI * 0.5)),
        '#B4AEA4',
        SHADOW_TINT,
      );
      quarter.rotation.z = Math.PI / 2;
      quarter.position.set(-5, 0.5, qz);
      attachCutEdge(quarter, EDGE_DARK, 0.35);
      skatePark.add(quarter);
    }
    root.add(placeOnSpline(skatePark, spline, 1280, -21.0, 0, 0));

    // Iconic PATUNG SURO & BOYO (sculpted origami/papercraft shark & green crocodile spiraling!)
    const suroBoyo = new THREE.Group();
    const sbBase1 = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(4.4, 5.2, 2.0, 8)),
      PAL.terracotta,
      SHADOW_TINT,
    );
    sbBase1.position.y = 1.0;
    attachCutEdge(sbBase1, EDGE_DARK, 0.38);
    suroBoyo.add(sbBase1);

    const sbBase2 = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(3.1, 3.8, 3.4, 8)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    sbBase2.position.y = 3.6;
    attachCutEdge(sbBase2, EDGE_DARK, 0.38);
    suroBoyo.add(sbBase2);

    // Spiraling Origami SURO (Steel-Blue Shark curving upward!)
    const sharkSegs = 6;
    for (let i = 0; i < sharkSegs; i++) {
      const t = i / (sharkSegs - 1);
      const angle = t * Math.PI * 1.15;
      const radius = 1.75 - t * 0.3;
      const segSize = 1.15 - Math.abs(t - 0.38) * 0.65;
      const seg = createBakedToonMesh(
        res.trackGeo(new THREE.ConeGeometry(segSize, 2.2, 5)),
        i % 2 === 0 ? PAL.sharkBlue : '#5D9CC7',
        SHADOW_TINT,
      );
      seg.position.set(Math.cos(angle) * radius, 5.8 + t * 5.2, Math.sin(angle) * radius);
      seg.rotation.set(0.5, -angle, -0.55);
      attachCutEdge(seg, '#1E3C54', 0.45);
      suroBoyo.add(seg);
    }
    // Iconic shark dorsal fin!
    const dorsalFin = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(1.1, 2.5, 3)),
      PAL.sharkBlue,
      SHADOW_TINT,
    );
    dorsalFin.position.set(-1.9, 9.2, 1.3);
    dorsalFin.rotation.z = 0.65;
    attachCutEdge(dorsalFin, '#1E3C54', 0.45);
    suroBoyo.add(dorsalFin);

    // Spiraling Origami BOYO (Emerald-Green Crocodile coiling opposite the shark!)
    const crocSegs = 6;
    for (let i = 0; i < crocSegs; i++) {
      const t = i / (crocSegs - 1);
      const angle = Math.PI + t * Math.PI * 1.15;
      const radius = 1.75 - t * 0.3;
      const segSize = 1.1 - Math.abs(t - 0.35) * 0.55;
      const seg = createBakedToonMesh(
        res.trackGeo(new THREE.BoxGeometry(segSize * 1.5, 2.0, segSize * 1.3)),
        i % 2 === 0 ? PAL.crocGreen : '#3B9457',
        SHADOW_TINT,
      );
      seg.position.set(Math.cos(angle) * radius, 5.6 + t * 5.0, Math.sin(angle) * radius);
      seg.rotation.set(-0.45, -angle, 0.5);
      attachCutEdge(seg, '#153E23', 0.48);
      suroBoyo.add(seg);
    }

    // Glowing turquoise mouth emitter ring at top of Suro statue
    const nozzleGlow = new THREE.Mesh(
      res.trackGeo(new THREE.SphereGeometry(0.65, 8, 8)),
      registerGlow(
        paperMat('#6DFCF5', { emissive: '#2CE6E0', emissiveIntensity: 1.0 }),
        0.9,
        1.6,
      ),
    );
    nozzleGlow.position.set(0.4, 10.6, 0.8);
    suroBoyo.add(nozzleGlow);

    placeOnSpline(suroBoyo, spline, 1286, -16.8, 0, 0);
    root.add(suroBoyo);
    registerPopUp(popUpPieces, suroBoyo, 0.62, 'rise');

    // Animated Glowing Turquoise Water-Jet Arc spraying RIGHT OVER the barrel-roll ramp (s = 1275..1296)!
    const jetStart = spline.worldPos(1286, -16.2, 10.4);
    const jetMid = spline.worldPos(1288, -2.5, 11.8); // High graceful peak soaring over barrel-roll lane!
    const jetEnd = spline.worldPos(1290, 14.2, 0.8); // Splashes into right-side catch basin off road!

    waterJetCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(jetStart.x, jetStart.y, jetStart.z),
      new THREE.Vector3(jetMid.x, jetMid.y, jetMid.z),
      new THREE.Vector3(jetEnd.x, jetEnd.y, jetEnd.z),
    );

    const arcTubeGeo = res.trackGeo(new THREE.TubeGeometry(waterJetCurve, 26, 0.32, 6, false));
    waterJetArcMat = registerGlow(
      paperMat('#5CF6F0', {
        transparent: true,
        opacity: 0.62,
        emissive: '#1CE0DA',
        emissiveIntensity: 0.8,
        roughness: 0.25,
      }),
      0.7,
      1.35,
    );
    const arcTube = new THREE.Mesh(arcTubeGeo, waterJetArcMat);
    root.add(arcTube);

    // Sparkling catch basin on right roadside receiving the water jet
    const catchBasin = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(2.6, 3.0, 0.85, 8)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    root.add(placeOnSpline(catchBasin, spline, 1290, 14.6, 0.4, 0));

    // 32 Instanced Animated Spray Droplets flying along the water-jet arc!
    const dropCount = 32;
    const dropGeo = res.trackGeo(new THREE.OctahedronGeometry(0.42, 0));
    const dropMat = paperMat('#C8FFFF', {
      transparent: true,
      opacity: 0.85,
      emissive: '#38F0EA',
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    waterJetInstanced = new THREE.InstancedMesh(dropGeo, dropMat, dropCount);
    waterJetInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(waterJetInstanced);

    for (let i = 0; i < dropCount; i++) {
      waterJetDrops.push({
        phase: i / dropCount,
        lateralJitter: (rng() - 0.5) * 0.9,
        scale: 0.65 + rng() * 0.75,
      });
    }

    // Nano Banana Billboard: Suro & Boyo Tabebuya Poster (billboards-surabaya.jpg col=1, row=1)
    const suroBillboard = buildBillboard(
      SHEET_SURABAYA,
      1,
      1,
      'SURO & BOYO · SURABAYA!',
      'BARREL ROLL DI BAWAH AIR MANCUR!',
      15.0,
      8.8,
      5.2,
      '#1C4C54',
    );
    root.add(placeFacingOncoming(suroBillboard, spline, 1345, 18.0, 0, 0.25));
    registerPopUp(popUpPieces, suroBillboard, 0.65, 'hinge');
  }

  // ===========================================================================
  // SECTOR 6: JEMBATAN MERAH CROSSING (s: 1455..1755)
  // Kembang Jepun Arch + Lanterns, Crimson Steel Truss Bridge (+4.8m), Gedung Internatio!
  // ===========================================================================
  {
    // 6A. KYA-KYA KEMBANG JEPUN CHINATOWN GATEWAY ARCH (s = 1468)
    const kembangArch = new THREE.Group();
    const archSpan = 24.5;
    for (const sgn of [-1, 1]) {
      const col = createBakedToonMesh(
        res.trackGeo(new THREE.CylinderGeometry(0.7, 0.85, 9.2, 8)),
        PAL.crimson,
        SHADOW_TINT,
      );
      col.position.set(sgn * (archSpan * 0.5), 4.6, 0);
      kembangArch.add(col);
      const base = makeToonBox(2.0, 1.4, 2.0, PAL.creamBright, true);
      base.position.set(sgn * (archSpan * 0.5), 0.7, 0);
      kembangArch.add(base);
    }
    const lintel = makeToonBox(archSpan + 2.4, 1.2, 1.6, PAL.crimson, true);
    lintel.position.set(0, 8.6, 0);
    kembangArch.add(lintel);

    // Upturned curved terracotta-gold pagoda eaves
    const eave1 = makeToonBox(archSpan + 5.2, 0.75, 2.8, PAL.terracottaRoof, true);
    eave1.position.set(0, 9.8, 0);
    kembangArch.add(eave1);
    const eave2 = makeToonBox(14.5, 0.75, 2.4, PAL.bronzeGold, true);
    eave2.position.set(0, 11.2, 0);
    kembangArch.add(eave2);

    const kkTex = res.trackTex(
      createSignTexture('KYA-KYA · KEMBANG JEPUN', 'MENUJU JEMBATAN MERAH 1743', {
        bg: '#A6171F',
        fg: '#FFE894',
        accent: '#FFD04D',
        border: '#FFD04D',
        style: 'heritage',
        width: 1024,
        height: 220,
      }),
    );
    const kkBoard = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(14.0, 2.1)),
      paperMat('#FFFFFF', { map: kkTex, emissive: '#FF8A52', emissiveIntensity: 0.22 }),
    );
    kkBoard.rotation.y = Math.PI;
    kkBoard.position.set(0, 8.6, -0.88);
    kembangArch.add(kkBoard);

    root.add(placeOnSpline(kembangArch, spline, 1468, 0, 0, 0));
    registerPopUp(popUpPieces, kembangArch, 0.68, 'rise');

    // 6B. CRIMSON-RED STEEL TRUSS JEMBATAN MERAH (s = 1522..1692, 10 modular truss bays!)
    const lanternGeo = res.trackGeo(new THREE.SphereGeometry(0.55, 8, 6));
    const lanternCapGeo = res.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.25, 6));
    const bridgeBays = 10;
    const sStartBridge = 1522;
    const sEndBridge = 1692;
    const bayStep = (sEndBridge - sStartBridge) / bridgeBays;

    for (let b = 0; b <= bridgeBays; b++) {
      const s = sStartBridge + b * bayStep;
      const smp = spline.sample(s);
      const trussH = 8.4; // Generous clearance over sby-ramp-jembatan-rail!
      const halfSpan = smp.halfWidth + 1.55; // Anchored cleanly on outer parapet edge!

      const frame = new THREE.Group();
      // Left & right crimson vertical truss columns
      for (const sgn of [-1, 1]) {
        const post = makeToonBox(0.75, trussH, 0.75, PAL.crimson, true);
        post.position.set(sgn * halfSpan, trussH * 0.5, 0);
        frame.add(post);

        // Ornamental steel X-bracing extending forward along the bay
        if (b < bridgeBays) {
          const diagLen = Math.hypot(bayStep, trussH - 0.8);
          const diagAngle = Math.atan2(trussH - 0.8, bayStep);
          const d1 = makeToonBox(0.38, 0.45, diagLen, PAL.crimson, false);
          d1.position.set(sgn * halfSpan, trussH * 0.5, bayStep * 0.5);
          d1.rotation.x = diagAngle;
          frame.add(d1);

          const d2 = makeToonBox(0.38, 0.45, diagLen, PAL.crimson, false);
          d2.position.set(sgn * halfSpan, trussH * 0.5, bayStep * 0.5);
          d2.rotation.x = -diagAngle;
          frame.add(d2);

          // Top longitudinal chord & lower guardrail chord
          const topChord = makeToonBox(0.65, 0.65, bayStep + 0.4, PAL.crimson, true);
          topChord.position.set(sgn * halfSpan, trussH, bayStep * 0.5);
          frame.add(topChord);

          const rail = makeToonBox(0.45, 0.95, bayStep + 0.2, PAL.crimson, false);
          rail.position.set(sgn * (halfSpan - 0.2), 0.75, bayStep * 0.5);
          frame.add(rail);
        }
      }

      // Overhead transverse crimson portal beam
      const overheadBeam = makeToonBox(halfSpan * 2 + 0.9, 0.72, 0.75, PAL.crimson, true);
      overheadBeam.position.set(0, trussH, 0);
      frame.add(overheadBeam);

      // Hanging glowing red Kembang Jepun paper lanterns suspended from overhead cross-beam!
      for (const lx of [-halfSpan * 0.58, 0, halfSpan * 0.58]) {
        const lanternRig = new THREE.Group();
        lanternRig.position.set(lx, trussH - 0.35, 0);
        const cord = new THREE.Mesh(
          res.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 4)),
          matDarkIron,
        );
        cord.position.y = -0.42;
        lanternRig.add(cord);
        const bulb = new THREE.Mesh(lanternGeo, matCrimsonGlow);
        bulb.scale.set(1, 1.2, 1);
        bulb.position.y = -1.1;
        lanternRig.add(bulb);
        const cap = new THREE.Mesh(lanternCapGeo, matBronze);
        cap.position.y = -0.58;
        lanternRig.add(cap);

        frame.add(lanternRig);
        lanternSways.push({
          obj: lanternRig,
          phase: b * 0.9 + lx * 0.2,
          amp: 0.12,
        });
      }

      // Concrete river support piers extending down below bridge deck into Kalimas River!
      if (b === 2 || b === 5 || b === 8) {
        for (const sgn of [-1, 1]) {
          const pier = makeToonBox(2.2, 7.6, 2.8, PAL.stonePlinth, true);
          pier.position.set(sgn * (halfSpan - 0.8), -4.1, 0);
          frame.add(pier);
        }
      }

      // Heritage JEMBATAN MERAH plaque on East & West entry portals
      if (b === 0 || b === bridgeBays) {
        const jmTex = res.trackTex(
          createSignTexture('JEMBATAN MERAH', 'HERITAGE BRIDGE · KALIMAS SURABAYA', {
            bg: '#8C151B',
            fg: '#FFF7E4',
            accent: '#FFD466',
            border: '#FFD466',
            style: 'heritage',
            width: 1024,
            height: 200,
          }),
        );
        const jmBoard = new THREE.Mesh(
          res.trackGeo(new THREE.PlaneGeometry(13.5, 2.0)),
          paperMat('#FFFFFF', { map: jmTex, emissive: '#FF9870', emissiveIntensity: 0.18 }),
        );
        jmBoard.rotation.y = Math.PI;
        jmBoard.position.set(0, trussH + 1.15, -0.45);
        frame.add(jmBoard);
      }

      root.add(placeOnSpline(frame, spline, s, 0, 0, 0));
    }

    // 6C. GEDUNG INTERNATIO (s = 1736, RIGHT/North side framing the west bridge exit!)
    const internatio = new THREE.Group();
    const intMain = makeToonBox(38, 15.5, 16, PAL.tuguWhite, true);
    intMain.position.y = 7.75;
    internatio.add(intMain);

    // Tall central Art Deco clock/gable pavilion
    const intCenter = makeToonBox(14, 21.5, 17.5, PAL.creamBright, true);
    intCenter.position.y = 10.75;
    internatio.add(intCenter);
    const intRoof = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(10.5, 5.2, 4)),
      PAL.terracottaRoof,
      SHADOW_TINT,
    );
    intRoof.rotation.y = Math.PI / 4;
    intRoof.position.y = 24.0;
    attachCutEdge(intRoof, EDGE_DARK, 0.35);
    internatio.add(intRoof);

    // Vertical dark Art Deco colonnade mullions across the white facade
    for (let i = -7; i <= 7; i++) {
      if (Math.abs(i) <= 2) continue;
      const win = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(1.4, 9.8, 0.3)),
        matSageShutter,
      );
      win.position.set(i * 2.4, 8.2, 8.1);
      internatio.add(win);
    }
    const intArch = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(6.4, 5.4)),
      matWarmWindow,
    );
    intArch.position.set(0, 3.8, 8.82);
    internatio.add(intArch);

    const intSignTex = res.trackTex(
      createSignTexture('GEDUNG INTERNATIO', 'KOTA LAMA SURABAYA · EST. 1931', {
        style: 'heritage',
        width: 768,
        height: 160,
      }),
    );
    const intSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(12.2, 2.2)),
      paperMat('#FFFFFF', { map: intSignTex }),
    );
    intSign.position.set(0, 16.5, 8.85);
    internatio.add(intSign);

    root.add(placeFacingRoad(internatio, spline, 1736, 23.0, 0));
    registerPopUp(popUpPieces, internatio, 0.71, 'rise');

    // Complementary Kota Lama red-brick Dutch warehouse framing the left side of bridge exit
    const kotaLama = buildArtDecoShophouse(
      26,
      12.4,
      13,
      PAL.terracotta,
      'amber',
      'KOTA LAMA SURABAYA',
      'KAWASAN HERITAGE',
    );
    root.add(placeFacingRoad(kotaLama, spline, 1732, -21.0, 0));
  }

  // ===========================================================================
  // SECTOR 7: TUGU PAHLAWAN HEROIC SWEEP (s: 1755..2055)
  // 41.15m Fluted Tugu Pahlawan, Museum 10 Nopember Glass Pyramid,
  // Kantor Gubernur Jatim, SALAM HOREG! Billboard
  // ===========================================================================
  {
    // 7A. COLOSSAL 41.15m TUGU PAHLAWAN (s = 1888, LEFT inside park — visible across half the city!)
    const tugu = new THREE.Group();

    // Lush circular stepped park plaza lawn
    const lawn = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(24, 25, 0.6, 16)),
      PAL.parkGrass,
      SHADOW_TINT,
    );
    lawn.position.y = 0.3;
    tugu.add(lawn);

    // 3-Tier octagonal monument stepped base
    const base1 = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(11.5, 12.6, 1.5, 10)),
      PAL.stonePlinth,
      SHADOW_TINT,
    );
    base1.position.y = 1.35;
    attachCutEdge(base1, EDGE_DARK, 0.38);
    tugu.add(base1);

    const base2 = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(8.2, 9.2, 2.2, 10)),
      PAL.cream,
      SHADOW_TINT,
    );
    base2.position.y = 3.1;
    attachCutEdge(base2, EDGE_DARK, 0.38);
    tugu.add(base2);

    const base3 = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(5.6, 6.2, 2.4, 10)),
      PAL.tuguWhite,
      SHADOW_TINT,
    );
    base3.position.y = 5.2;
    attachCutEdge(base3, EDGE_DARK, 0.38);
    tugu.add(base3);

    // Heroic bronze relief band around monument plinth
    const reliefBand = new THREE.Mesh(
      res.trackGeo(new THREE.CylinderGeometry(6.3, 6.3, 1.0, 10)),
      matBronze,
    );
    reliefBand.position.y = 5.2;
    tugu.add(reliefBand);

    // Colossal 41.15m crisp white FLUTED INVERTED-NAIL (Paku Terbalik) obelisk — 10 Vertical Flutes!
    const shaftH = 34.8; // Base (6.35m) + shaft (34.8m) = exact 41.15m hero height!
    const coreShaft = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(1.15, 3.15, shaftH, 10)),
      PAL.tuguWhite,
      SHADOW_TINT,
    );
    coreShaft.position.y = 6.35 + shaftH * 0.5;
    attachCutEdge(coreShaft, EDGE_DARK, 0.35);
    tugu.add(coreShaft);

    // 10 crisp folded vertical triangular flutes/ribs (honoring 10 Nopember!)
    const fluteGeo = res.trackGeo(new THREE.CylinderGeometry(0.28, 0.92, shaftH - 0.6, 3));
    for (let f = 0; f < 10; f++) {
      const ang = (f / 10) * Math.PI * 2;
      const flute = createBakedToonMesh(fluteGeo, PAL.tuguWhite, SHADOW_TINT);
      const rMid = 2.05;
      flute.position.set(Math.cos(ang) * rMid, 6.35 + shaftH * 0.5, Math.sin(ang) * rMid);
      flute.rotation.y = -ang;
      // Tilt slightly inward matching shaft taper
      flute.rotation.z = -Math.cos(ang) * 0.056;
      flute.rotation.x = Math.sin(ang) * 0.056;
      attachCutEdge(flute, EDGE_DARK, 0.3);
      tugu.add(flute);
    }

    // Iconic flared crown cap at 41.15m apex
    const crownCap = createBakedToonMesh(
      res.trackGeo(new THREE.CylinderGeometry(1.9, 1.15, 1.35, 10)),
      PAL.creamBright,
      SHADOW_TINT,
    );
    crownCap.position.y = 40.5;
    attachCutEdge(crownCap, EDGE_DARK, 0.42);
    tugu.add(crownCap);

    // Warm base uplight glow pads
    for (let u = 0; u < 5; u++) {
      const ang = (u / 5) * Math.PI * 2;
      const uplight = new THREE.Mesh(
        res.trackGeo(new THREE.BoxGeometry(1.2, 0.35, 1.2)),
        matLampGlobe,
      );
      uplight.position.set(Math.cos(ang) * 7.2, 4.35, Math.sin(ang) * 7.2);
      tugu.add(uplight);
    }

    root.add(placeOnSpline(tugu, spline, 1888, -33.0, 0, 0));
    registerPopUp(popUpPieces, tugu, 0.74, 'rise');

    // 7B. MUSEUM SEPULUH NOPEMBER — Angled Glass-and-Concrete Pyramid right beside Mega-Ramp (s = 1845)!
    const museum = new THREE.Group();
    const concreteBase = makeToonBox(17.5, 2.2, 17.5, PAL.stonePlinth, true);
    concreteBase.position.y = 1.1;
    museum.add(concreteBase);

    // Glowing sunken museum interior core visible through glass pyramid
    const innerGlow = new THREE.Mesh(
      res.trackGeo(new THREE.ConeGeometry(6.8, 5.2, 4)),
      matWarmWindow,
    );
    innerGlow.rotation.y = Math.PI / 4;
    innerGlow.position.y = 4.6;
    museum.add(innerGlow);

    // Dramatic angled translucent foil-glass pyramid roof
    const glassPyramid = new THREE.Mesh(
      res.trackGeo(new THREE.ConeGeometry(11.4, 8.2, 4)),
      matSkylightGlass,
    );
    glassPyramid.rotation.y = Math.PI / 4;
    glassPyramid.position.y = 6.2;
    attachCutEdge(glassPyramid, '#FFFFFF', 0.85);
    museum.add(glassPyramid);

    // Crisp white concrete triangular entrance portal cheek walls
    const mTex = res.trackTex(
      createSignTexture('MUSEUM 10 NOPEMBER', 'TUGU PAHLAWAN · MEGA RAMP!', {
        style: 'heritage',
        width: 768,
        height: 160,
      }),
    );
    const mSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(11.2, 1.9)),
      paperMat('#FFFFFF', { map: mTex }),
    );
    mSign.position.set(0, 1.35, 8.85);
    museum.add(mSign);

    root.add(placeFacingRoad(museum, spline, 1850, -22.5, 0));
    registerPopUp(popUpPieces, museum, 0.76, 'rise');

    // 7C. SALAM HOREG! Nano Banana Billboard (billboards-surabaya.jpg col=0, row=1) at s = 1945!
    const horegBillboard = buildBillboard(
      SHEET_SURABAYA,
      0,
      1,
      'SALAM HOREG! BASS JEBOL!',
      'TRUK SOUND HOREG · GETAR SE-JAWA TIMUR!',
      15.5,
      9.2,
      5.5,
      '#241438',
    );
    // Flanking miniature speaker stacks on the billboard shoulders for extra comic flair!
    for (const sx of [-8.8, 8.8]) {
      const spk = makeToonBox(2.2, 5.2, 1.8, '#26232E', true);
      spk.position.set(sx, 8.4, 0.2);
      horegBillboard.add(spk);
      for (const wy of [7.1, 9.6]) {
        const woofer = new THREE.Mesh(
          res.trackGeo(new THREE.CylinderGeometry(0.72, 0.72, 0.25, 10)),
          registerGlow(
            paperMat('#FF42D0', { emissive: '#FF2CC4', emissiveIntensity: 0.75 }),
            0.55,
            1.35,
          ),
        );
        woofer.rotation.x = Math.PI / 2;
        woofer.position.set(sx, wy, 1.15);
        horegBillboard.add(woofer);
      }
    }
    root.add(placeFacingOncoming(horegBillboard, spline, 1945, 19.5, 0, 0.26));
    registerPopUp(popUpPieces, horegBillboard, 0.79, 'hinge');

    // 7D. KANTOR GUBERNUR JAWA TIMUR (s = 2002, RIGHT side) — Grand Colonial Palace Facade
    const gub = new THREE.Group();
    const gubMain = makeToonBox(44, 12.2, 16, PAL.creamBright, true);
    gubMain.position.y = 6.1;
    gub.add(gubMain);

    // Central raised heritage tower pavilion
    const gubTower = makeToonBox(12.5, 18.5, 17, PAL.tuguWhite, true);
    gubTower.position.y = 9.25;
    gub.add(gubTower);
    const gubDome = createBakedToonMesh(
      res.trackGeo(new THREE.ConeGeometry(8.2, 5.0, 4)),
      PAL.terracottaRoof,
      SHADOW_TINT,
    );
    gubDome.rotation.y = Math.PI / 4;
    gubDome.position.y = 21.0;
    attachCutEdge(gubDome, EDGE_DARK, 0.35);
    gub.add(gubDome);

    // Flanking terracotta wing roofs & sage shutters
    for (const sideSgn of [-1, 1]) {
      const wRoof = createBakedToonMesh(
        res.trackGeo(new THREE.ConeGeometry(14, 4.4, 4)),
        PAL.terracottaRoof,
        SHADOW_TINT,
      );
      wRoof.rotation.y = Math.PI / 4;
      wRoof.scale.set(1.1, 1, 0.72);
      wRoof.position.set(sideSgn * 15, 14.3, 0);
      gub.add(wRoof);
    }
    for (let i = -5; i <= 5; i++) {
      if (Math.abs(i) <= 1) continue;
      const sh = new THREE.Mesh(res.trackGeo(new THREE.BoxGeometry(1.7, 3.0, 0.25)), matSageShutter);
      sh.position.set(i * 3.6, 8.0, 8.1);
      gub.add(sh);
    }

    const gubTex = res.trackTex(
      createSignTexture('KANTOR GUBERNUR JATIM', 'JL. PAHLAWAN · SURABAYA', {
        style: 'heritage',
        width: 768,
        height: 160,
      }),
    );
    const gubSign = new THREE.Mesh(
      res.trackGeo(new THREE.PlaneGeometry(11.6, 2.1)),
      paperMat('#FFFFFF', { map: gubTex }),
    );
    gubSign.position.set(0, 14.6, 8.62);
    gub.add(gubSign);

    root.add(placeFacingRoad(gub, spline, 2002, 24.5, 0));
    registerPopUp(popUpPieces, gub, 0.82, 'rise');
  }

  // ===========================================================================
  // SECTOR 8: KRANGGAN STREET-FOOD CHICANE (s: 2055..2245)
  // Es Degan Seger, Lontong Balap F1, Warkop Giras 24/7, Pecel Lele Mas Brum,
  // Eternal Minimarket Trio (Indo-Ngaret + Warung Madura 25 Jam + Alfa-Ngebut),
  // Overhead Festive Bunting Flags & Tangled Utility Wires!
  // ===========================================================================
  {
    const buildStreetWarung = (
      w: number,
      h: number,
      wallColor: string,
      roofColor: string,
      title: string,
      sub: string,
      signStyle: 'warung' | 'neon',
      bannerBg: string,
      bannerFg: string,
    ): THREE.Group => {
      const g = new THREE.Group();
      const body = makeToonBox(w, h, 8.5, wallColor, true);
      body.position.y = h * 0.5;
      g.add(body);

      const roof = makeToonBox(w + 1.2, 0.55, 10.6, roofColor, true);
      roof.position.set(0, h + 0.2, 0.7);
      roof.rotation.x = 0.14;
      g.add(roof);

      // Glowing open counter window
      const counter = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(w * 0.82, 2.6)),
        matWarmWindow,
      );
      counter.position.set(0, 2.2, 4.32);
      g.add(counter);

      // Bold glowing warung fascia banner
      const tex = res.trackTex(
        createSignTexture(title, sub, {
          bg: bannerBg,
          fg: bannerFg,
          accent: '#FFD94A',
          border: '#FFFFFF',
          style: signStyle,
          width: 768,
          height: 200,
        }),
      );
      const banner = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(w * 0.96, 2.1)),
        paperMat('#FFFFFF', { map: tex, emissive: '#FFFFFF', emissiveIntensity: 0.24 }),
      );
      banner.position.set(0, h - 0.8, 4.42);
      g.add(banner);
      return g;
    };

    // ES DEGAN SEGER (s = 2068, LEFT side — right near destructible Es Degan coconuts!)
    const esDegan = buildStreetWarung(
      12.5,
      6.2,
      '#EAF6E3',
      '#2E8B47',
      'ES DEGAN SEGER',
      'ANTI OVERHEAT 42°C · KELAPA MUDA!',
      'warung',
      '#1A7A3A',
      '#FFF9D4',
    );
    // Pile of bright green paper coconuts out front
    for (let c = 0; c < 6; c++) {
      const coco = createBakedToonMesh(
        res.trackGeo(new THREE.IcosahedronGeometry(0.42, 0)),
        '#47A842',
        SHADOW_TINT,
      );
      coco.position.set(-2.5 + c * 1.0, 0.55, 5.1);
      esDegan.add(coco);
    }
    root.add(placeFacingRoad(esDegan, spline, 2068, -15.5, 0));

    // LONTONG BALAP F1 (s = 2096, LEFT side)
    const lontong = buildStreetWarung(
      14.5,
      6.8,
      '#FFF3D6',
      '#C8232C',
      'LONTONG BALAP F1',
      'PAK GENDUT KRANGGAN · TAUGE TURBO!',
      'warung',
      '#D62424',
      '#FFF36B',
    );
    root.add(placeFacingRoad(lontong, spline, 2096, -15.2, 0));
    registerPopUp(popUpPieces, lontong, 0.84, 'hinge');

    // WARKOP GIRAS 24/7 (s = 2124, RIGHT side)
    const warkop = buildStreetWarung(
      14.0,
      6.6,
      '#2A3C2D',
      '#E68A2E',
      'WARKOP GIRAS 24/7',
      'KOPI CETHHE · GORENGAN · WIFI KENCENG!',
      'neon',
      '#164E2E',
      '#FFE77A',
    );
    root.add(placeFacingRoad(warkop, spline, 2124, 15.2, 0));
    registerPopUp(popUpPieces, warkop, 0.86, 'hinge');

    // PECEL LELE MAS BRUM Nano Banana Tarp Stall (s = 2158, LEFT side — billboards-sheet.jpg col=1, row=1!)
    const pecelTarp = buildBillboard(
      SHEET_SHARED,
      1,
      1,
      'PECEL LELE MAS BRUM',
      'SAMBEL TERASI PEDES · BUKA SAMPE PAGI!',
      12.2,
      6.4,
      1.2,
      '#1B3D8C',
    );
    root.add(placeFacingRoad(pecelTarp, spline, 2158, -15.2, 0));

    // THE ETERNAL MINIMARKET TRIO (s = 2178..2218, RIGHT side):
    // 1. INDO-NGARET  +  2. WARUNG MADURA 25 JAM (right in the middle!)  +  3. ALFA-NGEBUT
    const buildMinimarket = (
      title: string,
      sub: string,
      stripeA: string,
      stripeB: string,
      stripeC: string,
    ): THREE.Group => {
      const m = new THREE.Group();
      const body = makeToonBox(12.2, 6.8, 9.0, '#F5F4EE', true);
      body.position.y = 3.4;
      m.add(body);
      const s1 = makeToonBox(12.5, 0.75, 9.3, stripeA, false);
      s1.position.y = 6.95;
      m.add(s1);
      const s2 = makeToonBox(12.5, 0.55, 9.3, stripeB, false);
      s2.position.y = 6.3;
      m.add(s2);
      const s3 = makeToonBox(12.5, 0.45, 9.3, stripeC, false);
      s3.position.y = 5.8;
      m.add(s3);
      const glassDoor = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(8.8, 3.6)),
        matTpGlassB,
      );
      glassDoor.position.set(0, 2.0, 4.56);
      m.add(glassDoor);

      const tex = res.trackTex(
        createSignTexture(title, sub, {
          bg: stripeA,
          fg: '#FFFFFF',
          accent: stripeC,
          border: '#FFFFFF',
          style: 'neon',
          width: 768,
          height: 180,
        }),
      );
      const sign = new THREE.Mesh(
        res.trackGeo(new THREE.PlaneGeometry(11.4, 1.8)),
        paperMat('#FFFFFF', { map: tex, emissive: '#FFFFFF', emissiveIntensity: 0.25 }),
      );
      sign.position.set(0, 6.4, 4.72);
      m.add(sign);
      return m;
    };

    const indoNgaret = buildMinimarket(
      'INDO-NGARET',
      'PARKIR GRATIS (KATA SIAPA?)',
      '#1456B8',
      '#E3262E',
      '#F8CC26',
    );
    root.add(placeFacingRoad(indoNgaret, spline, 2178, 15.8, 0));

    // WARUNG MADURA 25 JAM sandwiched heroically right between them + billboards-sheet.jpg (col=0, row=1)!
    const warungMadura = buildStreetWarung(
      11.5,
      6.4,
      '#E7F7E5',
      '#1C8A4B',
      'WARUNG MADURA 25 JAM',
      'TUTUP HANYA PAS KIAMAT · GAS MELON!',
      'warung',
      '#187D42',
      '#FFEC73',
    );
    // Iconic green 3kg Gas Melon cylinder stacks out front!
    for (let gIdx = 0; gIdx < 5; gIdx++) {
      const melon = createBakedToonMesh(
        res.trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.72, 8)),
        '#47B551',
        SHADOW_TINT,
      );
      melon.position.set(-2.2 + gIdx * 1.1, 0.36, 4.8);
      warungMadura.add(melon);
    }
    root.add(placeFacingRoad(warungMadura, spline, 2196, 15.6, 0));
    registerPopUp(popUpPieces, warungMadura, 0.88, 'hinge');

    // Roof/roadside Nano Banana Warung Madura Billboard (billboards-sheet.jpg col=0, row=1)
    const maduraBillboard = buildBillboard(
      SHEET_SHARED,
      0,
      1,
      'WARUNG MADURA 25 JAM!',
      'GAS MELON 3KG READY · BUKA TERUS!',
      12.4,
      7.4,
      5.2,
      '#146936',
    );
    root.add(placeFacingOncoming(maduraBillboard, spline, 2204, -15.8, 0, 0.25));

    const alfaNgebut = buildMinimarket(
      'ALFA-NGEBUT',
      'SELAMAT DATANG · SELAMAT GASPOL!',
      '#D61F26',
      '#FFD12A',
      '#18397A',
    );
    root.add(placeFacingRoad(alfaNgebut, spline, 2214, 15.8, 0));

    // Overhead Festive Bunting Flags (batched into 1 InstancedMesh!) & Tangled Utility Wires!
    const wireMat = trackMat(new THREE.LineBasicMaterial({ color: '#1F1B1D', opacity: 0.78, transparent: true }));
    const buntingColors = [
      new THREE.Color('#E82E3A'),
      new THREE.Color('#FFF8EC'),
      new THREE.Color('#F9CA24'),
      new THREE.Color('#F774A8'),
      new THREE.Color('#25C4C9'),
    ];
    const pennantGeo = res.trackGeo(new THREE.ConeGeometry(0.45, 0.95, 3));
    pennantGeo.rotateX(Math.PI);
    const pennantTransforms: Array<{ pos: THREE.Vector3; yaw: number; color: THREE.Color }> = [];
    const poleGeoKr = res.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 8.6, 6));
    poleGeoKr.translate(0, 4.3, 0);
    const poleTransformsKr: Array<{ pos: THREE.Vector3; yaw: number }> = [];

    for (let bs = 2065; bs <= 2215; bs += 24) {
      const smp = spline.sample(bs);
      const poleLat = smp.halfWidth + 1.8;
      const pLeft = spline.worldPos(bs, -poleLat, 7.6);
      const pRight = spline.worldPos(bs, poleLat, 7.6);

      for (const sgn of [-1, 1]) {
        const wp = spline.worldPos(bs, sgn * poleLat, 0);
        poleTransformsKr.push({ pos: new THREE.Vector3(wp.x, wp.y, wp.z), yaw: smp.yaw });
      }

      // Tangled drooping overhead utility wires (3 catenary strands per bay!)
      for (let w = 0; w < 3; w++) {
        const sag = 0.55 + w * 0.28;
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 10; k++) {
          const t = k / 10;
          const droop = Math.sin(t * Math.PI) * sag;
          pts.push(
            new THREE.Vector3(
              THREE.MathUtils.lerp(pLeft.x, pRight.x, t),
              THREE.MathUtils.lerp(pLeft.y, pRight.y, t) - droop + (w - 1) * 0.22,
              THREE.MathUtils.lerp(pLeft.z, pRight.z, t),
            ),
          );
        }
        const wireGeo = res.trackGeo(new THREE.BufferGeometry().setFromPoints(pts));
        root.add(new THREE.Line(wireGeo, wireMat));
      }

      // Festive colorful triangular bunting pennants collected for single InstancedMesh!
      const flagsPerLine = 11;
      for (let f = 1; f < flagsPerLine; f++) {
        const t = f / flagsPerLine;
        const droop = Math.sin(t * Math.PI) * 0.9;
        pennantTransforms.push({
          pos: new THREE.Vector3(
            THREE.MathUtils.lerp(pLeft.x, pRight.x, t),
            THREE.MathUtils.lerp(pLeft.y, pRight.y, t) - droop - 0.45,
            THREE.MathUtils.lerp(pLeft.z, pRight.z, t),
          ),
          yaw: smp.yaw,
          color: buntingColors[(f + bs) % buntingColors.length]!,
        });
      }
    }

    const krDummy = new THREE.Object3D();
    const krPoleInst = new THREE.InstancedMesh(poleGeoKr, matDarkIron, poleTransformsKr.length);
    poleTransformsKr.forEach((pt, i) => {
      krDummy.position.copy(pt.pos);
      krDummy.rotation.set(0, pt.yaw, 0);
      krDummy.scale.set(1, 1, 1);
      krDummy.updateMatrix();
      krPoleInst.setMatrixAt(i, krDummy.matrix);
    });
    krPoleInst.instanceMatrix.needsUpdate = true;
    root.add(krPoleInst);

    const pennantMat = paperMat('#FFFFFF', { side: THREE.DoubleSide });
    const pennantInst = new THREE.InstancedMesh(pennantGeo, pennantMat, pennantTransforms.length);
    pennantTransforms.forEach((pt, i) => {
      krDummy.position.copy(pt.pos);
      krDummy.rotation.set(0, pt.yaw, 0);
      krDummy.scale.set(1, 1, 1);
      krDummy.updateMatrix();
      pennantInst.setMatrixAt(i, krDummy.matrix);
      pennantInst.setColorAt(i, pt.color);
    });
    pennantInst.instanceMatrix.needsUpdate = true;
    if (pennantInst.instanceColor) pennantInst.instanceColor.needsUpdate = true;
    root.add(pennantInst);
  }

  // ===========================================================================
  // SECTOR 9: SIOLA CORNER & FINAL DASH (s: 2245..2368)
  // Heritage Art-Deco Pillars, Final Colonial Corner & Green RPPJ Overhead Sign!
  // ===========================================================================
  {
    // Vintage Art-Deco heritage arcade pillars & shophouses wrapping the final corner
    const s9Rukos = [
      { s: 2258, side: 1 as const, w: 18, h: 11.2, col: PAL.cream, awn: 'red' as const },
      { s: 2285, side: 1 as const, w: 18, h: 11.8, col: PAL.ochre, awn: 'green' as const },
      { s: 2318, side: 1 as const, w: 19, h: 12.2, col: PAL.terracotta, awn: 'amber' as const },
      { s: 2346, side: 1 as const, w: 17, h: 11.6, col: PAL.cream, awn: 'red' as const },
      { s: 2262, side: -1 as const, w: 17, h: 10.6, col: PAL.butter, awn: 'green' as const },
      { s: 2322, side: -1 as const, w: 16, h: 11.8, col: PAL.creamBright, awn: 'red' as const },
    ];
    s9Rukos.forEach((r, idx) => {
      const building = buildArtDecoShophouse(r.w, r.h, 11, r.col, r.awn);
      const smp = spline.sample(r.s);
      root.add(placeFacingRoad(building, spline, r.s, r.side * (smp.halfWidth + 8.5), 0));
      if (idx >= 3) registerPopUp(popUpPieces, building, 0.06 + idx * 0.015, 'hinge');
    });

    // Ornate vintage Art-Deco fluted pillars flanking the Siola Final Dash straight (s = 2305..2350)
    for (let ps = 2312; ps <= 2352; ps += 13) {
      const smp = spline.sample(ps);
      for (const sgn of [-1, 1]) {
        const pillar = new THREE.Group();
        const plinth = makeToonBox(1.4, 1.2, 1.4, PAL.terracotta, true);
        plinth.position.y = 0.6;
        pillar.add(plinth);
        const shaft = createBakedToonMesh(
          res.trackGeo(new THREE.CylinderGeometry(0.42, 0.5, 5.2, 8)),
          PAL.creamBright,
          SHADOW_TINT,
        );
        shaft.position.y = 3.8;
        pillar.add(shaft);
        const globe = new THREE.Mesh(res.trackGeo(new THREE.SphereGeometry(0.52, 8, 8)), matLampGlobe);
        globe.position.y = 6.7;
        pillar.add(globe);
        root.add(placeOnSpline(pillar, spline, ps, sgn * (smp.halfWidth + 2.3), 0, 0));
      }
    }

    // Iconic Green RPPJ Overhead Sign right before Siola Final Leap (s = 2280)!
    const rppjFinal = buildRppjGantry(
      '↑ TUNJUNGAN  ·  SIOLA  ·  FINISH',
      'JL. TUNJUNGAN  ·  HOTEL MAJAPAHIT',
      (spline.sample(2280).halfWidth + 2.8) * 2,
      7.8,
      'rppj-green',
    );
    root.add(placeOnSpline(rppjFinal, spline, 2280, 0, 0, 0));
    registerPopUp(popUpPieces, rppjFinal, 0.9, 'rise');
  }

  // ===========================================================================
  // GLOBAL BATCHED INSTANCEDMESH FURNITURE (Silky 60 FPS!)
  // 1. Vintage Black Wrought-Iron Globe Streetlamps
  // 2. Blooming Slotted-Cross Tabebuya Trees (Pink, Magenta, Golden-Yellow, White)
  // 3. Tropical Park Shade Trees
  // 4. Diorama Background Colonial Shophouses & Skyline Blocks
  // ===========================================================================
  const dummy = new THREE.Object3D();

  // 1. BATCHED VINTAGE BLACK WROUGHT-IRON GLOBE STREETLAMPS (~120 lamps in 2 draw calls!)
  {
    const lampTransforms: Array<{ pos: THREE.Vector3; yaw: number }> = [];
    for (let s = 18; s < spline.length - 12; s += 28) {
      // Skip inside Alun-Alun tunnel and Jembatan Merah truss span
      if ((s >= 598 && s <= 780) || (s >= 1515 && s <= 1700)) continue;
      const smp = spline.sample(s);
      for (const sgn of [-1, 1]) {
        const wp = spline.worldPos(s, sgn * (smp.halfWidth + 1.9), 0);
        lampTransforms.push({ pos: new THREE.Vector3(wp.x, wp.y, wp.z), yaw: smp.yaw });
      }
    }

    const poleGeo = res.trackGeo(new THREE.CylinderGeometry(0.11, 0.22, 6.4, 6));
    poleGeo.translate(0, 3.2, 0);
    const globeGeo = res.trackGeo(new THREE.SphereGeometry(0.46, 8, 6));
    globeGeo.translate(0, 6.65, 0);

    const poleInst = new THREE.InstancedMesh(poleGeo, matDarkIron, lampTransforms.length);
    const globeInst = new THREE.InstancedMesh(globeGeo, matLampGlobe, lampTransforms.length);
    poleInst.castShadow = false;
    globeInst.castShadow = false;

    lampTransforms.forEach((lt, i) => {
      dummy.position.copy(lt.pos);
      dummy.rotation.set(0, lt.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      globeInst.setMatrixAt(i, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    globeInst.instanceMatrix.needsUpdate = true;
    root.add(poleInst, globeInst);
  }

  // 2. BATCHED SLOTTED-CROSS TABEBUYA TREES (Pink, Magenta, Golden-Yellow, White!)
  // Uses true xikhar/papercraft interlocking crossed cardstock canopy cards in InstancedMesh!
  {
    interface TreePlacement {
      pos: THREE.Vector3;
      scale: number;
      yaw: number;
      colorIdx: number;
    }
    const tabPlacements: TreePlacement[] = [];

    // Dense avenue along S4 Bambu Runcing & Tabebuya Blvd (both inner & outer boulevard rows!)
    for (let s = 842; s <= 1142; s += 13) {
      const smp = spline.sample(s);
      for (const sgn of [-1, 1]) {
        // Keep clear right over Monumen Bambu Runcing plaza (s = 922..954, sgn = +1)
        if (sgn === 1 && s >= 920 && s <= 956) continue;
        if (sgn === -1 && s >= 1068 && s <= 1088) continue; // Patung Sudirman
        const wp1 = spline.worldPos(s, sgn * (smp.halfWidth + 4.8), 0);
        tabPlacements.push({
          pos: new THREE.Vector3(wp1.x, wp1.y, wp1.z),
          scale: 0.95 + rng() * 0.45,
          yaw: rng() * Math.PI,
          colorIdx: Math.floor(rng() * 4),
        });
        // Second staggered deep avenue row!
        const wp2 = spline.worldPos(s + 6, sgn * (smp.halfWidth + 13.5 + rng() * 5), 0);
        tabPlacements.push({
          pos: new THREE.Vector3(wp2.x, wp2.y, wp2.z),
          scale: 1.05 + rng() * 0.55,
          yaw: rng() * Math.PI,
          colorIdx: Math.floor(rng() * 4),
        });
      }
    }

    // Accent Tabebuya blossoms in S5 Kalimas Waterfront & S7 Taman Tugu Pahlawan!
    for (let s = 1235; s <= 1435; s += 24) {
      const smp = spline.sample(s);
      const wp = spline.worldPos(s, smp.halfWidth + 6.5, 0);
      tabPlacements.push({
        pos: new THREE.Vector3(wp.x, wp.y, wp.z),
        scale: 1.0 + rng() * 0.4,
        yaw: rng() * Math.PI,
        colorIdx: Math.floor(rng() * 4),
      });
    }
    for (let s = 1790; s <= 1985; s += 22) {
      const smp = spline.sample(s);
      if (s >= 1835 && s <= 1865) continue; // Museum pyramid
      const wp = spline.worldPos(s, -(smp.halfWidth + 6.2), 0);
      tabPlacements.push({
        pos: new THREE.Vector3(wp.x, wp.y, wp.z),
        scale: 0.95 + rng() * 0.4,
        yaw: rng() * Math.PI,
        colorIdx: Math.floor(rng() * 4),
      });
    }

    // Smooth tapered woody trunk InstancedMesh
    const trunkGeo = res.trackGeo(new THREE.CylinderGeometry(0.22, 0.42, 4.2, 8));
    trunkGeo.translate(0, 2.1, 0);
    const trunkMat = paperMat('#6B4A35', { roughness: 0.88, envMapIntensity: 0.35 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, tabPlacements.length);
    trunkInst.castShadow = true;

    // Lush 3D sculpted organic blooming Tabebuya canopy clusters (3 smooth overlapping lobes per tree!)
    const lobeA = res.trackGeo(new THREE.IcosahedronGeometry(2.45, 1));
    lobeA.scale(1.18, 0.78, 1.12);
    lobeA.translate(-0.75, 5.15, 0.35);

    const lobeB = res.trackGeo(new THREE.IcosahedronGeometry(2.35, 1));
    lobeB.scale(1.12, 0.8, 1.16);
    lobeB.translate(0.85, 5.25, -0.45);

    const lobeTop = res.trackGeo(new THREE.IcosahedronGeometry(2.05, 1));
    lobeTop.scale(1.16, 0.76, 1.1);
    lobeTop.translate(0.05, 6.45, 0.08);

    const canopyMat = paperMat('#FFFFFF', {
      roughness: 0.8,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
    const canopyInstA = new THREE.InstancedMesh(lobeA, canopyMat, tabPlacements.length);
    const canopyInstB = new THREE.InstancedMesh(lobeB, canopyMat, tabPlacements.length);
    const canopyInstTop = new THREE.InstancedMesh(lobeTop, canopyMat, tabPlacements.length);
    canopyInstA.castShadow = true;
    canopyInstA.receiveShadow = true;
    canopyInstB.receiveShadow = true;
    canopyInstTop.receiveShadow = true;

    const tabColors = [
      new THREE.Color(PAL.tabPink),
      new THREE.Color(PAL.tabMagenta),
      new THREE.Color(PAL.tabYellow),
      new THREE.Color(PAL.tabWhite),
    ];

    tabPlacements.forEach((tp, i) => {
      dummy.position.copy(tp.pos);
      dummy.rotation.set(0, tp.yaw, 0);
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      canopyInstA.setMatrixAt(i, dummy.matrix);
      canopyInstB.setMatrixAt(i, dummy.matrix);
      canopyInstTop.setMatrixAt(i, dummy.matrix);

      const c = tabColors[tp.colorIdx]!;
      canopyInstA.setColorAt(i, c);
      canopyInstB.setColorAt(i, c);
      canopyInstTop.setColorAt(i, c);
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInstA.instanceMatrix.needsUpdate = true;
    canopyInstB.instanceMatrix.needsUpdate = true;
    canopyInstTop.instanceMatrix.needsUpdate = true;
    if (canopyInstA.instanceColor) canopyInstA.instanceColor.needsUpdate = true;
    if (canopyInstB.instanceColor) canopyInstB.instanceColor.needsUpdate = true;
    if (canopyInstTop.instanceColor) canopyInstTop.instanceColor.needsUpdate = true;

    root.add(trunkInst, canopyInstA, canopyInstB, canopyInstTop);

    // Plus a few hero handcrafted slotted-cross Tabebuya & Tropical trees near landmarks using buildSlottedCrossTree
    const heroTreeSpots: Array<{ s: number; lat: number; c1: string; c2: string; sc: number }> = [
      { s: 172, lat: -15.5, c1: '#4D8E46', c2: '#73B35B', sc: 1.15 }, // Hotel Majapahit courtyard
      { s: 228, lat: -15.5, c1: '#4D8E46', c2: '#73B35B', sc: 1.15 },
      { s: 562, lat: -15.8, c1: '#4D8E46', c2: '#73B35B', sc: 1.2 }, // Grahadi lawn
      { s: 865, lat: -16.8, c1: PAL.tabPink, c2: PAL.tabMagenta, sc: 1.45 },
      { s: 985, lat: -17.5, c1: PAL.tabYellow, c2: '#FFE680', sc: 1.5 },
      { s: 1820, lat: -20.0, c1: '#4D8E46', c2: '#6FAF58', sc: 1.3 }, // Tugu Pahlawan park
      { s: 1925, lat: -22.0, c1: PAL.tabPink, c2: PAL.tabWhite, sc: 1.4 },
    ];
    heroTreeSpots.forEach((ht, idx) => {
      const tree = buildSlottedCrossTree(ht.c1, ht.c2, '#6A4733', ht.sc);
      root.add(placeOnSpline(tree, spline, ht.s, ht.lat, 0, idx * 0.7));
      registerPopUp(popUpPieces, tree, 0.16 + idx * 0.08, 'hinge');
    });
  }

  // 3. BATCHED DIORAMA FILLER SHOPHOUSES & CITY SKYLINE BLOCKS (~135 buildings in 3 draw calls!)
  {
    interface FillerBldg {
      pos: THREE.Vector3;
      yaw: number;
      w: number;
      h: number;
      d: number;
      color: THREE.Color;
      roofColor: THREE.Color;
    }
    const fillers: FillerBldg[] = [];
    const wallPalette = [
      new THREE.Color(PAL.cream),
      new THREE.Color(PAL.ochre),
      new THREE.Color(PAL.terracotta),
      new THREE.Color(PAL.butter),
      new THREE.Color('#E8DDD0'),
      new THREE.Color('#D5C4AD'),
    ];
    const roofPalette = [
      new THREE.Color(PAL.terracottaRoof),
      new THREE.Color('#9E422E'),
      new THREE.Color('#C45C3E'),
      new THREE.Color('#5A6470'),
    ];

    const samples = spline.samples;

    // Helper: make sure filler buildings NEVER encroach on any road segment, river, or major park!
    const isClearForFiller = (x: number, z: number, minRoadDist: number): boolean => {
      for (let k = 0; k < samples.length; k += 6) {
        const sp = samples[k]!.pos;
        const dx = x - sp.x;
        const dz = z - sp.z;
        if (dx * dx + dz * dz < minRoadDist * minRoadDist) return false;
      }
      // Avoid Kalimas River channel
      for (let r = 0; r < riverLookupPts.length; r += 3) {
        const rp = riverLookupPts[r]!;
        const dx = x - rp.x;
        const dz = z - rp.z;
        if (dx * dx + dz * dz < 26 * 26) return false;
      }
      // Keep Taman Tugu Pahlawan park open
      if (Math.hypot(x - 4, z + 260) < 42) return false;
      return true;
    };

    // Place layered second-row city blocks around the entire perimeter + inner Surabaya courtyard blocks
    for (let s = 15; s < spline.length; s += 26) {
      const smp = spline.sample(s);
      for (const sgn of [-1, 1]) {
        const dist = smp.halfWidth + 32 + rng() * 34;
        const wp = spline.worldPos(s, sgn * dist, 0);
        if (!isClearForFiller(wp.x, wp.z, 27)) continue;

        const nearTp = s >= 260 && s <= 520;
        const w = 12 + rng() * 14;
        const d = 10 + rng() * 12;
        const h = nearTp ? 22 + rng() * 36 : 9 + rng() * 15;

        fillers.push({
          pos: new THREE.Vector3(wp.x, Math.max(-0.2, wp.y - 0.1), wp.z),
          yaw: smp.yaw + (rng() - 0.5) * 0.25,
          w,
          h,
          d,
          color: nearTp
            ? new THREE.Color(rng() > 0.5 ? PAL.tpConcrete : '#B9CADC')
            : wallPalette[Math.floor(rng() * wallPalette.length)]!,
          roofColor: nearTp
            ? new THREE.Color('#516175')
            : roofPalette[Math.floor(rng() * 3)]!,
        });
      }
    }

    const boxUnit = res.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    boxUnit.translate(0, 0.5, 0);
    const roofUnit = res.trackGeo(new THREE.ConeGeometry(0.75, 1, 4));
    roofUnit.rotateY(Math.PI / 4);
    roofUnit.translate(0, 0.5, 0);
    const bandUnit = res.trackGeo(new THREE.BoxGeometry(1.03, 0.08, 1.03));

    const fillerFacade = createColonialFacadeTexture('#EFE4D0', PAL.sageShutter, 9);
    const fillerBodyMat = registerGlow(
      paperMat('#FFFFFF', {
        map: fillerFacade.map,
        emissive: '#FFD68A',
        emissiveMap: fillerFacade.emissiveMap,
        emissiveIntensity: 0.22,
        roughness: 0.78,
        envMapIntensity: 0.5,
      }),
      0.18,
      0.62,
    );
    const fillerRoofMat = paperMat('#FFFFFF', { roughness: 0.82, envMapIntensity: 0.4 });

    const bodyInst = new THREE.InstancedMesh(boxUnit, fillerBodyMat, fillers.length);
    const roofInst = new THREE.InstancedMesh(roofUnit, fillerRoofMat, fillers.length);
    const bandInst = new THREE.InstancedMesh(bandUnit, matSageShutter, fillers.length);

    bodyInst.receiveShadow = true;

    fillers.forEach((b, i) => {
      dummy.position.copy(b.pos);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      bodyInst.setColorAt(i, b.color);

      dummy.position.set(b.pos.x, b.pos.y + b.h, b.pos.z);
      dummy.scale.set(b.w * 1.04, Math.min(4.2, b.h * 0.28), b.d * 1.04);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);
      roofInst.setColorAt(i, b.roofColor);

      dummy.position.set(b.pos.x, b.pos.y + b.h * 0.62, b.pos.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bandInst.setMatrixAt(i, dummy.matrix);
    });

    bodyInst.instanceMatrix.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    bandInst.instanceMatrix.needsUpdate = true;
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;

    root.add(bodyInst, roofInst, bandInst);
  }

  // ===========================================================================
  // FRAME UPDATE (Zero-GC Smooth Animations: Flag, Mist, Petals, Suro-Boyo Jet!)
  // ===========================================================================
  const animDummy = new THREE.Object3D();
  const animVec = new THREE.Vector3();
  let lastWeatherId: WeatherId | null = null;

  const update = (
    dt: number,
    elapsedSec: number,
    _playerS: number,
    playerPos: THREE.Vector3,
    weatherId: WeatherId,
  ): void => {
    const safeDt = Math.min(dt, 0.05);

    // Weather-reactive warm emissive scaling (glows richer at dusk/rain!)
    if (weatherId !== lastWeatherId) {
      lastWeatherId = weatherId;
      const isWarmNight = weatherId === 'dusk' || weatherId === 'rain';
      for (let i = 0; i < glowMats.length; i++) {
        const g = glowMats[i]!;
        g.mat.emissiveIntensity = isWarmNight ? g.duskIntensity : g.dayIntensity;
      }
    }

    // 1. Hotel Majapahit Animated Waving Merah-Putih Flag
    if (majapahitFlag) {
      const posAttr = majapahitFlag.geometry.attributes.position as THREE.BufferAttribute;
      const base = majapahitFlag.basePositions;
      const w = majapahitFlag.width;
      const windSpeed = weatherId === 'rain' ? 7.8 : 5.4;
      const windAmp = weatherId === 'rain' ? 0.42 : 0.3;

      for (let i = 0; i < posAttr.count; i++) {
        const bx = base[i * 3]!;
        const by = base[i * 3 + 1]!;
        const frac = bx / w; // 0 at flagpole -> 1 at fluttering fly edge
        const wave =
          Math.sin(frac * 6.2 - elapsedSec * windSpeed) * windAmp * frac +
          Math.sin(frac * 11.5 - elapsedSec * (windSpeed * 1.45) + by) * (windAmp * 0.25) * frac;
        posAttr.setXYZ(i, bx, by + wave * 0.16, wave);
      }
      posAttr.needsUpdate = true;
    }

    // 2. Monumen Bambu Runcing Animated Fountain Mist Jets
    if (mistInstanced) {
      for (let i = 0; i < mistParticles.length; i++) {
        const p = mistParticles[i]!;
        const age = (elapsedSec + p.phase) % p.maxLife;
        const u = age / p.maxLife;
        const px = p.origin.x + p.vel.x * age;
        const py = p.origin.y + p.vel.y * age - 0.5 * 9.6 * age * age;
        const pz = p.origin.z + p.vel.z * age;
        const sc = p.baseScale * Math.sin(u * Math.PI) * (0.7 + u * 0.8);

        animDummy.position.set(px, Math.max(bambuOriginWorld.y, py), pz);
        animDummy.rotation.set(elapsedSec * 2 + i, elapsedSec * 1.5, 0);
        animDummy.scale.setScalar(Math.max(0.01, sc));
        animDummy.updateMatrix();
        mistInstanced.setMatrixAt(i, animDummy.matrix);
      }
      mistInstanced.instanceMatrix.needsUpdate = true;
    }

    // 3. Swirling Animated Tabebuya Paper Blossom Petals (reacting to player wake!)
    for (let i = 0; i < petalParticles.length; i++) {
      const p = petalParticles[i]!;
      p.s += p.driftSpeedS * safeDt;
      if (p.s > 1148 && p.s < 1230) p.s = 842;
      else if (p.s > 1365) p.s = 1245;

      const swayLat = p.lateralX + Math.sin(elapsedSec * p.swayFreq + p.phase) * p.swayAmp;
      // JS remainder becomes negative after the first descent.
      const fallY = (((p.baseY - elapsedSec * 0.75 + 10) % 9.5 + 9.5) % 9.5) + 0.6;

      // Check player proximity for exciting swirling slipstream blossom gust!
      const dx = p.worldPos.x - playerPos.x;
      const dz = p.worldPos.z - playerPos.z;
      if (dx * dx + dz * dz < 144) {
        p.gustY = Math.min(5.5, p.gustY + safeDt * 18.0);
      } else {
        p.gustY = Math.max(0, p.gustY - safeDt * 2.8);
      }

      const wp = spline.worldPos(p.s, swayLat, fallY + p.gustY);
      p.worldPos.set(wp.x, wp.y, wp.z);

      animDummy.position.copy(p.worldPos);
      animDummy.rotation.set(
        elapsedSec * p.rotSpeedX + p.phase,
        elapsedSec * p.rotSpeedY,
        Math.sin(elapsedSec * 2.2 + p.phase) * 0.8,
      );
      animDummy.scale.setScalar(p.scale);
      animDummy.updateMatrix();
      petalInstanced.setMatrixAt(i, animDummy.matrix);
    }
    petalInstanced.instanceMatrix.needsUpdate = true;

    // 4. Patung Suro & Boyo Animated Glowing Turquoise Water-Jet Arc
    if (waterJetInstanced && waterJetCurve) {
      for (let i = 0; i < waterJetDrops.length; i++) {
        const d = waterJetDrops[i]!;
        const t = (elapsedSec * 0.88 + d.phase) % 1;
        waterJetCurve.getPoint(t, animVec);
        const spread = Math.sin(t * Math.PI) * 0.45;
        animDummy.position.set(
          animVec.x + Math.cos(elapsedSec * 4 + i) * d.lateralJitter * spread,
          animVec.y + Math.sin(elapsedSec * 5 + i) * 0.22,
          animVec.z + Math.sin(elapsedSec * 4 + i) * d.lateralJitter * spread,
        );
        const sc = d.scale * (0.55 + Math.sin(t * Math.PI) * 0.75);
        animDummy.rotation.set(elapsedSec * 3 + i, elapsedSec * 2, 0);
        animDummy.scale.setScalar(sc);
        animDummy.updateMatrix();
        waterJetInstanced.setMatrixAt(i, animDummy.matrix);
      }
      waterJetInstanced.instanceMatrix.needsUpdate = true;
    }
    if (waterJetArcMat) {
      waterJetArcMat.opacity = 0.52 + Math.sin(elapsedSec * 5.2) * 0.12;
    }

    // 5. Kembang Jepun Hanging Lantern Breeze Sway + Kalimas River Flow
    for (let i = 0; i < lanternSways.length; i++) {
      const l = lanternSways[i]!;
      l.obj.rotation.z = Math.sin(elapsedSec * 2.1 + l.phase) * l.amp;
      l.obj.rotation.x = Math.cos(elapsedSec * 1.6 + l.phase) * (l.amp * 0.6);
    }
    riverTex.offset.y = (elapsedSec * 0.18) % 1;
  };

  // ===========================================================================
  // CLEAN RESOURCE DISPOSAL (Preserves shared bumpMap grain texture!)
  // ===========================================================================
  const dispose = (): void => {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    for (const tex of res.textures) {
      if (!disposedTexs.has(tex)) {
        tex.dispose();
        disposedTexs.add(tex);
      }
    }

    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
          disposedGeos.add(obj.geometry);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m || disposedMats.has(m)) continue;
          // Dispose per-mesh color/emissive canvas maps, NEVER shared cached textures!
          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.map && !isSharedTexture(m.map) && !disposedTexs.has(m.map)) {
              m.map.dispose();
              disposedTexs.add(m.map);
            }
            if (m.emissiveMap && !isSharedTexture(m.emissiveMap) && !disposedTexs.has(m.emissiveMap)) {
              m.emissiveMap.dispose();
              disposedTexs.add(m.emissiveMap);
            }
          }
          m.dispose();
          disposedMats.add(m);
        }
      }
    });

    for (const geo of res.geometries) {
      if (!disposedGeos.has(geo)) geo.dispose();
    }
    for (const mat of res.materials) {
      if (!disposedMats.has(mat)) mat.dispose();
    }
    res.textures.clear();
    res.geometries.clear();
    res.materials.clear();
  };

  return {
    root,
    popUpPieces,
    update,
    dispose,
  };
}
