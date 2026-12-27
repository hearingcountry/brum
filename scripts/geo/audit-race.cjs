// Run from repo root. Source coordinates © OpenStreetMap contributors, ODbL 1.0.
const { buildSync } = require('esbuild');
function load(entry) {
  const bundle = buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false });
  const mod = { exports: {} };
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, require);
  return mod.exports;
}
const { getTrackSpline, getVehicle } = load('packages/shared/src/index.ts');
const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');

// Reproject both sets of ~4 m samples onto the first city's local plane.
for (const pair of [['jkt', 'hi'], ['vet', 'kyt']]) {
  const lines = pair.map(key => load('packages/shared/src/tracks/' + key + '-line.ts').default);
  const { origin: [lon, lat], metresPerDegree: [east, north] } = lines[0];
  const [a, b] = lines.map(line => line.track.map(([x, z]) => [
    (line.origin[0] - lon + x / line.metresPerDegree[0]) * east,
    (lat - line.origin[1] + z / line.metresPerDegree[1]) * north,
  ]));
  let gap = Infinity;
  for (const [x, z] of a) for (const [u, v] of b) gap = Math.min(gap, Math.hypot(x-u, z-v));
  console.log(pair.join('–'), 'nearest samples (m)', gap.toFixed(1));
}

const circuitId = 'formula-fiktif';
const spline = getTrackSpline(circuitId);
// Mirror the 100/50 m board trigger in buildGeographicCity, before placement filters.
let minDot = 1;
for (let s = 0; s < spline.length; s += 8) {
  const a = spline.sample(s).tangent, b = spline.sample(s + 36).tangent;
  minDot = Math.min(minDot, a.x*b.x + a.z*b.z);
}
console.log('min dot over 36 m', minDot.toFixed(4), 'passes <= 0.83', minDot <= 0.83);

async function drive(steer, boost) {
  const engine = new RaceEngine();
  try {
    const vehicleId = 'lcgc-scbd';
    await engine.startRace({ circuitId, vehicleId, aiCount: 0, weatherId: 'dusk' });
    const state = engine.getState(), car = state.racers[state.playerIndex];
    const size = getVehicle(vehicleId).physicsTuning.chassisSize;
    if (state.racers.length !== 1 || !engine.rapierWorld.isReady()) throw Error('Expected solo race with Rapier');
    let peak = 0, outside = 0, nitro = false, pressed = false;
    for (let tick = 0; tick < 60 * 12; tick++) {
      const t = state.raceTimeMs;
      const held = boost && t >= 2000 && t < 2300;
      engine.setInput({ throttle: 1, brake: 0, steer: t >= 4000 ? steer : 0,
        nitroHeld: held, nitroJustPressed: held && !pressed,
        hopHeld: false, hopJustPressed: false, driftBoostJustPressed: false,
        itemJustPressed: false, itemBackward: false, resetJustPressed: false, spin360JustPressed: false,
        airPitch: 0, airRoll: 0, seq: tick });
      pressed = held;
      engine.step(1 / 60);
      if (state.phase !== 'racing') continue;
      nitro ||= car.nitroMode !== 'none';
      const { sample, lateralX } = spline.projectWorldToSpline(car.pos, car.splineS);
      // Horizontal support of the rounded Rapier box against a local wall plane.
      const angle = car.yaw - sample.yaw;
      const extent = (Math.max(0.55, size.x * 0.45) - 0.16) * Math.abs(Math.cos(angle))
        + (Math.max(0.95, size.z * 0.45) - 0.16) * Math.abs(Math.sin(angle)) + 0.16;
      const overlap = Math.abs(lateralX) + extent - (sample.halfWidth + 0.8);
      peak = Math.max(peak, overlap);
      if (overlap > 0.01) outside++;
    }
    console.log({ steer, nitro, peakOverlapM: +peak.toFixed(2), framesOver1cm: outside });
  } finally {
    engine.dispose();
  }
}
async function audit() {
  for (const boost of [false, true]) for (const steer of [-1, 1]) await drive(steer, boost);
}
audit().catch(error => { console.error(error); process.exitCode = 1; });
