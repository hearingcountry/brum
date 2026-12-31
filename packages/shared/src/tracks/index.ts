import type { CircuitDef, CircuitId } from '../types.js';
import { TrackSpline } from '../spline.js';
import { JAKARTA_SCBD_CIRCUIT, JAKARTA_BASE } from './jakarta-scbd.js';
import { SURABAYA_TUNJUNGAN_CIRCUIT } from './surabaya-tunjungan.js';

export { JAKARTA_SCBD_CIRCUIT } from './jakarta-scbd.js';
export { SURABAYA_TUNJUNGAN_CIRCUIT } from './surabaya-tunjungan.js';

import { geographicCircuit } from './geographic.js';
import {
  KAYUTANGAN_CIRCUIT,
  VETERAN_CIRCUIT,
  MALANG_VET_KYT_CIRCUIT,
  JAKARTA_SCBD_HI_CIRCUIT,
  MALIOBORO_CIRCUIT,
} from './districts.js';
import { FORMULA_FIKTIF_CIRCUIT } from './formula-fiktif.js';
export { FORMULA_FIKTIF_CIRCUIT } from './formula-fiktif.js';
export const HI = geographicCircuit({ ...JAKARTA_BASE, id: 'jakarta-hi' });

export const CIRCUITS: readonly CircuitDef[] = [
  JAKARTA_SCBD_CIRCUIT, HI, JAKARTA_SCBD_HI_CIRCUIT,
  SURABAYA_TUNJUNGAN_CIRCUIT,
  KAYUTANGAN_CIRCUIT, VETERAN_CIRCUIT, MALANG_VET_KYT_CIRCUIT, MALIOBORO_CIRCUIT, FORMULA_FIKTIF_CIRCUIT,
];

export const CIRCUITS_BY_ID: Record<CircuitId, CircuitDef> = {
  'jakarta-hi': HI,
  'jakarta-scbd': JAKARTA_SCBD_CIRCUIT,
  'jakarta-scbd-hi': JAKARTA_SCBD_HI_CIRCUIT,
  'surabaya-tunjungan': SURABAYA_TUNJUNGAN_CIRCUIT,
  'malang-kayutangan': KAYUTANGAN_CIRCUIT,
  'malang-veteran': VETERAN_CIRCUIT,
  'malang-vet-kyt': MALANG_VET_KYT_CIRCUIT,
  'jogja-malioboro': MALIOBORO_CIRCUIT,
  'formula-fiktif': FORMULA_FIKTIF_CIRCUIT,
};

const splineCache = new Map<CircuitId, TrackSpline>();

export function getCircuit(id: CircuitId): CircuitDef {
  return CIRCUITS_BY_ID[id];
}

export function getTrackSpline(id: CircuitId): TrackSpline {
  let spline = splineCache.get(id);
  if (!spline) {
    const circuit = CIRCUITS_BY_ID[id];
    spline = new TrackSpline(circuit, circuit.lengthMeters > 6000 ? 2400 : 1200);
    splineCache.set(id, spline);
  }
  return spline;
}

// Separate track generations without discarding the old leaderboard.
export function eventCircuit(id: CircuitId): string {
  return 'geo-v2/' + id;
}
