import * as THREE from 'three';
import type { Dressing, Kit, Ring } from '../kit';

// Named footprints redrawn here. Shops are rebuilt set back from the kerb so the promenade reads wide.
// [OSM name that finds the footprint, fictional name shown on the board]. Names are invented; no real brands.
const SHOPS: [string, string][] = [
  ['Batik & Kerajinan Asia', 'Batik & Kerajinan Nusa'],
  ['Fancy Leather Art', 'Fancy Leather Nusantara'],
  ['Pusat Batik Puri Iviola', 'Pusat Batik Puri Sekar'],
  ['Nadzar "Pasar Seni"', 'Pasar Seni Lestari'],
  ['Pramatya "Toko Batik"', 'Toko Batik Anjani'],
  ['Pusat Kosmetik Mutiara', 'Pusat Kosmetik Melati'],
  ['Indomaret', 'Toko Serba Ada Makmur'],
  ['Batik Borobudur', 'Batik Candi Kencana'],
  ['Batik Corona', 'Batik Cahaya Mentari'],
  ['Jogja Library Center', 'Pusat Buku Cakra'],
  ['Radjo batik', 'Batik Ratu Laras'],
  ['Suryadinata Exclusive Batik', 'Batik Eksklusif Ratna'],
  ['Batik Sekar dan Roro', 'Batik Sekar Kinanti'],
  ['Subur Souvenir', 'Sejahtera Souvenir'],
  ['Maruti Batik', 'Batik Maruta'],
  ['Batik Roebini', 'Batik Rubiyanti'],
  ['BMT Beringharjo', 'Koperasi Mitra Beringharjo'],
  ['Bakpia pathok 145', 'Bakpia Pathok Mekar Sari'],
  ['Malioboro Batik, Kemuning Batik, Ciamis Art & Souvenir Shop', 'Batik Kencana Ayu & Souvenir'],
  ['OVJ "Oblong Van Jogja"', 'Kedai Souvenir Kraton'],
  ['Alfamart', 'Minimarket Sejahtera'],
  ['Circle K', 'Minimarket Kilat'],
  ['Apeco', 'Toko Ayu Permata'],
  ['Raditya', 'Toko Anindya'],
  ['Citra Batik', 'Batik Dewi Lestari'],
  ['KFC', 'Ayam Goreng Mbok Wati'],
  ['intrastour', 'Biro Wisata Nusantara'],
  ['Kawedar', 'Toko Kenanga'],
  ['Ramayana', 'Toko Serbaguna Wijaya'],
  ['Kimia Farma', 'Apotek Sehat Sentosa'],
  ['Sari Ilmu', 'Toko Sari Pustaka'],
  ['Citra', 'Toko Cahaya'],
  ['Modern', 'Toko Modern'],
  ['REI', 'Toko Outdoor Rimba'],
  ['adikusumo', 'Batik Adinugroho'],
  ['Toko "Liman"', 'Toko Permai'],
  ['Toko "Jogja Batik"', 'Toko Batik Kraton'],
  ['Toko "Mac Mohan"', 'Toko Maju Jaya'],
  ['Batik Danar hadi', 'Batik Tirta Hadi'],
  ['Toko "Dewi Ayu" Batik', 'Toko Batik Dewi Kinanti'],
  ['Batik Keris', 'Batik Pusaka Emas'],
  ['Nam Hien', 'Toko Harum Kenanga'],
  ['Toko Sepatu Italy', 'Toko Sepatu Prima'],
  ['Rocket Shop', 'Toko Kilat Bintang'],
  ['Toko Obat "Sumber Husodo"', 'Toko Obat Sumber Sehat'],
  ['Dunkin\'', 'Kedai Donat Manis'],
  ['Istana Sari Batik', 'Pusat Batik Istana Ayu'],
  ['Mac Mohan', 'Toko Sumber Makmur'],
  ['Mirota Gallery', 'Galeri Souvenir Nusantara'],
  ['MJ Store', 'Toko Mekar Jaya'],
];
const SHOP_KEYS = SHOPS.map(([osm]) => osm);
const SHOP_SIGN = new Map(SHOPS);
const REBUILT = [
  'Plaza Malioboro', 'Pasar Sore Malioboro', 'Gedung Agung', 'Kantor Pos Besar Yogyakarta', 'Bank Indonesia',
  'De Javasche Bank Jogjakarta', 'Monument Serangan Oemoem 1 Maret',
];
const exact = (names: string[]) =>
  new RegExp('^(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$');

const GREEN = '#173f33', TEAK = '#8a5530', IRON = '#1d2a28', STONE = '#b9b5ab', WHITE = '#ece8da',
  CREAM = '#e8d8b4', GOLD = '#d9a93c', TILE = '#a8482f', TILE_DARK = '#7d3b2b', PAVE = '#8b857b', LEAF = '#3f6b34';
const WALLS = ['#eadcbb', '#f0ebdd', '#dcae66', '#a8b99a', '#c98a66', '#9db2ba', '#e3c3a3'];
const AWNINGS = ['#9c3b2e', '#2f6150', '#c8892f', '#2e4868', '#7a4a2a'];
const SIGN_INK = [['#5a2318', '#ffe7b0'], ['#12463a', '#fff4d6'], ['#f4e7c6', '#5a2318'], ['#1d2f4f', '#ffd97a'], ['#7a1f26', '#fff0d0']] as const;

type V3 = [number, number, number];
type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;
type Cell = { page: number; x: number; y: number; w: number; h: number };

/** All lettering and cloth patterns share 1024px pages, so dozens of signs cost two or three draw calls. */
class Atlas {
  private pages: { g: CanvasRenderingContext2D; canvas: HTMLCanvasElement; xyz: number[]; uv: number[] }[] = [];
  private cells = new Map<string, Cell>();
  private x = 0;
  private y = 0;
  private row = 0;

  private page() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    this.pages.push({ canvas, g: canvas.getContext('2d')!, xyz: [], uv: [] });
    this.x = this.y = this.row = 0;
  }

  cell(key: string, w: number, h: number, paint: Paint): Cell {
    let c = this.cells.get(key);
    if (c) return c;
    if (!this.pages.length) this.page();
    if (this.x + w > 1024) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    if (this.y + h > 1024) this.page();
    c = { page: this.pages.length - 1, x: this.x, y: this.y, w, h };
    const { g } = this.pages[c.page]!;
    g.save(); g.translate(c.x, c.y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    paint(g, w, h);
    g.restore();
    this.x += w + 4; this.row = Math.max(this.row, h);
    this.cells.set(key, c);
    return c;
  }

  /** Upright quad centred at p whose face points along yaw. */
  quad(c: Cell, p: V3, yaw: number, width: number, height: number) {
    const page = this.pages[c.page]!;
    const rx = Math.cos(yaw) * width / 2, rz = -Math.sin(yaw) * width / 2, hy = height / 2;
    const u0 = c.x / 1024, u1 = (c.x + c.w) / 1024, v0 = 1 - (c.y + c.h) / 1024, v1 = 1 - c.y / 1024;
    const a: V3 = [p[0] - rx, p[1] - hy, p[2] - rz], b: V3 = [p[0] + rx, p[1] - hy, p[2] + rz];
    const d: V3 = [p[0] - rx, p[1] + hy, p[2] - rz], e: V3 = [p[0] + rx, p[1] + hy, p[2] + rz];
    page.xyz.push(...a, ...b, ...e, ...a, ...e, ...d);
    page.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }

  flush(root: THREE.Group) {
    for (const { canvas, xyz, uv } of this.pages) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      root.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, color: '#e4e0d8', alphaTest: 0.5 })));
    }
  }
}

/** Sloped surfaces the box kit cannot make: tiled hip roofs and pediments. */
class Tris {
  private xyz: number[] = [];
  private uv: number[] = [];
  private rgb: number[] = [];

  tri(a: V3, b: V3, c: V3, color: string, uv: number[] = [0, 0, 0, 0, 0, 0]) {
    const col = new THREE.Color(color);
    this.xyz.push(...a, ...b, ...c);
    this.uv.push(...uv);
    for (let i = 0; i < 3; i++) this.rgb.push(col.r, col.g, col.b);
  }

  add(root: THREE.Group, map: THREE.Texture | null) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map, vertexColors: true, side: THREE.DoubleSide, roughness: 0.86,
    }));
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
}

function tileTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 64, 64);
  for (let row = 0; row < 4; row++) {
    g.fillStyle = '#8d8d8d'; g.fillRect(0, row * 16 + 13, 64, 3);
    g.fillStyle = '#b4b4b4';
    for (let x = (row % 2) * 8; x < 64; x += 16) g.fillRect(x, row * 16, 3, 13);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

/** Kawung: the four-petal court batik of Yogyakarta. */
function kawung(g: CanvasRenderingContext2D, w: number, h: number, size: number, ink: string) {
  g.fillStyle = ink;
  for (let x = 0; x <= w + size; x += size) for (let y = 0; y <= h + size; y += size)
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      const a = Math.PI / 4 + k * Math.PI / 2;
      g.ellipse(x + Math.cos(a) * size * .27, y + Math.sin(a) * size * .27, size * .25, size * .13, a, 0, Math.PI * 2);
      g.fill();
    }
}

function batik(kind: number): Paint {
  return (g, w, h) => {
    const [bg, ink] = [['#4a2614', '#e2b261'], ['#1d2b4f', '#d9d2bc'], ['#7c2430', '#f0c877'], ['#285244', '#e8d9a6']][kind % 4]!;
    g.fillStyle = bg!; g.fillRect(0, 0, w, h);
    if (kind % 2) {
      // Parang: repeating diagonal blades.
      g.strokeStyle = ink!; g.lineWidth = 7; g.lineCap = 'round';
      for (let x = -h; x < w + h; x += 26) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke();
        for (let y = 8; y < h; y += 26) { g.beginPath(); g.arc(x + y + 11, y, 5, 0, Math.PI * 2); g.stroke(); }
      }
    } else kawung(g, w, h, 32, ink!);
    g.fillStyle = ink!; g.fillRect(0, h - 14, w, 4); g.fillRect(0, 8, w, 4);
  };
}

/** Sign face: bordered board, one title and an optional smaller line. */
function board(title: string, sub: string, bg: string, fg: string, trim = false): Paint {
  return (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = Math.max(2, h * .035); g.strokeRect(h * .07, h * .07, w - h * .14, h * .86);
    if (trim) {
      g.save(); g.beginPath(); g.rect(h * .12, h * .76, w - h * .24, h * .14); g.clip();
      g.translate(0, h * .76); kawung(g, w, h * .14, h * .14, GOLD); g.restore();
    }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const line = (text: string, y: number, px: number) => {
      g.font = `bold ${px}px Georgia, "Times New Roman", serif`;
      g.fillText(text, w / 2, y, w - h * .3);
    };
    if (sub) { line(title, h * (trim ? .34 : .41), h * (trim ? .36 : .42)); line(sub, h * (trim ? .62 : .75), h * .2); }
    else line(title, h * (trim ? .43 : .52), h * .5);
  };
}

/** Gunungan, the wayang "mountain" that opens every Javanese story; transparent outside the leaf. */
const gunungan: Paint = (g, w, h) => {
  const leaf = (k: number, color: string) => {
    g.fillStyle = color; g.beginPath();
    g.moveTo(w / 2, h * (1 - k) * .9);
    g.bezierCurveTo(w * (.5 + .2 * k), h * .3, w * (.5 + .55 * k), h * .55, w * (.5 + .42 * k), h * (.55 + .4 * k));
    g.lineTo(w * (.5 - .42 * k), h * (.55 + .4 * k));
    g.bezierCurveTo(w * (.5 - .55 * k), h * .55, w * (.5 - .2 * k), h * .3, w / 2, h * (1 - k) * .9);
    g.fill();
  };
  leaf(1, GOLD); leaf(.86, '#5a2318'); leaf(.78, '#c8902c');
  g.fillStyle = '#1f4d3c'; g.fillRect(w * .46, h * .28, w * .08, h * .55);
  g.strokeStyle = '#1f4d3c'; g.lineWidth = w * .035;
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(w / 2, h * (.45 + i * .11));
    g.quadraticCurveTo(w * (.5 + s * .16), h * (.45 + i * .11), w * (.5 + s * (.13 + i * .05)), h * (.36 + i * .11)); g.stroke();
  }
};

function build(kit: Kit) {
  const atlas = new Atlas(), roofs = new Tris(), plaster = new Tris();
  const length = kit.spline.length;

  /** Local frame: +Z is where it faces, +X runs across. Everything authored once, placed anywhere. */
  function frame(x: number, z: number, yaw: number) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const p = (lx: number, y: number, lz: number): V3 => [x + lx * c + lz * s, y, z - lx * s + lz * c];
    const f = {
      p, yaw,
      box(lx: number, y: number, lz: number, w: number, h: number, d: number, color: string, turn = 0, pitch = 0, roll = 0) {
        const q = p(lx, y, lz);
        kit.box(q[0], y, q[2], w, h, d, color, yaw + turn, pitch, roll);
      },
      glow(lx: number, y: number, lz: number, w: number, h: number, d: number, color: string) {
        const q = p(lx, y, lz);
        kit.glow(q[0], y, q[2], w, h, d, color, yaw);
      },
      cyl(lx: number, y: number, lz: number, r: number, h: number, color: string, pitch = 0, roll = 0) {
        const q = p(lx, y, lz);
        kit.cylinder(q[0], y, q[2], r, h, color, yaw, pitch, roll);
      },
      cone(lx: number, y: number, lz: number, r: number, h: number, color: string) {
        const q = p(lx, y, lz);
        kit.cone(q[0], y, q[2], r, h, color, yaw);
      },
      ball(lx: number, y: number, lz: number, rx: number, ry: number, rz: number, color: string) {
        const q = p(lx, y, lz);
        kit.sphere(q[0], y, q[2], rx, ry, rz, color);
      },
      panel(cell: Cell, lx: number, y: number, lz: number, w: number, h: number, turn = 0) {
        atlas.quad(cell, p(lx, y, lz), yaw + turn, w, h);
      },
      /** Hip roof: eave rectangle w×d at y, narrowing to topW×topD after `rise`. */
      roof(lx: number, y: number, lz: number, w: number, d: number, topW: number, topD: number, rise: number, color: string) {
        const ring = (rw: number, rd: number, ry: number): V3[] =>
          [p(lx - rw / 2, ry, lz + rd / 2), p(lx + rw / 2, ry, lz + rd / 2), p(lx + rw / 2, ry, lz - rd / 2), p(lx - rw / 2, ry, lz - rd / 2)];
        const low = ring(w, d, y), high = ring(topW, topD, y + rise);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4, u = (i % 2 ? d : w) / 1.4, inset = (u - (i % 2 ? topD : topW) / 1.4) / 2;
          const v = Math.hypot(rise, ((i % 2 ? w - topW : d - topD)) / 2) / 1.4;
          roofs.tri(low[i]!, low[j]!, high[j]!, color, [0, 0, u, 0, u - inset, v]);
          roofs.tri(low[i]!, high[j]!, high[i]!, color, [0, 0, u - inset, v, inset, v]);
        }
        f.box(lx, y + rise + .06, lz, topW + .2, .16, topD + .2, TILE_DARK);
        f.box(lx, y - .06, lz, w, .14, d, '#5b3a26');
      },
      /** Two-tier joglo: broad skirt, then the steep central crown. */
      joglo(lx: number, y: number, lz: number, w: number, d: number, color = TILE) {
        const rise = Math.min(1.5, d * .18);
        f.roof(lx, y, lz, w, d, w * .56, d * .5, rise, color);
        f.roof(lx, y + rise + .25, lz, w * .6, d * .54, w * .22, .3, rise * 1.8, color);
        for (const side of [-1, 1]) f.cone(lx + side * w * .11, y + rise * 2.8 + .55, lz, .16, .6, GOLD);
      },
      pediment(lx: number, y: number, lz: number, w: number, h: number, color: string) {
        plaster.tri(p(lx - w / 2, y, lz), p(lx + w / 2, y, lz), p(lx, y + h, lz), color);
      },
      /** Round-headed opening, drawn just proud of a wall. */
      arch(lx: number, lz: number, base: number, w: number, h: number, color: string, trim = WHITE) {
        f.box(lx, base + h / 2, lz, w, h, .12, color);
        f.cyl(lx, base + h, lz - .02, w / 2 + .14, .1, trim, Math.PI / 2);
        f.cyl(lx, base + h, lz, w / 2, .12, color, Math.PI / 2);
      },
    };
    return f;
  }
  type Frame = ReturnType<typeof frame>;

  /** Frame beside the road at chainage s, facing it. side +1 is the driver's right (west on Malioboro). */
  const beside = (s: number, side: number, lateral: number) => {
    const p = kit.at(s, side * lateral);
    return frame(p.x, p.z, p.yaw + side * Math.PI / 2);
  };
  /** Yaw that faces a driver still approaching chainage s. */
  const oncoming = (s: number) => kit.at(s).yaw + Math.PI;

  const track: { x: number; z: number; tx: number; tz: number; s: number }[] = [];
  for (let s = 0; s < length; s += 2) {
    const { pos, tangent } = kit.spline.sample(s);
    track.push({ x: pos.x, z: pos.z, tx: tangent.x, tz: tangent.z, s });
  }
  /** Footprint extent in road coordinates: chainage range and distance from the centreline. */
  function roadBox(ring: Ring) {
    const cx = ring.reduce((a, q) => a + q[0], 0) / ring.length;
    const cz = ring.reduce((a, q) => a + q[1], 0) / ring.length;
    let near = track[0]!, best = Infinity;
    for (const t of track) { const d = (t.x - cx) ** 2 + (t.z - cz) ** 2; if (d < best) { best = d; near = t; } }
    const n = Math.hypot(near.tx, near.tz);
    const along = ring.map(([x, z]) => ((x - near.x) * near.tx + (z - near.z) * near.tz) / n);
    const across = ring.map(([x, z]) => ((x - near.x) * -near.tz + (z - near.z) * near.tx) / n);
    const side = Math.sign((cx - near.x) * -near.tz + (cz - near.z) * near.tx) || 1;
    const lat = across.map(a => a * side);
    return { s0: near.s + Math.min(...along), s1: near.s + Math.max(...along), side, inner: Math.min(...lat), outer: Math.max(...lat) };
  }

  /** Street-facing name board projecting from a facade, readable from the driver's seat. */
  function blade(s: number, side: number, title: string, sub: string, ink: readonly [string, string], y = 4.7, lateral = 10.5) {
    const cell = atlas.cell('b' + title + sub, 256, 100, board(title, sub, ink[0], ink[1]));
    const p = kit.at(s, side * lateral), yaw = oncoming(s);
    atlas.quad(cell, [p.x, y, p.z], yaw, 2.7, 1.05);
    const f = frame(p.x, p.z, yaw);
    f.box(0, y, -.06, 2.82, 1.16, .08, IRON);
    f.box(0, y + .66, -.06, .1, .2, .1, IRON);
    f.box(side * 1.6, y + .72, -.06, 1.0, .08, .08, IRON);
  }

  // ---------------------------------------------------------------- shophouses with their real names
  const shops = kit.find(exact(SHOP_KEYS)).map(b => ({ name: SHOP_SIGN.get(b.name) ?? b.name, height: b.height, ...roadBox(b.ring) }))
    .sort((a, b) => a.s0 - b.s0);
  const short = (name: string) => name.replace(/"/g, '');
  const reached = [-Infinity, -Infinity];
  shops.forEach((shop, i) => {
    const k = shop.side > 0 ? 1 : 0;
    const s0 = Math.max(shop.s0, reached[k]!), s1 = Math.min(Math.max(shop.s1, s0 + 5), s0 + 18);
    if (shop.s1 - s0 < 2) return; // stacked behind a neighbour that already covers this frontage
    reached[k] = s1 + .15;
    const front = Math.max(11.7 + (i % 3) * .12, shop.inner), depth = Math.max(6, Math.min(14, shop.outer - front));
    const w = s1 - s0, h = Math.max(7.2, Math.min(10.2, shop.height));
    const f = beside((s0 + s1) / 2, shop.side, front);
    const name = short(shop.name), isBatik = /batik|oblong|souvenir|leather|mirota|pasar seni/i.test(name);
    const wall = WALLS[(i * 3) % WALLS.length]!, ink = SIGN_INK[i % SIGN_INK.length]!;
    // Upper storey floats over a recessed, lit shop floor.
    f.box(0, (h + 3.4) / 2, -depth / 2, w, h - 3.4, depth, wall);
    f.box(0, 1.7, -depth / 2 - .7, w, 3.4, depth - 1.4, '#3a2c23');
    f.glow(0, 2.85, -1.36, w - .8, .22, .06, '#ffd58a');
    const bays = Math.max(1, Math.round(w / 3.1)), span = w / bays;
    for (let n = 0; n <= bays; n++) f.box(n * span - w / 2, 1.75, -.2, .34, 3.5, .4, WHITE);
    for (let n = 0; n < bays; n++) {
      const x = -w / 2 + (n + .5) * span;
      if (isBatik) for (const dx of [-.22, .22])
        f.panel(atlas.cell('cloth' + (i + n) % 4, 96, 192, batik((i + n) % 4)), x + dx * span, 1.75, -1.3, span * .36, 2.3);
      else {
        f.glow(x, 1.5, -1.37, span - 1, 2, .05, ['#f6d59a', '#cfe2da', '#f0c58a'][(i + n) % 3]!);
        for (const y of [.9, 1.6, 2.3]) f.box(x, y, -1.3, span - .9, .08, .12, '#4b382a');
        for (let m = 0; m < 4; m++) f.box(x + (m - 1.5) * span * .18, 1.1 + (m % 2) * .7, -1.3, .3, .34, .1, AWNINGS[(m + n + i) % 5]!);
      }
      // Shuttered Indo-Dutch windows upstairs.
      const wy = 4.95 + (h - 7.2) * .3, wh = Math.min(1.7, h - 5.4);
      f.box(x, wy + .35, .02, 1.02, wh, .12, '#2c3b40');
      for (const side of [-1, 1]) f.box(x + side * .74, wy + .35, .07, .42, wh, .1, i % 2 ? GREEN : '#7b3f2b');
      f.box(x, wy + .35 + wh / 2 + .12, .1, 2.0, .16, .26, WHITE);
      f.box(x, wy + .35 - wh / 2 - .08, .12, 2.0, .12, .3, WHITE);
    }
    const signWidth = Math.min(w - .3, 7.5);
    f.box(0, 3.85, .12, w, 1.0, .24, ink[0]);
    f.panel(atlas.cell('f' + name, 340, 56, board(name.toUpperCase(), '', ink[0], ink[1])), 0, 3.85, .26, signWidth, .92);
    f.box(0, 3.2, .55, w - .2, .09, 1.3, AWNINGS[i % AWNINGS.length]!, 0, .24);
    f.box(0, h + .1, .1, w + .1, .3, .45, WHITE);
    if (i % 4 === 1) f.joglo(0, h + .3, -depth / 2 + .2, w + .3, depth + .8, i % 8 === 1 ? TILE_DARK : TILE);
    else f.roof(0, h + .25, -depth / 2 + .2, w + .3, depth + .9, w * .55, .3, 2.0 + (i % 2) * .5, i % 3 ? TILE : TILE_DARK);
    if (i % 2 === 0 || isBatik && i % 3 === 0)
      blade(s0 + .4, shop.side, name.length > 17 ? name.split(' ').slice(0, 2).join(' ') : name, /bakpia/i.test(name) ? 'OLEH-OLEH JOGJA' : isBatik ? 'BATIK JOGJA' : '', ink);
  });

  // ---------------------------------------------------------------- malls and department stores
  const plaza = kit.find(/^Plaza Malioboro$/)[0];
  if (plaza) {
    const r = roadBox(plaza.ring), w = Math.min(70, r.s1 - r.s0), mid = (r.s0 + r.s1) / 2;
    const f = beside(mid, r.side, 12.4);
    f.box(0, 7.5, -10, w, 15, 20, '#d9b98c');
    for (const y of [5.4, 8.6, 11.8]) {
      f.box(0, y, .05, w - 3, 1.9, .14, '#2f5561');
      f.box(0, y - 1.15, .2, w - 2, .26, .5, WHITE);
      for (let x = -w / 2 + 3; x < w / 2 - 2; x += 4) f.box(x, y, .16, .18, 1.9, .2, WHITE);
    }
    f.glow(0, 1.9, .02, w - 4, 3.2, .06, '#f7dca6');
    for (let x = -w / 2 + 2; x <= w / 2 - 2; x += 5.2) f.box(x, 1.9, .1, .5, 3.8, .3, '#9a4a35');
    f.box(0, 4.0, .9, w, .35, 2, '#9a4a35');
    f.box(0, 14.3, .4, w + .4, .5, 1, WHITE);
    f.joglo(0, 15, -7, 22, 14);
    for (const x of [-w / 2 + 6, w / 2 - 6]) f.roof(x, 15, -8, 12, 14, 4, 2, 2.4, TILE);
    f.panel(atlas.cell('mall', 640, 120, board('MALIOBORO RAYA', 'PLAZA MALIOBORO', '#7a2a1d', '#ffe9b8')), 0, 13.2, .95, 17, 3.2);
    blade(r.s0 - 1, r.side, 'Malioboro Raya', 'PLAZA · HOTEL', ['#7a2a1d', '#ffe9b8'], 7.2, 11);
  }
  for (const [pattern, title, sub] of [
    [/^Matahari Mall$/, 'SENTOSA', 'MALL MALIOBORO'], [/^Ramai Mall$/, 'PASAR RAYA', 'MALIOBORO'],
    [/^Ramayana Mall$/, 'WIJAYA', 'MALIOBORO'], [/^Hamzah Batik$/, 'BATIK KARTIKA', 'MARGO MULYO'],
    [/^Mutiara I$/, 'HOTEL CEMARA', 'MALIOBORO'],
  ] as const) {
    const b = kit.find(pattern)[0];
    if (!b) continue;
    const r = roadBox(b.ring), cell = atlas.cell('m' + title, 384, 112, board(title, sub, '#8a2525', '#fff1cf'));
    const face = kit.frontage(b.ring);
    if (face) atlas.quad(cell, [face.x + .7 * Math.sin(face.yaw), Math.min(9.6, b.height - 1), face.z + .7 * Math.cos(face.yaw)], face.yaw, Math.min(11, face.width), Math.min(11, face.width) * .29);
    blade(r.s0, r.side, title, sub, ['#8a2525', '#fff1cf'], 6.4, Math.max(10.4, Math.min(r.inner, 13)));
  }

  // ---------------------------------------------------------------- promenade furniture
  /** Stretches kept free for gates, stalls and carriages: [side, s, halfLength]. */
  const taken: [number, number, number][] = [];
  const free = (side: number, s: number) => !taken.some(([d, at, half]) => (d === 0 || d === side) && Math.abs(at - s) < half);

  function andong(s: number, side: number, i: number) {
    taken.push([side, s, 5]);
    const p = kit.at(s, side * 10.1), f = frame(p.x, p.z, p.yaw);
    const paint = ['#1d4f3c', '#7a2320', '#20324f'][i % 3]!;
    const wheel = (x: number, z: number, r: number) => {
      f.cyl(x, .2 + r, z, r, .07, IRON, 0, Math.PI / 2);
      f.cyl(x, .2 + r, z, r - .1, .09, '#6d4a2c', 0, Math.PI / 2);
      for (const tilt of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4]) f.box(x, .2 + r, z, .12, r * 1.8, .06, GOLD, 0, tilt);
      f.cyl(x, .2 + r, z, .1, .16, paint, 0, Math.PI / 2);
    };
    for (const x of [-.72, .72]) { wheel(x, -1.7, .72); wheel(x, -.1, .48); }
    f.box(0, 1.15, -.95, 1.3, .35, 2.2, paint);
    f.box(0, 1.5, -1.75, 1.3, .55, .12, paint);
    f.box(0, 1.45, -1.35, 1.2, .2, .5, TEAK);
    f.box(0, 1.55, .05, 1.2, .18, .4, TEAK);
    for (const x of [-.6, .6]) for (const z of [-1.9, -.25]) f.box(x, 2.0, z, .06, 1.4, .06, IRON);
    f.box(0, 2.72, -1.05, 1.45, .12, 2.1, paint);
    f.box(0, 2.82, -1.05, 1.15, .1, 1.75, CREAM);
    for (const x of [-.73, .73]) f.box(x, 2.6, -1.05, .03, .2, 2.0, GOLD);
    // Coachman in a blangkon.
    f.box(0, 1.98, .05, .5, .7, .34, '#4a2614');
    f.ball(0, 2.52, .07, .18, .2, .18, '#a5714c');
    f.ball(0, 2.68, .03, .21, .12, .22, '#3b2416');
    // Horse between two shafts.
    for (const x of [-.45, .45]) f.box(x, 1.05, 1.0, .07, .07, 2.0, TEAK);
    const coat = i % 2 ? '#6e3f24' : '#8a5a34';
    f.ball(0, 1.3, 1.55, .38, .45, .85, coat);
    for (const x of [-.22, .22]) for (const z of [1.0, 2.1]) {
      f.cyl(x, .65, z, .09, .95, coat);
      f.cyl(x, .28, z, .1, .16, '#241810');
    }
    f.box(0, 1.8, 2.22, .26, .9, .36, coat, 0, .6);
    f.box(0, 2.16, 2.62, .28, .3, .65, coat, 0, .45);
    f.box(0, 1.98, 2.1, .08, .85, .16, '#241810', 0, .6);
    for (const x of [-.1, .1]) f.cone(x, 2.45, 2.42, .06, .2, coat);
    f.box(0, 1.15, .62, .1, .7, .14, '#241810', 0, .5);
    f.box(0, 2.45, 2.5, .08, .3, .08, i % 2 ? '#c9352b' : GOLD);
  }

  function becak(s: number, side: number, i: number) {
    taken.push([side, s, 2.6]);
    const p = kit.at(s, side * 10), f = frame(p.x, p.z, p.yaw);
    const paint = ['#1f6d79', '#b23a2c', '#2f6b39', '#2b4f8c'][i % 4]!;
    for (const [x, z] of [[-.52, .45], [.52, .45], [0, -1.0]] as const) {
      f.cyl(x, .55, z, .36, .08, IRON, 0, Math.PI / 2);
      f.cyl(x, .55, z, .24, .1, '#c4c4bd', 0, Math.PI / 2);
    }
    f.box(0, .75, .5, .86, .22, .8, paint);
    f.box(0, 1.2, .14, .86, .8, .12, paint);
    f.box(0, 1.0, .42, .72, .12, .55, '#d8c79c');
    for (const x of [-.45, .45]) f.box(x, .95, .5, .07, .5, .85, paint);
    f.box(0, 1.95, .35, .98, .09, .9, i % 2 ? '#27313a' : paint, 0, -.18);
    for (const x of [-.43, .43]) f.box(x, 1.5, .08, .04, .95, .04, IRON);
    f.box(0, .78, -.45, .08, .08, 1.3, IRON);
    f.box(0, 1.03, -.72, .24, .1, .32, '#2b1d14');
    f.box(0, 1.3, -.28, .7, .07, .07, IRON);
  }

  /** Angkringan cart: tarp roof, kettles on charcoal, a bench and a glowing lamp. */
  function angkringan(s: number, side: number, i: number) {
    taken.push([side, s, 3.2]);
    const f = beside(s, side, 10.6), tarp = ['#d96f23', '#2767a8', '#2f7a55'][i % 3]!;
    f.box(0, 1.05, 0, 2.3, .14, 1.1, TEAK);
    f.box(0, .65, -.1, 2.1, .65, .8, '#6b4227');
    for (const x of [-.9, .9]) f.cyl(x, .5, .48, .3, .09, IRON, Math.PI / 2);
    for (const x of [-1.05, 1.05]) for (const z of [-.5, .5]) f.box(x, 1.75, z, .08, 1.4, .08, TEAK);
    f.box(0, 2.5, -.28, 2.6, .07, .9, tarp, 0, -.3);
    f.box(0, 2.5, .48, 2.6, .07, .9, tarp, 0, .3);
    for (const x of [-.65, -.25]) { f.ball(x, 1.3, 0, .18, .17, .18, '#b9bdc0'); f.cyl(x + .17, 1.35, 0, .035, .28, '#b9bdc0', 0, -.8); }
    for (let n = 0; n < 6; n++) f.ball(.2 + (n % 3) * .28, 1.2, -.2 + Math.floor(n / 3) * .32, .12, .09, .12, n % 2 ? '#c98a3c' : '#e8d6a6');
    f.glow(0, 2.05, 0, .2, .28, .2, '#ffc766');
    f.box(0, .66, .9, 2.1, .09, .34, TEAK);
    for (const x of [-.9, .9]) f.box(x, .43, .9, .1, .46, .26, TEAK);
    f.panel(atlas.cell('angkringan' + i % 3, 256, 56, board(['ANGKRINGAN', 'SEGO KUCING', 'WEDANG JAHE'][i % 3]!, '', tarp, '#fff4d8')), 0, 2.24, .93, 2.3, .5);
  }

  /** Street batik stall: cloth on rails, facing the walkers and the driver. */
  function batikStall(s: number, side: number, i: number) {
    taken.push([side, s, 3.2]);
    const f = beside(s, side, 10.8);
    f.box(0, .75, -.1, 2.6, .12, .8, TEAK);
    f.box(0, .48, -.1, 2.5, .5, .7, '#57331f');
    for (let n = 0; n < 9; n++) f.box(-1.1 + n * .27, .92 + (n % 3) * .05, -.05, .24, .2, .55, AWNINGS[(n + i) % 5]!);
    for (const x of [-1.3, 1.3]) f.box(x, 1.45, -.55, .07, 2.5, .07, IRON);
    f.box(0, 2.66, -.55, 2.7, .07, .07, IRON);
    for (let n = 0; n < 4; n++)
      f.panel(atlas.cell('cloth' + (i + n) % 4, 96, 192, batik((i + n) % 4)), -.96 + n * .64, 1.85, -.5, .6, 1.55);
    f.box(0, 2.82, -.15, 2.9, .07, 1.2, AWNINGS[i % 5]!, 0, .22);
    // Racks turned to face traffic show the cloth head-on.
    for (const x of [-1.34, 1.34]) f.panel(atlas.cell('cloth' + (i + 1) % 4, 96, 192, batik((i + 1) % 4)), x, 1.8, -.05, .85, 1.6, Math.PI / 2);
  }

  /** False where another leg of the loop crowds this verge spot. */
  const verge = (s: number, side: number, lateral: number) => {
    const p = kit.at(s, side * lateral);
    return kit.distanceToTrack(p.x, p.z) >= lateral - .1;
  };

  function lamp(s: number, side: number) {
    if (!verge(s, side, 9.35)) return;
    const f = beside(s, side, 9.35);
    f.cyl(0, .42, 0, .25, .44, GREEN);
    f.cyl(0, .78, 0, .17, .3, GOLD);
    f.cyl(0, 2.55, 0, .085, 3.7, GREEN);
    f.ball(0, 2.9, 0, .15, .18, .15, GREEN);
    for (const x of [-1, 1]) {
      f.box(x * .3, 3.92, 0, .55, .07, .07, GREEN, 0, 0, x * .32);
      f.box(x * .26, 3.66, 0, .5, .05, .05, GREEN, 0, 0, x * .9);
      f.cyl(x * .55, 3.96, 0, .05, .14, GOLD);
      f.glow(x * .55, 4.25, 0, .27, .42, .27, '#ffdf9a');
      f.cone(x * .55, 4.58, 0, .25, .25, GREEN);
    }
    f.box(0, 4.45, 0, .12, .5, .12, GREEN);
    f.cone(0, 4.86, 0, .13, .34, GOLD);
  }

  function bench(s: number, side: number) {
    const f = beside(s, side, 10.1);
    for (let n = 0; n < 3; n++) f.box(0, .68, -.2 + n * .2, 2.2, .07, .17, TEAK);
    for (let n = 0; n < 2; n++) f.box(0, .98 + n * .24, -.36, 2.2, .18, .07, TEAK, 0, -.12);
    for (const x of [-1.05, 1.05]) {
      f.box(x, .44, 0, .09, .48, .6, IRON);
      f.box(x, 1.0, -.36, .09, .7, .09, IRON);
      f.box(x, .9, -.05, .09, .06, .55, IRON);
    }
  }

  function planter(s: number, side: number, i: number) {
    const f = beside(s, side, 10.2);
    f.box(0, .55, 0, 1.3, .7, 1.0, STONE);
    f.box(0, .93, 0, 1.45, .1, 1.15, '#d5d1c6');
    for (const x of [-.3, .3]) f.ball(x, 1.15, 0, .48, .4, .48, x < 0 ? LEAF : '#557f37');
    for (let n = 0; n < 4; n++) f.ball(-.45 + n * .3, 1.46, (n % 2) * .3 - .15, .1, .1, .1, ['#d8455f', '#f0a830', '#e7e0d0'][(i + n) % 3]!);
  }

  const bollard = (s: number, side: number) => {
    const f = beside(s, side, 9.8);
    f.cyl(0, .3, 0, .13, .2, '#8f8b82');
    f.ball(0, .6, 0, .25, .25, .25, STONE);
  };

  // Gates claim their ground first so nothing is planted through them.
  taken.push([0, 85, 4], [0, 1112, 4], [-1, 645, 6], [-1, 905, 9], [1, 20, 4], [-1, 424, 4], [1, 1032, 9]);
  // trackside.ts parks its gerobak and warung at 34+50k (left) and 59+50k (right); ours go halfway between.
  for (const side of [-1, 1]) for (let s = side < 0 ? 59 : 34, n = side < 0 ? 0 : 1; s < 1095; s += 50, n++) {
    if (!free(side, s)) continue;
    if (n % 4 === 0) batikStall(s, side, n);
    else if (n % 4 === 2) angkringan(s, side, n);
    else {
      andong(s + 3, side, n);
      becak(s - 4.5, side, n + side);
    }
  }
  becak(length - 24, 1, 2);

  // Malioboro and Margo Mulyo, from the Tugu-station end down to Titik Nol.
  for (let s = -84, i = 0; s < 1104; s += 9, i++) for (const side of [-1, 1]) {
    const at = (s + length) % length;
    if (i % 2 === 0) lamp(at, side);
    const mid = (at + 4.5) % length;
    if (!free(side, mid) || !verge(mid, side, 10.2) || !verge(mid - 2, side, 9.8) || !verge(mid + 2, side, 9.8)) continue;
    const kind = (i + (side > 0 ? 2 : 0)) % 4;
    if (kind === 0 || kind === 2) bench(mid, side);
    else if (kind === 1) planter(mid, side, i);
    else for (const d of [-2, 0, 2]) bollard(mid + d, side);
  }
  // Andesite bands and the outer walk that widens the promenade.
  for (let s = -84; s < 1104; s += 4) for (const side of [-1, 1]) {
    const f = beside((s + length) % length, side, 10);
    f.box(0, .21, 0, .34, .02, 3.3, PAVE);
    f.box(0, .14, -2.4, 4.05, .1, 1.5, s % 8 ? '#b9b0a0' : '#aaa193');
  }

  // ---------------------------------------------------------------- street-name boards
  function streetName(s: number, side: number) {
    const p = kit.at(s, side * 11), f = frame(p.x, p.z, oncoming(s));
    f.box(0, 3.15, -.08, 3.7, 1.55, .12, '#d8cfa8');
    for (const x of [-1.55, 1.55]) {
      f.cyl(x, 1.35, -.08, .09, 2.3, GREEN);
      f.cone(x, 4.15, -.08, .16, .45, GOLD);
    }
    f.roof(0, 3.98, -.08, 4.1, .7, 2.2, .1, .4, TILE_DARK);
    f.panel(atlas.cell('jalan', 512, 204, board('Jl. Malioboro', 'YOGYAKARTA', '#0f5a3c', '#fdf8e8', true)), 0, 3.15, 0, 3.55, 1.42);
  }
  streetName(20, 1);
  streetName(424, -1);

  // ---------------------------------------------------------------- overhead gates (all clear of 6 m)
  function gate(s: number, title: string, sub: string, color: string) {
    const p = kit.at(s), f = frame(p.x, p.z, oncoming(s));
    for (const x of [-9.8, 9.8]) {
      f.box(x, .7, 0, 1.5, 1.4, 1.5, STONE);
      f.box(x, 4.6, 0, 1.0, 7.4, 1.0, color);
      for (const y of [2.2, 6.6, 8.3]) f.box(x, y, 0, 1.25, .2, 1.25, GOLD);
      // Little Tugu finials: white spire, gold tip.
      f.box(x, 9.6, 0, .9, .9, .9, WHITE);
      f.cone(x, 10.8, 0, .55, 1.6, WHITE);
      f.ball(x, 11.75, 0, .2, .24, .2, GOLD);
    }
    f.box(0, 7.55, 0, 18.6, 1.9, .5, color);
    for (const y of [6.55, 8.55]) f.box(0, y, 0, 19.4, .18, .7, GOLD);
    const cell = atlas.cell('g' + title, 768, 128, board(title, sub, color, '#ffefc4', true));
    for (const turn of [0, Math.PI]) f.panel(cell, 0, 7.55, turn ? -.28 : .28, 11.4, 1.8, turn);
    for (const x of [-7.3, 7.3]) f.panel(atlas.cell('cloth0', 96, 192, batik(0)), x, 7.55, .28, 2.4, 1.6);
    f.roof(0, 8.75, 0, 13, 2.6, 8, .5, 1.0, TILE);
    for (const x of [-7.8, 7.8]) f.roof(x, 8.75, 0, 3.8, 2.2, 1.6, .3, .8, TILE_DARK);
    f.panel(atlas.cell('gunungan', 192, 224, gunungan), 0, 11, .05, 2.2, 2.55);
  }
  gate(85, 'MALIOBORO', 'SUGENG RAWUH · STASIUN TUGU', '#174a38');
  gate(1112, 'TITIK NOL KILOMETER', 'NGAYOGYAKARTA HADININGRAT', '#5a2318');

  // ---------------------------------------------------------------- Kampung Ketandan gate
  {
    const f = beside(645, -1, 10.9);
    for (const x of [-3.2, 3.2]) {
      f.box(x, .6, 0, .9, .8, .9, STONE);
      f.cyl(x, 3, 0, .3, 4.4, '#a8231f');
    }
    f.box(0, 4.75, 0, 7.4, .5, .5, '#a8231f');
    f.box(0, 5.45, 0, 5.6, .9, .3, '#7d1a17');
    f.panel(atlas.cell('ketandan', 384, 80, board('KAMPUNG KETANDAN', '', '#8c1d1a', '#ffd873')), 0, 5.45, .18, 5.4, .86);
    f.roof(0, 6.0, 0, 7.8, 1.8, 6.2, .15, .65, '#2f6150');
    for (const x of [-4, 4]) f.box(x, 6.3, 0, .9, .14, .5, GOLD, 0, 0, x > 0 ? .5 : -.5);
    for (const x of [-2.2, 0, 2.2]) { f.ball(x, 4.2, .15, .34, .38, .34, '#d5392c'); f.box(x, 3.75, .15, .08, .22, .08, GOLD); }
    blade(642, -1, 'Kampung Ketandan', 'PECINAN', ['#8c1d1a', '#ffd873']);
  }

  // ---------------------------------------------------------------- Pasar Beringharjo
  {
    const f = beside(905, -1, 13);
    f.box(0, 3.6, -5, 24, 7.2, 9.4, CREAM);
    for (const x of [-9.2, -5.6, 5.6, 9.2]) {
      f.arch(x, -.24, .3, 2.2, 2.6, '#3b2a1e');
      f.box(x, 5.5, -.22, 1.3, 1.6, .12, GREEN);
      f.box(x, 6.45, -.16, 1.8, .18, .3, WHITE);
    }
    // Raised central portal with stepped gable.
    f.box(0, 4.7, -1.4, 8.4, 9.4, 3, WHITE);
    f.arch(0, .14, .3, 4.4, 4.2, '#2c1f16', '#1f5a46');
    f.glow(0, 1.9, .2, 3.6, 3, .04, '#c98c4e');
    for (const x of [-3.4, -2.7, 2.7, 3.4]) f.box(x, 3.8, .25, .36, 7.6, .3, CREAM);
    f.box(0, 9.55, -1.2, 9.2, .35, 3.6, GREEN);
    f.box(0, 10.2, -.4, 5.6, 1.0, .6, WHITE);
    f.pediment(0, 10.7, -.1, 5.6, 1.7, WHITE);
    f.panel(atlas.cell('gunungan', 192, 224, gunungan), 0, 11.2, -.05, 1.0, 1.15);
    f.panel(atlas.cell('bering', 512, 112, board('PASAR BERINGHARJO', 'DIBANGUN 1925', '#1f5a46', '#fff1cc', true)), 0, 8.05, .45, 8.2, 1.8);
    for (const x of [-8.2, 8.2]) f.joglo(x, 7.3, -4.6, 8.4, 10);
    f.roof(0, 9.7, -4.6, 8, 7, 3, 1, 2, TILE);
    for (let x = -10.8; x <= 10.8; x += 3.6) if (Math.abs(x) > 3)
      f.box(x, 3.7, .65, 3.2, .1, 1.5, AWNINGS[Math.abs(Math.round(x)) % 5]!, 0, .28);
    blade(890, -1, 'PASAR', 'BERINGHARJO', ['#1f5a46', '#fff1cc'], 5.2, 10.8);
  }

  // ---------------------------------------------------------------- Benteng Vredeburg (compressed toward the street)
  {
    const wallLat = 24;
    for (let s = 968; s < 1096; s += 6) {
      if (Math.abs(s - 1033) < 9) continue;
      const f = beside(s, -1, wallLat);
      f.box(0, .5, .2, 6.05, 1, 1.5, '#a9a59b');
      f.box(0, 3.1, 0, 6.05, 4.4, 1.0, WHITE);
      f.box(0, 5.45, .15, 6.1, .35, 1.4, '#d7d2c2');
      f.box(-3, 3.1, .6, .7, 4.4, .3, '#dcd7c7');
      f.box(0, 4.55, .53, 6.05, .22, .08, TILE);
      for (const x of [-1.2, 1.4]) { f.box(x, 3.3, .53, .75, .75, .08, '#8f8a7e'); f.box(x, 3.3, .58, .42, .42, .06, '#1f1c18'); }
      for (const x of [-1.8, .2, 2.2]) f.box(x, 5.95, .2, 1.0, .65, .7, WHITE);
    }
    for (const s of [968, 1096]) {
      const f = beside(s, -1, wallLat - 1);
      for (const turn of [0, Math.PI / 4]) {
        f.box(0, 3.2, 0, 7, 6.4, 7, WHITE, turn);
        f.box(0, 6.6, 0, 7.5, .4, 7.5, '#d7d2c2', turn);
      }
      f.cyl(0, 7.9, 0, 1.3, 2.4, WHITE);
      f.cone(0, 9.8, 0, 1.8, 1.4, TILE);
      for (const x of [-.6, .6]) f.box(x, 8, 1.28, .35, .7, .1, '#2a2a2a');
    }
    const f = beside(1033, -1, wallLat - 1);
    f.box(0, 4.3, -.5, 16, 8.6, 3, WHITE);
    f.arch(0, 1.05, .1, 3.8, 3.6, '#201a15', '#c9c3b0');
    for (const x of [-7.1, -4.9, -3.1, 3.1, 4.9, 7.1]) {
      f.cyl(x, 3.6, 1.35, .42, 6.4, '#f6f2e6');
      f.box(x, .35, 1.35, 1.1, .5, 1.1, STONE);
      f.box(x, 6.9, 1.35, 1.0, .3, 1.0, '#f6f2e6');
    }
    f.box(0, 7.45, .9, 16.4, .8, 2.4, '#e2ddcc');
    f.pediment(0, 7.85, 2.12, 16.4, 3.0, '#f2eee1');
    f.roof(0, 8.7, -.9, 16, 3.4, 8, .3, 1.8, TILE);
    f.panel(atlas.cell('vrede', 512, 112, board('BENTENG VREDEBURG', 'MUSEUM · 1760', '#2e3430', '#f3ecd4')), 0, 6.3, 1.82, 7.6, 1.66);
    for (const x of [-9, 9]) f.cyl(x, 4, 2.4, .1, 8, IRON);
    for (const x of [-9, 9]) { f.box(x + .8, 7.6, 2.4, 1.5, .5, .06, '#c8262b'); f.box(x + .8, 7.1, 2.4, 1.5, .5, .06, '#f4f4f0'); }
    // Lawn, moat and the bridge to the gate.
    for (let s = 968; s < 1100; s += 8) {
      const g = beside(s, -1, 16);
      g.box(0, .02, 1, 8.1, .3, 5, '#4f7a3a');
      g.box(0, .02, -3.5, 8.1, .26, 4, '#3f7079');
    }
    f.box(0, .25, 6, 5, .25, 10, STONE);
    for (const x of [-2.5, 2.5]) f.box(x, .7, 6, .35, .9, 10, WHITE);
    for (const s of [996, 1070]) {
      const inner = beside(s, -1, 37);
      inner.box(0, 3.4, 0, 30, 6.8, 9, '#e7ddc4');
      for (let x = -12; x <= 12; x += 4) inner.arch(x, 4.56, 1.2, 1.5, 3, '#2f3b35');
      inner.roof(0, 6.85, 0, 31, 10.4, 24, .3, 3.2, TILE);
    }
    blade(960, -1, 'BENTENG', 'VREDEBURG', ['#2e3430', '#f3ecd4'], 4.6, 11);
  }

  // ---------------------------------------------------------------- Gedung Agung (set closer than OSM so it reads)
  {
    for (let s = 968; s < 1100; s += 4) {
      const lawn = beside(s, 1, 22);
      lawn.box(0, .0, -4, 4.05, .26, 22, '#4c7a38');
      if (Math.abs(s - 1032) < 7) continue;
      const f = beside(s, 1, 13.6);
      f.box(0, .55, 0, 4.05, .9, .6, WHITE);
      f.box(-2, 1.45, 0, .55, 2.7, .7, WHITE);
      f.ball(-2, 3.0, 0, .26, .26, .26, WHITE);
      for (const y of [1.3, 2.4]) f.box(0, y, 0, 4, .08, .08, IRON);
      for (let x = -1.5; x <= 1.7; x += .45) f.box(x, 1.75, 0, .055, 1.6, .055, IRON);
    }
    for (const s of [1025, 1039]) {
      const f = beside(s, 1, 13.6);
      f.box(0, 2.5, 0, 1.4, 4.8, 1.4, WHITE);
      f.box(0, 5.05, 0, 1.8, .3, 1.8, '#d8d3c4');
      f.glow(0, 5.55, 0, .55, .6, .55, '#ffe2a0');
      f.cyl(0, 6.8, 0, .08, 2, IRON);
      f.box(.6, 7.55, 0, 1.1, .36, .05, '#c8262b');
      f.box(.6, 7.19, 0, 1.1, .36, .05, '#f4f4f0');
    }
    const p = kit.at(1018, 12.1), sign = frame(p.x, p.z, oncoming(1018) + .25);
    sign.box(0, 1.55, -.14, 5.4, 2.1, .22, WHITE);
    sign.box(0, .4, -.14, 5.8, .5, .6, STONE);
    sign.panel(atlas.cell('agung', 512, 180, board('GEDUNG AGUNG', 'ISTANA KEPRESIDENAN YOGYAKARTA', '#f5f1e4', '#6b4b12', true)), 0, 1.55, 0, 5.1, 1.8);
    const f = beside(1032, 1, 34);
    f.box(0, .6, 1.5, 40, 1.2, 15, '#d9d5c8');
    for (let n = 0; n < 3; n++) f.box(0, .2 + n * .3, 10.2 - n * .6, 14, .3, .7, STONE);
    f.box(0, 5.2, -2, 36, 8, 7, '#f6f3e9');
    for (let x = -15.5; x <= 15.5; x += 3.1) f.arch(x, 1.56, 1.6, 1.4, 3.6, '#31423a');
    for (let x = -17; x <= 17; x += 3.4) {
      f.cyl(x, 4.6, 6.6, .42, 6.8, '#fbf9f0');
      f.box(x, 8.1, 6.6, 1.1, .35, 1.1, '#fbf9f0');
    }
    f.box(0, 8.75, 2.4, 37, .95, 10, '#eeeade');
    f.pediment(0, 9.2, 7.42, 15, 3.4, '#fbf9f0');
    f.panel(atlas.cell('garuda', 160, 160, (g, w, h) => {
      g.fillStyle = GOLD; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#7a1f26'; g.font = 'bold 74px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RI', w / 2, h / 2 + 4);
    }), 0, 10.4, 7.5, 1.7, 1.7);
    f.roof(0, 9.3, -1, 39, 13, 26, .4, 4, '#8d3f2d');
    blade(958, 1, 'GEDUNG', 'AGUNG', ['#f5f1e4', '#6b4b12'], 4.6, 11);
  }

  // ---------------------------------------------------------------- Titik Nol: colonial corner
  /** White Indo-European block on a world-aligned footprint; `yaw` is its show face. */
  function colonial(x: number, z: number, yaw: number, w: number, d: number, h: number, wall: string, roofColor: string,
    title: string, sub: string, columns = false) {
    const main = frame(x, z, yaw);
    main.box(0, h / 2, 0, w, h, d, wall);
    for (let k = 0; k < 4; k++) {
      const across = k % 2 ? d : w, out = (k % 2 ? w : d) / 2, turn = k * Math.PI / 2;
      const f = frame(x + Math.sin(yaw + turn) * out, z + Math.cos(yaw + turn) * out, yaw + turn);
      f.box(0, .55, .06, across + .1, 1.1, .2, '#8f8a80');
      f.box(0, h * .52, .1, across + .3, .34, .4, '#fbf8ee');
      f.box(0, h - .1, .15, across + .5, .5, .6, '#fbf8ee');
      const n = Math.floor((across - 2) / 3.4), step = (across - 2) / n;
      for (let i = 0; i < n; i++) {
        const u = -across / 2 + 1 + (i + .5) * step;
        f.arch(u, .05, 1.5, 1.5, h * .52 - 3.1, '#2d3d3a');
        f.arch(u, .05, h * .52 + .9, 1.3, h * .48 - 2.7, '#2d3d3a');
        f.glow(u, h * .52 + 1.3, .13, .9, .6, .03, i % 3 ? '#e8c27a' : '#9fb8b0');
        f.box(u + step / 2, h / 2, .1, .36, h - .4, .24, '#fbf8ee');
      }
    }
    main.roof(0, h + .15, 0, w + 1.4, d + 1.4, w * .5, d * .25, Math.min(5, d * .2), roofColor);
    const f = frame(x + Math.sin(yaw) * d / 2, z + Math.cos(yaw) * d / 2, yaw);
    f.box(0, (h + 1) / 2, .25, 11, h + 1, .6, '#fbf8ee');
    f.pediment(0, h + 1, .57, 11.6, 3.2, '#d8c9a2');
    for (const u of [-1, 1]) f.box(u * 2.9, h + 2.62, .6, 6.64, .24, .2, '#8a6a48', 0, 0, -u * .506);
    f.arch(0, .62, .1, 3.4, 3.6, '#261d17');
    for (const u of [-3.6, 3.6]) f.arch(u, .62, h * .52 + .9, 1.7, 2, '#2d3d3a', '#cfc9b6');
    if (columns) for (let u = -9; u <= 9; u += 3) {
      f.cyl(u, h * .46, 2.2, .38, h * .84, '#fbf8ee');
      f.box(u, h * .9, 1.4, 3.05, .7, 2.4, '#fbf8ee');
    }
    f.cyl(0, h + 2.1, .66, .95, .16, IRON, Math.PI / 2);
    f.cyl(0, h + 2.1, .72, .8, .16, '#f7f2df', Math.PI / 2);
    f.box(0, h + 2.4, .84, .09, .65, .04, IRON);
    f.box(.22, h + 2.1, .84, .5, .09, .04, IRON);
    f.panel(atlas.cell('c' + title, 512, 112, board(title, sub, '#f2ecd9', '#3a2a18')), 0, h * .52 + .1, columns ? 3.75 : .65, 9.6, 2.1);
  }
  const north = Math.PI;
  for (const [pattern, wall, roofColor, title, sub, h, columns] of [
    [/^Kantor Pos Besar Yogyakarta$/, '#efe6cd', '#a54a2e', 'KANTOR POS BESAR', 'POS INDONESIA · 1912', 11, false],
    [/^De Javasche Bank Jogjakarta$/, '#f1eee4', '#59636b', 'DE JAVASCHE BANK', 'MUSEUM · 1879', 12, false],
    [/^Bank Indonesia$/, '#e9e5d8', '#7d3b2b', 'BANK INDONESIA', 'YOGYAKARTA', 12.5, true],
  ] as const) {
    const b = kit.find(pattern)[0];
    if (!b) continue;
    const xs = b.ring.map(q => q[0]), zs = b.ring.map(q => q[1]);
    const w = Math.max(...xs) - Math.min(...xs), d = Math.min(36, Math.max(...zs) - Math.min(...zs));
    colonial((Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...zs) + d / 2 + 3, north, w * .92, d * .9, h, wall, roofColor, title, sub, columns);
  }
  // The bank on the south-west corner (no named OSM footprint) gets an invented name. (no named OSM footprint): a domed turret faces the crossroads.
  if (kit.clear(-112, 1012, 20)) {
    colonial(-112, 1012, Math.atan2(36, -42), 24, 15, 10.5, '#f3efe2', '#6a4034', 'BANK NUSANTARA', 'GEDUNG CAGAR BUDAYA');
    const t = frame(-101, 1000, Math.atan2(36, -42));
    t.cyl(0, 7, 0, 3.2, 14, '#f3efe2');
    for (const y of [8, 11, 14]) t.cyl(0, y, 0, 3.5, .35, '#fbf8ee');
    for (const u of [-1.4, 0, 1.4]) t.arch(u, 3.05, 9, .7, 1.2, '#2d3d3a');
    t.ball(0, 14.1, 0, 3, 2.4, 3, '#7a8a86');
    t.cyl(0, 17.2, 0, .12, 2.2, GOLD);
  }

  // ---------------------------------------------------------------- Monumen Serangan Umum 1 Maret
  const mon = kit.find(/^Monument Serangan/)[0];
  if (mon) {
    const approach = kit.at(1085);
    const f = frame(mon.x, mon.z, Math.atan2(approach.x - mon.x, approach.z - mon.z));
    f.box(0, .5, 0, 20, 1, 13, '#8e8a80');
    f.box(0, 1.3, -.5, 16, .7, 10, '#aaa69b');
    f.box(0, 2.1, -1, 11, 1, 6, '#c9c4b6');
    f.box(0, 7.2, -4, 2.4, 11, 1.2, '#4d5357');
    f.box(0, 13.2, -4, 1.5, 1.2, .9, '#4d5357');
    f.cone(0, 14.7, -4, .8, 1.9, GOLD);
    for (const x of [-5, 5]) f.box(x, 4.2, -4, 6.5, 3.6, .8, '#777b7a', x * .03);
    const bronze = ['#3f3a2c', '#4c4532', '#353428'];
    for (const [x, z, y] of [[-3.8, .2, 2.6], [-1.9, 1.3, 2.6], [0, .6, 3.3], [2, 1.4, 2.6], [3.9, .1, 2.6]] as const) {
      const c = bronze[Math.abs(Math.round(x)) % 3]!;
      for (const leg of [-.28, .28]) f.box(x + leg, y + .75, z, .34, 1.5, .4, c, 0, 0, -leg * .3);
      f.box(x, y + 2.15, z, 1.0, 1.4, .6, c);
      f.ball(x, y + 3.2, z, .34, .38, .34, c);
      f.box(x, y + 3.5, z, .7, .2, .6, c);
      for (const arm of [-.66, .66]) f.box(x + arm, y + 2.4, z + .25, .24, 1.1, .24, c, 0, -.5, arm * .7);
      f.box(x + .75, y + 2.9, z + .55, .12, 2.1, .12, '#22221c', 0, .2, -.5);
    }
    for (const x of [-9, -7.5, 7.5, 9]) {
      f.cyl(x, 5, 3, .09, 9, '#d0d0ca');
      f.box(x + .75, 9.1, 3, 1.4, .46, .05, '#c8262b');
      f.box(x + .75, 8.64, 3, 1.4, .46, .05, '#f4f4f0');
    }
    f.panel(atlas.cell('monumen', 640, 112, board('MONUMEN SERANGAN UMUM', '1 MARET 1949', '#2b2620', '#f0d48a')), 0, 1.7, 5.1, 13, 2.3);
    f.box(0, 1.7, 4.95, 13.4, 2.6, .2, '#8e8a80');
  }

  // ---------------------------------------------------------------- Titik Nol moment: lamps, bulb garlands, km 0
  for (let s = 1100; s <= 1190; s += 15) {
    for (const side of [-1, 1]) {
      if (!verge(s, side, 10.4)) continue;
      lamp(s, side);
      const f = beside(s, side, 10.4);
      f.cyl(0, 4.3, 0, .11, 8.2, IRON);
      f.ball(0, 8.55, 0, .22, .22, .22, GOLD);
      f.box(.55, 7.6, 0, .9, 1.5, .05, side > 0 ? '#c8262b' : '#f1ead6');
    }
    for (let k = 0; k <= 16; k++) {
      const q = kit.at(s, (k / 16 - .5) * 20.8);
      const y = 8.3 - Math.sin(Math.PI * k / 16) * 1.5;
      kit.glow(q.x, y, q.z, .2, .24, .2, k % 3 ? '#ffd27a' : '#ff8d5c', q.yaw);
    }
  }
  for (const [s, side] of [[1128, -1], [1178, 1]] as const) {
    const p = kit.at(s, side * 12), f = frame(p.x, p.z, oncoming(s) - side * .25);
    if (!kit.clear(p.x, p.z, 2.4)) continue;
    f.cyl(0, .45, 0, 2.2, .5, STONE);
    f.box(0, 1.7, -.2, 3.6, 2.1, .4, '#2b2b29');
    f.panel(atlas.cell('km0', 320, 192, board('KM 0', 'TITIK NOL YOGYAKARTA', '#f4efdc', '#1d1d1b', true)), 0, 1.7, .02, 3.3, 1.9);
    for (const x of [-2, 2]) { f.cyl(x, 1.3, 0, .12, 1.9, GREEN); f.ball(x, 2.4, 0, .24, .24, .24, GOLD); }
  }
  blade(1062, 1, 'TITIK NOL', '0 KM ← BELOK KIRI', ['#5a2318', '#ffefc4'], 5.4, 11);

  atlas.flush(kit.root);
  roofs.add(kit.root, tileTexture());
  plaster.add(kit.root, null);
}

export const MALIOBORO: Dressing = { replaces: exact([...SHOP_KEYS, ...REBUILT]), build };
