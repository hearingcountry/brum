import * as THREE from 'three';
import { canopyMaterial } from '../canopy';
import type { Dressing, Kit, Ring } from '../kit';

// Kayutangan Heritage, Alun-Alun Merdeka and Alun-Alun Tugu. Positions follow the
// OSM footprints in kyt-city.ts; facades, names and dimensions are interpretive.

const OEN = { s: 393, side: 1 }; // between two verge trees

/** Local frame of a facade: u along the wall, y up, v out towards the viewer. */
function frame(kit: Kit, x: number, z: number, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (u: number, y: number, v: number) => [x + u * c + v * s, y, z - u * s + v * c] as const;
  return {
    yaw, at,
    box(u: number, y: number, v: number, w: number, h: number, d: number, color: string,
      pitch = 0, roll = 0, turn = 0) {
      kit.box(...at(u, y, v), w, h, d, color, yaw + turn, pitch, roll);
    },
    glow(u: number, y: number, v: number, w: number, h: number, d: number, color: string) {
      kit.glow(...at(u, y, v), w, h, d, color, yaw);
    },
    cyl(u: number, y: number, v: number, r: number, h: number, color: string) {
      kit.cylinder(...at(u, y, v), r, h, color, yaw);
    },
    /** Disc facing the viewer: clocks, rose windows, arch tops. */
    disc(u: number, y: number, v: number, r: number, t: number, color: string) {
      kit.cylinder(...at(u, y, v), r, t, color, yaw, Math.PI / 2);
    },
    ball(u: number, y: number, v: number, r: number, color: string, ry = r) {
      kit.sphere(...at(u, y, v), r, ry, r, color);
    },
    cone(u: number, y: number, v: number, r: number, h: number, color: string) {
      kit.cone(...at(u, y, v), r, h, color, yaw);
    },
  };
}
type Frame = ReturnType<typeof frame>;

/** Triangular prisms (gables, pitched roofs) and square pyramids, instanced. */
function roofs(root: THREE.Group) {
  const lists = { prism: [] as [THREE.Matrix4, string][], pyramid: [] as [THREE.Matrix4, string][] };
  const o = new THREE.Object3D();
  const push = (kind: keyof typeof lists, f: Frame, u: number, y: number, v: number,
    w: number, h: number, d: number, color: string, turn: number) => {
    o.position.set(...f.at(u, y, v));
    o.rotation.y = f.yaw + turn;
    o.scale.set(w, h, d);
    o.updateMatrix();
    lists[kind].push([o.matrix.clone(), color]);
  };
  return {
    /** Base at y, triangle across u, ridge running along v (turn 90° to swap). */
    prism(f: Frame, u: number, y: number, v: number, w: number, h: number, d: number, color: string, turn = 0) {
      push('prism', f, u, y, v, w, h, d, color, turn);
    },
    pyramid(f: Frame, u: number, y: number, v: number, w: number, h: number, d: number, color: string) {
      push('pyramid', f, u, y + h / 2, v, w, h, d, color, 0);
    },
    flush() {
      const triangle = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
      const prism = new THREE.ExtrudeGeometry(triangle, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
      const pyramid = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, false, Math.PI / 4);
      for (const [geometry, list] of [[prism, lists.prism], [pyramid, lists.pyramid]] as const) {
        if (!list.length) { geometry.dispose(); continue; }
        const mesh = new THREE.InstancedMesh(geometry,
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, flatShading: true }), list.length);
        list.forEach(([matrix, color], i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, new THREE.Color(color));
        });
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      }
    },
  };
}
type Roofs = ReturnType<typeof roofs>;

/** Every shop name board shares one atlas and one draw call. */
function nameBoards(root: THREE.Group) {
  const W = 512, H = 80, ROWS = 12;
  const cells = new Map<string, number>();
  const quads: { cell: number; corners: (readonly [number, number, number])[] }[] = [];
  return {
    add(f: Frame, u: number, y: number, v: number, width: number, text: string, bg = '#f3e6c8', fg = '#3a2419') {
      const key = [text, bg, fg].join('|');
      let cell = cells.get(key);
      if (cell === undefined) cells.set(key, cell = cells.size % (ROWS * 2));
      const h = width * H / W / 2, w = width / 2;
      quads.push({ cell, corners: [f.at(u - w, y - h, v), f.at(u + w, y - h, v), f.at(u + w, y + h, v), f.at(u - w, y + h, v)] });
    },
    flush() {
      const canvas = document.createElement('canvas');
      canvas.width = W * 2;
      canvas.height = H * ROWS;
      const ctx = canvas.getContext('2d');
      if (ctx) for (const [key, cell] of cells) {
        const [text, bg, fg] = key.split('|') as [string, string, string];
        const x = (cell % 2) * W, y = Math.floor(cell / 2) * H;
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, W, H);
        ctx.strokeStyle = fg;
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 6, y + 6, W - 12, H - 12);
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 46px Georgia, "Times New Roman", serif';
        ctx.fillText(text, x + W / 2, y + H / 2 + 2, W - 36);
      }
      const xyz: number[] = [], uv: number[] = [];
      for (const { cell, corners } of quads) {
        const u0 = (cell % 2) / 2, u1 = u0 + 0.5;
        const v1 = 1 - Math.floor(cell / 2) / ROWS, v0 = v1 - 1 / ROWS;
        const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as const;
        for (const i of [0, 1, 2, 0, 2, 3]) {
          xyz.push(...corners[i]!);
          uv.push(...uvs[i]!);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      root.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map })));
    },
  };
}
type Boards = ReturnType<typeof nameBoards>;

function inside(x: number, z: number, ring: Ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Frame at chainage s, `lateral` metres to `side`, facing the racing road. */
function roadside(kit: Kit, s: number, side: number, lateral: number) {
  const p = kit.at(s, side * lateral), c = kit.at(s);
  return frame(kit, p.x, p.z, Math.atan2(c.x - p.x, c.z - p.z));
}

// ---------------------------------------------------------------- shophouses

const WALLS = ['#f1e4c3', '#e9c46a', '#f6f1e4', '#c9dcc8', '#d98e68', '#cfdde6', '#f0cfae', '#e7e0cf'];
const WOOD = ['#2f5d50', '#6b3f2a', '#24476b', '#7d2e2e', '#3d4a3a'];
const TILE = ['#a4492f', '#8d3b2a', '#b35a34', '#7c4a38'];
const AWNING: [string, string][] = [['#a82f2a', '#f4ead2'], ['#23634f', '#f4ead2'], ['#d9962c', '#fff3d6'], ['#2b4a73', '#e8ecef']];
const SHOPS: [string, string][] = [
  ['KAYUTANGAN HERITAGE', '#214c3f'], ['TOKO AVIA', '#7a2a24'], ['KOPI LONCENG', '#3b2a1e'],
  ['APOTEK KAYUTANGAN', '#f3e6c8'], ['FOTO STUDIO MALANG', '#1f3552'], ['ROTI & KUE LAWAS', '#f3e6c8'],
  ['TOKO ARLOJI RAJABALI', '#5c1f1f'], ['PANGKAS RAMBUT', '#f3e6c8'], ['RUMAH NAMSIN 1924', '#3f4f2e'],
  ['TOKO BUKU LAMA', '#214c3f'], ['SEPEDA & RADIO', '#f3e6c8'], ['RAWON NGALAM', '#7a2a24'],
  ['BATIK MALANGAN', '#4a2a55'], ['ES PUTER 1950', '#f3e6c8'], ['BAKSO MALANG', '#8a3a1c'],
];

/** One 1930s Indische / art-deco / jengki shop front. */
function shophouse(f: Frame, roof: Roofs, boards: Boards, w: number, depth: number, id: number) {
  const wall = WALLS[(id * 3) % WALLS.length]!, wood = WOOD[(id * 2) % WOOD.length]!;
  const tile = TILE[id % TILE.length]!, trim = '#fbf6e8';
  const style = id % 5, h = 7.4 + (id * 7 % 4) * 0.55;
  const half = w / 2;
  f.box(0, h / 2 - 0.2, -depth / 2, w, h + 0.4, depth, wall);
  // Plinth, pilasters and cornices.
  f.box(0, 0.25, 0.08, w, 0.7, 0.16, '#6f665a');
  for (const u of [-half + 0.22, half - 0.22]) f.box(u, h / 2, 0.14, 0.44, h, 0.28, trim);
  f.box(0, h, 0.2, w + 0.2, 0.32, 0.55, trim);
  f.box(0, 4.95, 0.14, w, 0.18, 0.34, trim);
  // Ground floor: lit doorway between two display windows with teak frames.
  for (const u of [-w * 0.27, 0, w * 0.27]) {
    const door = u === 0;
    f.box(u, 1.65, 0.06, w * 0.23, door ? 3.1 : 2.6, 0.12, wood);
    f.glow(u, door ? 1.5 : 1.75, 0.13, w * 0.23 - 0.3, door ? 2.6 : 1.9, 0.04, door ? '#c98a45' : '#e8b566');
    f.box(u, 1.65, 0.17, 0.09, door ? 2.9 : 2.3, 0.05, wood);
    f.box(u, 2.25, 0.17, w * 0.23 - 0.3, 0.09, 0.05, wood);
  }
  // Striped canvas awning.
  const [a, b] = AWNING[(id * 3 + 1) % AWNING.length]!;
  const strips = Math.round((w - 0.8) / 0.62), step = (w - 0.8) / strips;
  for (let i = 0; i < strips; i++) {
    const u = -half + 0.4 + step * (i + 0.5), color = i % 2 ? a : b;
    f.box(u, 3.5, 0.85, step, 0.09, 1.65, color, 0.3);
    f.box(u, 3.1, 1.64, step, 0.3, 0.06, color);
  }
  const [name, bg] = SHOPS[id % SHOPS.length]!;
  const board = Math.min(w - 1, 7);
  boards.add(f, 0, 4.4, 0.36, board, name, bg, bg === '#f3e6c8' ? '#4a2318' : '#ffe9b0');
  // Upper storey: tall shuttered windows.
  const bays = style === 0 ? [-0.3, 0.3] : [-0.3, 0, 0.3];
  for (const [k, at] of bays.entries()) {
    const u = at * w, y = 6.15;
    f.box(u, y, 0.08, 1.35, 1.95, 0.14, trim);
    if (style === 2 || style === 3) f.disc(u, y + 0.95, 0.07, 0.68, 0.12, trim);
    if ((id + k) % 3 === 0) f.glow(u, y, 0.17, 1.05, 1.7, 0.03, '#f4c675');
    else f.box(u, y, 0.17, 1.05, 1.7, 0.03, '#33454c');
    f.box(u, y, 0.2, 0.07, 1.7, 0.04, trim);
    for (const side of [-1, 1]) f.box(u + side * 0.86, y, 0.2, 0.42, 1.8, 0.1, wood);
    f.box(u, y - 1.04, 0.25, 1.7, 0.14, 0.34, trim);
  }
  // Crowns: what tells one front from the next.
  if (style === 0) { // art deco stepped parapet with a central fin
    f.box(0, h + 0.5, -0.1, w * 0.92, 0.8, 0.5, wall);
    f.box(0, h + 1.25, -0.1, w * 0.56, 0.75, 0.5, wall);
    f.box(0, h + 1.95, -0.1, w * 0.26, 0.7, 0.5, wall);
    for (const [y, width] of [[h + 0.93, 0.93], [h + 1.66, 0.57], [h + 2.34, 0.27]] as const)
      f.box(0, y, -0.05, w * width, 0.14, 0.66, wood);
    f.box(0, (h + 5.1 + 2.9) / 2, 0.32, 0.34, h + 2.9 - 5.1, 0.3, wood);
    f.ball(0, h + 3.05, 0.32, 0.22, '#d8b15a');
    for (const y of [7.55, 7.8]) if (y < h - 0.3) f.box(0, y, 0.1, w - 1, 0.07, 0.1, wood);
  } else if (style === 1) { // jengki: lopsided roof, pentagon front, porthole
    const lean = id % 2 ? 1 : -1;
    for (let i = 0; i < 8; i++) {
      const rise = 2.2 * (lean > 0 ? i + 0.5 : 7.5 - i) / 8;
      f.box(-half + w * (i + 0.5) / 8, h + rise / 2, -0.35, w / 8 + 0.01, rise, 0.5, wall);
    }
    f.box(0, h + 1.32, -0.4, Math.hypot(w, 2.2) + 0.6, 0.3, 1.7, tile, 0, lean * Math.atan2(2.2, w));
    f.disc(lean * w * 0.25, h + 0.75, -0.06, 0.55, 0.1, trim);
    f.disc(lean * w * 0.25, h + 0.75, 0, 0.38, 0.1, '#33454c');
    for (const u of [-0.16, 0.16]) f.box(u * w, 6.3, 0.34, 0.16, 3, 0.6, trim, 0, lean * 0.14);
  } else if (style === 2) { // Indische gable facing the street
    roof.prism(f, 0, h, -0.15, w * 0.94, 3, 0.5, wall);
    roof.prism(f, 0, h - 0.1, -depth / 2 - 0.35, w + 0.5, 3.25, depth - 0.4, tile);
    for (const lean of [-1, 1])
      f.box(lean * w * 0.235, h + 1.55, 0.12, Math.hypot(w * 0.47, 3) + 0.1, 0.2, 0.2, trim, 0, -lean * Math.atan2(3, w * 0.47));
    f.disc(0, h + 1.15, 0.12, 0.6, 0.1, trim);
    f.disc(0, h + 1.15, 0.18, 0.42, 0.1, wood);
    f.box(0, h + 3.35, 0, 0.18, 0.9, 0.18, trim);
  } else if (style === 3) { // Dutch stepped gable
    for (let i = 0; i < 4; i++) {
      const width = w * (0.82 - i * 0.2), y = h + 0.35 + i * 0.66;
      f.box(0, y, -0.2, width, 0.68, 0.55, wall);
      f.box(0, y + 0.34, -0.2, width + 0.24, 0.13, 0.7, trim);
    }
    f.disc(0, h + 1.1, 0.1, 0.5, 0.1, wood);
    f.ball(0, h + 3.1, -0.2, 0.26, trim);
    roof.prism(f, 0, h - 0.2, -depth / 2 - 0.4, w, 2.4, depth - 0.4, tile);
  } else { // long tiled roof with a dormer
    roof.prism(f, 0, h, -depth / 2 + 0.25, depth + 0.6, 2.9, w + 0.3, tile, Math.PI / 2);
    f.box(0, h + 1.15, -depth * 0.2, 2, 1.3, 1.4, wall);
    f.box(0, h + 1.15, -depth * 0.2 + 0.72, 1.1, 0.8, 0.06, '#33454c');
    roof.prism(f, 0, h + 1.8, -depth * 0.2, 2.5, 0.9, 1.8, tile);
  }
}

/** Gate into the kampung: the blue-collar heart of Kayutangan Heritage. */
function kampungGate(f: Frame, roof: Roofs, boards: Boards) {
  for (const u of [-3.4, 3.4]) {
    f.box(u, 2.6, -0.3, 1.2, 5.2, 1.2, '#f1e4c3');
    f.box(u, 0.5, -0.3, 1.45, 1, 1.45, '#8a7a62');
    f.ball(u, 5.55, -0.3, 0.42, '#b35a34');
  }
  f.box(0, 4.55, -0.3, 8, 1.15, 0.6, '#2f5d50');
  boards.add(f, 0, 4.55, 0.02, 6.6, 'KAMPOENG HERITAGE', '#f3e6c8', '#4a2318');
  roof.prism(f, 0, 5.12, -0.3, 8.6, 1.5, 0.9, '#a4492f');
  // The gang behind the gate: deep doorway, paving and lanterns.
  f.box(0, 2, -2.2, 5.6, 4, 0.2, '#4b3b30');
  for (let i = 0; i < 5; i++) f.glow(-2.2 + i * 1.1, 3.55, -1.4, 0.3, 0.38, 0.3, i % 2 ? '#ffb347' : '#ff7b54');
}

function shopRows(kit: Kit, roof: Roofs, boards: Boards) {
  const near = kit.city.buildings.map(([, ring]) => ring);
  const wallAt = (s: number, side: number) => {
    for (let l = 9.5; l <= 23; l += 0.5) {
      const p = kit.at(s, side * l);
      if (near.some(ring => inside(p.x, p.z, ring))) return l;
    }
    return 0;
  };
  const onStreet = (x: number, z: number) => kit.city.roads.some(([width, path]) => path.some(([bx, bz], i) => {
    if (!i) return false;
    const [ax, az] = path[i - 1]!;
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - t * dx, z - az - t * dz) < width / 2;
  }));
  let id = 0;
  for (const side of [-1, 1]) for (let s = 14; s < 468; s += 9.6) {
    // Keep the church forecourt and Toko Oen open.
    if (side < 0 && s > 338 && s < 440) continue;
    if (side === OEN.side && Math.abs(s - OEN.s) < 15) continue;
    const walls = [-4, 0, 4].map(d => wallAt(s + d, side)).filter(Boolean);
    const front = walls.length ? Math.min(...walls) - 0.9 : 13.5;
    if (front < 10.6) continue;
    const depth = walls.length ? Math.min(6, Math.max(...walls) - front + 0.6) : 7;
    const corners = [[-4.6, front], [0, front], [4.6, front], [-4.6, front + depth], [4.6, front + depth]]
      .map(([d, l]) => kit.at(s + d!, side * l!));
    if (corners.some(p => kit.distanceToTrack(p.x, p.z) < 10.2)) continue;
    if (corners.slice(0, 3).some(p => onStreet(p.x, p.z))) continue;
    const f = roadside(kit, s, side, front);
    if (id % 11 === 6) kampungGate(f, roof, boards);
    else shophouse(f, roof, boards, 9.2, depth, id);
    id++;
  }
}

/** Toko Oen (1930), across the street from the church. */
function tokoOen(kit: Kit, roof: Roofs) {
  const f = roadside(kit, OEN.s, OEN.side, 11.8) // proud of the OSM block behind it
  ;
  const white = '#f7f1e3', green = '#1f4d3f', red = '#b3261e';
  f.box(0, 3.4, -5, 22, 7.2, 10, white);
  f.box(0, 0.35, 0.1, 22, 0.9, 0.2, '#5d554a');
  for (let i = -4; i <= 4; i++) f.box(i * 2.7, 3.4, 0.18, 0.34, 6.8, 0.36, white);
  for (let i = -4; i < 4; i++) {
    const u = (i + 0.5) * 2.7;
    f.box(u, 1.85, 0.06, 2.1, 3, 0.12, green);
    f.glow(u, 1.85, 0.13, 1.75, 2.6, 0.03, '#f0bd70');
    f.box(u, 1.85, 0.17, 0.09, 2.6, 0.05, green);
    f.box(u, 2.4, 0.17, 1.75, 0.09, 0.05, green);
  }
  for (let i = 0; i < 30; i++) {
    const u = -10.5 + i * 0.724, color = i % 2 ? red : white;
    f.box(u, 3.85, 1.1, 0.725, 0.1, 2.2, color, 0.27);
    f.box(u, 3.36, 2.17, 0.725, 0.36, 0.07, color);
  }
  f.box(0, 7.15, 0.25, 22.5, 0.35, 0.8, green);
  f.box(0, 8.5, -0.3, 13, 2.5, 0.6, white);
  roof.prism(f, 0, 9.75, -0.3, 13.6, 1.8, 0.7, white);
  roof.prism(f, 0, 7.2, -5.6, 10.6, 3.6, 22, '#a4492f', Math.PI / 2);
  kit.sign('TOKO OEN', 'ICE CREAM PALACE · RESTAURANT · SEJAK 1930',
    { ...xyz(f, 0, 8.6, 0.05), yaw: f.yaw, width: 12.4, height: 2.7 },
    { bg: '#f7f1e3', fg: '#a11d17', accent: '#1f4d3f' });
  kit.sign('WELKOM IN MALANG', 'TOKO OEN DIE SINDS 1930 AAN DE GASTEN GEZELLIGHEID GEEFT',
    { ...xyz(f, 0, 5.55, 0.42), yaw: f.yaw, width: 12, height: 1.6 },
    { bg: '#1f4d3f', fg: '#fff4d6', accent: '#f0cf7a', border: '#f0cf7a' });
}

function xyz(f: Frame, u: number, y: number, v: number) {
  const [x, , z] = f.at(u, y, v);
  return { x, y, z };
}

// ---------------------------------------------------------- pedestrian revamp

const IRON = '#17302b';

function heritageLamp(f: Frame) {
  f.cyl(0, 0.3, 0, 0.26, 0.6, IRON);
  f.cyl(0, 2.3, 0, 0.09, 4.4, IRON);
  f.box(0, 3.75, 0, 1.5, 0.09, 0.09, IRON);
  for (const u of [-0.75, 0.75]) {
    f.glow(u, 3.45, 0, 0.3, 0.44, 0.3, '#ffd489');
    f.cone(u, 3.82, 0, 0.28, 0.26, IRON);
    f.box(u, 3.18, 0, 0.18, 0.1, 0.18, IRON);
  }
  f.glow(0, 4.75, 0, 0.38, 0.52, 0.38, '#ffd489');
  f.cone(0, 5.18, 0, 0.36, 0.34, IRON);
  f.ball(0, 5.42, 0, 0.09, '#c9a354');
}

function bench(f: Frame) {
  for (const v of [-0.2, 0.02, 0.24]) f.box(0, 0.55, v, 2.1, 0.08, 0.18, '#8a5a32');
  for (const y of [0.85, 1.1]) f.box(0, y, -0.38, 2.1, 0.17, 0.07, '#8a5a32', -0.15);
  for (const u of [-1.05, 1.05]) {
    f.box(u, 0.35, 0, 0.1, 0.55, 0.65, IRON);
    f.box(u, 0.85, -0.34, 0.09, 0.8, 0.09, IRON);
    f.box(u, 0.74, 0.02, 0.1, 0.07, 0.65, IRON);
  }
}

function streetClock(f: Frame) {
  f.cyl(0, 0.4, 0, 0.36, 0.8, IRON);
  f.cyl(0, 2.3, 0, 0.11, 3.8, IRON);
  f.disc(0, 4.75, 0, 0.82, 0.42, IRON);
  f.cone(0, 5.75, 0, 0.3, 0.55, IRON);
  for (const face of [-1, 1]) {
    f.disc(0, 4.75, face * 0.19, 0.66, 0.08, '#fdf6e0');
    f.box(0, 4.97, face * 0.25, 0.08, 0.48, 0.03, '#222');
    f.box(0.15 * face, 4.75, face * 0.25, 0.34, 0.09, 0.03, '#222');
  }
}

function streetscape(kit: Kit) {
  // Furniture sits just behind the verge line, clear of the trees at 9.8 m.
  for (const side of [-1, 1]) {
    for (let s = 24; s < 480; s += 17) heritageLamp(roadside(kit, s + (side > 0 ? 6 : 0), side, 9.55));
    for (let s = 40; s < 470; s += 34) {
      if (side === OEN.side && Math.abs(s - OEN.s) < 15) continue;
      const p = kit.at(s, side * 10.2);
      if (kit.city.buildings.some(b => inside(p.x, p.z, b[1]))) continue;
      bench(roadside(kit, s, side, 10.2));
      const f = roadside(kit, s + 2.4, side, 10.2);
      f.cyl(0, 0.3, 0, 0.45, 0.6, '#8c4a32');
      f.ball(0, 0.85, 0, 0.52, '#4c7a35', 0.42);
      for (let k = 0; k < 5; k++)
        f.ball(Math.cos(k * 2.4) * 0.36, 1.1, Math.sin(k * 2.4) * 0.36, 0.13, k % 2 ? '#f2b33d' : '#e0507a');
    }
  }
  streetClock(roadside(kit, 148, 1, 9.9));
  streetClock(roadside(kit, 366, -1, 9.9));
}

/** Cast-iron arch announcing the heritage corridor, 6.4 m clear over the road. */
function heritageArch(kit: Kit, s: number) {
  const c = kit.at(s);
  const f = frame(kit, c.x, c.z, c.yaw + Math.PI); // faces oncoming drivers
  for (const u of [-9.7, 9.7]) {
    f.box(u, 0.6, 0, 0.9, 1.2, 0.9, '#8a7a62');
    f.cyl(u, 4.4, 0, 0.22, 8.8, IRON);
    f.glow(u, 9.15, 0, 0.55, 0.7, 0.55, '#ffd489');
    f.cone(u, 9.8, 0, 0.55, 0.6, IRON);
    f.box(u - Math.sign(u) * 1, 6.4, 0, 2.4, 0.14, 0.14, IRON, 0, -Math.sign(u) * 0.55); // corner brace
  }
  f.box(0, 7, 0, 19.4, 0.22, 0.25, IRON);
  f.box(0, 8.55, 0, 19.4, 0.22, 0.25, IRON);
  for (let u = -9; u <= 9; u += 0.9) if (Math.abs(u) > 5.8) f.disc(u, 7.78, 0, 0.3, 0.1, '#c9a354');
  f.box(0, 7.78, 0, 11.4, 1.75, 0.16, '#214c3f');
  for (const turn of [0, Math.PI]) kit.sign('KAYUTANGAN HERITAGE', 'IBOE KOTA LAMA · MALANG',
    { ...xyz(f, 0, 7.78, turn ? -0.11 : 0.11), yaw: f.yaw + turn, width: 11, height: 1.55 },
    { bg: '#214c3f', fg: '#fff1cc', accent: '#f0cf7a', border: '#f0cf7a' });
}

// ------------------------------------------------------------------ churches

/** Gothic lancet: tall window with a pointed head on a wall facing +v of `f`. */
function lancet(f: Frame, roof: Roofs, u: number, y: number, v: number, w: number, h: number) {
  f.box(u, y, v, w + 0.3, h, 0.16, '#d9d2c0');
  roof.prism(f, u, y + h / 2, v, w + 0.3, w, 0.16, '#d9d2c0');
  f.box(u, y - 0.05, v + 0.06, w, h - 0.2, 0.12, '#2e4356');
  roof.prism(f, u, y + h / 2 - 0.15, v + 0.06, w, w * 0.85, 0.12, '#2e4356');
  f.box(u, y, v + 0.14, 0.09, h, 0.04, '#d9d2c0');
}

/** Gereja Hati Kudus Yesus: twin neo-gothic spires facing Kayutangan (west). */
function sacredHeart(kit: Kit, roof: Roofs) {
  const yaw = Math.atan2(-0.97, -0.243);
  const f = frame(kit, 26.5, 353, yaw);
  const stone = '#f2ecdd', dim = '#d9d2c0', slate = '#4b5563', tile = '#8d4434';
  // Nave, steep roof and buttressed flanks.
  f.box(0, 5.5, -21, 13, 11, 32, stone);
  roof.prism(f, 0, 10.9, -21, 14.2, 8, 32.4, tile);
  f.box(0, 18.85, -21, 0.3, 0.3, 32.4, slate);
  for (const flank of [-1, 1]) {
    const side = frame(kit, ...(([x, , z]) => [x, z] as const)(f.at(flank * 6.5, 0, -21)), yaw + flank * Math.PI / 2);
    for (let u = -13; u <= 13; u += 5.2) lancet(side, roof, u, 5.4, 0.05, 1.3, 5.2);
    for (let u = -15.6; u <= 15.6; u += 5.2) {
      side.box(u, 4.4, 0.55, 0.7, 8.8, 1.1, dim);
      roof.pyramid(side, u, 8.8, 0.55, 0.75, 2, 1.1, slate);
    }
  }
  roof.prism(f, 0, 11, -36.9, 13, 7, 0.5, stone);
  // West front between the towers.
  f.box(0, 7.5, -2, 6, 15, 4, stone);
  roof.prism(f, 0, 15, -0.3, 6.6, 6, 0.6, stone);
  for (const lean of [-1, 1])
    f.box(lean * 1.65, 18, 0.1, Math.hypot(3.3, 6), 0.3, 0.3, slate, 0, -lean * Math.atan2(6, 3.3));
  f.box(0, 21.9, 0, 0.24, 2, 0.24, '#3a3f47');
  f.box(0, 22.2, 0, 1.1, 0.24, 0.24, '#3a3f47');
  // Portal, rose window and lancets.
  f.box(0, 2.4, 0.2, 3.8, 4.8, 0.5, dim);
  roof.prism(f, 0, 4.8, 0.2, 4.6, 3, 0.5, dim);
  f.box(0, 2.2, 0.48, 2.6, 4.2, 0.1, '#5b3826');
  roof.prism(f, 0, 4.3, 0.48, 2.6, 1.6, 0.1, '#5b3826');
  f.box(0, 2.2, 0.55, 0.1, 4.2, 0.05, '#2f1d14');
  f.disc(0, 10.6, 0.05, 2.3, 0.3, dim);
  f.disc(0, 10.6, 0.15, 1.85, 0.3, '#2e4356');
  for (let k = 0; k < 4; k++) f.box(0, 10.6, 0.33, 0.14, 3.7, 0.04, dim, 0, k * Math.PI / 4);
  f.disc(0, 10.6, 0.36, 0.55, 0.05, '#e8a93c');
  lancet(f, roof, 0, 16.6, 0.02, 0.8, 1.6);
  f.box(0, 8, 0.15, 6, 0.35, 0.35, dim);
  // The twin towers.
  for (const u of [-5.4, 5.4]) {
    f.box(u, 12, -2.2, 4.8, 24, 4.8, stone);
    f.box(u, 0.6, -2.2, 5.4, 1.2, 5.4, '#9d9484');
    for (const y of [8, 15.2, 23.8]) f.box(u, y, -2.2, 5.3, 0.4, 5.3, dim);
    for (const du of [-2.4, 2.4]) for (const dv of [-4.6, 0.2]) {
      f.box(u + du, 12.4, dv, 0.55, 24.8, 0.55, dim);
      f.box(u + du, 25.6, dv, 0.65, 1.6, 0.65, stone);
      roof.pyramid(f, u + du, 26.4, dv, 0.85, 3, 0.85, slate);
    }
    lancet(f, roof, u, 4.2, 0.22, 1.2, 3.4);
    lancet(f, roof, u, 11.3, 0.22, 1.2, 4.2);
    for (let turn = 0; turn < 4; turn++) {
      const face = frame(kit, ...(([x, , z]) => [x, z] as const)(f.at(u, 0, -2.2)), yaw + turn * Math.PI / 2);
      for (const du of [-0.9, 0.9]) lancet(face, roof, du, 19, 2.4, 0.9, 3.8);
      // Clock-face gablet at the foot of each spire.
      roof.prism(face, 0, 24, 2.3, 3.6, 3.4, 0.4, stone);
      face.disc(0, 25.2, 2.52, 0.65, 0.1, '#2e4356');
    }
    f.cyl(u, 25.3, -2.2, 2.25, 2.6, stone);
    f.cone(u, 33.6, -2.2, 2.35, 14, slate);
    f.ball(u, 40.8, -2.2, 0.32, '#d8b15a');
    f.box(u, 42, -2.2, 0.2, 2.2, 0.2, '#3a3f47');
    f.box(u, 42.4, -2.2, 1.15, 0.2, 0.2, '#3a3f47');
  }
  // Forecourt wall and name board facing the street.
  for (let u = -8.5; u <= 8.5; u += 1) if (Math.abs(u) > 3) {
    f.box(u, 0.8, 6, 0.1, 1.6, 0.1, IRON);
    f.box(u, 1.35, 6, 1.02, 0.1, 0.08, IRON);
  }
  for (const u of [-3, 3]) f.box(u, 1.2, 6, 0.9, 2.4, 0.9, dim);
  f.box(-6, 0.45, 6.4, 5.4, 0.9, 0.6, stone);
  kit.sign('GEREJA KATOLIK HATI KUDUS YESUS', 'KAYUTANGAN · 1905',
    { ...xyz(f, -6, 1.75, 6.4), yaw, width: 5.2, height: 1.4 });
}

/** GPIB Immanuel: the white colonial church beside the mosque. */
function immanuel(kit: Kit, roof: Roofs) {
  const yaw = Math.atan2(0.96, 0.28);
  const f = frame(kit, -32, 468.6, yaw);
  const white = '#f6f2e8', dark = '#5a3428';
  f.box(0, 4, -17, 11, 8, 30, white);
  roof.prism(f, 0, 7.9, -17, 12.4, 6, 30.4, dark);
  for (const flank of [-1, 1]) {
    const side = frame(kit, ...(([x, , z]) => [x, z] as const)(f.at(flank * 5.5, 0, -17)), yaw + flank * Math.PI / 2);
    for (let u = -12; u <= 12; u += 4) lancet(side, roof, u, 4, 0.05, 1.1, 3.6);
  }
  f.box(0, 5, -1, 6, 10, 2.4, white);
  roof.prism(f, 0, 10, 0, 7, 4, 0.5, white);
  f.box(0, 13.6, -1.8, 3, 4, 3, white);
  f.box(0, 15.7, -1.8, 3.6, 0.3, 3.6, '#d9d2c0');
  roof.pyramid(f, 0, 15.8, -1.8, 3.4, 6, 3.4, dark);
  f.box(0, 22.6, -1.8, 0.16, 1.6, 0.16, '#333');
  f.box(0, 22.9, -1.8, 0.8, 0.16, 0.16, '#333');
  lancet(f, roof, 0, 2.1, 0.22, 2.2, 3.6);
  lancet(f, roof, 0, 7.4, 0.22, 1.2, 2);
  for (const u of [-4.2, 4.2]) lancet(f, roof, u, 4, -1.9, 1.2, 3.4);
  lancet(f, roof, 0, 13.4, -0.26, 0.8, 1.8);
  kit.sign('GPIB IMMANUEL', 'MALANG · 1861', { ...xyz(f, 0, 5.5, 0.3), yaw, width: 4.6, height: 0.95 });
}

// ------------------------------------------------------------ Alun-Alun area

/** Masjid Agung Jami': arcaded front, dome, two minarets and tiered tajug roof. */
function jamiMosque(kit: Kit, roof: Roofs) {
  const yaw = Math.atan2(0.97, 0.243);
  const f = frame(kit, -63, 545.5, yaw);
  const white = '#f7f3e6', green = '#2f7d5b', gold = '#d9b24c', shade = '#31453f';
  f.box(0, 5, -5, 36, 10, 9, white);
  f.box(0, 10.3, -4.8, 36.6, 0.7, 9.8, green);
  for (let u = -17; u <= 17; u += 2.1) roof.pyramid(f, u, 10.6, -0.4, 0.8, 1.2, 0.5, white);
  for (const u of [-14, -9.4, 9.4, 14]) {
    f.box(u, 3, -0.45, 3, 5.4, 0.3, shade);
    f.disc(u, 5.7, -0.45, 1.5, 0.3, shade);
    for (const du of [-1.75, 1.75]) f.box(u + du, 3.5, -0.3, 0.45, 7, 0.5, white);
    f.box(u, 7.9, -0.4, 3.9, 0.3, 0.4, gold);
  }
  // Raised central gate and green dome.
  f.box(0, 7, -3, 12, 14, 6, white);
  f.box(0, 4.3, 0.05, 6, 8.2, 0.2, shade);
  f.disc(0, 8.4, 0.05, 3, 0.2, shade);
  f.glow(0, 2.4, 0.18, 3.2, 4.4, 0.04, '#e8b566');
  f.box(0, 14.3, -3, 12.7, 0.6, 6.7, green);
  for (const u of [-5.3, 5.3]) {
    f.box(u, 7, 0.1, 0.7, 14, 0.4, gold);
    f.ball(u, 15.2, -0.3, 0.9, green, 1.1);
  }
  f.cyl(0, 15.6, -4, 4.2, 2.2, white);
  f.ball(0, 17, -4, 4.6, green, 4.4);
  f.cyl(0, 22.2, -4, 0.16, 2.6, gold);
  f.ball(0, 23, -4, 0.5, gold);
  for (const u of [-19.5, 19.5]) {
    f.box(u, 3, -3, 4.2, 6, 4.2, white);
    f.cyl(u, 16, -3, 1.45, 24, white);
    for (const y of [15, 23.5]) {
      f.cyl(u, y, -3, 2.2, 0.55, green);
      f.cyl(u, y + 0.65, -3, 1.9, 0.75, gold);
    }
    for (const y of [10, 19]) f.cyl(u, y, -3, 1.55, 0.5, green);
    f.cyl(u, 29.4, -3, 1.05, 3, white);
    f.ball(u, 31.6, -3, 1.5, green, 2);
    f.cyl(u, 34.4, -3, 0.09, 2.2, gold);
    f.ball(u, 35.2, -3, 0.28, gold);
  }
  // Old prayer hall with its three-tier Javanese roof.
  f.box(0, 4.5, -30, 26, 9, 34, '#efe8d4');
  for (const [y, size, h] of [[9, 30, 6], [13, 20, 5.5], [17, 11, 6]] as const) {
    f.box(0, y - 0.4, -30, size * 0.6, 2, size * 0.6, white);
    roof.pyramid(f, 0, y + 0.4, -30, size, h, size, '#356b58');
  }
  f.ball(0, 23.6, -30, 0.55, gold);
  kit.sign("MASJID AGUNG JAMI'", 'MALANG · 1875', { ...xyz(f, 0, 12.3, 0.1), yaw, width: 10, height: 2 },
    { bg: '#1f5c43', fg: '#fff4d0', accent: '#f0cf7a', border: '#f0cf7a' });
}

/** Street gate and railing on Merdeka Barat, so the mosque announces itself to drivers. */
function mosqueGate(kit: Kit, boards: Boards) {
  const f = roadside(kit, 595, 1, 11.4);
  const white = '#f7f3e6', green = '#2f7d5b';
  for (let u = -9; u <= 9; u += 0.6) if (Math.abs(u) > 3.6) f.box(u, 0.85, 0, 0.09, 1.7, 0.09, green);
  for (const u of [-6.3, 6.3]) f.box(u, 1.55, 0, 5.4, 0.12, 0.14, green);
  for (const u of [-9, -3.4, 3.4, 9]) {
    const h = Math.abs(u) < 4 ? 5.6 : 2.2;
    f.box(u, h / 2, 0, 0.8, h, 0.8, white);
    f.box(u, h, 0, 1.05, 0.22, 1.05, '#d9b24c');
    f.ball(u, h + 0.4, 0, 0.45, green, 0.55);
  }
  f.box(0, 4.75, 0, 6, 1.15, 0.35, green);
  boards.add(f, 0, 4.75, 0.2, 5.8, "MASJID JAMI' MALANG", '#1f5c43', '#fff4d0');
}

/** Banyan: thick fluted trunk, aerial roots, broad layered crown. */
function banyan(kit: Kit, leaves: THREE.Matrix4[], x: number, z: number, size: number) {
  for (let k = 0; k < 7; k++) {
    const a = k * 0.9;
    kit.cylinder(x + Math.cos(a) * 0.75 * size, 2.4 * size, z + Math.sin(a) * 0.75 * size, 0.34 * size, 5 * size, '#6b5a45');
    if (size > 0.8) // aerial roots only on the old trees
      kit.cylinder(x + Math.cos(a) * 3.2 * size, 2.8 * size, z + Math.sin(a) * 3.2 * size, 0.07, 5.6 * size, '#7d6a50');
  }
  kit.cylinder(x, 0.1, z, 2.6 * size, 0.7, '#cfc4ac');
  kit.sphere(x, 7 * size, z, 3.6 * size, 2 * size, 3.6 * size, '#385a2c');
  const o = new THREE.Object3D();
  for (let i = 0; i < 46; i++) {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 46) * 6 * size;
    o.position.set(x + Math.cos(a) * r, (6.4 + 3.2 * (1 - r / (6 * size)) + Math.sin(i * 5.1) * 0.8) * size, z + Math.sin(a) * r);
    o.rotation.set(-0.45 + Math.sin(i * 3.3) * 0.7, a, 0.2);
    o.scale.setScalar(size * (0.75 + 0.2 * Math.sin(i * 1.7) ** 2));
    o.updateMatrix();
    leaves.push(o.matrix.clone());
  }
}

function alunAlun(kit: Kit, roof: Roofs, leaves: THREE.Matrix4[]) {
  const cx = 34, cz = 565;
  const park = kit.city.green.find(([wet, ring]) => !wet && inside(cx, cz, ring))?.[1];
  const inPark = (x: number, z: number, r: number) => (!park || inside(x, z, park)) && kit.clear(x, z, r);
  // Paving: circular court and four axial walks.
  kit.cylinder(cx, -0.36, cz, 22, 0.08, '#c7b596');
  kit.cylinder(cx, -0.34, cz, 17, 0.08, '#b0654a');
  kit.cylinder(cx, -0.32, cz, 15, 0.08, '#d5c6a8');
  for (let k = 0; k < 4; k++) {
    const a = 0.243 + k * Math.PI / 2;
    for (let r = 22; r < 90; r += 4) {
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (inPark(x, z, 3)) kit.box(x, -0.34, z, 4.2, 0.08, 6, (r / 4) & 1 ? '#c7b596' : '#bda988', -a);
    }
  }
  // The fountain: tiled basin, tiered centrepiece.
  kit.cylinder(cx, 0, cz, 11, 0.9, '#e3d9c3');
  kit.cylinder(cx, 0.12, cz, 10.2, 0.75, '#4fa3b8');
  kit.cylinder(cx, 0.9, cz, 3.4, 1.2, '#e3d9c3');
  kit.cylinder(cx, 1.55, cz, 3, 0.2, '#6fc0d0');
  kit.cylinder(cx, 2.6, cz, 0.6, 2.2, '#e3d9c3');
  kit.cylinder(cx, 3.8, cz, 1.6, 0.35, '#e3d9c3');
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    kit.box(cx + Math.cos(a) * 10.75, 0.55, cz + Math.sin(a) * 10.75, 0.6, 0.4, 0.9, i % 2 ? '#2f7d5b' : '#e3d9c3', -a);
  }
  const water = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 6, 5),
    new THREE.MeshBasicMaterial({ color: '#e6fbff', transparent: true, opacity: 0.72, depthWrite: false }), 17 * 6);
  const o = new THREE.Object3D();
  let n = 0;
  for (let j = 0; j < 17; j++) {
    const a = j * Math.PI / 8, centre = j === 16;
    for (let k = 0; k < 6; k++) {
      // Parabolic arcs thrown inwards from the rim; one tall plume in the middle.
      const t = (k + 0.5) / 6, r = centre ? 0 : 8.6 - 4.6 * t;
      o.position.set(cx + Math.cos(a) * r, centre ? 4 + k * 0.85 : 0.6 + 4 * 2.8 * t * (1 - t), cz + Math.sin(a) * r);
      o.scale.set(centre ? 0.8 - k * 0.08 : 0.34, centre ? 1.2 : 0.55, centre ? 0.8 - k * 0.08 : 0.34);
      o.updateMatrix();
      water.setMatrixAt(n++, o.matrix);
    }
  }
  kit.root.add(water);
  // Banyans, flower beds, lamps and the pigeon houses the square is known for.
  for (const [r, a, size] of [[36, 0.9, 1.1], [34, 2.3, 1], [33, 3.6, 0.85], [38, 5.3, 1.15], [50, 1.7, 1], [52, 4.4, 0.9],
    [56, 0.2, 1], [30, 4.2, 0.8], [58, 2.9, 0.9], [62, 5.9, 1.05]] as const) {
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (inPark(x, z, 5 * size)) banyan(kit, leaves, x, z, size);
  }
  // A shady ring of younger trees just inside the railing, so the square reads from the road.
  if (park) park.forEach(([x, z], i) => {
    const [bx, bz] = park[(i + 1) % park.length]!;
    const length = Math.hypot(bx - x, bz - z);
    for (let d = 9; d < length - 6; d += 19) {
      let px = x + (bx - x) * d / length, pz = z + (bz - z) * d / length;
      const inward = 7 / (Math.hypot(cx - px, cz - pz) || 1);
      px += (cx - px) * inward;
      pz += (cz - pz) * inward;
      if (inPark(px, pz, 4)) banyan(kit, leaves, px, pz, 0.62);
    }
  });
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8 + 0.2, x = cx + Math.cos(a) * 19.5, z = cz + Math.sin(a) * 19.5;
    if (!kit.clear(x, z, 1)) continue;
    if (i % 2) heritageLamp(frame(kit, x, z, -a));
    else {
      kit.box(x, -0.05, z, 4, 0.5, 1.6, '#7b5a43', -a + Math.PI / 2);
      for (let k = -3; k <= 3; k++)
        kit.sphere(x - Math.sin(a) * k * 0.55, 0.4, z + Math.cos(a) * k * 0.55, 0.36, 0.3, 0.36,
          k % 2 ? '#e0507a' : i % 4 ? '#f2b33d' : '#d8412f');
    }
  }
  for (const [x, z] of [[8, 537], [2, 548], [-4, 585], [14, 603]] as const) {
    if (!inPark(x, z, 2)) continue;
    const f = frame(kit, x, z, -Math.PI / 2);
    f.cyl(0, 2, 0, 0.12, 4, '#e9e4d6');
    f.box(0, 4.5, 0, 1.9, 1.2, 1.5, '#f7f3e6');
    roof.prism(f, 0, 5.1, 0, 2.4, 1, 1.9, '#b3261e');
    for (const u of [-0.55, 0, 0.55]) f.disc(u, 4.5, 0.75, 0.2, 0.05, '#2b2b2b');
    for (let k = 0; k < 6; k++) f.ball(Math.cos(k * 2.1) * 1.5, 0.05, Math.sin(k * 2.7) * 1.5, 0.16, '#8d939c');
  }
  // Iron railing round the square.
  if (park) park.forEach(([x, z], i) => {
    const [bx, bz] = park[(i + 1) % park.length]!;
    const length = Math.hypot(bx - x, bz - z), yaw = Math.atan2(bx - x, bz - z);
    for (let d = 1; d < length; d += 2) {
      const px = x + (bx - x) * d / length, pz = z + (bz - z) * d / length;
      if (!kit.clear(px, pz, 1)) continue;
      kit.box(px, 0.95, pz, 0.08, 0.1, 2.02, IRON, yaw);
      kit.box(px, 0.25, pz, 0.08, 0.1, 2.02, IRON, yaw);
      for (const k of [-0.66, 0, 0.66])
        kit.box(px + Math.sin(yaw) * k, 0.4, pz + Math.cos(yaw) * k, 0.07, 1.4, 0.07, IRON, yaw);
    }
  });
  // Name walls facing the western and southern straights.
  for (const [x, z, yaw] of [[-27, 556, -Math.PI / 2 + 0.243], [31, 645, 0.26]] as const) {
    if (!kit.clear(x, z, 6)) continue;
    const f = frame(kit, x, z, yaw);
    f.box(0, 0.9, -0.3, 12, 2.6, 0.5, '#e3d9c3');
    f.box(0, 2.3, -0.3, 12.4, 0.25, 0.75, '#2f7d5b');
    kit.sign('ALUN-ALUN MERDEKA', 'KOTA MALANG', { ...xyz(f, 0, 1.15, 0), yaw, width: 11, height: 2 },
      { bg: '#f7f3e6', fg: '#a11d17', accent: '#1f4d3f' });
  }
}

/** Kantor Pos on Merdeka Selatan, with its orange livery and pillar boxes. */
function postOffice(kit: Kit, roof: Roofs) {
  const yaw = Math.atan2(0.23, -0.97);
  const f = frame(kit, -41.5, 659, yaw);
  const white = '#f4efe2', orange = '#e8641b';
  f.box(0, 3.6, -7, 17, 7.6, 13, white);
  f.box(0, 4.1, 0.2, 17.4, 0.7, 0.6, orange);
  f.box(0, 7.4, -7, 17.6, 0.35, 13.6, white);
  roof.prism(f, 0, 7.55, -7, 14.4, 3.8, 18, '#a4492f', Math.PI / 2);
  for (let u = -7; u <= 7; u += 2.8) {
    f.box(u, 2, 0.08, 1.6, 2.8, 0.16, '#5b3826');
    f.glow(u, 2, 0.18, 1.3, 2.4, 0.03, '#efc178');
    f.box(u, 5.8, 0.08, 1.3, 1.8, 0.16, '#33454c');
  }
  for (const u of [-8.3, -5.6, -2.8, 2.8, 5.6, 8.3]) f.box(u, 3.6, 0.2, 0.35, 7.4, 0.4, white);
  f.box(0, 8.5, -0.3, 7.6, 2.1, 0.5, white);
  roof.prism(f, 0, 9.5, -0.3, 8.2, 1.6, 0.6, orange);
  kit.sign('KANTOR POS', 'POS INDONESIA · MALANG', { ...xyz(f, 0, 8.45, 0), yaw, width: 7.2, height: 1.75 },
    { bg: '#e8641b', fg: '#ffffff', accent: '#fff0d0', border: '#ffffff' });
  for (const u of [-3, 3]) {
    f.cyl(u, 0.75, 2.2, 0.42, 1.5, orange);
    f.ball(u, 1.5, 2.2, 0.46, orange, 0.3);
    f.box(u, 1.15, 2.62, 0.4, 0.08, 0.05, '#222');
  }
}

/** Blue Malang angkot waiting by the square. */
function angkot(f: Frame) {
  f.box(0, 1.05, 0, 1.8, 1.1, 4.2, '#2478c9');
  f.box(0, 2.0, -0.2, 1.75, 0.85, 3.5, '#2478c9');
  f.box(0, 2.0, -0.2, 1.79, 0.55, 3.2, '#22333f');
  f.box(0, 2.5, -0.2, 1.7, 0.16, 3.6, '#e9eef2');
  f.box(0, 1.55, 0, 1.83, 0.14, 4.22, '#f2c230');
  for (const u of [-0.9, 0.9]) for (const v of [-1.35, 1.35]) {
    f.box(u, 0.45, v, 0.3, 0.75, 0.75, '#1c1c1f');
    f.box(u * 1.19, 0.45, v, 0.04, 0.34, 0.34, '#b8bfc6');
  }
}

// --------------------------------------------------------- Balai Kota & Tugu

function balaiKota(kit: Kit, roof: Roofs) {
  const yaw = Math.atan2(0.13, -0.99);
  const f = frame(kit, 379, 50, yaw);
  const white = '#f8f4e8', tile = '#a4492f', dark = '#3a4a52';
  f.box(0, 4, -10, 62, 8, 18, white);
  f.box(0, 0.5, -9.6, 63, 1.2, 19.4, '#8d8478');
  roof.prism(f, 0, 8, -10, 20, 5, 64, tile, Math.PI / 2);
  for (let u = -29; u <= 29; u += 3.6) if (Math.abs(u) > 10) {
    f.box(u, 4.2, -0.9, 1.9, 4.6, 0.2, dark);
    f.disc(u, 6.5, -0.9, 0.95, 0.2, dark);
    f.box(u + 1.8, 4, -0.8, 0.45, 8, 0.4, '#e8e0cc');
  }
  // Portico, pediment and clock tower.
  f.box(0, 9.4, 0.5, 20, 1.3, 5, white);
  roof.prism(f, 0, 10, 0.6, 21, 4, 5, white);
  f.disc(0, 11.6, 3.15, 1.1, 0.15, '#d9b24c');
  for (let u = -9; u <= 9; u += 3.6) {
    f.cyl(u, 4.9, 2.2, 0.55, 7.8, white);
    f.box(u, 1.1, 2.2, 1.5, 0.6, 1.5, '#d9d2c0');
  }
  for (let u = -6; u <= 6; u += 4) f.glow(u, 3.6, -0.95, 2.2, 4.6, 0.04, '#efc178');
  f.box(0, 13.5, -6, 7, 6, 7, white);
  roof.pyramid(f, 0, 16.5, -6, 8.6, 5, 8.6, tile);
  f.disc(0, 15, -2.4, 1.2, 0.15, '#fdf6e0');
  f.box(0, 15.4, -2.28, 0.14, 0.85, 0.06, '#222');
  f.box(0.3, 15, -2.28, 0.7, 0.14, 0.06, '#222');
  // Merah Putih.
  f.cyl(0, 8, 9, 0.16, 16, '#d9dde2');
  f.box(1.7, 15.2, 9, 3.2, 1.05, 0.08, '#d22f27');
  f.box(1.7, 14.15, 9, 3.2, 1.05, 0.08, '#ffffff');
  kit.sign('BALAI KOTA MALANG', 'JALAN TUGU No. 1', { ...xyz(f, 0, 9.4, 3.1), yaw, width: 14, height: 1.2 });
}

function palm(kit: Kit, x: number, z: number, h: number) {
  kit.cylinder(x, h / 2, z, 0.26, h, '#b5ab97');
  kit.cylinder(x, h + 0.5, z, 0.3, 1.1, '#5c8a3c');
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    for (const [r, y, pitch] of [[1.2, 1.35, -0.25], [3, 0.95, 0.5]] as const)
      kit.box(x + Math.sin(a) * r, h + y, z + Math.cos(a) * r, 0.9, 0.08, 2.3, k % 2 ? '#4d7d34' : '#5f9140', a, pitch);
  }
}

/** Tugu Malang: tapered column on its pedestal inside the lotus pond ring. */
function tugu(kit: Kit, roof: Roofs) {
  const cx = 389, cz = -40; // the mapped monument
  const f = frame(kit, cx, cz, -Math.PI / 2);
  const stone = '#e6dfcd', shade = '#bdb39c';
  kit.cylinder(cx, -0.35, cz, 34, 0.08, '#5d8a45');
  kit.cylinder(cx, -0.1, cz, 25, 0.7, stone);
  kit.cylinder(cx, -0.02, cz, 23.8, 0.6, '#3f7f86');
  // Three-tier base; it also swallows the 7 m OSM footprint mapped at the monument.
  for (const [r, top, color] of [[9.4, 2, shade], [8.8, 4.8, stone], [8.2, 7.4, '#f4efe0']] as const) {
    kit.cylinder(cx, top / 2, cz, r, top, color);
    kit.cylinder(cx, top, cz, r + 0.25, 0.3, '#d9a441');
  }
  for (let i = 0; i < 90; i++) { // lotus pads and blooms
    const a = i * 2.39996, r = 10.5 + (i * 7 % 24) * 0.52;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    kit.cylinder(x, 0.31, z, 0.65 + (i % 3) * 0.2, 0.06, i % 2 ? '#4c8a3e' : '#649c46');
    if (i % 3 === 0) {
      kit.sphere(x, 0.72, z, 0.28, 0.4, 0.28, i % 2 ? '#f08ab0' : '#fbc7da');
      kit.cylinder(x, 0.5, z, 0.05, 0.4, '#4c8a3e');
    }
  }
  for (let i = 0; i < 40; i++) { // rim posts and flower beds
    const a = i * Math.PI / 20;
    kit.box(cx + Math.cos(a) * 24.5, 0.5, cz + Math.sin(a) * 24.5, 0.5, 0.7, 0.5, stone, -a);
    kit.sphere(cx + Math.cos(a) * 28, 0.05, cz + Math.sin(a) * 28, 1, 0.55, 1, ['#d8412f', '#f2b33d', '#4c7a35'][i % 3]!);
  }
  f.box(0, 8.2, 0, 5.4, 1.6, 5.4, shade);
  for (let k = 0; k < 8; k++) // lotus petals cradling the column
    f.box(Math.sin(k * Math.PI / 4) * 2.4, 9.8, Math.cos(k * Math.PI / 4) * 2.4, 1.3, 2.4, 0.3, '#d9a441', 0.5, 0, k * Math.PI / 4);
  for (let i = 0; i < 8; i++) f.box(0, 10.3 + i * 2.3, 0, 2.6 - i * 0.22, 2.32, 2.6 - i * 0.22, i % 2 ? stone : '#f4efe0');
  roof.pyramid(f, 0, 27.55, 0, 1.1, 4.5, 1.1, '#d9a441');
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8 + 0.1, x = cx + Math.cos(a) * 32, z = cz + Math.sin(a) * 32;
    if (kit.clear(x, z, 4)) palm(kit, x, z, 8 + (i % 3));
  }
  // Name stone facing the passing road.
  const board = frame(kit, cx - 37, cz, -Math.PI / 2);
  board.box(0, 0.9, -0.3, 9, 2.6, 0.5, stone);
  kit.sign('ALUN-ALUN TUGU', 'MONUMEN KEMERDEKAAN · MALANG',
    { ...xyz(board, 0, 1.15, 0), yaw: board.yaw, width: 8.2, height: 1.9 },
    { bg: '#f7f3e6', fg: '#a11d17', accent: '#1f4d3f' });
}

export const KAYUTANGAN: Dressing = {
  replaces: /^(Gereja Katolik Hati Kudus|Masjid Agung Jami|GPIB Jemaat Immanuel|Pujasera Kantor Pos|Kantor Wali Kota)/,
  build(kit) {
    const roof = roofs(kit.root);
    const boards = nameBoards(kit.root);
    const leaves: THREE.Matrix4[] = [];

    shopRows(kit, roof, boards);
    tokoOen(kit, roof);
    streetscape(kit);
    heritageArch(kit, 118);
    sacredHeart(kit, roof);
    immanuel(kit, roof);
    jamiMosque(kit, roof);
    mosqueGate(kit, boards);
    alunAlun(kit, roof, leaves);
    postOffice(kit, roof);
    balaiKota(kit, roof);
    tugu(kit, roof);
    for (const s of [640, 652, 990]) angkot(roadside(kit, s, -1, 11.4));

    // Big department-store lettering on the real footprints.
    for (const [pattern, title, subtitle, bg] of [
      [/^Gramedia$/, 'GRAMEDIA', 'TOKO BUKU · BASUKI RAHMAT', '#14478f'],
      [/^Sarinah/, 'SARINAH', 'PASARAYA · SEJAK 1970', '#b3261e'],
    ] as const) for (const b of kit.find(pattern)) {
      const face = kit.frontage(b.ring);
      if (!face) continue;
      kit.sign(title, subtitle, { x: face.x + 0.8 * Math.sin(face.yaw), y: 10.2, z: face.z + 0.8 * Math.cos(face.yaw),
        yaw: face.yaw, width: 14, height: 3 }, { bg, fg: '#ffffff', accent: '#ffe6a8', border: '#ffffff' });
    }

    const foliage = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.9, 3.7), canopyMaterial(), leaves.length);
    leaves.forEach((matrix, i) => {
      foliage.setMatrixAt(i, matrix);
      foliage.setColorAt(i, new THREE.Color(['#476b32', '#57803a', '#668c3c'][i % 3]!));
    });
    foliage.receiveShadow = true;
    kit.root.add(foliage);
    boards.flush();
    roof.flush();
  },
};
