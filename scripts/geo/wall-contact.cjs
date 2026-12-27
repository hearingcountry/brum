// Wall-contact probe for the Formula study: solo LCGC, dusk, full throttle, Rapier required.
// Used by scripts/geo/audit-race.cjs and tests/regression.cjs. Node only; paths are repo-relative.
const { buildSync } = require('esbuild');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const loaded = new Map();
function load(entry) {
  if (!loaded.has(entry)) {
    const bundle = buildSync({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', write: false });
    const mod = { exports: {} };
    new Function('module', 'require', bundle.outputFiles[0].text)(mod, require);
    loaded.set(entry, mod.exports);
  }
  return loaded.get(entry);
}

// Geometric overlap of the chassis box past the guardrail face, metres. The support formula is the one the
// controller clamps to (shared chassisLateralSupport), so the clamp and this estimate agree by construction.
// Tests check the Rapier collider separately. This is not the solver's contact depth.
function wallOverlap(lateralX, sample, yaw, size, face, colliderHalf) {
  const { chassisLateralSupport } = load('packages/shared/src/index.ts');
  return Math.abs(lateralX) + chassisLateralSupport(size, yaw - sample.yaw, colliderHalf) - (sample.halfWidth + face);
}

const CIRCUIT_ID = 'formula-fiktif', VEHICLE_ID = 'lcgc-scbd', WEATHER_ID = 'dusk';
const TICKS = 720, DT = 1 / 60; // 12 s at 60 Hz, including the countdown
const NITRO_PRESS_MS = [2000, 2300]; // race clock, 0.3 s hold
const STEER_FROM_MS = 4000;          // race clock
const CONTACT_EPS_M = 0.01;          // a frame counts as contact above 1 cm of geometric overlap
const MIN_STEER_TRAVEL_M = 1;        // steering must move the car at least this far from its start
const WALL_CASES = [-1, 1].flatMap(steer => [false, true].map(nitro => ({ steer, nitro })));

// Geometric overlap of the rounded chassis box against the wall plane at halfWidth + guardrailInset (the Rapier wall).
// This is an estimate from the box footprint, not the solver's contact depth.
async function measureWallContact({ steer, nitro, vehicleId = VEHICLE_ID, mode = 'arcade' }) {
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const { getTrackSpline, getVehicle, getCircuit, guardrailInset } = load('packages/shared/src/index.ts');
  const spline = getTrackSpline(CIRCUIT_ID);
  const face = guardrailInset(getCircuit(CIRCUIT_ID));
  const { chassisSize: size, colliderHalf } = getVehicle(vehicleId).physicsTuning;
  const engine = new RaceEngine();
  try {
    await engine.startRace({ circuitId: CIRCUIT_ID, vehicleId, mode, aiCount: 0, weatherId: WEATHER_ID });
    const state = engine.getState();
    const out = {
      steer, nitro, circuitId: CIRCUIT_ID, vehicleId, mode, weatherId: WEATHER_ID,
      input: { throttle: 1, brake: 0, steerFromRaceMs: STEER_FROM_MS, nitroPressRaceMs: NITRO_PRESS_MS[0] },
      rapier: engine.rapierWorld.isReady(), racers: state.racers.length, ticks: TICKS,
      countdownTicks: 0, racingTicks: 0, raceEndMs: 0,
      nitroPressedRaceMs: null, nitroActiveRaceMs: null,
      contactFrames: 0, peakPenetrationM: 0, startLateralM: null, extremeDevM: 0, nonFiniteFrames: 0,
    };
    let pressed = false;
    for (let tick = 0; tick < TICKS; tick++) {
      const raceMs = state.raceTimeMs; // 0 during the countdown
      const held = nitro && raceMs >= NITRO_PRESS_MS[0] && raceMs < NITRO_PRESS_MS[1];
      if (held && out.nitroPressedRaceMs === null) out.nitroPressedRaceMs = Math.round(raceMs);
      engine.setInput({ throttle: 1, brake: 0, steer: raceMs >= STEER_FROM_MS ? steer : 0,
        nitroHeld: held, nitroJustPressed: held && !pressed,
        hopHeld: false, hopJustPressed: false, driftBoostJustPressed: false,
        itemJustPressed: false, itemBackward: false, resetJustPressed: false, spin360JustPressed: false,
        airPitch: 0, airRoll: 0, seq: tick });
      pressed = held;
      engine.step(DT);
      if (state.phase !== 'racing' && state.phase !== 'finished') { out.countdownTicks++; continue; }
      out.racingTicks++;
      out.raceEndMs = Math.round(state.raceTimeMs);
      const car = state.racers[state.playerIndex];
      if (car.nitroMode !== 'none' && out.nitroActiveRaceMs === null) out.nitroActiveRaceMs = Math.round(state.raceTimeMs);
      const { sample, lateralX } = spline.projectWorldToSpline(car.pos, car.splineS);
      if (out.startLateralM === null) out.startLateralM = lateralX;
      const overlap = wallOverlap(lateralX, sample, car.yaw, size, face, colliderHalf);
      if (!Number.isFinite(overlap) || !Number.isFinite(lateralX)) { out.nonFiniteFrames++; continue; }
      out.peakPenetrationM = Math.max(out.peakPenetrationM, overlap);
      if (overlap > CONTACT_EPS_M) out.contactFrames++;
      const dev = lateralX - out.startLateralM;
      if (Math.abs(dev) > Math.abs(out.extremeDevM)) out.extremeDevM = dev;
    }
    return out;
  } finally {
    engine.dispose();
  }
}

// Throws on results that cannot support a wall-contact claim. Returns the results when they pass.
function checkWallContact(results, { vehicleId = VEHICLE_ID, nitroStates = [false, true] } = {}) {
  const fail = msg => { throw new Error('Wall contact check: ' + msg); };
  if (!Array.isArray(results) || results.length === 0) fail('no results');
  for (const r of results) {
    const id = `steer ${r.steer}, nitro ${r.nitro ? 'on' : 'off'}`;
    if (r.rapier !== true) fail(id + ' ran without Rapier');
    if (r.racers !== 1) fail(id + ' is not a solo race');
    if (r.circuitId !== CIRCUIT_ID || r.vehicleId !== vehicleId || r.weatherId !== WEATHER_ID || r.ticks !== TICKS)
      fail(id + ' has a different setup');
    if (r.countdownTicks + r.racingTicks !== TICKS || r.countdownTicks === 0 || r.racingTicks === 0)
      fail(id + ' has no countdown or no racing frames');
    if (r.nonFiniteFrames > 0 || !Number.isFinite(r.peakPenetrationM) || !Number.isFinite(r.startLateralM)
      || !Number.isFinite(r.extremeDevM)) fail(id + ' has non-finite values');
    if (!Number.isInteger(r.contactFrames) || r.contactFrames < 0 || r.contactFrames > r.racingTicks)
      fail(id + ' has an invalid contact frame count');
    if (r.nitro && r.nitroActiveRaceMs === null) fail(id + ' never activated nitro, so the input did not apply');
    if (!r.nitro && r.nitroActiveRaceMs !== null) fail(id + ' activated nitro without input');
  }
  for (const nitro of nitroStates) {
    const neg = results.find(r => r.steer === -1 && r.nitro === nitro);
    const pos = results.find(r => r.steer === 1 && r.nitro === nitro);
    if (!neg || !pos) fail(`steer pair for nitro ${nitro ? 'on' : 'off'} is missing`);
    for (const r of [neg, pos]) if (Math.abs(r.extremeDevM) < MIN_STEER_TRAVEL_M)
      fail(`steer ${r.steer}, nitro ${nitro ? 'on' : 'off'} did not move the car ${MIN_STEER_TRAVEL_M} m`);
    if (Math.sign(neg.extremeDevM) === Math.sign(pos.extremeDevM))
      fail(`steer -1 and +1 reached the same side (nitro ${nitro ? 'on' : 'off'})`);
  }
  return results;
}

module.exports = { load, measureWallContact, checkWallContact, wallOverlap, WALL_CASES, CIRCUIT_ID, VEHICLE_ID, WEATHER_ID, TICKS, DT };
