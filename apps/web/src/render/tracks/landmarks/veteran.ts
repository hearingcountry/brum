import * as THREE from 'three';
import { canopyMaterial } from '../canopy';
import type { Building, Dressing, Kit, Ring } from '../kit';

// Jalan Veteran and the Universitas Brawijaya campus. Footprints and positions come
// from vet-city.ts (OSM); heights of accents, colours and facades are stylised.
const CREAM = '#efe3c4', WHITE = '#f4f1e8', TILE = '#a8502c', TILE_DARK = '#7f3d26';
const NAVY = '#17335e', GOLD = '#e8b53a', GLASS = '#1f3b55', STONE = '#b9b0a0';

/** Campus and mall footprints this module redraws instead of the generic extrusion. */
const REPLACED = /^(FILKOM|Fakultas|FAkultas|FIA|FK|FKG|Kedokteran|Musala FK|FTAB|FEB|FV UB|Vokasi|C9|D23|International Business UB|Gedung Layanan|Gedung Tekno|Perpustakaan|Guesthouse UB|Klinik Universitas|Rusunawa|Masjid Raden Patah|Malang Town Square|Transmart|Ikatan Alumni|Brawijaya Children)/;

const CAMPUS: Ring = [[-430, 30], [-430, -420], [-330, -570], [-230, -650], [-120, -600], [60, -430],
  [100, -320], [40, -180], [0, 80], [-60, 88], [-270, 125]];
const LAPANGAN: Ring = [[-286, -309], [-192, -292], [-196, -246], [-284, -244]];
const BUNDARAN = { x: -171.5, z: -265 };
const REKTORAT = { x: -318, z: -276 };

const inRing = (ring: Ring, x: number, z: number) => {
  let inside = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    if (az > z !== bz > z && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;
  });
  return inside;
};

const segment = (x: number, z: number, [ax, az]: [number, number], [bx, bz]: [number, number]) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};

let seed = 4127;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

/** Vertex-coloured triangle soup: one draw call however many walls go in. */
class Soup {
  xyz: number[] = []; rgb: number[] = []; uv: number[] = [];
  private tint = new THREE.Color();
  tri(color: string, points: number[][], uvs: number[][] = [[0, 0], [0, 0], [0, 0]]) {
    this.tint.set(color);
    points.forEach((p, i) => {
      this.xyz.push(...p as [number, number, number]);
      this.rgb.push(this.tint.r, this.tint.g, this.tint.b);
      this.uv.push(...uvs[i] as [number, number]);
    });
  }
  quad(color: string, a: number[], b: number[], c: number[], d: number[], u = 0, v = 0) {
    this.tri(color, [a, b, c], [[0, 0], [u, 0], [u, v]]);
    this.tri(color, [a, c, d], [[0, 0], [u, v], [0, v]]);
  }
  mesh(material: THREE.Material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }
}

/** Signs and banners share 1024px canvas pages, so each page costs a single draw call. */
class Signs {
  private pages: { canvas: HTMLCanvasElement; soup: Soup }[] = [];
  private cells = new Map<string, { page: number; uv: number[] }>();
  private x = 0; private y = 0; private row = 0;
  private page() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    this.pages.push({ canvas, soup: new Soup() });
    this.x = this.y = this.row = 0;
  }
  private cell(lines: string[], bg: string, fg: string, w: number, h: number) {
    const key = lines.join('|') + bg + fg + w + 'x' + h;
    let cell = this.cells.get(key);
    if (cell) return cell;
    if (this.x + w > 1024) { this.x = 0; this.y += this.row; this.row = 0; }
    if (!this.pages.length || this.y + h > 1024) this.page();
    const ctx = this.pages[this.pages.length - 1]!.canvas.getContext('2d')!;
    const { x, y } = this;
    ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = fg; ctx.lineWidth = 3; ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const sizes = lines.map((_, i) => (i ? 0.55 : 1));
    const unit = (h - 20) / sizes.reduce((a, b) => a + b, 0);
    let top = y + 10;
    lines.forEach((line, i) => {
      const size = unit * sizes[i]!;
      ctx.font = `900 ${size * 0.86}px "Arial Black", Arial, sans-serif`;
      ctx.fillText(line, x + w / 2, top + size / 2, w - 24);
      top += size;
    });
    this.cells.set(key, cell = { page: this.pages.length - 1, uv: [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024] });
    this.x += w + 2; this.row = Math.max(this.row, h + 2);
    return cell;
  }
  /** Panel centred at (x,y,z) facing `yaw`. */
  add(lines: string[], x: number, y: number, z: number, yaw: number, width: number, height: number,
    bg = NAVY, fg = '#ffffff') {
    const px = Math.min(512, Math.round(96 * width / height));
    const { page, uv } = this.cell(lines, bg, fg, px, Math.round(px * height / width));
    const [u0, v0, u1, v1] = uv as [number, number, number, number];
    const soup = this.pages[page]!.soup;
    const rx = Math.cos(yaw) * width / 2, rz = -Math.sin(yaw) * width / 2, t = y + height / 2, b = y - height / 2;
    const a = [x - rx, b, z - rz], c = [x + rx, t, z + rz];
    soup.tri('#ffffff', [a, [x + rx, b, z + rz], c], [[u0, v0], [u1, v0], [u1, v1]]);
    soup.tri('#ffffff', [a, c, [x - rx, t, z - rz]], [[u0, v0], [u1, v1], [u0, v1]]);
  }
  flush(root: THREE.Group) {
    for (const { canvas, soup } of this.pages) {
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      root.add(soup.mesh(new THREE.MeshBasicMaterial({ map })));
    }
  }
}

/** 4x4 window bays; white wall so the vertex colour paints each building. */
function facadeMaterial() {
  const draw = (emissive: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = emissive ? '#000' : '#fff';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
      const x = i * 64, y = k * 64, lit = (i * 5 + k * 3) % 7 === 0;
      if (emissive) {
        if (lit) { ctx.fillStyle = '#ffd591'; ctx.fillRect(x + 11, y + 14, 42, 34); }
        continue;
      }
      ctx.fillStyle = '#b6aa94'; ctx.fillRect(x + 8, y + 11, 48, 40);
      ctx.fillStyle = lit ? '#8d8a78' : '#2c4a63'; ctx.fillRect(x + 11, y + 14, 42, 34);
      ctx.fillStyle = '#6f93a8'; ctx.fillRect(x + 11, y + 14, 42, 8);
      ctx.fillStyle = '#d9d2c0'; ctx.fillRect(x + 31, y + 14, 3, 34); ctx.fillRect(x + 4, y + 51, 56, 5);
      ctx.fillStyle = '#c9b79a'; ctx.fillRect(x, y + 61, 64, 3);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  };
  return new THREE.MeshStandardMaterial({ map: draw(false), emissiveMap: draw(true), emissive: 0xffffff,
    emissiveIntensity: 0.55, vertexColors: true, roughness: 0.85 });
}

/** Draw helpers in a local frame: +Z is the front, X runs along it. */
function frame(kit: Kit, cx: number, cz: number, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const x = (lx: number, lz: number) => cx + lx * c + lz * s;
  const z = (lx: number, lz: number) => cz - lx * s + lz * c;
  return {
    x, z, yaw,
    box: (lx: number, y: number, lz: number, w: number, h: number, d: number, color: string, roll = 0) =>
      kit.box(x(lx, lz), y, z(lx, lz), w, h, d, color, yaw, 0, roll),
    glow: (lx: number, y: number, lz: number, w: number, h: number, d: number, color: string) =>
      kit.glow(x(lx, lz), y, z(lx, lz), w, h, d, color, yaw),
    cylinder: (lx: number, y: number, lz: number, r: number, h: number, color: string, pitch = 0, roll = 0) =>
      kit.cylinder(x(lx, lz), y, z(lx, lz), r, h, color, yaw, pitch, roll),
    sphere: (lx: number, y: number, lz: number, r: number, color: string) =>
      kit.sphere(x(lx, lz), y, z(lx, lz), r, r, r, color),
  };
}

/** Hipped tile roof over a w x d rectangle centred on (cx,cz), w along `yaw`'s X. */
function limas(soup: Soup, cx: number, cz: number, yaw: number, w: number, d: number, y: number,
  rise: number, color = TILE, shade = TILE_DARK) {
  if (d > w) { [w, d] = [d, w]; yaw += Math.PI / 2; }
  const c = Math.cos(yaw), s = Math.sin(yaw), ridge = (w - d) / 2;
  const p = (lx: number, h: number, lz: number) => [cx + lx * c + lz * s, y + h, cz - lx * s + lz * c];
  const a = p(-w / 2, 0, d / 2), b = p(w / 2, 0, d / 2), e = p(w / 2, 0, -d / 2), f = p(-w / 2, 0, -d / 2);
  const l = p(-ridge, rise, 0), r = p(ridge, rise, 0);
  soup.tri(color, [a, b, r]); soup.tri(color, [a, r, l]);
  soup.tri(color, [e, f, l]); soup.tri(color, [e, l, r]);
  soup.tri(shade, [b, e, r]); soup.tri(shade, [f, a, l]);
}

interface Style { wall: string; accent: string; roof: string; flat?: boolean }

function styleOf(name: string): Style {
  if (/^FILKOM/.test(name)) return { wall: WHITE, accent: NAVY, roof: '#2c4a78' };
  if (/^(FEB|Fakultas Ekonomi)/.test(name)) return { wall: CREAM, accent: '#8a5a2b', roof: TILE };
  if (/^FIA/.test(name)) return { wall: '#f1e6cf', accent: '#7c2f2a', roof: TILE };
  if (/^(FK|Fakultas Kedokteran|Kedokteran|Musala|Klinik)/.test(name)) return { wall: WHITE, accent: '#3f6b4a', roof: TILE };
  if (/^FTAB/.test(name)) return { wall: '#eee4cb', accent: '#b4672f', roof: TILE };
  if (/^FAkultas/.test(name)) return { wall: CREAM, accent: '#7a2028', roof: TILE_DARK };
  return { wall: CREAM, accent: NAVY, roof: TILE };
}

function building(b: Building, style: Style, walls: Soup, roofs: Soup, kit: Kit) {
  const { ring, height } = b;
  // Signed area decides which side of each edge is outdoors.
  const area = ring.reduce((sum, [x, z], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    return sum + x * bz - bx * z;
  }, 0);
  const tall = height >= 20;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const [ax, az] = area > 0 ? p : q, [bx, bz] = area > 0 ? q : p;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) return;
    const u = Math.max(1, Math.round(len / 3.6)) / 4, v = Math.max(1, Math.round(height / 3.6)) / 4;
    walls.quad(style.wall, [bx, -0.4, bz], [ax, -0.4, az], [ax, height, az], [bx, height, bz], u, v);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    // Stone plinth, tiled eave and coloured crown.
    kit.box(mx + nx * 0.1, 0.4, mz + nz * 0.1, len + 0.2, 1.1, 0.3, STONE, yaw);
    kit.box(mx + nx * 0.6, height + 0.05, mz + nz * 0.6, len + 1.2, 0.35, 1.3, style.roof, yaw);
    kit.box(mx + nx * 0.2, height - 0.55, mz + nz * 0.2, len, 0.7, 0.4, style.accent, yaw);
    if (kit.distanceToTrack(mx + nx * 14, mz + nz * 14) >= 63 && !tall) return;
    const bays = Math.max(1, Math.round(len / 7));
    for (let k = 0; k <= bays; k++) {
      const t = k / bays;
      kit.box(ax + (bx - ax) * t + nx * 0.2, height / 2 - 0.2, az + (bz - az) * t + nz * 0.2,
        tall ? 0.9 : 0.55, height, 0.45, tall && k % 2 ? style.accent : WHITE, yaw);
    }
    if (tall) for (let y = 7.2; y < height - 4; y += 7.2)
      kit.box(mx + nx * 0.25, y, mz + nz * 0.25, len, 0.3, 0.55, style.accent, yaw);
  });

  if (ring.length === 4 && !tall && !style.flat) {
    const [a, b2, c] = ring as [[number, number], [number, number], [number, number]];
    const w = Math.hypot(b2[0] - a[0], b2[1] - a[1]), d = Math.hypot(c[0] - b2[0], c[1] - b2[1]);
    limas(roofs, b.x, b.z, Math.atan2(-(b2[1] - a[1]), b2[0] - a[0]), w + 1.8, d + 1.8, height + 0.2,
      Math.min(5.5, Math.min(w, d) * 0.2), style.roof, style.roof === TILE ? TILE_DARK : style.roof);
    return;
  }
  const points = ring.map(([x, z]) => new THREE.Vector2(x, z));
  for (const face of THREE.ShapeUtils.triangulateShape(points, []))
    roofs.tri('#9d8f7e', face.map(i => [ring[i]![0], height + 0.1, ring[i]![1]]));
  if (tall) {
    // Crown block so towers end in a silhouette rather than a flat slab.
    kit.box(b.x, height + 1.4, b.z, 16, 2.8, 16, style.wall);
    limas(roofs, b.x, b.z, 0, 19, 19, height + 2.8, 4, style.roof, style.roof);
  }
}

function rektorat(kit: Kit, walls: Soup, roofs: Soup, signs: Signs) {
  const { x, z } = REKTORAT;
  const f = frame(kit, x, z, Math.PI / 2); // front faces east, across Lapangan Rektorat
  const block = (w: number, d: number, y0: number, y1: number, color: string, lx = 0, lz = 0) => {
    const corner = (i: number, k: number, y: number) => [f.x(lx + i * w / 2, lz + k * d / 2), y, f.z(lx + i * w / 2, lz + k * d / 2)];
    const sides = [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]] as const;
    for (const [i, k, i2, k2] of sides) {
      const len = i === i2 ? d : w;
      walls.quad(color, corner(i, k, y0), corner(i2, k2, y0), corner(i2, k2, y1), corner(i, k, y1),
        Math.round(len / 3.2) / 4, Math.round((y1 - y0) / 4) / 4);
    }
  };
  // Two-storey podium with wings, then the eight-storey tower.
  block(62, 22, -0.4, 9, CREAM);
  limas(roofs, f.x(-21, 0), f.z(-21, 0), Math.PI / 2, 22, 25, 9, 4);
  limas(roofs, f.x(21, 0), f.z(21, 0), Math.PI / 2, 22, 25, 9, 4);
  block(28, 18, 9, 41, WHITE);
  for (const lx of [-14, -8.5, 8.5, 14]) f.box(lx, 24, 9.2, 1.5, 34, 1.1, CREAM);
  for (const lx of [-3.2, 0, 3.2]) f.box(lx, 23, 9.15, 0.35, 28, 0.5, WHITE);
  f.box(0, 23, 9.02, 9, 28, 0.2, GLASS);
  for (let y = 13; y <= 37; y += 4) f.box(0, y, 0, 28.8, 0.4, 19, TILE);
  f.box(0, 42.6, 0, 30, 3.4, 20, NAVY);
  f.box(0, 44.6, 0, 31, 0.6, 21, GOLD);
  limas(roofs, x, z, Math.PI / 2, 26, 18, 44.9, 6);
  f.cylinder(0, 53.5, 0, 0.18, 6, STONE);
  signs.add(['UNIVERSITAS BRAWIJAYA'], f.x(0, 10.15), 42.6, f.z(0, 10.15), f.yaw, 27, 3, NAVY, GOLD);
  signs.add(['REKTORAT'], f.x(0, 9.9), 38.6, f.z(0, 9.9), f.yaw, 11, 2.2, CREAM, NAVY);
  // South flank is what drivers see on the way up to the Bundaran.
  signs.add(['UB · REKTORAT'], f.x(15.1, 0), 42.6, f.z(15.1, 0), 0, 18, 3, NAVY, GOLD);
  // Columned porch.
  f.box(0, 6.4, 15, 20, 0.8, 8, WHITE);
  limas(roofs, f.x(0, 15), f.z(0, 15), Math.PI / 2, 22, 10, 6.8, 2.6);
  for (let lx = -9; lx <= 9; lx += 3.6) f.cylinder(lx, 3, 18.4, 0.38, 6, WHITE);
  f.box(0, 0, 15, 22, 0.5, 9, STONE);
}

function mosque(b: Building, kit: Kit, walls: Soup, roofs: Soup, signs: Signs) {
  building({ ...b, height: 9 }, { wall: WHITE, accent: '#2e7d5b', roof: '#2e7d5b', flat: true }, walls, roofs, kit);
  kit.cylinder(b.x, 12, b.z, 13, 6, WHITE);
  kit.sphere(b.x, 15, b.z, 13, 11, 13, '#3c9a72');
  kit.cylinder(b.x, 27.5, b.z, 0.3, 4, GOLD);
  kit.sphere(b.x, 29.6, b.z, 1, 1, 1, GOLD);
  for (const [dx, dz] of [[-20, -18], [20, -18], [-20, 18], [20, 18]] as const)
    kit.sphere(b.x + dx, 9.5, b.z + dz, 4, 3.6, 4, '#3c9a72');
  const mx = b.x - 32, mz = b.z + 24;
  kit.cylinder(mx, 20, mz, 2, 40, WHITE);
  for (const y of [14, 27, 38]) kit.cylinder(mx, y, mz, 2.9, 0.8, '#2e7d5b');
  kit.sphere(mx, 41, mz, 2.6, 3, 2.6, '#3c9a72');
  kit.cylinder(mx, 45, mz, 0.18, 3, GOLD);
  const face = kit.frontage(b.ring, 20);
  if (face) signs.add(['MASJID RADEN PATAH'], face.x + Math.sin(face.yaw) * 0.8, 7.4,
    face.z + Math.cos(face.yaw) * 0.8, face.yaw, 18, 2.4, '#1e6a4b');
}

function mall(kit: Kit, walls: Soup, roofs: Soup, signs: Signs) {
  const style = { wall: '#f0dfc0', accent: '#b9432c', roof: '#b9432c', flat: true };
  for (const b of kit.find(/^Transmart/)) {
    building({ ...b, height: 15 }, style, walls, roofs, kit);
    const face = kit.frontage(b.ring, 20);
    if (face) signs.add(['TRANSMART'], face.x + Math.sin(face.yaw) * 0.9, 11.5, face.z + Math.cos(face.yaw) * 0.9,
      face.yaw, 22, 4, '#c8202c');
  }
  for (const b of kit.find(/^Malang Town Square/)) {
    building({ ...b, height: 18 }, style, walls, roofs, kit);
    const face = kit.frontage(b.ring, 60);
    if (!face) continue;
    const f = frame(kit, face.x, face.z, face.yaw);
    const half = face.width / 2;
    // Arcade with shopfronts and a red fascia along the whole street front.
    for (let lx = -half + 4; lx <= half - 4; lx += 8) {
      f.box(lx, 3, 3.2, 0.8, 6, 0.8, WHITE);
      f.box(lx + 4, 2.6, 0.6, 6.6, 4.6, 0.3, GLASS);
      f.glow(lx + 4, 4.3, 0.8, 5.4, 0.6, 0.1, (lx / 8) % 2 ? '#ffd27a' : '#8fd8ff');
    }
    f.box(0, 6.2, 2, face.width, 1, 4.4, '#b9432c');
    // Central glass entrance inside a tall orange portal.
    f.box(0, 13, 1.2, 30, 13, 1.4, GLASS);
    for (let lx = -12; lx <= 12; lx += 4) f.box(lx, 13, 2, 0.25, 13, 0.3, '#cfe1e8');
    for (const y of [10, 13.5, 17]) f.box(0, y, 2, 30, 0.25, 0.3, '#cfe1e8');
    for (const lx of [-16.5, 16.5]) f.box(lx, 11.5, 1.6, 4, 23, 3, '#d9692b');
    f.box(0, 21.4, 1.6, 37, 3.4, 3, '#d9692b');
    signs.add(['MATOS'], f.x(0, 3.2), 21.4, f.z(0, 3.2), f.yaw, 17, 3.2, '#d9692b');
    signs.add(['MALANG TOWN SQUARE'], f.x(0, 4.45), 6.2, f.z(0, 4.45), f.yaw, 24, 1.7, '#8f2f20', '#ffe7b0');
    for (const lx of [-42, 42]) signs.add(['MATOS', 'MALANG TOWN SQUARE'], f.x(lx, 0.9), 12.5, f.z(lx, 0.9),
      f.yaw, 17, 7, WHITE, '#b9432c');
    for (const lx of [-28, 28]) signs.add(['CINEMA XXI'], f.x(lx, 0.9), 9.3, f.z(lx, 0.9), f.yaw, 11, 2.2, '#111111', GOLD);
  }
}

/** Totem at the Matos forecourt, readable by drivers coming from the east. */
function mallTotem(kit: Kit, signs: Signs) {
  const p = kit.at(2640, 14.5), back = kit.at(2628, 14.5);
  const yaw = Math.atan2(back.x - p.x, back.z - p.z);
  const f = frame(kit, p.x, p.z, yaw);
  f.box(0, 4.5, -0.3, 4.4, 9, 0.5, '#d9692b');
  signs.add(['MATOS', 'MALANG TOWN SQUARE'], f.x(0, 0), 7.3, f.z(0, 0), yaw, 4, 2.6, WHITE, '#b9432c');
  for (const [i, shop] of ['HYPERMART', 'CINEMA XXI', 'GRAMEDIA', 'FOOD COURT'].entries())
    signs.add([shop], f.x(0, 0), 5.3 - i * 1.15, f.z(0, 0), yaw, 3.8, 1, NAVY, WHITE);
}

/** Arch over the lap where it turns off Jalan Veteran into campus, short of the start-straight stands. */
function gate(kit: Kit, roofs: Soup, signs: Signs, s: number) {
  const p = kit.at(s);
  const ahead = kit.at(s + 6);
  const travel = Math.atan2(ahead.x - p.x, ahead.z - p.z);
  const f = frame(kit, p.x, p.z, travel + Math.PI); // front greets the approaching driver
  for (const side of [-1, 1]) {
    f.box(side * 11.6, 1.2, 0, 3.6, 2.4, 3.6, NAVY);
    f.box(side * 11.6, 7.2, 0, 2.8, 9.6, 2.8, CREAM);
    f.box(side * 11.6, 6, 0, 3.1, 0.5, 3.1, TILE);
    f.box(side * 11.6, 13.4, 0, 3.6, 0.8, 3.6, GOLD);
    limas(roofs, f.x(side * 11.6, 0), f.z(side * 11.6, 0), f.yaw, 4.6, 4.6, 13.8, 3);
    // Wing walls with the gate's name.
    f.box(side * 17.2, 1.7, 0, 8, 3.4, 1, CREAM);
    f.box(side * 17.2, 3.6, 0, 8.4, 0.5, 1.4, TILE);
    f.glow(side * 9.95, 5, 0, 0.5, 0.9, 0.5, '#ffd27a');
  }
  f.box(0, 9.3, 0, 20.4, 3.2, 1.6, NAVY);
  f.box(0, 7.55, 0, 20.4, 0.4, 2, GOLD);
  f.box(0, 11.15, 0, 20.4, 0.5, 2.2, GOLD);
  limas(roofs, p.x, p.z, f.yaw, 21, 4.4, 11.4, 2.4);
  for (const face of [1, -1]) {
    const yaw = f.yaw + (face > 0 ? 0 : Math.PI);
    signs.add(['UNIVERSITAS BRAWIJAYA'], f.x(0, face * 0.85), 9.35, f.z(0, face * 0.85), yaw, 18.5, 2.6, NAVY, GOLD);
  }
  signs.add(['GERBANG VETERAN'], f.x(17.2, 0.55), 2, f.z(17.2, 0.55), f.yaw, 7, 1.3, CREAM, NAVY);
  signs.add(['JOIN UB, BE THE BEST'], f.x(-17.2, 0.55), 2, f.z(-17.2, 0.55), f.yaw, 7, 1.3, CREAM, NAVY);
}

/** The real Veteran gate mouth sits on a side road off the lap, plus its name wall. */
function sideGate(kit: Kit, signs: Signs) {
  const x = -57, z = 68;
  for (const dx of [-15, 15]) {
    kit.box(x + dx, 5, z, 2.6, 10, 2.6, CREAM);
    kit.box(x + dx, 1, z, 3.2, 2, 3.2, NAVY);
    kit.box(x + dx, 10.3, z, 3.4, 0.7, 3.4, TILE);
  }
  kit.box(x, 8.3, z, 30, 2.4, 1.2, NAVY);
  kit.box(x, 9.7, z, 31, 0.4, 1.8, GOLD);
  signs.add(['UNIVERSITAS BRAWIJAYA'], x, 8.3, z + 0.65, 0, 22, 2, NAVY, GOLD);
  signs.add(['UNIVERSITAS BRAWIJAYA'], x + 16.35, 7.5, z, Math.PI / 2, 2.6, 2.6, NAVY, GOLD);
  const p = kit.at(2948, 14.5);
  if (kit.clear(p.x, p.z, 1)) {
    const yaw = Math.atan2(kit.at(2918).x - p.x, kit.at(2918).z - p.z);
    const f = frame(kit, p.x, p.z, yaw);
    for (const lx of [-3.5, 3.5]) f.box(lx, 2.2, -0.45, 0.8, 4.4, 0.8, CREAM);
    f.box(0, 5.4, -0.45, 9.4, 3, 0.7, CREAM);
    f.box(0, 7.05, -0.45, 9.8, 0.35, 1.1, TILE);
    signs.add(['UNIVERSITAS BRAWIJAYA', 'GERBANG VETERAN'], f.x(0, 0), 5.4, f.z(0, 0), yaw, 8.8, 2.5, NAVY, GOLD);
  }
}

function bundaran(kit: Kit, signs: Signs) {
  const { x, z } = BUNDARAN;
  const r = Math.min(12, kit.distanceToTrack(x, z) - 9.2);
  if (r < 6) return;
  kit.cylinder(x, 0.1, z, r, 0.6, '#d8d2c4');
  kit.cylinder(x, 0.25, z, r - 0.7, 0.5, '#4f8a42');
  kit.cylinder(x, 0.55, z, r * 0.55, 0.45, STONE);
  kit.cylinder(x, 0.72, z, r * 0.5, 0.2, '#4ca7c4');
  kit.box(x, 1.5, z, 4.4, 2, 4.4, NAVY);
  kit.box(x, 2.7, z, 3.4, 0.5, 3.4, GOLD);
  // Tugu: four white blades lean together under a golden emblem and flame.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    kit.box(x + Math.sin(a) * 1.15, 9, z + Math.cos(a) * 1.15, 0.9, 13, 0.55, WHITE, a, -0.075);
  }
  kit.cylinder(x, 15.8, z, 1.5, 0.45, GOLD);
  kit.sphere(x, 17.2, z, 1.25, 1.4, 1.25, GOLD);
  kit.cone(x, 19.6, z, 0.7, 2.6, '#f08a2c');
  for (const yaw of [0, -Math.PI / 2])
    signs.add(['UB', 'BRAWIJAYA'], x + Math.sin(yaw) * 2.25, 1.55, z + Math.cos(yaw) * 2.25, yaw, 3.4, 1.7, NAVY, GOLD);
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI * 2 / 14;
    kit.sphere(x + Math.cos(a) * (r - 1.6), 0.8, z + Math.sin(a) * (r - 1.6), 0.7, 0.6, 0.7, i % 2 ? '#d94a62' : '#e8c23c');
    if (i % 2) kit.cylinder(x + Math.cos(a) * r * 0.42, 1.5, z + Math.sin(a) * r * 0.42, 0.09, 1.6, '#cfeaf2');
  }
}

/** Lawn under the campus, the Rektorat field, flag and royal palms. */
function grounds(kit: Kit, soup: Soup) {
  const fill = (ring: Ring, y: number, color: string) => {
    const points = ring.map(([x, z]) => new THREE.Vector2(x, z));
    for (const face of THREE.ShapeUtils.triangulateShape(points, []))
      soup.tri(color, face.reverse().map(i => [ring[i]![0], y, ring[i]![1]]));
  };
  fill(CAMPUS, -0.39, '#668a48');
  fill(LAPANGAN, -0.2, '#5c9440');
  LAPANGAN.forEach(([ax, az], i) => {
    const [bx, bz] = LAPANGAN[(i + 1) % LAPANGAN.length]!;
    const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
    kit.box((ax + bx) / 2, -0.1, (az + bz) / 2, len, 0.3, 1.6, '#d5cbb6', yaw);
    for (let t = 6; t < len; t += 13) palm(kit, ax + (bx - ax) * t / len, az + (bz - az) * t / len);
  });
  kit.cylinder(-270, 8, -276, 0.18, 16, '#d9dde0');
  kit.box(-270, 15.2, -277.8, 0.1, 1.2, 3.4, '#d8232f');
  kit.box(-270, 14, -277.8, 0.1, 1.2, 3.4, WHITE);
}

function palm(kit: Kit, x: number, z: number) {
  if (!kit.clear(x, z, 2)) return;
  kit.cylinder(x, 4, z, 0.25, 8.4, '#b7ad98');
  kit.cylinder(x, 8.6, z, 0.2, 1.4, '#5f8c3a');
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + x;
    kit.box(x + Math.sin(a) * 1.5, 9.1, z + Math.cos(a) * 1.5, 0.7, 0.1, 3.2, i % 2 ? '#3f7a34' : '#4f8a3a', a, 0.33);
  }
}

/** Shady rain trees filling the gaps between faculty buildings. */
function campusTrees(kit: Kit) {
  const spots: [number, number, number][] = [];
  for (let gx = -425; gx < 100; gx += 12.5) for (let gz = -640; gz < 120; gz += 12.5) {
    const x = gx + random() * 8, z = gz + random() * 8, size = 0.75 + random() * 0.55;
    if (!inRing(CAMPUS, x, z) || inRing(LAPANGAN, x, z) || !kit.clear(x, z, 9)) continue;
    if (x > -78 && x < -36 && z > 50) continue; // side gate
    if (Math.hypot(x - BUNDARAN.x, z - BUNDARAN.z) < 30) continue;
    // Keep the Rektorat and the name walls open.
    if (x > -345 && x < -284 && z > -315 && z < -238) continue;
    if (kit.city.buildings.some(([, ring]) => inRing(ring, x, z)
      || ring.some((p, i) => segment(x, z, p, ring[(i + 1) % ring.length]!) < 5))) continue;
    if (kit.city.roads.some(([w, path]) => path.some((p, i) => i > 0 && segment(x, z, path[i - 1]!, p) < w / 2 + 2.5))) continue;
    spots.push([x, z, size]);
  }
  const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 6), canopyMaterial(), spots.length * 5);
  const dummy = new THREE.Object3D();
  const tones = ['#3d6436', '#4f7a3c', '#648a40', '#456f42', '#7c9446'].map(c => new THREE.Color(c));
  spots.forEach(([x, z, size], i) => {
    kit.cylinder(x, 2 * size, z, 0.3 * size, 4.6 * size, '#5b4a37');
    for (let k = 0; k < 5; k++) {
      const a = i * 2.39 + k * 1.26, r = k === 4 ? 0 : 2.6 * size;
      dummy.position.set(x + r * Math.cos(a), (k === 4 ? 7.4 : 5.6) * size, z + r * Math.sin(a));
      // The crown cap lies flat so trees still read from above.
      dummy.rotation.set(k === 4 ? -Math.PI / 2 : 0.2, k === 4 ? 0 : a, 0.1);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      leaves.setMatrixAt(i * 5 + k, dummy.matrix);
      leaves.setColorAt(i * 5 + k, tones[(i + (k === 4 ? 2 : 0)) % tones.length]!);
    }
  });
  leaves.receiveShadow = true;
  kit.root.add(leaves);
}

/** Faculty boards on poles above the barriers, since most faculties sit well back. */
function plangs(kit: Kit, signs: Signs) {
  const entries: [number, number, string, string, string][] = [
    [62, -1, 'FAKULTAS KEDOKTERAN', 'FK · UB', '#24583a'],
    [128, 1, 'FILKOM', 'FAKULTAS ILMU KOMPUTER', NAVY],
    [222, 1, 'FTAB', 'TEKNOLOGI PERTANIAN', '#9a5222'],
    [392, -1, 'FAKULTAS HUKUM', 'GEDUNG WIDYALOKA', '#6d1b24'],
    [430, 1, 'FEB', 'EKONOMI DAN BISNIS', '#70471f'],
    [578, -1, 'FIA', 'ILMU ADMINISTRASI', '#6d2723'],
    [2835, -1, 'FIB', 'FAKULTAS ILMU BUDAYA', '#6b2b52'],
    [3080, 1, 'FKG', 'KEDOKTERAN GIGI', '#24583a'],
  ];
  for (const [s, side, title, subtitle, color] of entries) {
    const p = kit.at(s, side * 11.8), back = kit.at(s - 30, 0);
    if (!kit.clear(p.x, p.z, 0.5)) continue;
    // Angled towards the driver rather than straight across the road.
    const yaw = Math.atan2(back.x - p.x, back.z - p.z);
    const f = frame(kit, p.x, p.z, yaw);
    f.cylinder(0, 3.2, -0.2, 0.14, 6.4, '#59636b');
    f.box(0, 7.3, -0.12, 5.3, 2.1, 0.16, CREAM);
    signs.add([title, subtitle], f.x(0, 0), 7.3, f.z(0, 0), yaw, 5, 1.9, color);
  }
}

/** Umbul-umbul along the campus road and two spanduk high over the lap. */
function banners(kit: Kit, signs: Signs) {
  for (let s = 30, i = 0; s < 660; s += 27, i++) {
    const side = i % 2 ? 1 : -1;
    const p = kit.at(s, side * 10.7);
    if (!kit.clear(p.x, p.z, 0.8)) continue;
    const yaw = p.yaw + Math.PI;
    kit.cylinder(p.x, 3.6, p.z, 0.07, 7.2, '#d9dde0');
    const bg = i % 3 ? NAVY : GOLD;
    signs.add(['UB'], p.x - side * Math.cos(yaw) * 0.6, 6, p.z + side * Math.sin(yaw) * 0.6, yaw, 1.15, 1.6, bg, i % 3 ? GOLD : NAVY);
    kit.box(p.x - side * Math.cos(yaw) * 0.6, 3.9, p.z + side * Math.sin(yaw) * 0.6, 1.15, 2.4, 0.06, bg, yaw);
  }
  const spanduk: [number, string, string, string][] = [
    [175, 'SELAMAT DATANG MAHASISWA BARU', NAVY, WHITE],
    [2790, 'DIES NATALIS UNIVERSITAS BRAWIJAYA', '#f1c84c', NAVY],
  ];
  for (const [s, text, bg, fg] of spanduk) {
    const p = kit.at(s);
    for (const side of [-1, 1]) {
      const q = kit.at(s, side * 10.4);
      kit.cylinder(q.x, 4, q.z, 0.13, 8, '#59636b');
    }
    kit.box(p.x, 7.95, p.z, 20.8, 0.08, 0.08, '#59636b', p.yaw);
    signs.add([text], p.x, 7.1, p.z, p.yaw + Math.PI, 16, 1.5, bg, fg);
  }
}

function person(kit: Kit, x: number, z: number, shirt: string) {
  kit.box(x, 0.4, z, 0.34, 0.85, 0.26, '#2b3447');
  kit.box(x, 1.15, z, 0.5, 0.7, 0.32, shirt);
  kit.sphere(x, 1.72, z, 0.19, 0.21, 0.19, '#b47a52');
}

function motorbike(f: ReturnType<typeof frame>, lx: number, color: string) {
  for (const lz of [-0.65, 0.65]) f.cylinder(lx, 0.34, lz, 0.33, 0.18, '#17191c', 0, Math.PI / 2);
  f.box(lx, 0.62, 0, 0.34, 0.34, 1.2, color);
  f.box(lx, 0.85, -0.25, 0.28, 0.14, 0.75, '#22252a');
  f.box(lx, 1, 0.6, 0.62, 0.09, 0.09, '#2a2e33');
  f.box(lx, 0.8, 0.62, 0.24, 0.45, 0.14, color);
}

/** Warung, fotokopi, kos, parked motorbikes, angkot shelters and students. */
function streetLife(kit: Kit, signs: Signs) {
  const shops: [string, string, string][] = [
    ['WARUNG BU SRI', '#f1c84c', '#3a1f10'], ['FOTOKOPI & JILID', '#1d5fa8', WHITE],
    ['BAKSO MALANG', '#b52c27', WHITE], ['NASI PECEL', '#24683f', '#fff0c2'],
    ['KOS PUTRI', '#f4f1e8', '#7c2f62'], ['AYAM GEPREK', '#e2572a', WHITE],
    ['PRINT · SKRIPSI', '#111b2e', GOLD], ['ES TEH JUMBO', '#4ca7c4', '#102a36'],
  ];
  const shirts = ['#1f4e8c', '#f0e9d8', '#b9432c', '#33405a', '#d99a2b', '#3f7a56'];
  const occupied = (x: number, z: number) =>
    kit.city.buildings.some(([, ring]) => inRing(ring, x, z)
      || ring.some((p, i) => segment(x, z, p, ring[(i + 1) % ring.length]!) < 2.5));
  let n = 0;
  // Penanggungan, Jalan Bogor and the whole Jalan Veteran run.
  for (let s = 760; s < 3160; s += 17) {
    for (const side of [-1, 1]) {
      n++;
      const dense = s > 2350;
      if (!dense && (n % 3 !== 0)) continue;
      if (Math.abs(s - 2640) < 14 || Math.abs(s - 2948) < 16 || Math.abs(s - 2835) < 9 || Math.abs(s - 3090) < 9) continue;
      const p = kit.at(s, side * 15.6);
      const yaw = Math.atan2(p.x - kit.at(s).x, p.z - kit.at(s).z) + Math.PI;
      const f = frame(kit, p.x, p.z, yaw);
      if (!kit.clear(p.x, p.z, 2.8) || occupied(p.x, p.z) || occupied(f.x(-2.4, 0), f.z(-2.4, 0))
        || occupied(f.x(2.4, 0), f.z(2.4, 0))) continue;
      const kind = n % 7;
      if (kind === 2 || kind === 5) {
        for (let i = 0; i < 6; i++) motorbike(f, -2.5 + i, ['#b52c27', '#1c3f8c', '#1e2024', '#d8d8d4'][(i + n) % 4]!);
        person(kit, f.x(3.6, 0.6), f.z(3.6, 0.6), shirts[n % 6]!);
      } else if (kind === 4 && dense) {
        // Angkot shelter with one of Malang's blue angkot waiting beside it.
        for (const lx of [-2, 2]) f.cylinder(lx, 1.4, -0.9, 0.09, 2.8, '#3c4a57');
        f.box(0, 2.85, -0.4, 5, 0.16, 2.2, NAVY);
        f.box(0, 0.55, -0.8, 3.6, 0.12, 0.5, '#8a6a45');
        signs.add(['HALTE ANGKOT'], f.x(0, 0.72), 2.55, f.z(0, 0.72), yaw, 4, 0.55, WHITE, NAVY);
        person(kit, f.x(-0.9, -0.3), f.z(-0.9, -0.3), shirts[n % 6]!);
        person(kit, f.x(0.7, -0.4), f.z(0.7, -0.4), shirts[(n + 2) % 6]!);
        // Parked on the kerb side of the shelter, lateral 13.6.
        f.box(0, 1.05, 2, 4.4, 1.3, 1.7, '#2374c6');
        f.box(0, 1.95, 2, 3.7, 0.6, 1.64, '#1b2c3c');
        f.box(0, 2.32, 2, 3.8, 0.16, 1.7, '#2374c6');
        f.box(0, 1.25, 2.86, 4.4, 0.18, 0.04, WHITE);
        for (const lx of [-1.45, 1.45]) f.cylinder(lx, 0.42, 2, 0.42, 1.8, '#17191c', Math.PI / 2);
        signs.add(['AL · ARJOSARI'], f.x(0, 2.9), 0.95, f.z(0, 2.9), yaw, 2.4, 0.42, WHITE, NAVY);
      } else {
        const [name, bg, fg] = shops[n % shops.length]!;
        f.box(0, 1.35, -1.1, 4.4, 2.7, 0.2, '#d8c9a8');
        for (const lx of [-2.1, 2.1]) f.box(lx, 1.35, 0.1, 0.14, 2.7, 0.14, '#6b4a30');
        f.box(0, 0.5, 0.1, 4, 1, 0.7, '#8a5c3a');
        f.box(0, 1.06, 0.12, 4.2, 0.1, 0.9, '#c9a878');
        for (let i = -3; i <= 3; i++) f.box(i * 0.5, 1.3, 0.05, 0.3, 0.38, 0.3, shirts[(i + 3 + n) % 6]!);
        for (let i = 0; i < 9; i++) f.box(-2 + i * 0.5, 2.55, 0.55, 0.5, 0.1, 1.3, i % 2 ? '#f0e9d8' : bg);
        f.box(0, 2.82, -0.45, 4.6, 0.14, 1.5, TILE);
        signs.add([name], f.x(0, 0.35), 3.35, f.z(0, 0.35), yaw, 4.4, 0.9, bg, fg);
        f.glow(0, 2.38, -0.2, 0.3, 0.2, 0.3, '#ffd27a');
        person(kit, f.x(1.2, 1.1), f.z(1.2, 1.1), shirts[(n + 1) % 6]!);
      }
    }
  }
}

/** Arjuno, Kawi and Semeru. They ride with the camera so they stay on the horizon. */
function mountains(root: THREE.Group) {
  const xyz: number[] = [], rgba: number[] = [];
  // bearing (degrees from north), height, base radius, summit half-width, tint
  const peaks: [number, number, number, number, number][] = [
    [318, 118, 190, 14, 0.78], [336, 168, 250, 10, 1], // Welirang, Arjuno
    [246, 112, 270, 70, 0.9], [268, 96, 200, 30, 0.82], // Butak, Kawi
    [118, 158, 215, 9, 0.95], // Semeru
    [70, 70, 300, 120, 0.7], // Tengger ridge
  ];
  const sides = 18;
  for (const [bearing, height, radius, top, tone] of peaks) {
    const a = bearing * Math.PI / 180, cx = Math.sin(a) * 790, cz = -Math.cos(a) * 790;
    const rings = [[radius, 0], [radius * 0.56, height * 0.36], [radius * 0.24 + top * 0.5, height * 0.72], [top, height]];
    const point = (ring: number, i: number) => {
      const [r, h] = rings[ring]!, t = (i % sides) / sides * Math.PI * 2;
      const jag = ring ? 1 + 0.16 * Math.sin((i % sides) * 5.3 + bearing + ring) : 1;
      return [cx + Math.cos(t) * r! * jag, h! + (ring ? 5 * Math.sin((i % sides) * 3.1 + bearing) : 0), cz + Math.sin(t) * r! * jag];
    };
    const push = (ring: number, i: number) => {
      const p = point(ring, i);
      xyz.push(...p as [number, number, number]);
      const shade = tone * (0.86 + 0.2 * ((i % 3) / 2));
      rgba.push(shade, shade, shade, Math.min(1, 0.25 + p[1]! / height));
    };
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < sides; i++) {
      push(ring, i); push(ring + 1, i); push(ring + 1, i + 1);
      push(ring, i); push(ring + 1, i + 1); push(ring, i + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(geo, material);
  const blue = new THREE.Color('#44618f');
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (_renderer, scene, camera) => {
    mesh.matrixWorld.makeTranslation(camera.position.x, -4, camera.position.z);
    if (scene.fog) material.color.copy(scene.fog.color).lerp(blue, 0.72);
  };
  root.add(mesh);
}

export const VETERAN: Dressing = {
  replaces: REPLACED,
  build(kit) {
    seed = 4127;
    const walls = new Soup(), roofs = new Soup(), lawn = new Soup(), signs = new Signs();
    for (const b of kit.find(REPLACED)) {
      if (/^(Malang Town Square|Transmart)/.test(b.name)) continue;
      if (/^Masjid Raden/.test(b.name)) mosque(b, kit, walls, roofs, signs);
      else {
        building(b, styleOf(b.name), walls, roofs, kit);
        const face = b.height >= 14 ? kit.frontage(b.ring, 14) : null;
        if (face && face.distance < 70) {
          const name = b.name.replace(/^FAkultas/, 'Fakultas').replace(/ Gedung.*$/, '').toUpperCase();
          signs.add([name], face.x + Math.sin(face.yaw) * 0.75, Math.min(11, b.height - 2),
            face.z + Math.cos(face.yaw) * 0.75, face.yaw, Math.min(14, face.width * 0.8), 1.8, styleOf(b.name).accent);
        }
      }
    }
    mall(kit, walls, roofs, signs);
    mallTotem(kit, signs);
    rektorat(kit, walls, roofs, signs);
    gate(kit, roofs, signs, 3224);
    sideGate(kit, signs);
    bundaran(kit, signs);
    grounds(kit, lawn);
    campusTrees(kit);
    plangs(kit, signs);
    banners(kit, signs);
    streetLife(kit, signs);
    mountains(kit.root);

    const facade = facadeMaterial();
    facade.side = THREE.DoubleSide;
    const wall = walls.mesh(facade);
    const roof = roofs.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    const ground = lawn.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    wall.castShadow = wall.receiveShadow = roof.castShadow = roof.receiveShadow = ground.receiveShadow = true;
    kit.root.add(wall, roof, ground);
    signs.flush(kit.root);
  },
};
