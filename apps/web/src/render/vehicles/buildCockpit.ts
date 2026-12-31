import * as THREE from 'three';
import { FORMULA_BODY, FORMULA_WHEELS, VEHICLES_BY_ID, type VehicleId, type VehicleSimState } from '@brum/shared';

export interface Cockpit {
  vehicleId: VehicleId;
  root: THREE.Group;
  /** steer: visual steering, -1..1, positive to the right. Optional racer state drives live F1 steering wheel OLED. */
  update(steer: number, state?: VehicleSimState): void;
  dispose(): void;
}

type Vec = [number, number, number];

interface FormulaDash {
  texture: THREE.CanvasTexture;
  draw(gear: number, kmh: number, rpm01: number): void;
}

function createFormulaDash(): FormulaDash | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  let lastKey = '';
  const draw = (gear: number, kmh: number, rpm01: number) => {
    const g = Math.max(1, Math.min(8, Math.round(gear || 1)));
    const k = Math.max(0, Math.min(399, Math.round(kmh)));
    const leds = Math.round(Math.max(0, Math.min(1, rpm01)) * 15);
    const key = `${g}|${k}|${leds}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#253142';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 124);

    // 15-LED Formula shift bar (5 green, 5 red, 5 cyan/blue)
    for (let i = 0; i < 15; i++) {
      const lit = i < leds;
      const col = i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#38bdf8';
      ctx.fillStyle = lit ? col : '#1a222e';
      ctx.beginPath();
      ctx.arc(16 + i * 16, 18, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center bold gear numeral
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = leds >= 13 ? '#f87171' : '#facc15';
    ctx.font = '900 66px "Arial Black", sans-serif';
    ctx.fillText(String(g), 128, 72);

    // Left: KM/H readout
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px monospace';
    ctx.fillText('KM/H', 14, 52);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 28px monospace';
    ctx.fillText(String(k).padStart(3, ' '), 12, 82);

    // Right: RPM % / mode indicator
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px monospace';
    ctx.fillText('RPM', 242, 52);
    ctx.fillStyle = leds >= 13 ? '#38bdf8' : '#e2e8f0';
    ctx.font = '800 22px monospace';
    const rpmK = (3.6 + Math.max(0, Math.min(1, rpm01)) * 8.9).toFixed(1);
    ctx.fillText(`${rpmK}k`, 244, 80);

    // Bottom status bar
    ctx.fillStyle = '#141b26';
    ctx.fillRect(10, 102, 236, 16);
    ctx.fillStyle = '#22d3ee';
    ctx.textAlign = 'center';
    ctx.font = '700 11px monospace';
    ctx.fillText('FORMULA · SLICK · 240HZ', 128, 111);

    texture.needsUpdate = true;
  };
  draw(1, 0, 0.14);
  return { texture, draw };
}

/**
 * Driver's-eye foreground for the bumper camera. Coordinates are camera space
 * (-Z forward), laid out for 16:9: at 1 m the view is about 2 m wide and 1.1 m high.
 */
export function buildCockpit(vehicleId: VehicleId): Cockpit {
  const root = new THREE.Group();
  const colors = VEHICLES_BY_ID[vehicleId].colors;
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const extraMaterials: THREE.Material[] = [];
  const extraTextures: THREE.Texture[] = [];

  const paint = (color: string, roughness = 0.45, metalness = 0.22) => {
    const key = `${color}|${roughness}|${metalness}`;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 1.15 });
      materials.set(key, m);
    }
    return m;
  };
  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    color: string,
    at: Vec,
    rotate: Vec = [0, 0, 0],
    roughness?: number,
    metalness?: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, paint(color, roughness, metalness));
    mesh.position.set(...at);
    mesh.rotation.set(...rotate);
    parent.add(mesh);
    return mesh;
  };
  const box = (
    parent: THREE.Object3D,
    size: Vec,
    color: string,
    at: Vec,
    rotate?: Vec,
    roughness?: number,
    metalness?: number,
  ) => add(parent, new THREE.BoxGeometry(...size), color, at, rotate, roughness, metalness);
  /** Round bar between two points. */
  const bar = (
    parent: THREE.Object3D,
    from: Vec,
    to: Vec,
    radius: number,
    color: string,
    roughness?: number,
    metalness?: number,
  ) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const mesh = add(parent, new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 10), color, [0, 0, 0], [0, 0, 0], roughness, metalness);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  };
  const ball = (parent: THREE.Object3D, radius: number, color: string, at: Vec) =>
    add(parent, new THREE.SphereGeometry(radius, 12, 8), color, at);

  const rider = vehicleId === 'ojol-gacor' || vehicleId === 'matic-emak';
  const bajaj = vehicleId === 'bajaj-turbo';
  const formula = vehicleId === 'formula-openwheel';
  const sleeve = vehicleId === 'matic-emak' ? '#ec5f9d' : vehicleId === 'ojol-gacor' ? '#149a3c' : '#c96a2b';
  const skin = '#b47a52', black = '#17181d', chrome = '#b9c0c8', carbon = '#1b1f27';
  const wheel = new THREE.Group();
  const frontWheelPivots: THREE.Object3D[] = [];
  let formulaDash: FormulaDash | null = null;

  if (formula) {
    // Open-wheel Formula cockpit inspired by Monaco Opus/Astra: carbon monocoque, halo, live F1 OLED steering wheel,
    // aero mirrors, wishbones and steering front slick tyres — all respecting FORMULA_BODY & P3-07 sight-line clearance.
    const eye = VEHICLES_BY_ID[vehicleId].cockpitEye!;
    const pt = (x: number, y: number, z: number): Vec => [x, y - eye.heightM, -(z - eye.forwardM)];
    const {
      tubFrontM, tubBackM, tubTopM, tubHalfWidthM,
      noseTipM, noseTopM, haloFrontM, haloBackM, haloTopM, haloHalfWidthM,
    } = FORMULA_BODY;
    const frontZ = FORMULA_WHEELS.wheelbaseM / 2;
    const frontHalfTrack = FORMULA_WHEELS.frontTrackM / 2;

    // Monocoque tub sides & sculpted glossy painted nose cone (below eye sight-line)
    for (const side of [-1, 1]) {
      bar(root, pt(side * tubHalfWidthM, tubTopM, tubBackM), pt(side * tubHalfWidthM, tubTopM, tubFrontM), 0.032, colors.primary, 0.24, 0.35);
      box(root, [0.06, 0.16, tubFrontM - tubBackM], carbon, pt(side * (tubHalfWidthM + 0.02), tubTopM - 0.09, (tubFrontM + tubBackM) / 2), [0, 0, 0], 0.42, 0.28);
      // Halo side hoops + sleek titanium upper bar (passes behind/above eye level)
      bar(root, pt(side * haloHalfWidthM, haloTopM, haloFrontM), pt(side * haloHalfWidthM, tubTopM, haloBackM), 0.022, carbon, 0.32, 0.45);
      // Side aero rear-view mirrors on carbon stalks
      bar(root, pt(side * tubHalfWidthM, tubTopM - 0.02, 0.56), pt(side * 0.44, tubTopM + 0.03, 0.62), 0.009, carbon, 0.35, 0.4);
      box(root, [0.13, 0.055, 0.04], colors.primary, pt(side * 0.46, tubTopM + 0.04, 0.62), [0, side * -0.18, 0], 0.24, 0.35);
      box(root, [0.11, 0.042, 0.008], '#9ec5df', pt(side * 0.455, tubTopM + 0.04, 0.598), [0, side * -0.18, 0], 0.06, 0.92);

      // Front double-wishbone suspension arms visible from driver's eye
      bar(root, pt(side * 0.18, noseTopM - 0.02, frontZ - 0.22), pt(side * (frontHalfTrack - 0.14), 0.36, frontZ), 0.011, carbon, 0.38, 0.35);
      bar(root, pt(side * 0.16, noseTopM - 0.04, frontZ + 0.18), pt(side * (frontHalfTrack - 0.14), 0.36, frontZ), 0.011, carbon, 0.38, 0.35);

      // Visible front slick tyres that physically turn with steering!
      const pivot = new THREE.Group();
      pivot.position.set(...pt(side * frontHalfTrack, FORMULA_WHEELS.front.radiusM, frontZ));
      const tyre = new THREE.Mesh(
        new THREE.CylinderGeometry(FORMULA_WHEELS.front.radiusM, FORMULA_WHEELS.front.radiusM, FORMULA_WHEELS.front.widthM, 20),
        paint('#1e2128', 0.72, 0.05),
      );
      tyre.rotation.z = Math.PI / 2;
      pivot.add(tyre);
      // Red soft-compound sidewall stripe ring
      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(FORMULA_WHEELS.front.radiusM + 0.002, FORMULA_WHEELS.front.radiusM + 0.002, 0.035, 20),
        paint('#e10600', 0.45, 0.1),
      );
      stripe.rotation.z = Math.PI / 2;
      stripe.position.x = -side * (FORMULA_WHEELS.front.widthM * 0.42);
      pivot.add(stripe);
      root.add(pivot);
      frontWheelPivots.push(pivot);
    }
    bar(root, pt(-haloHalfWidthM, haloTopM, haloFrontM), pt(haloHalfWidthM, haloTopM, haloFrontM), 0.026, carbon, 0.32, 0.45);
    // Tapered painted nose cone + white racing stripe
    box(root, [0.34, 0.08, noseTipM - tubFrontM], colors.primary, pt(0, noseTopM - 0.04, (noseTipM + tubFrontM) / 2), [0.06, 0, 0], 0.22, 0.38);
    box(root, [0.07, 0.01, noseTipM - tubFrontM - 0.2], colors.secondary, pt(0, noseTopM + 0.005, (noseTipM + tubFrontM) / 2), [0.06, 0, 0], 0.26, 0.2);
    // Carbon steering column
    bar(root, pt(0, 0.44, 0.72), pt(0, 0.5, 0.32), 0.018, carbon, 0.4, 0.35);

    // Authentic F1 butterfly / rectangular carbon steering wheel with live OLED telemetry screen
    wheel.position.set(...pt(0, 0.50, 0.30));
    wheel.rotation.x = 0.24;
    box(wheel, [0.27, 0.135, 0.022], carbon, [0, 0, 0], [0, 0, 0], 0.36, 0.35);
    // Sculpted side grips (alcantara black) & gloved hands
    for (const side of [-1, 1]) {
      box(wheel, [0.036, 0.145, 0.034], '#14161b', [side * 0.14, -0.005, 0.004], [0, 0, side * 0.06], 0.85, 0.04);
      // Carbon shift paddles behind wheel
      box(wheel, [0.042, 0.026, 0.008], '#303642', [side * 0.095, 0.022, -0.024], [0, 0, 0], 0.3, 0.6);
      // Colored rotary switches & thumb encoders
      ball(wheel, 0.011, side < 0 ? '#ef4444' : '#3b82f6', [side * 0.095, 0.035, 0.014]);
      ball(wheel, 0.010, side < 0 ? '#eab308' : '#22c55e', [side * 0.095, -0.015, 0.014]);
    }
    ball(wheel, 0.013, '#f97316', [0, -0.048, 0.014]);
    ball(wheel, 0.011, '#a855f7', [-0.042, -0.048, 0.014]);
    ball(wheel, 0.011, '#06b6d4', [0.042, -0.048, 0.014]);

    formulaDash = createFormulaDash();
    if (formulaDash) {
      extraTextures.push(formulaDash.texture);
      const screenMat = new THREE.MeshBasicMaterial({ map: formulaDash.texture });
      extraMaterials.push(screenMat);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.072), screenMat);
      screen.position.set(0, 0.012, 0.013);
      wheel.add(screen);
    } else {
      box(wheel, [0.14, 0.068, 0.004], '#0b1220', [0, 0.012, 0.012]);
    }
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
    update(steer, state) {
      // Handlebars yaw on their fork; a steering wheel rolls about its column.
      if (rider || bajaj) wheel.rotation.y = -steer * 0.35;
      else wheel.rotation.z = -steer * (formula ? 0.95 : 1.1);
      for (const pivot of frontWheelPivots) {
        pivot.rotation.y = -steer * 0.28;
      }
      if (formulaDash && state) {
        formulaDash.draw(state.gear ?? 1, Math.abs(state.speedMs) * 3.6, state.rpm01 ?? 0.14);
      }
    },
    dispose() {
      root.traverse(obj => { if (obj instanceof THREE.Mesh) obj.geometry.dispose(); });
      for (const material of materials.values()) material.dispose();
      for (const material of extraMaterials) material.dispose();
      for (const texture of extraTextures) texture.dispose();
    },
  };
}
