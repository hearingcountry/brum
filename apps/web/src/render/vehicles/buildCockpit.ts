import * as THREE from 'three';
import { FORMULA_BODY, VEHICLES_BY_ID, type VehicleId } from '@brum/shared';

export interface Cockpit {
  vehicleId: VehicleId;
  root: THREE.Group;
  /** steer: visual steering, -1..1, positive to the right. */
  update(steer: number): void;
  dispose(): void;
}

type Vec = [number, number, number];

/**
 * Driver's-eye foreground for the bumper camera. Coordinates are camera space
 * (-Z forward), laid out for 16:9: at 1 m the view is about 2 m wide and 1.1 m high.
 */
export function buildCockpit(vehicleId: VehicleId): Cockpit {
  const root = new THREE.Group();
  const colors = VEHICLES_BY_ID[vehicleId].colors;
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const paint = (color: string) => {
    let m = materials.get(color);
    if (!m) materials.set(color, m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 }));
    return m;
  };
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: string, at: Vec, rotate: Vec = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, paint(color));
    mesh.position.set(...at);
    mesh.rotation.set(...rotate);
    parent.add(mesh);
    return mesh;
  };
  const box = (parent: THREE.Object3D, size: Vec, color: string, at: Vec, rotate?: Vec) =>
    add(parent, new THREE.BoxGeometry(...size), color, at, rotate);
  /** Round bar between two points. */
  const bar = (parent: THREE.Object3D, from: Vec, to: Vec, radius: number, color: string) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const mesh = add(parent, new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 10), color, [0, 0, 0]);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  };
  const ball = (parent: THREE.Object3D, radius: number, color: string, at: Vec) =>
    add(parent, new THREE.SphereGeometry(radius, 12, 8), color, at);

  const rider = vehicleId === 'ojol-gacor' || vehicleId === 'matic-emak';
  const bajaj = vehicleId === 'bajaj-turbo';
  const formula = vehicleId === 'formula-openwheel';
  const sleeve = vehicleId === 'matic-emak' ? '#ec5f9d' : vehicleId === 'ojol-gacor' ? '#149a3c' : '#c96a2b';
  const skin = '#b47a52', black = '#17181d', chrome = '#b9c0c8';
  const wheel = new THREE.Group();

  if (formula) {
    // Open cockpit: world points converted to camera space, where the eye is the origin and -Z is forward.
    const eye = VEHICLES_BY_ID[vehicleId].cockpitEye!;
    const pt = (x: number, y: number, z: number): Vec => [x, y - eye.heightM, -(z - eye.forwardM)];
    const { tubFrontM, tubBackM, tubTopM, tubHalfWidthM, noseTipM, noseTopM, haloFrontM, haloBackM, haloTopM, haloHalfWidthM } = FORMULA_BODY;
    for (const side of [-1, 1]) {
      bar(root, pt(side * tubHalfWidthM, tubTopM, tubBackM), pt(side * tubHalfWidthM, tubTopM, tubFrontM), 0.03, colors.primary);
      bar(root, pt(side * haloHalfWidthM, haloTopM, haloFrontM), pt(side * haloHalfWidthM, tubTopM, haloBackM), 0.022, black);
    }
    bar(root, pt(-haloHalfWidthM, haloTopM, haloFrontM), pt(haloHalfWidthM, haloTopM, haloFrontM), 0.026, black);
    box(root, [0.36, 0.04, noseTipM - tubFrontM], colors.primary, pt(0, noseTopM - 0.02, (noseTipM + tubFrontM) / 2));
    wheel.position.set(...pt(0, 0.5, 0.3));
    add(wheel, new THREE.TorusGeometry(0.15, 0.022, 10, 36), black, [0, 0, 0]);
    box(wheel, [0.3, 0.03, 0.02], black, [0, 0, 0]);
    ball(wheel, 0.04, colors.accent, [0, 0, 0.01]);
  } else if (rider || bajaj) {
    wheel.position.set(0, -0.31, -0.9);
    bar(wheel, [-0.48, 0.02, 0.06], [0.48, 0.02, 0.06], 0.022, chrome);
    for (const side of [-1, 1]) {
      bar(wheel, [side * 0.34, 0.02, 0.06], [side * 0.52, 0.02, 0.07], 0.038, black);
      ball(wheel, 0.058, black, [side * 0.4, 0.04, 0.07]);
      bar(wheel, [side * 0.41, 0.03, 0.09], [side * 0.5, -0.32, 0.42], 0.06, sleeve);
      ball(wheel, 0.03, skin, [side * 0.34, 0.04, 0.07]);
      if (rider) {
        bar(wheel, [side * 0.18, 0.02, 0.04], [side * 0.5, 0.19, -0.02], 0.01, black);
        const mirror = ball(wheel, 0.075, black, [side * 0.53, 0.21, -0.02]);
        mirror.scale.set(1.25, 0.75, 0.35);
        ball(wheel, 0.06, '#8fb4cc', [side * 0.53, 0.21, 0.005]).scale.set(1.2, 0.68, 0.2);
      }
    }
    box(wheel, [0.19, 0.08, 0.09], black, [0, 0.03, 0.02], [0.35, 0, 0]);
    box(wheel, [0.12, 0.004, 0.05], '#9fe8c4', [0, 0.072, 0.036], [0.35, 0, 0]);
    box(root, [rider ? 0.3 : 1.7, 0.2, 0.2], colors.primary, [0, -0.58, -1.05], [0.3, 0, 0]);
    if (bajaj) {
      // Windscreen frame and the canvas roof edge.
      for (const side of [-1, 1]) bar(root, [side * 1.08, -0.55, -1], [side * 0.95, 0.55, -1], 0.028, colors.secondary);
      box(root, [2, 0.1, 0.1], colors.secondary, [0, 0.565, -1]);
      box(root, [2, 0.03, 0.1], colors.accent, [0, 0.5, -1]);
      bar(root, [0.14, 0.48, -0.98], [0.14, 0.36, -0.98], 0.004, black);
      ball(root, 0.032, '#f5c400', [0.14, 0.34, -0.98]);
    }
  } else {
    // Right-hand drive: the wheel sits right of centre.
    box(root, [2.3, 0.26, 0.3], '#262a31', [0, -0.53, -1.05]);
    box(root, [2.3, 0.022, 0.02], colors.primary, [0, -0.405, -0.89]);
    box(root, [0.3, 0.08, 0.06], black, [0.3, -0.37, -0.94]);
    box(root, [0.22, 0.04, 0.005], '#9fe8c4', [0.3, -0.37, -0.908]);
    // Thin dark trim near the frame edge: a corner must stay readable past the pillars.
    for (const side of [-1, 1]) bar(root, [side * 1.1, -0.5, -1], [side * 0.93, 0.58, -1], 0.032, '#262a31');
    box(root, [2, 0.09, 0.1], '#262a31', [0, 0.59, -1]);
    // Mirror sits left of the right-hand driver, clear of the HUD item slot.
    box(root, [0.24, 0.075, 0.03], black, [-0.24, 0.47, -0.95]);
    box(root, [0.21, 0.05, 0.005], '#8fb4cc', [-0.24, 0.47, -0.933]);
    wheel.position.set(0.3, -0.43, -0.85);
    add(wheel, new THREE.TorusGeometry(0.22, 0.026, 10, 40), black, [0, 0, 0]);
    box(wheel, [0.42, 0.035, 0.02], black, [0, 0, 0]);
    box(wheel, [0.035, 0.22, 0.02], black, [0, -0.11, 0]);
    ball(wheel, 0.05, colors.accent, [0, 0, 0.01]);
    for (const side of [-1, 1]) {
      ball(wheel, 0.046, skin, [side * 0.2, 0.09, 0.02]);
      bar(wheel, [side * 0.21, 0.08, 0.03], [side * 0.34, -0.26, 0.22], 0.048, sleeve);
    }
  }
  root.add(wheel);

  return {
    vehicleId,
    root,
    update(steer) {
      // Handlebars yaw on their fork; a steering wheel rolls about its column.
      if (rider || bajaj) wheel.rotation.y = -steer * 0.35;
      else wheel.rotation.z = -steer * 1.1;
    },
    dispose() {
      root.traverse(obj => { if (obj instanceof THREE.Mesh) obj.geometry.dispose(); });
      for (const material of materials.values()) material.dispose();
    },
  };
}
