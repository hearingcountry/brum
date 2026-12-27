import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dressing, Kit, Ring } from '../kit';

type XZ = [number, number];
/** Shapes the Kit cannot make (hip roofs, gables, round towers), merged into one mesh. */
type Solids = THREE.BufferGeometry[];

function solid(out: Solids, geometry: THREE.BufferGeometry, color: string) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  geo.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = geo.getAttribute('position').count;
  const rgb = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) rgb.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  out.push(geo);
}

function cylinder(out: Solids, [x, z]: XZ, y: number, r: number, h: number, color: string) {
  solid(out, new THREE.CylinderGeometry(r, r, h, 28).translate(x, y, z), color);
}

/** A wall edge: `u` runs along it from the middle, `off` points out of the building. */
function face(kit: Kit, a: XZ, b: XZ, n: XZ) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t: XZ = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const yaw = Math.atan2(n[0], n[1]);
  const at = (u: number, off = 0): XZ => [
    (a[0] + b[0]) / 2 + t[0] * u + n[0] * off, (a[1] + b[1]) / 2 + t[1] * u + n[1] * off];
  // Local +X of a box at this yaw, so arches lean the right way.
  const dir = t[0] * Math.cos(yaw) - t[1] * Math.sin(yaw) > 0 ? 1 : -1;
  const box = (u: number, y: number, off: number, w: number, h: number, d: number, color: string, roll = 0) => {
    const [x, z] = at(u, off);
    kit.box(x, y, z, w, h, d, color, yaw, 0, roll * dir);
  };
  /** Round-headed opening with its sill at `y`. */
  const arch = (u: number, y: number, w: number, h: number, fill: string, trim: string) => {
    box(u, y + (h - w / 2) / 2, 0.06, w, h - w / 2, 0.12, fill);
    const [x, z] = at(u, 0.06);
    kit.cylinder(x, y + h - w / 2, z, w / 2, 0.12, fill, yaw, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const angle = (i + 0.5) * Math.PI / 6;
      box(u + Math.cos(angle) * w / 2, y + h - w / 2 + Math.sin(angle) * w / 2, 0.16,
        w * 0.3, 0.2, 0.14, trim, angle + Math.PI / 2);
    }
    for (const side of [-1, 1]) box(u + side * w / 2, y + (h - w / 2) / 2, 0.14, 0.16, h - w / 2, 0.14, trim);
  };
  return { len, yaw, at, box, arch };
}

/** Every edge of a footprint with its outward normal. */
function faces(kit: Kit, ring: Ring) {
  const area = ring.reduce((sum, [x, z], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    return sum + x * bz - bx * z;
  }, 0);
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const k = (area > 0 ? 1 : -1) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return face(kit, a, b, [(b[1] - a[1]) * k, (a[0] - b[0]) * k]);
  });
}

/** Semicircular gable with an oculus, standing on the parapet. */
function gable(kit: Kit, out: Solids, f: ReturnType<typeof face>, u: number, y: number, r: number, trim: string) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r, 0, Math.PI, false);
  const [x, z] = f.at(u, -0.35);
  solid(out, new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 14 })
    .rotateY(f.yaw).translate(x, y, z), '#f6f1e4');
  for (let i = 0; i < 12; i++) {
    const angle = (i + 0.5) * Math.PI / 12;
    f.box(u + Math.cos(angle) * r, y + Math.sin(angle) * r, 0.05, r * 0.28, 0.28, 0.85, trim, angle + Math.PI / 2);
  }
  const [cx, cz] = f.at(u, 0.28);
  kit.cylinder(cx, y + r * 0.42, cz, r * 0.3, 0.12, trim, f.yaw, Math.PI / 2);
  const [gx, gz] = f.at(u, 0.34);
  kit.cylinder(gx, y + r * 0.42, gz, r * 0.2, 0.12, '#283a44', f.yaw, Math.PI / 2);
}

function lettering(kit: Kit, text: string, f: ReturnType<typeof face>, u: number, y: number, off: number, width: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.font = '900 220px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 26;
  g.strokeStyle = '#fffaf0';
  g.strokeText(text, 512, 138, 970);
  g.fillStyle = '#d0141c';
  g.fillText(text, 512, 138, 970);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4),
    new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 }));
  const [x, z] = f.at(u, off);
  mesh.position.set(x, y, z);
  mesh.rotation.y = f.yaw;
  kit.root.add(mesh);
}

/**
 * Gedung SIOLA: long white corner block, banded windows, domed corner tower.
 * OSM splits it into the museum (corner) and Mal Pelayanan Publik (east and south).
 */
function siola(kit: Kit, out: Solids, ring: Ring, annex: Ring) {
  const white = '#f3efe4', ledge = '#fffaf0', glass = '#2f404a';
  for (const footprint of [ring, annex]) {
    const roof = new THREE.ShapeGeometry(new THREE.Shape(footprint.map(([x, z]) => new THREE.Vector2(x, -z))));
    solid(out, roof.rotateX(-Math.PI / 2).translate(0, 11.6, 0), '#b4583f');
  }
  for (const f of [...faces(kit, ring), ...faces(kit, annex)]) {
    f.box(0, 5.55, -0.2, f.len, 12.1, 0.4, white);
    // Ground-floor arcade, then two continuous window bands between deep ledges.
    f.box(0, 1.75, 0.04, f.len, 3.3, 0.1, '#46372f');
    for (const y of [5.9, 9.2]) f.box(0, y, 0.05, f.len, 1.9, 0.1, glass);
    for (const [y, h, d] of [[3.7, 0.6, 1.1], [4.75, 0.28, 0.5], [7.5, 0.55, 0.9], [10.5, 0.5, 1], [11.4, 0.3, 0.6], [12.5, 0.45, 0.8]] as const)
      f.box(0, y, 0, f.len + 0.3, h, d, ledge);
    f.box(0, 11.95, -0.1, f.len, 0.9, 0.35, white);
    const bays = Math.max(1, Math.round(f.len / 3.6));
    for (let i = 0; i <= bays; i++) {
      const u = f.len * (i / bays - 0.5);
      f.box(u, 1.75, 0.2, 0.7, 3.5, 0.3, white);
      f.box(u, 7.5, 0.18, 0.45, 5.8, 0.2, white);
      if (i < bays) for (const y of [5.9, 9.2]) f.box(u + f.len / bays / 2, y, 0.12, 0.12, 1.9, 0.08, '#d9d3c4');
    }
  }
  // The long Genteng Kali face is what the driver sees on the way in.
  const northOf = (r: Ring) => faces(kit, r).reduce((best, f) => f.at(0)[1] < best.at(0)[1] ? f : best);
  const north = northOf(ring), east = northOf(annex);
  const toEast = north.at(1)[0] > north.at(0)[0] ? 1 : -1;
  gable(kit, out, north, toEast * 8, 12.6, 4.6, '#c9bfa8');
  gable(kit, out, east, -toEast * 8, 12.6, 3.6, '#c9bfa8');
  // The east end is broadside on the approach: give it an attic and the biggest pediment.
  const stub = faces(kit, annex).reduce((best, f) => f.at(0)[0] > best.at(0)[0] ? f : best);
  const end = (stub.at(1)[1] < stub.at(0)[1] ? 1 : -1) * (stub.len / 2 - 7);
  stub.box(end, 13.8, -0.3, 12, 3, 0.8, '#e2d6bb');
  stub.box(end, 15.4, -0.3, 12.8, 0.35, 1.1, '#8c3b2e');
  for (const k of [-3.5, 0, 3.5]) stub.box(end + k, 13.8, 0.15, 1.8, 1.7, 0.1, glass);
  gable(kit, out, stub, end, 15.5, 4.8, '#8c3b2e');
  const west = faces(kit, ring).reduce((best, f) => f.at(0)[0] < best.at(0)[0] && f.len > 10 ? f : best);
  gable(kit, out, west, 0, 12.6, 3.8, '#c9bfa8');
  lettering(kit, 'SIOLA', west, 0, 10.5, 0.62, 11);

  // Rounded corner at the Tunjungan junction, carried up into a tower.
  const c: XZ = [-291.2, -416.6];
  cylinder(out, c, 1.75, 7.6, 3.6, '#46372f');
  cylinder(out, c, 7.6, 7.6, 8, white);
  for (const y of [5.9, 9.2, 12.6]) cylinder(out, c, y, 7.7, y > 12 ? 1.5 : 1.9, y > 12 ? white : glass);
  for (const y of [3.7, 7.5, 10.7, 13.4]) cylinder(out, c, y, 8.1, 0.55, ledge);
  for (let i = 0; i < 20; i++) {
    const a = i * Math.PI / 10;
    for (const [y, h] of [[1.75, 3.5], [7.5, 6]] as const)
      kit.box(c[0] + Math.sin(a) * 7.75, y, c[1] + Math.cos(a) * 7.75, 0.5, h, 0.4, white, a);
  }
  cylinder(out, c, 17.9, 4.8, 9, white);
  cylinder(out, c, 22.6, 5.3, 0.6, ledge);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const f = face(kit, [c[0] + Math.sin(a) * 4.8 - Math.cos(a), c[1] + Math.cos(a) * 4.8 + Math.sin(a)],
      [c[0] + Math.sin(a) * 4.8 + Math.cos(a), c[1] + Math.cos(a) * 4.8 - Math.sin(a)], [Math.sin(a), Math.cos(a)]);
    f.arch(0, 15.4, 1.7, 6, glass, '#c9bfa8');
    // Curved pediments break the drum's outline on the four street-facing sides.
    if (i >= 3 && i % 2 === 1) gable(kit, out, f, 0, 22.8, 2.5, '#c9bfa8');
  }
  solid(out, new THREE.SphereGeometry(4.7, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2)
    .scale(1, 1.1, 1).translate(c[0], 22.8, c[1]), '#8c3b2e');
  cylinder(out, c, 28.8, 0.9, 1.8, ledge);
  cylinder(out, c, 31.4, 0.14, 3.6, '#3b444a');
}

/** Hipped roof over a rectangle; `ridge` is the fraction of the length left flat on top. */
function hip(out: Solids, corners: XZ[], y: number, rise: number, color: string, ridge = 0.6) {
  const [a, b, c, d] = corners as [XZ, XZ, XZ, XZ];
  const mid = (p: XZ, q: XZ): XZ => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  // a-b is the first long side; the ridge runs parallel to it.
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) >= Math.hypot(c[0] - b[0], c[1] - b[1]);
  const [p, q, r, s] = long ? [a, b, c, d] : [b, c, d, a];
  const from = mid(p, s), to = mid(q, r);
  const lerp = (k: number): XZ => [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
  const e = lerp((1 - ridge) / 2), f = lerp((1 + ridge) / 2);
  const v = (pt: XZ, up = 0) => [pt[0], y + up, pt[1]];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    v(p), v(q), v(f, rise), v(p), v(f, rise), v(e, rise),
    v(r), v(s), v(e, rise), v(r), v(e, rise), v(f, rise),
    v(q), v(r), v(f, rise), v(s), v(p), v(e, rise),
  ].flat(), 3));
  geo.computeVertexNormals();
  solid(out, geo, color);
}

/**
 * Hotel Majapahit (Jl. Tunjungan 65). OSM maps it as a multipolygon relation the
 * exporter skips, so this follows that outline by hand: `u` runs south along the
 * street from its north-west corner, `v` runs back from the street. Heights are estimates.
 */
function majapahit(kit: Kit, out: Solids): (t: number) => void {
  const white = '#f6f1e4', green = '#25664c', tile = '#b8503a', glass = '#2c3c42';
  const P = (u: number, v: number): XZ => [-70.6 + 0.528 * u + 0.849 * v, -3.5 + 0.849 * u - 0.528 * v];
  const rect = (u0: number, u1: number, v0: number, v1: number) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];

  const wing = (u0: number, u1: number, v0: number, v1: number, gables = true) => {
    for (const f of faces(kit, rect(u0, u1, v0, v1))) {
      f.box(0, 3.9, -0.2, f.len, 8.6, 0.4, white);
      f.box(0, 0.35, 0.06, f.len, 0.7, 0.16, '#8d8578');
      if (v0 > 20) continue; // rear wings are barely seen from the road
      // Upper verandah: ledge and green balustrade.
      f.box(0, 4.35, 0.15, f.len + 0.2, 0.3, 0.9, white);
      f.box(0, 5.3, 0.55, f.len, 0.12, 0.1, green);
      f.box(0, 8.2, 0.1, f.len + 0.5, 0.45, 0.7, white);
      f.box(0, 8.55, 0.25, f.len + 1.4, 0.3, 1.3, green);
      const bays = Math.max(1, Math.round(f.len / 4));
      for (let i = 0; i < bays; i++) {
        const u = f.len * ((i + 0.5) / bays - 0.5);
        f.arch(u, 0.7, 2.3, 3.2, glass, green);
        f.arch(u, 4.6, 1.7, 3.1, glass, green);
        for (let k = -2; k <= 2; k++) f.box(u + k * 0.75, 4.9, 0.55, 0.08, 0.8, 0.08, green);
      }
      for (let i = 0; i <= bays; i++) f.box(f.len * (i / bays - 0.5), 4.2, 0.15, 0.55, 8, 0.3, white);
    }
    hip(out, rect(u0 - 0.7, u1 + 0.7, v0 - 0.7, v1 + 0.7), 8.7, 3.6, tile);
    if (!gables) return;
    for (const f of faces(kit, rect(u0, u1, v0, v1))) {
      // Street face and the end the driver approaches.
      const [x, z] = f.at(0);
      const u = 0.528 * (x + 70.6) + 0.849 * (z + 3.5), v = 0.849 * (x + 70.6) - 0.528 * (z + 3.5);
      if (v < v0 + 0.1 || u < u0 + 0.1) gable(kit, out, f, 0, 8.6, 3.6, green);
    }
  };
  wing(0, 18, -1.2, 15);
  wing(57, 95, -1.2, 15);
  wing(18, 57, 10, 21, false);
  wing(3, 16, 22, 54, false);
  wing(74, 92, 22, 54, false);
  wing(20, 70, 36, 48, false);

  // Arched porte-cochère in the recess between the wings.
  for (const f of faces(kit, rect(28, 47, 0, 10))) {
    const bays = f.len > 12 ? 3 : 1;
    for (let i = 0; i <= bays; i++) f.box(f.len * (i / bays - 0.5), 2.1, -0.3, 0.8, 4.2, 0.8, white);
    const r = f.len / bays / 2 - 0.4;
    for (let i = 0; i < bays; i++) for (let k = 0; k < 9; k++) {
      const a = (k + 0.5) * Math.PI / 9, u = f.len * ((i + 0.5) / bays - 0.5);
      f.box(u + Math.cos(a) * r, 2.6 + Math.sin(a) * Math.min(r, 2.1), -0.2,
        r * 0.42, 0.34, 0.6, white, Math.atan2(Math.min(r, 2.1) * Math.cos(a), -r * Math.sin(a)));
    }
    f.box(0, 5.15, -0.2, f.len + 0.6, 0.6, 1, white);
    f.box(0, 6.35, -0.2, f.len, 0.16, 0.3, green);
    for (let u = -f.len / 2; u <= f.len / 2 + 0.01; u += 1.1) f.box(u, 5.9, -0.2, 0.14, 0.9, 0.14, green);
  }
  hip(out, rect(28, 47, 0, 10), 5.3, 0.8, tile);
  for (const u of [33.5, 41.5]) {
    const [x, z] = P(u, 5);
    kit.glow(x, 4.5, z, 0.7, 0.5, 0.7, '#ffd58a');
  }

  // The flag tower, scene of the 19 September 1945 incident.
  const tower = faces(kit, rect(33, 42, 11, 20));
  for (const f of tower) {
    f.box(0, 9.5, -0.2, f.len, 19, 0.4, white);
    for (const y of [11.8, 17.2, 19.2]) f.box(0, y, 0.15, f.len + 0.7, 0.45, 0.9, y === 17.2 ? green : white);
    for (const u of [-2.2, 2.2]) f.arch(u, 12.6, 1.6, 4, glass, green);
    f.arch(0, 17.5, 2.4, 1.6, glass, green);
    for (const u of [-4.3, 4.3]) {
      f.box(u, 10.5, 0, 0.9, 21, 0.9, white);
      f.box(u, 21.4, 0, 1.2, 0.8, 1.2, green);
    }
    gable(kit, out, f, 0, 19.3, 2.9, green);
  }
  hip(out, rect(32.4, 42.6, 10.4, 20.6), 19.4, 5, '#2f7a5a', 0);
  const [px, pz] = P(37.5, 15.5);
  kit.cylinder(px, 29, pz, 0.18, 11, '#dfe3e6');
  kit.sphere(px, 34.6, pz, 0.35, 0.35, 0.35, '#e8b33f');

  // Indonesian red and white, broadside to the approach.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e0121c';
  g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 32, 64, 32);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.PlaneGeometry(6, 4, 12, 1).translate(3, 0, 0);
  const flag = new THREE.Mesh(cloth, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  flag.position.set(px, 32.2, pz);
  flag.rotation.y = Math.atan2(-0.528, 0.849); // fly from the pole back towards +v
  kit.root.add(flag);

  // Front garden, low fence on the property line and two royal palms.
  const street = faces(kit, rect(18, 57, -1.2, 10))[0]!;
  const [lx, lz] = P(37.5, 4.4);
  kit.box(lx, 0.04, lz, 39, 0.1, 11, '#5d8a45', street.yaw);
  for (let u = -19; u <= 19; u += 1.6) {
    if (Math.abs(u) < 7) continue;
    street.box(u, 0.65, -0.2, 0.3, 1.3, 0.3, white);
    street.box(u + 0.8, 1, -0.2, 1.6, 0.1, 0.1, green);
  }
  for (const u of [21.5, 53.5]) {
    const [x, z] = P(u, 2);
    kit.cylinder(x, 4.5, z, 0.28, 9, '#b9b0a0');
    kit.cylinder(x, 9.5, z, 0.22, 1.4, '#4f7f3a');
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      kit.box(x + Math.sin(a) * 1.5, 10, z + Math.cos(a) * 1.5, 0.7, 0.08, 3.2, '#3f7a36', a, 0.35);
    }
  }

  const rest = cloth.getAttribute('position').array.slice();
  return t => {
    const pos = cloth.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3]!;
      pos.setZ(i, Math.sin(x * 1.5 - t * 6) * 0.07 * x);
    }
    pos.needsUpdate = true;
  };
}

/** Tunjungan Romansa: twin-lantern posts with bulb strings over the road. */
function romansa(kit: Kit) {
  const iron = '#1f4a3c';
  for (let s = 150; s <= 690; s += 30) {
    for (const side of [-1, 1]) {
      const p = kit.at(s, side * 9.6);
      if (!kit.clear(p.x, p.z, 0.3)) continue;
      kit.cylinder(p.x, 3.9, p.z, 0.13, 7.8, iron);
      kit.cylinder(p.x, 0.5, p.z, 0.3, 1, iron);
      kit.sphere(p.x, 7.9, p.z, 0.22, 0.22, 0.22, '#d5a84a');
      for (const k of [-0.6, 0.6]) {
        const l = kit.at(s, side * 9.6 + k);
        kit.box((p.x + l.x) / 2, 5.3, (p.z + l.z) / 2, 0.08, 0.08, 0.7, iron, l.yaw + Math.PI / 2);
        kit.glow(l.x, 4.95, l.z, 0.34, 0.5, 0.34, '#ffd791');
        kit.cone(l.x, 5.35, l.z, 0.3, 0.3, iron);
      }
    }
    let last: { x: number; y: number; z: number } | null = null;
    for (let i = -8; i <= 8; i++) {
      const l = i / 8;
      const p = kit.at(s, l * 9.6);
      const y = 7.7 - 1.1 * (1 - l * l);
      kit.glow(p.x, y - 0.18, p.z, 0.17, 0.24, 0.17, ['#ffe2a3', '#ffb45c', '#fff3d0'][(i + 8) % 3]!);
      if (last) {
        const dx = p.x - last.x, dy = y - last.y, dz = p.z - last.z;
        const flat = Math.hypot(dx, dz);
        kit.box((p.x + last.x) / 2, (y + last.y) / 2, (p.z + last.z) / 2, 0.035, 0.035, Math.hypot(flat, dy),
          '#26302f', Math.atan2(dx, dz), -Math.atan2(dy, flat));
      }
      last = { x: p.x, y, z: p.z };
    }
  }
}

function muralTexture(title: string, sub: string, bg: string, accent: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 288;
  const g = canvas.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 288);
  // Sunburst and kampung rooftops behind the lettering.
  g.fillStyle = accent;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.moveTo(512, 300);
    g.arc(512, 300, 620, Math.PI * (1 + i / 9), Math.PI * (1 + (i + 0.45) / 9));
    g.fill();
  }
  for (let i = 0; i < 12; i++) {
    const x = i * 90 - 20, h = 36 + (i * 37) % 40;
    g.fillStyle = ['#c2452f', '#e8a93a', '#2f7a6b', '#e9e0c9'][i % 4]!;
    g.fillRect(x, 288 - h, 74, h);
    g.beginPath();
    g.moveTo(x - 8, 288 - h);
    g.lineTo(x + 37, 258 - h);
    g.lineTo(x + 82, 288 - h);
    g.fill();
  }
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 14;
  g.strokeStyle = '#1d2430';
  g.fillStyle = '#fff6dc';
  for (const [text, y, size] of [[title, 112, 92], [sub, 176, 46]] as const) {
    g.font = `900 ${size}px system-ui, sans-serif`;
    g.strokeText(text, 512, y, 960);
    g.fillText(text, 512, y, 960);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Painted walls on lots where OSM has no building against the street. */
function murals(kit: Kit) {
  const art = [
    muralTexture('MLAKU-MLAKU', 'NANG TUNJUNGAN', '#1f6f8b', '#2a85a3'),
    muralTexture('AREK SUROBOYO', 'WANI! · 10 NOPEMBER', '#a9342b', '#c04a35'),
  ].map(map => new THREE.MeshBasicMaterial({ map }));
  const panel = new THREE.PlaneGeometry(12, 3.4);
  ([[130, -1], [200, 1], [240, -1], [690, -1]] as const).forEach(([s, side], i) => {
    const p = kit.at(s, side * 11.4), road = kit.at(s, 0);
    if (!kit.clear(p.x, p.z, 0.5)) return;
    const yaw = Math.atan2(road.x - p.x, road.z - p.z);
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    kit.box(p.x, 1.85, p.z, 12.3, 3.7, 0.35, '#d8cfbd', yaw);
    kit.box(p.x, 3.8, p.z, 12.6, 0.22, 0.55, '#9b5a44', yaw);
    const mesh = new THREE.Mesh(panel, art[i % art.length]!);
    mesh.position.set(p.x + nx * 0.19, 1.85, p.z + nz * 0.19);
    mesh.rotation.y = yaw;
    kit.root.add(mesh);
  });
}

export const TUNJUNGAN: Dressing = {
  replaces: /^(Museum Surabaya|Mal Pelayanan Publik)/,
  build(kit) {
    const out: Solids = [];
    const [museum] = kit.find(/^Museum Surabaya/), [annex] = kit.find(/^Mal Pelayanan Publik/);
    if (museum && annex) siola(kit, out, museum.ring, annex.ring);
    const wave = majapahit(kit, out);
    romansa(kit);
    murals(kit);
    const merged = new THREE.Mesh(mergeGeometries(out)!,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
    merged.castShadow = merged.receiveShadow = true;
    out.forEach(g => g.dispose());
    kit.root.add(merged);
    return wave;
  },
};
