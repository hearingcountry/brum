import type { CircuitDef, CircuitId, VehicleId, VehicleInput } from './types.js';
import { FORMULA_VEHICLE } from './vehicles.js';

/** Race rules. Kept apart from circuit IDs: any circuit can be raced in either mode where the policy below allows it. */
export const RACE_MODES = ['arcade', 'formula'] as const;
export type RaceMode = (typeof RACE_MODES)[number];

export type RaceModeAction =
  | 'hop'
  | 'drift'
  | 'spin360'
  | 'driftBoost'
  | 'nitro'
  | 'item'
  | 'ramp'
  | 'boostPad'
  | 'traffic';

const MODE_RULES: Record<RaceMode, Record<RaceModeAction, boolean>> = {
  arcade: { hop: true, drift: true, spin360: true, driftBoost: true, nitro: true, item: true, ramp: true, boostPad: true, traffic: true },
  formula: { hop: false, drift: true, spin360: false, driftBoost: false, nitro: false, item: false, ramp: false, boostPad: false, traffic: false },
};

/** Formula is enabled on these circuits. Add an ID here to open another circuit to Formula. */
const FORMULA_CIRCUIT_IDS: readonly CircuitId[] = ['formula-fiktif', 'malang-vet-kyt', 'jakarta-scbd-hi'];

export function isActionAllowed(mode: RaceMode, action: RaceModeAction): boolean {
  return MODE_RULES[mode][action];
}

/** Missing mode is Arcade, so old sessions and callers keep working. Unknown modes and Formula on other circuits throw. */
export function resolveRaceMode(value: unknown, circuitId: CircuitId): RaceMode {
  const mode = value ?? 'arcade';
  if (mode !== 'arcade' && mode !== 'formula') {
    throw new Error(`Unknown race mode: ${String(value)}`);
  }
  if (mode === 'formula' && !FORMULA_CIRCUIT_IDS.includes(circuitId)) {
    throw new Error(`Formula mode is not enabled on circuit ${circuitId}`);
  }
  return mode;
}

/** Modes the menu offers on a circuit. Arcade is always offered, Formula only where FORMULA_CIRCUIT_IDS allows it. */
export function modesForCircuit(circuitId: CircuitId): RaceMode[] {
  return FORMULA_CIRCUIT_IDS.includes(circuitId) ? [...RACE_MODES] : ['arcade'];
}

/** Menu helper: keeps the requested mode when the circuit offers it, otherwise Arcade. Never throws. */
export function availableMode(requested: RaceMode, circuitId: CircuitId): RaceMode {
  return modesForCircuit(circuitId).includes(requested) ? requested : 'arcade';
}

/**
 * Vehicle a race runs. Formula runs the open-wheel car for every racer, whatever was asked for. Arcade refuses
 * that car, so it can never reach an Arcade garage pick or AI roster.
 */
export function vehicleForMode(mode: RaceMode, requested: VehicleId): VehicleId {
  if (mode === 'formula') return FORMULA_VEHICLE.id;
  if (requested === FORMULA_VEHICLE.id) throw new Error(`Vehicle ${requested} is only raced in Formula`);
  return requested;
}

/** Which player controls the UI shows. Derived from the same table as the input filter, so hidden means refused. */
export function visibleControls(mode: RaceMode): Record<'hop' | 'drift' | 'spin360' | 'driftBoost' | 'nitro' | 'item', boolean> {
  return {
    hop: isActionAllowed(mode, 'hop'),
    drift: isActionAllowed(mode, 'drift'),
    spin360: isActionAllowed(mode, 'spin360'),
    driftBoost: isActionAllowed(mode, 'driftBoost'),
    nitro: isActionAllowed(mode, 'nitro'),
    item: isActionAllowed(mode, 'item'),
  };
}

/** Circuit as the race plays it: features the mode refuses are removed, so physics, AI and HUD never see them. */
export function circuitForMode(circuit: CircuitDef, mode: RaceMode): CircuitDef {
  if (mode === 'arcade') return circuit;
  return {
    ...circuit,
    wallFaceInset: circuit.wallFaceInset ?? 0.8,
    ramps: isActionAllowed(mode, 'ramp') ? circuit.ramps : [],
    boostPads: isActionAllowed(mode, 'boostPad') ? circuit.boostPads : [],
    itemBoxes: isActionAllowed(mode, 'item') ? circuit.itemBoxes : [],
    hazards: isActionAllowed(mode, 'traffic') ? circuit.hazards : [],
  };
}

/**
 * Clears refused button presses. Applies to direct input and AI alike, whether or not a button is shown.
 * `hopHeld` is drift while grounded and the air-trick hold while airborne, so it is gated by the matching action.
 */
export function filterInputForMode(mode: RaceMode, input: VehicleInput, grounded: boolean): VehicleInput {
  const may = (action: RaceModeAction) => isActionAllowed(mode, action);
  return {
    ...input,
    hopHeld: input.hopHeld && may(grounded ? 'drift' : 'hop'),
    hopJustPressed: input.hopJustPressed && may('hop'),
    driftBoostJustPressed: input.driftBoostJustPressed && may('driftBoost'),
    nitroHeld: input.nitroHeld && may('nitro'),
    nitroJustPressed: input.nitroJustPressed && may('nitro'),
    spin360JustPressed: input.spin360JustPressed && may('spin360'),
    itemJustPressed: input.itemJustPressed && may('item'),
    itemBackward: input.itemBackward && may('item'),
  };
}
