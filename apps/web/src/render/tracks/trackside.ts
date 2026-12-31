import * as THREE from 'three';
import { guardrailInset, GUARDRAIL_STEP_M, type CircuitDef, type CircuitId } from '@brum/shared';
import type { Kit, Ring } from './kit';

/** Barriers, banners, grandstands and street life shared by every circuit. */

// Arcade barrier centre line. The car's centre is stopped at 8.15 m; the city's own
// lamp poles (9.15 m) stand just inside this and its crowds only at corners.
const BARRIER = 9.38;
const PANEL = GUARDRAIL_STEP_M;
export const PANEL_DEPTH = 0.26;

/**
 * Lateral centre of a barrier panel. Circuits with a unified guardrail put the panel's inner face on
 * the Rapier wall; Arcade keeps its fixed line.
 */
export function barrierLateral(circuit: CircuitDef, halfWidth: number): number {
  if (circuit.wallFaceInset === undefined) return BARRIER;
  return halfWidth + guardrailInset(circuit) + PANEL_DEPTH / 2;
}

interface Style {
  /** Overhead power lines on poles. */
  cables: boolean;
  /** Spacing of the warung / gerobak / motorbike pockets in metres. */
  street: number;
  fence: boolean;
  bunting: number;
}
const STYLE: Record<CircuitId, Style> = {
  'jakarta-scbd': { cables: false, street: 110, fence: true, bunting: 190 },
  'jakarta-hi': { cables: false, street: 90, fence: true, bunting: 150 },
  'jakarta-scbd-hi': { cables: false, street: 120, fence: true, bunting: 220 },
  'surabaya-tunjungan': { cables: true, street: 55, fence: true, bunting: 110 },
  'malang-kayutangan': { cables: true, street: 50, fence: false, bunting: 75 },
  'malang-veteran': { cables: true, street: 45, fence: true, bunting: 120 },
  'malang-vet-kyt': { cables: true, street: 65, fence: true, bunting: 140 },
  'jogja-malioboro': { cables: true, street: 50, fence: false, bunting: 80 },
  'formula-fiktif': { cables: false, street: 60, fence: true, bunting: 100 },
};

// Atlas: 2 columns x 8 rows of 512x128 cells.
const BRANDS: [string, string, string, string][] = [
  ['KOPI LERENG', 'SERUPUT, LANGSUNG TANCAP', '#f5c518', '#171412'],
  ['ES TEH SEMRIWING', 'ADEM SAMPAI TIKUNGAN', '#0f7a4a', '#fff6d8'],
  ['BAN KEBO BULE', 'KUAT NANJAK', '#c6261f', '#ffffff'],
  ['KERUPUK BU TINAH', 'KRIUK SEJAK 1978', '#f4ecd8', '#a3241c'],
  ['OLI BANTENG JAYA', 'MESIN ADEM', '#1d3f8f', '#ffd94a'],
  ['JAMU SEHAT PERKASA', 'RACIKAN MBAH SURO', '#245c33', '#f7e7a6'],
  ['SAMBAL MAK NYOS', 'PEDASNYA JUARA', '#e8541d', '#fff3e0'],
  ['HELM SATRIA', 'KLIK DULU, BARU GAS', '#15181d', '#4fd8e8'],
  ['PULSA NGEBUT', 'ISI ULANG 24 JAM', '#8a1f6b', '#ffffff'],
  ['CAT WARNA SEMBADA', 'MERONA TAHAN HUJAN', '#f4f4f0', '#12508c'],
];
const CHEVRON_L = 10, CHEVRON_R = 11, NET = 12;
const STALLS = [13, 14, 15];
const STALL_TEXT: [string, string, string, string][] = [
  ['BAKSO PAK KUMIS', 'URAT · TELUR · KUAH PANAS', '#0c6b45', '#fff2b0'],
  ['ES CENDOL DAWET', 'ASLI GULA AREN', '#f7f1df', '#14603c'],
  ['PECEL LELE', 'AYAM · BEBEK · SAMBAL IJO', '#f2d21b', '#b01d18'],
];

function atlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const cell = (i: number, draw: () => void) => {
    c.save();
    c.translate((i % 2) * 512, Math.floor(i / 2) * 128);
    c.beginPath();
    c.rect(0, 0, 512, 128);
    c.clip();
    draw();
    c.restore();
  };
  const board = ([title, sub, bg, fg]: [string, string, string, string]) => () => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = fg;
    c.fillRect(0, 7, 512, 5);
    c.fillRect(0, 116, 512, 5);
    c.textAlign = 'center';
    c.font = 'italic 900 58px "Arial Black", Arial, sans-serif';
    c.fillText(title, 256, 76, 480);
    c.font = '700 22px Arial, sans-serif';
    c.fillText(sub, 256, 104, 470);
  };
  BRANDS.forEach((b, i) => cell(i, board(b)));
  STALL_TEXT.forEach((b, i) => cell(STALLS[i]!, board(b)));
  for (const [i, dir] of [[CHEVRON_L, -1], [CHEVRON_R, 1]] as const) cell(i, () => {
    c.fillStyle = '#ffd21f';
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = '#15171c';
    for (let x = 64; x < 512; x += 128) {
      c.beginPath();
      const p = (dx: number, y: number) => c.lineTo(x + dx * dir, y);
      p(-48, 12); p(-4, 12); p(48, 64); p(-4, 116); p(-48, 116); p(4, 64);
      c.fill();
    }
  });
  // Chain link on a transparent ground; the alpha test cuts it out.
  cell(NET, () => {
    c.strokeStyle = '#6f797f';
    c.lineWidth = 2.5;
    for (let x = -128; x < 640; x += 32) {
      c.beginPath();
      c.moveTo(x, 0); c.lineTo(x + 128, 128);
      c.moveTo(x, 128); c.lineTo(x + 128, 0);
      c.stroke();
    }
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Every printed surface, merged into one mesh. */
class Boards {
  xyz: number[] = [];
  uv: number[] = [];
  /** `yaw` is the direction the print faces. */
  quad(x: number, y: number, z: number, yaw: number, w: number, h: number, cell: number) {
    const rx = Math.cos(yaw) * w / 2, rz = -Math.sin(yaw) * w / 2;
    const u0 = (cell % 2) / 2 + 0.002, u1 = u0 + 0.496;
    const v1 = 1 - Math.floor(cell / 2) / 8 - 0.002, v0 = v1 - 0.121;
    const corners = [
      [x - rx, y - h / 2, z - rz, u0, v0], [x + rx, y - h / 2, z + rz, u1, v0],
      [x + rx, y + h / 2, z + rz, u1, v1], [x - rx, y + h / 2, z - rz, u0, v1],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [px, py, pz, u, v] = corners[i]!;
      this.xyz.push(px!, py!, pz!);
      this.uv.push(u!, v!);
    }
  }
  add(root: THREE.Group) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeVertexNormals();
    const map = atlas();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.2, alphaTest: 0.35, roughness: 0.75,
    }));
    mesh.name = 'trackside-boards';
    mesh.receiveShadow = true;
    root.add(mesh);
  }
}

type Item = [THREE.Matrix4, string];

/** Instanced mesh whose vertices are moved by a shared clock. */
function animated(root: THREE.Group, name: string, geo: THREE.BufferGeometry, items: Item[],
  clock: { value: number }, motion: string) {
  if (!items.length) return;
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.tsTime = clock;
    shader.vertexShader = 'uniform float tsTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       float tsPhase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
       ${motion}`);
  };
  material.customProgramCacheKey = () => name;
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  items.forEach(([matrix, color], i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, new THREE.Color(color));
  });
  mesh.name = name;
  root.add(mesh);
}

/** Umbul-umbul: a tall feather of cloth, 1 unit high, hung from x = 0. */
function featherGeometry() {
  const widths = [0.12, 0.5, 0.85, 1, 0.9, 0.55, 0.05];
  const xyz: number[] = [];
  for (let i = 0; i < widths.length - 1; i++) {
    const y0 = i / 6, y1 = (i + 1) / 6, a = widths[i]!, b = widths[i + 1]!;
    xyz.push(0, y0, 0, a, y0, 0, b, y1, 0, 0, y0, 0, b, y1, 0, 0, y1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.computeVertexNormals();
  return geo;
}

function insideRing(x: number, z: number, ring: Ring) {
  let inside = false;
  for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[k]!;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function buildTrackside(kit: Kit): (elapsedSec: number) => void {
  const { circuit, spline, city, root } = kit;
  const style = STYLE[circuit.id];
  const len = spline.length;
  const mod = (s: number) => ((s % len) + len) % len;
  const gap = (a: number, b: number) => Math.min(mod(a - b), mod(b - a));
  let seed = 41;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;
  const boards = new Boards();
  const bodies: Item[] = [], heads: Item[] = [], flags: Item[] = [], bunting: Item[] = [];
  const dummy = new THREE.Object3D();
  const item = (list: Item[], x: number, y: number, z: number, sx: number, sy: number, sz: number,
    color: string, yaw: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    list.push([dummy.matrix.clone(), color]);
  };

  const footprints = city.buildings.map(([, ring]) => ({
    ring,
    x0: Math.min(...ring.map(p => p[0])), x1: Math.max(...ring.map(p => p[0])),
    z0: Math.min(...ring.map(p => p[1])), z1: Math.max(...ring.map(p => p[1])),
  }));
  const built = (x: number, z: number) => footprints.some(f =>
    x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1 && insideRing(x, z, f.ring));
  const onSideRoad = (x: number, z: number) => city.roads.some(([width, path]) => path.some(([bx, bz], i) => {
    if (!i) return false;
    const [ax, az] = path[i - 1]!;
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < width / 2;
  }));
  // The HI fountain plaza stays open so the monument reads.
  const plaza = (x: number, z: number) => circuit.id === 'jakarta-hi' && Math.hypot(x - 11, z + 17) < 105;
  /** Free pavement: every probe off all legs of the road, outside buildings. */
  const free = (s: number, side: number, from: number, to: number, halfLength: number) => {
    for (let d = -halfLength; d <= halfLength; d += Math.max(1, halfLength / 2))
      for (const lateral of [from, (from + to) / 2, to]) {
        const p = kit.at(s + d, side * lateral);
        if (kit.distanceToTrack(p.x, p.z) < Math.min(from, 9.6) || built(p.x, p.z) || plaza(p.x, p.z)) return false;
      }
    return true;
  };

  // The city builder's corner furniture, detected the same way it does it.
  const turns: { s: number; outside: number }[] = [];
  let lastTurn = -180;
  for (let s = 0; s < len; s += 8) {
    const entry = spline.sample(s), exit = spline.sample(s + 36);
    if (entry.tangent.x * exit.tangent.x + entry.tangent.z * exit.tangent.z > 0.83 || s - lastTurn < 135) continue;
    lastTurn = s;
    turns.push({ s, outside: entry.right.x * exit.tangent.x + entry.right.z * exit.tangent.z > 0 ? -1 : 1 });
  }
  const cornerCrowd = (s: number, side: number) =>
    turns.some(t => t.outside === side && mod(s - t.s + 44) < 53);

  // Malioboro proper (Tugu end to Titik Nol) keeps its promenade open.
  const promenade = (s: number) => circuit.id === 'jogja-malioboro' && s < (circuit.sectors[4]?.sStart ?? 0);
  const straight = (s: number) => {
    const a = spline.sample(s - 30).tangent, b = spline.sample(s + 30).tangent;
    return a.x * b.x + a.z * b.z > 0.985;
  };

  // ---- Grandstands, on and around the start straight ----
  const stands: { s: number; side: number }[] = [];
  const SHIRTS = ['#d8342c', '#f4f1e8', '#f2b41d', '#1f5f9e', '#2f8a57', '#e6762a', '#6b3a7a', '#23272f', '#c9385f'];
  const SKIN = ['#b57b52', '#8f5a3a', '#c9906a', '#a06a45'];
  const person = (x: number, y: number, z: number, yaw: number, shirt = pick(SHIRTS), seated = false) => {
    const k = 0.9 + rand() * 0.18;
    if (!seated) item(bodies, x, y + 0.42 * k, z, 0.3, 0.84 * k, 0.24, '#2a3242', yaw);
    const base = y + (seated ? 0 : 0.84 * k);
    item(bodies, x, base + 0.33 * k, z, 0.46, 0.66 * k, 0.3, shirt, yaw);
    item(heads, x, base + 0.86 * k, z, 0.34, 0.38, 0.34, pick(SKIN), yaw);
  };
  for (let d = -132; d <= 204; d += 12) for (const side of [-1, 1]) {
    const s = mod(d);
    if (stands.length >= 10 || Math.abs(d) < 12 || cornerCrowd(s, side) || promenade(s)) continue;
    if (!free(s, side, 10.9, 15.2, 6)) continue;
    const mid = kit.at(s, side * 13);
    const probe = kit.at(s, side * 14);
    if (onSideRoad(mid.x, mid.z) || onSideRoad(probe.x, probe.z) || !straight(s)) continue;
    stands.push({ s, side });
    const p = kit.at(s, side * 12);
    const face = p.yaw + side * Math.PI / 2;
    const roof = pick(['#c8332c', '#1f6fb0', '#e8a21c']);
    for (let row = 0; row < 5; row++) {
      const lateral = 11.2 + row * 0.85, y = 0.75 + row * 0.5;
      const q = kit.at(s, side * lateral);
      // Footed below the pavement: the verge behind it sits at -0.42.
      kit.box(q.x, (y - 0.3) / 2, q.z, 0.85, y + 0.7, 11.4, row % 2 ? '#8b9297' : '#a2a8ab', q.yaw);
      for (let u = -5.2; u <= 5.2; u += 0.72) {
        if (rand() < 0.12) continue;
        const seat = kit.at(s + u + rand() * 0.2, side * lateral);
        person(seat.x, y + 0.2, seat.z, face, pick(SHIRTS), true);
      }
    }
    for (const u of [-5.7, 5.7]) {
      for (const [lateral, h] of [[10.95, 4.6], [15.1, 6]] as const) {
        const q = kit.at(s + u, side * lateral);
        kit.box(q.x, h / 2 - 0.25, q.z, 0.12, h + 0.5, 0.12, '#59636b', q.yaw);
      }
    }
    // Striped terpal roof, pitched down toward the road.
    for (let k = 0; k < 8; k++) {
      const q = kit.at(s - 5.25 + k * 1.5, side * 13);
      kit.box(q.x, 5.33, q.z, 4.6, 0.08, 1.5, k % 2 ? '#f3efe2' : roof, q.yaw, 0, side * 0.33);
    }
    const f = kit.at(s, side * 10.9);
    kit.box(f.x, 0.55, f.z, 0.1, 1.1, 11.6, '#d9d4c5', f.yaw);
  }
  const inStand = (s: number, side: number, pad = 7) => stands.some(t => t.side === side && gap(s, t.s) < pad);

  // ---- Corner chevrons, above the heads of the corner crowd ----
  for (const turn of turns) for (let k = 0; k < 4; k++) {
    const s = turn.s - 4 + k * 6;
    const p = kit.at(s, turn.outside * 10.6);
    if (kit.distanceToTrack(p.x, p.z) < 9.8 || built(p.x, p.z) || plaza(p.x, p.z)) continue;
    // Angled halfway between the driver and the road.
    const yaw = p.yaw + Math.PI + turn.outside * 0.5;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    kit.box(p.x, 2.75, p.z, 3.7, 1.15, 0.1, '#20242a', yaw);
    boards.quad(p.x + nx * 0.07, 2.75, p.z + nz * 0.07, yaw, 3.5, 1, turn.outside > 0 ? CHEVRON_L : CHEVRON_R);
    kit.box(p.x, 1.1, p.z, 0.12, 2.2, 0.12, '#4a525a', yaw);
  }

  // ---- Street life: warung tents, gerobak, parked motorbikes, onlookers ----
  // Skip the planters the city builder puts at 10.65 m.
  const verge = Math.floor(len / 25);
  const planter = (s: number, side: number) => {
    for (let i = 0; i < verge; i += 3)
      if ((i % 2 ? 1 : -1) === side && gap(s, i * len / verge) < 5) return true;
    return false;
  };
  /** Local frame at a pavement spot: +dz points at the road. */
  const frame = (s: number, side: number, lateral: number) => {
    const p = kit.at(s, side * lateral);
    const yaw = p.yaw + side * Math.PI / 2;
    const c = Math.cos(yaw), n = Math.sin(yaw);
    const at = (dx: number, dz: number) => ({ x: p.x + dx * c + dz * n, z: p.z - dx * n + dz * c });
    return {
      yaw, at,
      box(dx: number, y: number, dz: number, w: number, h: number, d: number, color: string, pitch = 0) {
        const q = at(dx, dz);
        kit.box(q.x, y, q.z, w, h, d, color, yaw, pitch);
      },
      wheel(dx: number, y: number, dz: number, r: number, turned: number) {
        const q = at(dx, dz);
        kit.cylinder(q.x, y, q.z, r, 0.12, '#17191d', turned, 0, Math.PI / 2);
      },
    };
  };
  const bikes = (s: number, side: number) => {
    const n = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const at = s - n * 0.45 + i * 0.9;
      // Parked nose-out, rear wheel to the road.
      const f = frame(at, side, 10.6);
      const paint = pick(['#c42b25', '#1d3f73', '#17181c', '#2a7a63', '#d9d9d4', '#e28a1f']);
      for (const dz of [-0.55, 0.55]) f.wheel(0, 0.48, dz, 0.28, f.yaw);
      f.box(0, 0.7, 0, 0.3, 0.32, 0.95, paint);
      f.box(0, 0.92, 0.22, 0.28, 0.12, 0.7, '#15161a');
      f.box(0, 0.85, -0.55, 0.26, 0.6, 0.14, paint, -0.3);
      f.box(0, 1.17, -0.62, 0.66, 0.06, 0.07, '#30343a');
      f.box(0, 0.84, 0.7, 0.14, 0.1, 0.06, '#e8352c');
    }
  };
  const gerobak = (s: number, side: number) => {
    const f = frame(s, side, 10.7);
    const kind = Math.floor(rand() * 2);
    const wood = pick(['#1f7a54', '#2a63a8', '#b4532a', '#e0b23c']);
    f.box(0, 0.95, 0, 1.9, 0.75, 0.95, wood);
    f.box(0, 1.36, 0, 2, 0.08, 1.05, '#e8dfc6');
    f.box(-0.3, 1.66, 0, 1.1, 0.5, 0.75, '#bcd9dc');
    f.box(0.6, 1.55, 0, 0.42, 0.3, 0.42, '#aeb4b8');
    for (const dx of [-0.95, 0.95]) for (const dz of [-0.46, 0.46]) f.box(dx, 1.85, dz, 0.07, 1.1, 0.07, '#4a3626');
    f.box(0, 2.45, 0, 2.25, 0.1, 1.25, pick(['#c8332c', '#1f6fb0', '#2b2f36']));
    const q = f.at(0, 0.66);
    boards.quad(q.x, 2.28, q.z, f.yaw, 2.1, 0.52, STALLS[kind]!);
    for (const dx of [-0.75, 0.75]) f.wheel(dx, 0.62, 0.5, 0.36, f.yaw + Math.PI / 2);
    const lamp = f.at(0.5, 0.3);
    kit.glow(lamp.x, 2.25, lamp.z, 0.18, 0.2, 0.18, '#ffd28a');
    const vendor = f.at(1.35, -0.2);
    person(vendor.x, 0.2, vendor.z, f.yaw);
  };
  const warung = (s: number, side: number) => {
    const f = frame(s, side, 12);
    const tarp = pick(['#1f6fc0', '#e8751f', '#238a5c', '#c8332c']);
    for (const dx of [-2.1, 2.1]) for (const dz of [-1.1, 1.1]) f.box(dx, 1.1, dz, 0.08, 3.2, 0.08, '#6a6f74');
    f.box(0, -0.12, -0.3, 4.6, 0.6, 2.4, '#8f8a80');
    f.box(0, 2.72, 0, 4.7, 0.07, 2.9, tarp, 0.12);
    f.box(0, 0.9, -0.55, 3.6, 0.1, 0.7, '#7a5332');
    f.box(0, 0.55, -0.55, 3.4, 0.6, 0.5, '#51382a');
    f.box(0, 0.62, 0.45, 3.2, 0.08, 0.34, '#8a6038');
    f.box(0, 1.5, -1.12, 4.2, 2, 0.05, tarp);
    const q = f.at(0, 1.35);
    // The painted spanduk across the front, with the diners below it.
    boards.quad(q.x, 2.33, q.z, f.yaw, 4.2, 0.66, pick(STALLS));
    for (const dx of [-1, 0.2, 1.3]) {
      const guest = f.at(dx, 0.5);
      person(guest.x, 0.66, guest.z, f.yaw + Math.PI, pick(SHIRTS), true);
    }
    const lamp = f.at(0, 0.2);
    kit.glow(lamp.x, 2.45, lamp.z, 0.2, 0.22, 0.2, '#ffe0a0');
  };
  const onlookers = (s: number, side: number) => {
    for (let i = 0; i < 7; i++) {
      const p = kit.at(s + (i - 3) * 0.75 + rand() * 0.3, side * (10.1 + rand() * 0.9));
      if (kit.clear(p.x, p.z, 0.5) && !built(p.x, p.z)) person(p.x, 0.2, p.z, p.yaw + side * Math.PI / 2);
    }
  };
  const pockets: { s: number; side: number; half: number }[] = [];
  const open = (s: number, side: number, half: number, build: (s: number, side: number) => void) => {
    build(s, side);
    pockets.push({ s, side, half });
  };
  const unifiedWall = circuit.wallFaceInset !== undefined;
  let spot = 0;
  // Formula circuits with a unified guardrail keep continuous FIA barriers free of roadside warung cutouts.
  if (!unifiedWall) {
    for (let s = 34; s < len - 20; s += style.street / 2, spot++) {
      const side = spot % 2 ? 1 : -1;
      if (cornerCrowd(s, side) || inStand(s, side, 10) || planter(s, side)) continue;
      const p = kit.at(s, side * 11);
      if (onSideRoad(p.x, p.z)) continue;
      const kind = spot % 4;
      if (kind === 0 && free(s, side, 10.4, 13.4, 2.6)) open(s, side, 4, warung);
      else if (kind === 1 && free(s, side, 10, 11.3, 2)) open(s, side, 3.5, bikes);
      else if (kind === 3) onlookers(s, side);
      else if (free(s, side, 10, 11.4, 1.6)) open(s, side, 3, gerobak);
      else if (free(s, side, 10, 11.2, 1.5)) open(s, side, 3.5, bikes);
    }
  }

  // ---- Barriers, sponsor boards and catch fencing ----
  const count = Math.round(len / PANEL);
  const step = len / count;
  const used: [number, number][] = [];
  for (const side of [-1, 1]) {
    let brand = side < 0 ? 0 : 5, run = 0;
    for (let i = 0; i < count; i++) {
      const s = (i + 0.5) * step;
      const low = promenade(s);
      // Arcade leaves pedestrian/warung gaps; unified Formula walls stay 100% continuous to frame every corner.
      if (!unifiedWall) {
        if (pockets.some(p => p.side === side && gap(s, p.s) < p.half)) continue;
        if (cornerCrowd(s, side) || gap(s, 0) < 4 || (i % 16 >= 14 && !inStand(s, side)) || (low && i % 9 > 1)) continue;
      }
      const lat = (u: number) => barrierLateral(circuit, spline.sample(u).halfWidth);
      const a = kit.at(s - step / 2, side * lat(s - step / 2)), b = kit.at(s + step / 2, side * lat(s + step / 2));
      const m = kit.at(s, side * lat(s));
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 1.5 || length > 6) continue;
      // Reject if any leg of the loop comes near, or the panel would cut a house. Arcade: 9.2 m from the
      // centreline. Unified guardrail: 0.18 m inside the panel line, the same gap Arcade's 9.2 has to 9.38.
      const nearTrack = circuit.wallFaceInset === undefined ? 9.2 : lat(s) - 0.18;
      if ([a, b, m, { x, z }].some(p => kit.distanceToTrack(p.x, p.z) < nearTrack || built(p.x, p.z))) continue;
      if (used.some(([ux, uz]) => Math.hypot(ux - x, uz - z) < 2)) continue;
      used.push([x, z]);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const height = low ? 0.6 : 1;
      const panelLen = unifiedWall ? length + 0.04 : length - 0.06;
      // Concrete base block + galvanized Armco steel double-rib beam on Formula circuits
      kit.box(x, 0.2 + height / 2, z, PANEL_DEPTH, height, panelLen,
        unifiedWall ? (i % 2 ? '#c5cbd1' : '#b8c0c8') : (i % 2 ? '#d5d2c9' : '#c4c1b9'), yaw);
      if (run-- <= 0) {
        run = 3 + Math.floor(rand() * 4);
        brand = (brand + 1 + Math.floor(rand() * (BRANDS.length - 1))) % BRANDS.length;
      }
      // Face the road, 2 cm proud of the block.
      const toRoad = Math.atan2((b.z - a.z) * side, -(b.x - a.x) * side);
      const centre = kit.at(s);
      const face = Math.sin(toRoad) * (centre.x - x) + Math.cos(toRoad) * (centre.z - z) > 0 ? toRoad : toRoad + Math.PI;
      const nx = Math.sin(face), nz = Math.cos(face);
      if (unifiedWall) {
        // Pressed twin-rail galvanized Armco look with alternating red/white FIA cap + sponsor boards on straights
        kit.box(x + nx * 0.135, 0.48, z + nz * 0.135, 0.05, 0.18, panelLen, '#d2d8de', yaw);
        kit.box(x + nx * 0.135, 0.86, z + nz * 0.135, 0.05, 0.18, panelLen, '#dde2e7', yaw);
        if (Math.floor(s / 48) % 2 === 0) {
          boards.quad(x + nx * 0.165, 0.2 + height / 2 + 0.03, z + nz * 0.165, face, length - 0.08, height - 0.16, brand);
        }
      } else {
        boards.quad(x + nx * 0.15, 0.2 + height / 2 + 0.03, z + nz * 0.15, face, length - 0.1, height - 0.14, brand);
      }
      kit.box(x, 0.23 + height, z, 0.3, 0.06, panelLen, i % 2 ? '#c4352c' : '#eeeae0', yaw);

      // Catch fencing: continuous along unified Formula circuits (like Monaco); intermittent on Arcade fast sections.
      const wantFence = unifiedWall
        ? !inStand(s, side)
        : style.fence && !low && Math.floor(s / 40) % 2 === 0 && straight(s) && !inStand(s, side);
      if (!wantFence) continue;
      const out = 0.1;
      for (const h of [1.9, 2.6, 3.3]) kit.box(x - nx * out, h, z - nz * out, 0.03, 0.03, panelLen, '#8b959b', yaw);
      boards.quad(x - nx * out, 2.3, z - nz * out, face, length, 1.9, NET);
      kit.box(a.x, 2.25, a.z, 0.11, 2.1, 0.11, '#69737a', yaw);
      // Roll-over tip leans in; it stays well outside the racing surface.
      kit.box(a.x + nx * 0.2, 3.46, a.z + nz * 0.2, 0.09, 0.09, 0.55, '#69737a', face, 0.65);
    }
  }

  // ---- Umbul-umbul on bamboo, thick at the start and along the promenade ----
  const umbul = (s: number, side: number, color: string) => {
    const p = kit.at(s, side * 9.85);
    if (kit.distanceToTrack(p.x, p.z) < 9.5 || built(p.x, p.z) || plaza(p.x, p.z)) return;
    kit.cylinder(p.x, 2.8, p.z, 0.045, 5.4, '#b7a05c');
    // The cloth streams away from the road.
    item(flags, p.x, 2.1, p.z, 0.75, 3.4, 1, color, p.yaw + (side > 0 ? Math.PI : 0));
  };
  const FLAGS = ['#d8252c', '#f7f4ea', '#f2b41d', '#15895a', '#1f5fb0', '#e8641f'];
  for (let d = -80, i = 0; d <= 110; d += 9.5, i++) for (const side of [-1, 1])
    if (!inStand(mod(d), side) && !cornerCrowd(mod(d), side)) umbul(mod(d), side, FLAGS[i % FLAGS.length]!);
  for (let s = 140, i = 0; s < len - 90; s += 120, i++)
    for (let k = 0; k < 4; k++) {
      const side = i % 2 ? 1 : -1;
      if (!cornerCrowd(s + k * 6, side)) umbul(s + k * 6, side, k % 2 ? '#f7f4ea' : FLAGS[i % FLAGS.length]!);
    }

  // ---- Merah putih bunting strung across the road, never below 6 m ----
  for (let s = 55, i = 0; s < len - 30; s += style.bunting, i++) {
    if (circuit.sectors.some(sector => gap(s, sector.sStart + 36) < 14)) continue;
    const a = kit.at(s - 5, -9.9), b = kit.at(s + 5, 9.9);
    if ([a, b].some(p => kit.distanceToTrack(p.x, p.z) < 9.5 || built(p.x, p.z) || plaza(p.x, p.z))) continue;
    for (const p of [a, b]) kit.cylinder(p.x, 3.9, p.z, 0.07, 7.6, '#b7a05c');
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const at = (t: number) => ({
      x: a.x + (b.x - a.x) * t, y: 7.6 - 4 * t * (1 - t) * 0.9, z: a.z + (b.z - a.z) * t,
    });
    const n = Math.floor(span / 0.62);
    for (let k = 0; k < n; k++) {
      const p = at((k + 0.5) / n);
      const color = i % 3 === 2 ? FLAGS[k % FLAGS.length]! : k % 2 ? '#f7f4ea' : '#d8252c';
      item(bunting, p.x, p.y, p.z, 1, 0.55, 0.46, color, yaw);
    }
    for (let k = 0; k < 8; k++) {
      const p = at(k / 8), q = at((k + 1) / 8);
      const flat = Math.hypot(q.x - p.x, q.z - p.z);
      kit.box((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, 0.03, 0.03, Math.hypot(flat, q.y - p.y),
        '#38342c', yaw, -Math.atan2(q.y - p.y, flat));
    }
  }

  // ---- Power poles and the sagging tangle between them ----
  if (style.cables) {
    const wire = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
      let p = a;
      for (let k = 1; k <= 4; k++) {
        const q = a.clone().lerp(b, k / 4);
        q.y -= sag * k * (4 - k) / 4;
        const flat = Math.hypot(q.x - p.x, q.z - p.z);
        kit.box((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, 0.035, 0.035, Math.hypot(flat, q.y - p.y),
          '#191b1f', Math.atan2(q.x - p.x, q.z - p.z), -Math.atan2(q.y - p.y, flat));
        p = q;
      }
    };
    const poleAt = (s: number, side: number) => {
      const p = kit.at(s, side * 10.35);
      if (promenade(mod(s)) || kit.distanceToTrack(p.x, p.z) < 9.7 || built(p.x, p.z) || plaza(p.x, p.z)) return null;
      return p;
    };
    let index = 0;
    for (const side of [-1, 1]) {
      let previous: THREE.Vector3[] | null = null;
      // One side carries the main line, the other a sparser one.
      const spacing = side < 0 ? 31 : 62;
      for (let s = 17; s < len; s += spacing, index++) {
        const p = poleAt(s, side);
        if (!p) { previous = null; continue; }
        kit.cylinder(p.x, 4.4, p.z, 0.13, 8.8, '#6f7477');
        const across = (lateral: number, y: number) => {
          const q = kit.at(s, side * lateral);
          return new THREE.Vector3(q.x, y, q.z);
        };
        kit.box(p.x, 8.5, p.z, 1.5, 0.1, 0.1, '#3f454a', p.yaw);
        kit.box(p.x, 7.8, p.z, 1.1, 0.09, 0.09, '#3f454a', p.yaw);
        if (index % 4 === 1) kit.box(p.x, 6.9, p.z, 0.65, 0.8, 0.65, '#8d9698', p.yaw);
        const tips = [across(9.75, 8.6), across(10.95, 8.6), across(10.35, 7.85), across(10.35, 7.1)];
        if (previous) tips.forEach((tip, k) => wire(previous![k]!, tip, 0.25 + 0.17 * k));
        previous = tips;
        // Service drops slung over the street.
        if (side < 0 && index % 3 === 0) {
          const q = kit.at(s + 14, -side * 11);
          if (!built(q.x, q.z) && kit.distanceToTrack(q.x, q.z) >= 9.7) {
            kit.cylinder(q.x, 4, q.z, 0.09, 8, '#6f7477');
            wire(tips[2]!, new THREE.Vector3(q.x, 7.9, q.z), 0.7);
            wire(tips[3]!, new THREE.Vector3(q.x, 7.3, q.z), 0.5);
          }
        }
      }
    }
  }

  // ---- Chequered flags flanking the gantry ----
  for (const side of [-1, 1]) {
    const p = kit.at(-4, side * 11.6);
    if (built(p.x, p.z) || !kit.clear(p.x, p.z, 1)) continue;
    kit.cylinder(p.x, 3.7, p.z, 0.07, 7.4, '#d8d8d2');
    for (let col = 0; col < 5; col++) for (let row = 0; row < 4; row++) {
      const q = kit.at(-4, side * (11.6 + 0.2 + col * 0.36));
      kit.box(q.x, 7.2 - row * 0.36, q.z, 0.36, 0.36, 0.05, (col + row) % 2 ? '#16181d' : '#f6f4ee', q.yaw);
    }
  }

  boards.add(root);
  const clock = { value: 0 };
  // Now and then a spectator hops.
  const hop = 'transformed.y += max(0.0, sin(tsTime * 6.0 + tsPhase) - 0.55) * 0.35 / length(instanceMatrix[1].xyz);';
  animated(root, 'trackside-bodies', new THREE.BoxGeometry(), bodies, clock, hop);
  animated(root, 'trackside-heads', new THREE.SphereGeometry(0.5, 6, 4), heads, clock, hop);
  animated(root, 'trackside-umbul', featherGeometry(), flags, clock,
    'transformed.z += sin(tsTime * 3.2 + tsPhase + position.y * 5.0) * position.x * 0.35;');
  const pennant = new THREE.BufferGeometry();
  pennant.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.5, 0, -1, 0], 3));
  pennant.computeVertexNormals();
  animated(root, 'trackside-bunting', pennant, bunting, clock,
    'transformed.x += sin(tsTime * 3.0 + tsPhase) * -position.y * 0.25;');
  return elapsedSec => { clock.value = elapsedSec; };
}
