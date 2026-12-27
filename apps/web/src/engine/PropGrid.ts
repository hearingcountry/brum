import type { Vec3 } from '@brum/shared';

export const PROP_RADIUS = 2.35;
const cell = (value: number) => Math.floor(value / 16);

// Project the entire collision disk onto the XZ grid once. A racer then needs
// just one cell lookup per tick, including at cell boundaries and negative X/Z.
export class PropGrid {
  private rows = new Map<number, Map<number, number[]>>();
  private candidates: Uint8Array;

  constructor(props: readonly { pos: Vec3 }[]) {
    this.candidates = new Uint8Array(props.length);
    props.forEach(({pos}, i) => {
      for (let x = cell(pos.x - PROP_RADIUS); x <= cell(pos.x + PROP_RADIUS); x++) {
        let row = this.rows.get(x);
        if (!row) this.rows.set(x, row = new Map());
        for (let z = cell(pos.z - PROP_RADIUS); z <= cell(pos.z + PROP_RADIUS); z++) {
          let ids = row.get(z);
          if (!ids) row.set(z, ids = []);
          ids.push(i);
        }
      }
    });
  }

  // Mark candidates in place so exact checks retain the original prop/racer order.
  near(racers: readonly { pos: Vec3 }[]): Uint8Array {
    this.candidates.fill(0);
    for (const {pos} of racers) {
      const ids = this.rows.get(cell(pos.x))?.get(cell(pos.z));
      if (ids) for (const i of ids) this.candidates[i] = 1;
    }
    return this.candidates;
  }
}
