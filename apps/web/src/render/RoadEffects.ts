import * as THREE from 'three';
import type { RaceRuntimeState } from '../contracts';
import type { VehicleVisualRig } from './vehicles/buildVehicleMesh';

// Integrate density along a camera ray through a sphere. The billboard only bounds
// the ray footprint. Near the edge both the chord and the density approach zero.
function plumeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 disc;
      varying vec3 tint;
      void main(){
        disc = position.xy * 2.;
        tint = instanceColor;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        center.xy += position.xy * instanceMatrix[0].x;
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `
      varying vec2 disc;
      varying vec3 tint;
      void main(){
        float h = sqrt(max(0., 1. - dot(disc,disc)));
        // Integral of (1 - r²) along the chord is 4h³/3.
        float opacity = 1. - exp(-0.33 * h*h*h);
        gl_FragColor = vec4(tint, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const rubber = 192;
const cloud = new THREE.Color('#c4c6c5');
const sand = new THREE.Color('#cfa373');
const spray = new THREE.Color('#b0c6d6');

export class RoadEffects {
  readonly root = new THREE.Group();
  private marks = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({color: 0x181618, transparent: true, opacity: 0.57, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1}), rubber);
  private smoke = new THREE.InstancedMesh(new THREE.PlaneGeometry(), plumeMaterial(), 48);
  private paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.31),
    new THREE.MeshLambertMaterial({color: 0xf5e6c7, side: THREE.DoubleSide}), 12);
  private pose = new THREE.Object3D();
  private contact = new THREE.Vector3();
  private previous = new Map<THREE.Object3D, THREE.Vector3>();
  private fragments = Array.from({length: 60}, (_, i) => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), tint: cloud,
    age: 2, floor: 0, paper: i >= 48,
  }));
  private cursor = 0;
  private puff = 0;
  private scrap = 0;
  private emission = 0;
  private travelled = 0;

  constructor() {
    this.smoke.setColorAt(0, cloud); // Allocate instanceColor before shader compilation.
    this.root.add(this.marks, this.smoke, this.paper);
    for (const mesh of [this.marks, this.smoke, this.paper]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // Small moving pools, no stale instance bounds.
    }
    this.reset();
  }

  reset() {
    this.previous.clear();
    this.cursor = this.emission = this.travelled = 0;
    this.marks.count = this.paper.count = this.smoke.count = 0;
    for (const f of this.fragments) f.age = 2;
  }

  update(state: RaceRuntimeState, rig: VehicleVisualRig | undefined, dt: number, low: boolean) {
    if (dt <= 0) return;
    if (!rig || state.phase !== 'racing') {
      if (this.marks.count || this.paper.count || this.smoke.count || this.previous.size) this.reset();
      return;
    }
    const car = state.racers[state.playerIndex]!;
    const wet = state.weatherId === 'rain';
    const moving = car.grounded && car.speedMs > 9;
    const sliding = moving && (car.drifting || (car.brake ?? 0) > 0.75);
    const dusty = moving && !wet && Math.abs(car.lateralX) > 5.8;
    const plume = sliding || dusty || (moving && wet && car.speedMs > 20);
    this.emission = plume ? this.emission + dt * (low ? 12 : 24) : 0;
    const emit = this.emission >= 1;
    if (emit) this.emission %= 1;
    if (moving && !wet && car.speedMs > 17) this.travelled += car.speedMs * dt;
    const pose = this.pose;
    // Rear wheel lifted by the brake dive (about 1 cm at 0.05) leaves no mark or smoke.
    const lifted = rig.rearLift() > 0.05;
    if (!sliding) this.previous.clear();
    if (sliding || emit || this.travelled > 32) {
      for (const wheel of rig.wheels) {
        if (wheel.parent!.position.z >= 0) continue;
        if (lifted) {
          this.previous.delete(wheel);
          continue;
        }
        const p = wheel.getWorldPosition(this.contact);
        p.y = car.pos.y + 0.022;
        if (sliding && !wet) {
          const last = this.previous.get(wheel);
          if (last) {
            const distance = last.distanceTo(p);
            if (distance > 0.08 && distance < 6 && Math.abs(last.y - p.y) < 0.12) {
              pose.position.lerpVectors(last, p, 0.5);
              pose.rotation.set(0, Math.atan2(p.x - last.x, p.z - last.z), 0);
              pose.scale.set(rig.wheels.length === 2 ? 0.17 : 0.25, 1, distance + 0.035);
              pose.updateMatrix();
              this.marks.setMatrixAt(this.cursor++ % rubber, pose.matrix);
              this.marks.count = Math.min(rubber, this.cursor);
              this.marks.instanceMatrix.needsUpdate = true;
            }
            last.copy(p);
          } else this.previous.set(wheel, p.clone());
        }
        if (emit) {
          const f = this.fragments[this.puff++ % 48]!;
          f.pos.copy(p);
          f.tint = wet ? spray : dusty ? sand : cloud;
          f.vel.set(Math.random() * 2 - 1, 0.9 + Math.random(), Math.random() * 2 - 1);
          f.age = 0;
        }
        if (this.travelled > 32) {
          this.travelled %= 32;
          const f = this.fragments[48 + this.scrap++ % 12]!;
          f.age = 0;
          f.pos.copy(p);
          f.floor = p.y;
          const side = this.scrap % 2 ? 2 : -2;
          f.vel.set(car.vel.x * 0.16 + side * Math.cos(car.yaw), 4, car.vel.z * 0.16 - side * Math.sin(car.yaw));
        }
      }
    }
    this.paper.count = this.smoke.count = 0;
    for (const f of this.fragments) {
      if (f.age >= (f.paper ? 1.6 : 0.8)) continue;
      f.age += dt;
      if (f.paper) {
        f.vel.multiplyScalar(Math.exp(-1.5 * dt));
        f.vel.y -= dt * (7 + Math.sin(f.age * 18) * 3);
      }
      f.pos.addScaledVector(f.vel, dt);
      pose.position.copy(f.pos);
      if (f.paper) {
        if (f.pos.y < f.floor) { f.age = 2; continue; }
        pose.rotation.set(f.age * 9, f.age * 4, Math.sin(f.age * 12));
        pose.scale.setScalar(1);
        pose.updateMatrix();
        this.paper.setMatrixAt(this.paper.count++, pose.matrix);
      } else {
        const life = Math.min(1, f.age / 0.8);
        pose.rotation.set(0, 0, 0);
        pose.scale.setScalar((0.5 + 2.8 * life) * (1 - life * life));
        pose.updateMatrix();
        this.smoke.setColorAt(this.smoke.count, f.tint);
        this.smoke.setMatrixAt(this.smoke.count++, pose.matrix);
      }
    }
    for (const mesh of [this.paper, this.smoke]) if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor && this.smoke.count) this.smoke.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const mesh of [this.marks, this.smoke, this.paper]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
