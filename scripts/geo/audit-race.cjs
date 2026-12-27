// Run from repo root. Source coordinates © OpenStreetMap contributors, ODbL 1.0.
const { load, measureWallContact, checkWallContact, WALL_CASES, CIRCUIT_ID, TICKS, DT } = require('./wall-contact.cjs');
const { getTrackSpline } = load('packages/shared/src/index.ts');

// Map audit: nearest sample gaps between parallel OSM lines and the 100/50 m board trigger.
function mapAudit() {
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

  const spline = getTrackSpline(CIRCUIT_ID);
  // Mirror the 100/50 m board trigger in buildGeographicCity, before placement filters.
  let minDot = 1;
  for (let s = 0; s < spline.length; s += 8) {
    const a = spline.sample(s).tangent, b = spline.sample(s + 36).tangent;
    minDot = Math.min(minDot, a.x*b.x + a.z*b.z);
  }
  console.log('min dot over 36 m', minDot.toFixed(4), 'passes <= 0.83', minDot <= 0.83);
}

async function audit() {
  mapAudit();
  const results = [];
  for (const wallCase of WALL_CASES) results.push(await measureWallContact(wallCase));
  checkWallContact(results);
  const first = results[0];
  console.log(`Rapier active · LCGC solo (${first.racers} racer) · ${first.weatherId} · throttle ${first.input.throttle} · `
    + `${TICKS} steps at ${Math.round(1 / DT)} Hz`);
  console.table(results.map(r => ({
    steer: r.steer, nitro: r.nitro ? 'on' : 'off',
    nitroPressRaceMs: r.nitroPressedRaceMs, nitroActiveRaceMs: r.nitroActiveRaceMs,
    countdownTicks: r.countdownTicks, racingTicks: r.racingTicks, raceEndMs: r.raceEndMs,
    contactFrames: r.contactFrames, peakPenetrationM: +r.peakPenetrationM.toFixed(2),
    startLateralM: +r.startLateralM.toFixed(2), steerTravelM: +r.extremeDevM.toFixed(2),
  })));
}

audit().catch(error => { console.error(error); process.exitCode = 1; });
