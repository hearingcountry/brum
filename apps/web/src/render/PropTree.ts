import * as THREE from 'three';

type Entry = { pos: THREE.Vector3; mesh: THREE.Group; animate: (time: number) => boolean };

// Static anchors only. A loose boundary covers bobbing, rotation and nearby shadows.
class Cell {
  private bounds = new THREE.Box3();
  private branches: Cell[] = [];

  constructor(private entries: Entry[], depth = 0) {
    for (const e of entries) this.bounds.expandByPoint(e.pos);
    const center = this.bounds.getCenter(new THREE.Vector3());
    this.bounds.expandByScalar(6);
    if (entries.length <= 8 || depth >= 7) return;
    const buckets = Array.from({ length: 8 }, () => [] as Entry[]);
    for (const e of entries) {
      const p = e.pos;
      const i = Number(p.x >= center.x) + 2 * Number(p.y >= center.y) + 4 * Number(p.z >= center.z);
      buckets[i]!.push(e);
    }
    this.branches = buckets.filter(b => b.length).map(b => new Cell(b, depth + 1));
    this.entries = [];
  }

  visit(camera: THREE.Vector3, view: THREE.Frustum, sphere: THREE.Sphere, time: number, visible: THREE.Group[]) {
    if (this.bounds.distanceToPoint(camera) > 180 || !view.intersectsBox(this.bounds)) return;
    for (const child of this.branches) child.visit(camera, view, sphere, time, visible);
    for (const e of this.entries) {
      if (e.pos.distanceToSquared(camera) > 180 ** 2) continue;
      sphere.center.copy(e.pos);
      if (!view.intersectsSphere(sphere) || !e.animate(time)) continue;
      e.mesh.visible = true;
      visible.push(e.mesh);
    }
  }
}

export class PropTree {
  private readonly root: Cell;
  private readonly visible: THREE.Group[] = [];
  private readonly view = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 6);

  constructor(entries: Entry[]) {
    for (const e of entries) e.mesh.visible = false;
    this.root = new Cell(entries);
  }

  update(camera: THREE.PerspectiveCamera, time: number) {
    for (const mesh of this.visible) mesh.visible = false;
    this.visible.length = 0;
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.root.visit(camera.position, this.view, this.sphere, time, this.visible);
  }
}
