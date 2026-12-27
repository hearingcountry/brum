// Formula stop and corner probe (P3-08): solo or one-AI race on formula-fiktif, Formula mode, flat straight at WALL_S.
// Player and AI use the same VehicleController. The only input the AI supplies is its brake command, read from
// AiRacerManager.computeInput while it is in a braking state. Steering and throttle are set by the probe, not by AI
// driving, so the cornering line tests physics, not AI path choice. Node only; paths are repo-relative.
const wall = require('./wall-contact.cjs');

const CIRCUIT_ID = wall.CIRCUIT_ID, WEATHER_ID = wall.WEATHER_ID, VEHICLE_ID = 'formula-openwheel';
const DT = 1 / 60;
const WALL_S = 150;                  // flat Formula straight, the same place the P3-03 wall probe uses
const START_SPEEDS_KMH = [60, 120, 200];
const STOP_BELOW_MS = 0.05;          // stopped when forward speed falls under 5 cm/s
const STOP_MAX_TICKS = 60 * 30;      // 30 s cap; a run that never stops is reported, not hidden
const CORNER_TICKS = 120;            // 2 s of constant steer after the start
const CORNER_STEER = 0.04;           // gentle steer that keeps every line on the road
const AI_BRAKE_YAW_RAD = 80 * Math.PI / 180; // turns the AI past its 1.15 rad brake rule
const AI_BRAKE_SPEED_MS = 30;

const { RaceEngine } = wall.load('apps/web/src/engine/RaceEngine.ts');
const { AiRacerManager } = wall.load('apps/web/src/engine/AiRacer.ts');

const kmhToMs = kmh => kmh / 3.6;
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, nitroHeld: false, nitroJustPressed: false, hopHeld: false,
  hopJustPressed: false, driftBoostJustPressed: false, itemJustPressed: false, itemBackward: false,
  resetJustPressed: false, spin360JustPressed: false, airPitch: 0, airRoll: 0 };

// Starts a Formula race and steps the countdown until the green flag, then returns the engine and state.
async function startFormula(aiCount) {
  const engine = new RaceEngine();
  await engine.startRace({ circuitId: CIRCUIT_ID, vehicleId: VEHICLE_ID, mode: 'formula', aiCount, weatherId: WEATHER_ID });
  const st = engine.getState();
  for (let t = 0; st.phase !== 'racing'; t++) {
    if (t > 400) throw new Error('Formula countdown did not end');
    engine.setInput({ ...NO_INPUT, seq: t });
    engine.step(DT);
  }
  return { engine, st };
}

// Puts a racer on the straight, centreline, heading along the road (plus optional yaw), at a speed in m/s.
function placeRacer(racer, spline, speedMs, yawRel = 0) {
  const smp = spline.sample(WALL_S);
  const world = spline.worldPos(WALL_S, 0, 0);
  const yaw = smp.yaw + yawRel;
  racer.splineS = WALL_S;
  racer.lateralX = 0;
  racer.pos.x = world.x;
  racer.pos.z = world.z;
  racer.yaw = yaw;
  racer.vel = { x: Math.sin(yaw) * speedMs, y: 0, z: Math.cos(yaw) * speedMs };
  racer.speedMs = speedMs;
}

// The brake command the AI emits while braking for a corner: AI racer turned 80 degrees off the road at 30 m/s.
async function aiBrakeCommand() {
  const { engine, st } = await startFormula(1);
  try {
    const ai = st.racers.find(r => !r.isPlayer);
    placeRacer(ai, st.spline, AI_BRAKE_SPEED_MS, AI_BRAKE_YAW_RAD);
    const manager = new AiRacerManager();
    manager.reset(st.racers, st.racers[st.playerIndex]);
    const input = manager.computeInput(ai, {
      circuit: st.circuit, mode: 'formula', spline: st.spline, raceTimeMs: 6000, racers: st.racers,
      player: st.racers[st.playerIndex], itemBoxes: [], hazards: [], traps: [], npcTraffic: [], onEmitToast: () => {},
    }, DT);
    return input.brake;
  } finally {
    engine.dispose();
  }
}

// Solo brake to a stop from speedKmh, throttle 0, steer 0. actor only labels the brake source. Returns the stopping distance and the speed trace.
async function runStop({ actor, speedKmh, brakeCommand }) {
  const { engine, st } = await startFormula(0);
  try {
    const car = st.racers[st.playerIndex];
    placeRacer(car, st.spline, kmhToMs(speedKmh));
    let prev = { x: car.pos.x, z: car.pos.z };
    let distance = 0, ticks = 0, stopTicks = null;
    const speeds = [];
    for (; ticks < STOP_MAX_TICKS; ticks++) {
      engine.setInput({ ...NO_INPUT, throttle: 0, brake: brakeCommand, seq: 1000 + ticks });
      engine.step(DT);
      distance += Math.hypot(car.pos.x - prev.x, car.pos.z - prev.z);
      prev = { x: car.pos.x, z: car.pos.z };
      if (ticks % 30 === 0) speeds.push({ t: +(ticks * DT).toFixed(2), speedKmh: +(car.speedMs * 3.6).toFixed(2) });
      // Forward speed, not magnitude: under 1.5 m/s the brake turns into the existing reverse branch.
      const vFwd = car.vel.x * Math.sin(car.yaw) + car.vel.z * Math.cos(car.yaw);
      if (vFwd < STOP_BELOW_MS) { stopTicks = ticks; break; }
    }
    return { actor, speedKmh, brakeCommand, stopped: stopTicks !== null,
      stopDistanceM: +distance.toFixed(3), stopTimeS: stopTicks === null ? null : +((stopTicks + 1) * DT).toFixed(3), speeds };
  } finally {
    engine.dispose();
  }
}

// Solo constant gentle steer from speedKmh, no brake, no throttle. actor only labels the source. Returns the lateral offset at each metre travelled.
async function runCorner({ actor, speedKmh, steer = CORNER_STEER }) {
  const { engine, st } = await startFormula(0);
  try {
    const car = st.racers[st.playerIndex];
    placeRacer(car, st.spline, kmhToMs(speedKmh));
    let prev = { x: car.pos.x, z: car.pos.z };
    let distance = 0;
    const line = [{ distanceM: 0, lateralM: 0 }];
    for (let t = 0; t < CORNER_TICKS; t++) {
      engine.setInput({ ...NO_INPUT, throttle: 0, brake: 0, steer, seq: 2000 + t });
      engine.step(DT);
      distance += Math.hypot(car.pos.x - prev.x, car.pos.z - prev.z);
      prev = { x: car.pos.x, z: car.pos.z };
      const { lateralX } = st.spline.projectWorldToSpline(car.pos, car.splineS);
      line.push({ distanceM: +distance.toFixed(3), lateralM: +lateralX.toFixed(4) });
    }
    return { actor, speedKmh, steer, distanceM: +distance.toFixed(3), line };
  } finally {
    engine.dispose();
  }
}

// Offset at a given distance, linear between recorded samples. Used by the table and the tolerance check.
function lateralAt(line, distanceM) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if (b.distanceM >= distanceM) {
      const k = b.distanceM === a.distanceM ? 0 : (distanceM - a.distanceM) / (b.distanceM - a.distanceM);
      return a.lateralM + (b.lateralM - a.lateralM) * k;
    }
  }
  return line.at(-1).lateralM;
}

// Full set: each start speed, player and AI, stop and corner. The AI brake command is read once, then reused.
async function recordAll() {
  const aiBrake = await aiBrakeCommand();
  const rows = [];
  for (const speedKmh of START_SPEEDS_KMH) {
    const player = await runStop({ actor: 'player', speedKmh, brakeCommand: 1 });
    const ai = await runStop({ actor: 'ai', speedKmh, brakeCommand: aiBrake });
    const playerCorner = await runCorner({ actor: 'player', speedKmh });
    const aiCorner = await runCorner({ actor: 'ai', speedKmh });
    rows.push({ speedKmh, player, ai, playerCorner, aiCorner });
  }
  return { aiBrake, rows };
}

module.exports = { recordAll, runStop, runCorner, aiBrakeCommand, lateralAt, placeRacer, startFormula,
  START_SPEEDS_KMH, CORNER_TICKS, CORNER_STEER, WALL_S, DT, kmhToMs };

if (require.main === module) {
  recordAll().then(({ aiBrake, rows }) => {
    console.log(`AI brake command in braking state: ${aiBrake}`);
    for (const r of rows) {
      console.log(`${r.speedKmh} km/h · stop player ${r.player.stopDistanceM} m (${r.player.stopTimeS} s) · `
        + `AI ${r.ai.stopDistanceM} m (${r.ai.stopTimeS} s)`);
      for (const d of [10, 20, 30]) {
        console.log(`  line at ${d} m · player ${lateralAt(r.playerCorner.line, d).toFixed(4)} m · AI ${lateralAt(r.aiCorner.line, d).toFixed(4)} m`);
      }
    }
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
