// Formula brake boards (P3-09): distance before each corner entry where a full-brake run from the top test speed
// reaches the corner entry target, plus the margin. Solo player, Formula mode, formula-fiktif, headless.
// Brake is the only input (throttle 0, steer 0), so the distance is set by the P3-08 brake limit. The target speed
// comes from BRAKE_BOARD.latMs2 (an assumption, not telemetry). Node only; paths are repo-relative.
const formulaStop = require('./formula-stop.cjs');
const wall = require('./wall-contact.cjs');

const { DT, START_SPEEDS_KMH, kmhToMs, placeRacer, startFormula } = formulaStop;
const CALIBRATE_FROM_M = 150;   // probe start, metres before the corner entry; longer than any braking distance here
const MAX_TICKS = 60 * 30;      // 30 s cap; a run that never reaches the target is reported, not hidden
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, nitroHeld: false, nitroJustPressed: false, hopHeld: false,
  hopJustPressed: false, driftBoostJustPressed: false, itemJustPressed: false, itemBackward: false,
  resetJustPressed: false, spin360JustPressed: false, airPitch: 0, airRoll: 0 };

const shared = wall.load('packages/shared/src/index.ts');
const CIRCUIT_ID = 'formula-fiktif';

// Full brake from startS at speedKmh until forward speed reaches targetMs. Returns the distance and the spline s.
async function brakeRun({ startS, speedKmh, targetMs, cornerS }) {
  const { engine, st } = await startFormula(0);
  try {
    const car = st.racers[st.playerIndex];
    placeRacer(car, st.spline, kmhToMs(speedKmh), 0, startS);
    const fwd = () => car.vel.x * Math.sin(car.yaw) + car.vel.z * Math.cos(car.yaw);
    let prev = { x: car.pos.x, z: car.pos.z }, distance = 0, reached = false, ticks = 0;
    for (; ticks < MAX_TICKS && !reached; ticks++) {
      if (fwd() <= targetMs) { reached = true; break; }
      engine.setInput({ ...NO_INPUT, throttle: 0, brake: 1, seq: 3000 + ticks });
      engine.step(DT);
      distance += Math.hypot(car.pos.x - prev.x, car.pos.z - prev.z);
      prev = { x: car.pos.x, z: car.pos.z };
      if (car.splineS > cornerS + 1 && car.splineS < cornerS + 100) break; // passed the corner entry unbraked
    }
    if (!reached && fwd() <= targetMs) reached = true;
    return { speedKmh, reached, distanceM: +distance.toFixed(3), reachS: +car.splineS.toFixed(3),
      speedAtReachKmh: +(fwd() * 3.6).toFixed(2), ticks };
  } finally {
    engine.dispose();
  }
}

// Board distance per corner: the full-brake distance from the top test speed plus the margin, rounded up to the step.
async function calibrate() {
  const { FORMULA_BRAKE_BOARDS, BRAKE_BOARD, brakeTargetSpeedMs, minRadiusAheadM, getTrackSpline } = shared;
  const spline = getTrackSpline(CIRCUIT_ID);
  const corners = [];
  for (const { cornerS } of FORMULA_BRAKE_BOARDS[CIRCUIT_ID]) {
    const targetMs = brakeTargetSpeedMs(spline, cornerS);
    const probeS = cornerS - CALIBRATE_FROM_M;
    const probe = [];
    for (const speedKmh of START_SPEEDS_KMH) probe.push(await brakeRun({ startS: probeS, speedKmh, targetMs, cornerS }));
    const setRun = probe.find(r => r.speedKmh === BRAKE_BOARD.setSpeedKmh);
    if (!setRun || !setRun.reached) throw new Error(`corner ${cornerS}: full brake from ${BRAKE_BOARD.setSpeedKmh} km/h did not reach the target`);
    const { stepM, marginM } = BRAKE_BOARD;
    const distanceM = Math.ceil((setRun.distanceM + marginM) / stepM) * stepM;
    const verify = [];
    for (const speedKmh of START_SPEEDS_KMH) {
      const run = await brakeRun({ startS: cornerS - distanceM, speedKmh, targetMs, cornerS });
      verify.push({ ...run, marginM: run.reached ? +(cornerS - run.reachS).toFixed(3) : null });
    }
    corners.push({ cornerS, radiusM: +minRadiusAheadM(spline, cornerS, 300).toFixed(2), targetKmh: +(targetMs * 3.6).toFixed(2),
      probe, distanceM, verify });
  }
  return { circuitId: CIRCUIT_ID, latMs2: BRAKE_BOARD.latMs2, marginM: BRAKE_BOARD.marginM, stepM: BRAKE_BOARD.stepM,
    setSpeedKmh: BRAKE_BOARD.setSpeedKmh, corners };
}

module.exports = { calibrate, brakeRun };

if (require.main === module) {
  calibrate().then(result => {
    console.log(JSON.stringify(result, null, 2));
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
