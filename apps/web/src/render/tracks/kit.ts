import * as THREE from 'three';
import type { CircuitDef, TrackSpline } from '@brum/shared';
import { createSignTexture, type SignTextureOptions } from '../materials/paperMaterials';

export type Ring = [number, number][];
export type City = {
  buildings: [number, Ring, string][];
  roads: [number, Ring][];
  green: [number, Ring][];
};

/** District-specific landmarks. `replaces` removes the generic OSM extrusion. */
export interface Dressing {
  replaces?: RegExp;
  build(kit: Kit): void | ((elapsedSec: number) => void);
}

export interface Building {
  name: string;
  height: number;
  ring: Ring;
  x: number;
  z: number;
}

/** Half road width plus kerb: nothing solid may stand closer to the centreline. */
export const ROAD_CLEARANCE = 9;

type Shape = 'box' | 'cylinder' | 'cone' | 'sphere';
const UP = new THREE.Object3D();

/** Instances split into map tiles, so parts behind the camera or outside the shadow box are skipped. */
export function addTiled(root: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material,
  list: [THREE.Matrix4, string][], castShadow = true, receiveShadow = castShadow) {
  const tiles = new Map<string, [THREE.Matrix4, string][]>();
  for (const item of list) {
    const e = item[0].elements;
    const key = Math.floor(e[12]! / 192) + ',' + Math.floor(e[14]! / 192);
    const tile = tiles.get(key);
    if (tile) tile.push(item);
    else tiles.set(key, [item]);
  }
  const tint = new THREE.Color();
  for (const tile of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, tile.length);
    tile.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint.set(color));
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    root.add(mesh);
  }
}

// Coordinates are local metres: +X east, +Z south, +Y up. A yaw of 0 faces +Z
// (south); Math.PI/2 faces +X (east). Everything here is batched by shape, so
// thousands of parts cost a handful of draw calls.
export class Kit {
  private parts = new Map<string, [THREE.Matrix4, string][]>();
  private cells = new Map<string, [number, number][]>();

  constructor(
    readonly root: THREE.Group,
    readonly circuit: CircuitDef,
    readonly spline: TrackSpline,
    readonly city: City,
  ) {
    for (let s = 0; s < spline.length; s += 3) {
      const { pos } = spline.sample(s);
      const key = Math.floor(pos.x / 32) + ',' + Math.floor(pos.z / 32);
      const points = this.cells.get(key) ?? [];
      points.push([pos.x, pos.z]);
      this.cells.set(key, points);
    }
  }

  private add(shape: Shape, glow: boolean, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, color: string, yaw: number, pitch: number, roll: number) {
    UP.position.set(x, y, z);
    UP.rotation.set(pitch, yaw, roll, 'YXZ');
    UP.scale.set(sx, sy, sz);
    UP.updateMatrix();
    const key = shape + (glow ? ':glow' : '');
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, list = []);
    list.push([UP.matrix.clone(), color]);
  }

  /** Box centred at (x,y,z): width along local X, depth along local Z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string,
    yaw = 0, pitch = 0, roll = 0) {
    this.add('box', false, x, y, z, w, h, d, color, yaw, pitch, roll);
  }

  /** Self-lit box (lamps, lit windows, neon). */
  glow(x: number, y: number, z: number, w: number, h: number, d: number, color: string, yaw = 0) {
    this.add('box', true, x, y, z, w, h, d, color, yaw, 0, 0);
  }

  cylinder(x: number, y: number, z: number, radius: number, height: number, color: string,
    yaw = 0, pitch = 0, roll = 0) {
    this.add('cylinder', false, x, y, z, radius * 2, height, radius * 2, color, yaw, pitch, roll);
  }

  cone(x: number, y: number, z: number, radius: number, height: number, color: string, yaw = 0) {
    this.add('cone', false, x, y, z, radius * 2, height, radius * 2, color, yaw, 0, 0);
  }

  sphere(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: string) {
    this.add('sphere', false, x, y, z, rx * 2, ry * 2, rz * 2, color, 0, 0, 0);
  }

  /** World position at chainage s; positive lateral is to the driver's right. */
  at(s: number, lateral = 0) {
    const len = this.spline.length;
    const smp = this.spline.sample(((s % len) + len) % len);
    const fx = -smp.tangent.z, fz = smp.tangent.x;
    const scale = lateral / (Math.hypot(fx, fz) || 1);
    return { x: smp.pos.x + fx * scale, y: smp.pos.y, z: smp.pos.z + fz * scale, yaw: smp.yaw };
  }

  /** Horizontal distance to the racing centreline (capped at about 64 m). */
  distanceToTrack(x: number, z: number) {
    let best = 64;
    const cx = Math.floor(x / 32), cz = Math.floor(z / 32);
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++)
      for (const [px, pz] of this.cells.get(cx + i + ',' + (cz + k)) ?? [])
        best = Math.min(best, Math.hypot(px - x, pz - z));
    return best;
  }

  /** True when a footprint of this radius stays off the road. */
  clear(x: number, z: number, radius: number) {
    return this.distanceToTrack(x, z) - radius >= ROAD_CLEARANCE;
  }

  /** Text panel. `yaw` is the direction the lettering faces. */
  sign(title: string, subtitle: string, at: { x: number; y: number; z: number; yaw: number; width: number; height: number },
    opts: SignTextureOptions = {}) {
    const map = createSignTexture(title, subtitle, {
      style: 'heritage', width: 768, height: Math.max(64, Math.round(768 * at.height / at.width)), ...opts,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(at.width, at.height), new THREE.MeshBasicMaterial({ map }));
    mesh.position.set(at.x, at.y, at.z);
    mesh.rotation.y = at.yaw;
    this.root.add(mesh);
    return mesh;
  }

  /** OSM footprints whose name matches, with their centroid. */
  find(pattern: RegExp): Building[] {
    return this.city.buildings.filter(b => pattern.test(b[2])).map(([height, ring, name]) => ({
      name, height, ring,
      x: ring.reduce((a, p) => a + p[0], 0) / ring.length,
      z: ring.reduce((a, p) => a + p[1], 0) / ring.length,
    }));
  }

  /** The footprint edge facing the racing street: midpoint, outward yaw and width. */
  frontage(ring: Ring, minWidth = 6) {
    let best = Infinity;
    let face: { x: number; z: number; yaw: number; width: number; distance: number } | null = null;
    ring.forEach(([x, z], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const width = Math.hypot(bx - x, bz - z);
      if (width < minWidth) return;
      const mx = (x + bx) / 2, mz = (z + bz) / 2;
      for (const { pos } of this.spline.samples) {
        const dx = pos.x - mx, dz = pos.z - mz;
        const distance = Math.hypot(dx, dz);
        if (distance >= best) continue;
        const facing = ((bz - z) * dx - (bx - x) * dz) / width;
        if (Math.abs(facing) < distance * 0.8) continue;
        best = distance;
        const side = Math.sign(facing);
        face = { x: mx, z: mz, yaw: Math.atan2(side * (bz - z), side * (x - bx)), width, distance };
      }
    });
    return face as { x: number; z: number; yaw: number; width: number; distance: number } | null;
  }

  /** Emits the batched parts into the scene. Call once. */
  flush() {
    const geometry: Record<Shape, () => THREE.BufferGeometry> = {
      box: () => new THREE.BoxGeometry(),
      cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      cone: () => new THREE.ConeGeometry(0.5, 1, 10),
      sphere: () => new THREE.SphereGeometry(0.5, 10, 7),
    };
    for (const [key, list] of this.parts) {
      const [shape, glow] = key.split(':') as [Shape, string?];
      const material = glow
        ? new THREE.MeshBasicMaterial({ color: '#ffffff' })
        : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
      addTiled(this.root, geometry[shape](), material, list, !glow);
    }
    this.parts.clear();
  }
}
