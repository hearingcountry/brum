const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const { buildSync } = require('esbuild');
const { test } = require('node:test');

function load(entry) {
  const bundle = buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false });
  const mod = { exports: {} };
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, require);
  return mod.exports;
}

test('Long races preserve finish, vehicle, weather and PB identity', () => {
  const { GhostSystem } = load('apps/web/src/engine/GhostSystem.ts');
  const { ProgressionStore } = load('apps/web/src/storage/ProgressionStore.ts');
  const values = new Map();
  global.window = { localStorage: {
    getItem: k => values.get(k), setItem: (k, v) => values.set(k, v)
  }};
  const store = new ProgressionStore();
  const ghost = new GhostSystem();
  const id = 'jakarta-scbd';
  const car = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0,
    splineS: 0, fireTier: 0, nitroMode: 'none', drifting: false };
  for (const count of [2399, 2400, 2401, 3001, 4001, 10001]) {
    ghost.reset();
    for (let i = 0; i < count - 1; i++) ghost.record(i * 100, car);
    const end = (count - 1) * 100;
    ghost.recordFinal(end, car);
    assert.ok(store.saveGhost(id, ghost.getRecordedFrames()));
    const frames = store.loadGhost(id);
    assert.ok(frames.length <= 2400);
    assert.equal(frames[0].timeMs, 0);
    assert.equal(frames.at(-1).timeMs, end);
    ghost.reset(frames);
    assert.equal(ghost.samplePlayback(end + 1), null);
  }
  assert.equal(store.loadGhost(id, 'angkot-lyn'), null);
  assert.equal(store.loadGhost(id, 'bajaj-turbo', 'rain'), null);
  store.getProfile().bestTimesMs[id] = 90000;
  assert.equal(store.loadGhost(id), null);
  delete global.window;
});

test('Finish rolls back as a unit, ranks total time and awards once', async () => {
  const { runsRoutes } = load('apps/worker/src/routes/runs.ts');
  const { leaderboardRoutes } = load('apps/worker/src/routes/leaderboard.ts');
  const db = new DatabaseSync(':memory:');
  for (const name of ['0001_init', '0002_event_bests'])
    db.exec(readFileSync('apps/worker/migrations/' + name + '.sql', 'utf8'));
  const env = { DB: {
    prepare(sql) {
      return { bind: (...params) => ({ sql, params }), sql, params: [] };
    },
    batch(queries) {
      db.exec('BEGIN');
      try {
        const result = queries.map(({ sql, params }) => ({ results: db.prepare(sql).all(...params) }));
        db.exec('COMMIT');
        return result;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  }};
  const post = (path, data) => runsRoutes.request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
  }, env);
  const config = { circuitId: 'jakarta-scbd', vehicleId: 'bajaj-turbo', weatherId: 'dusk' };
  const session = await (await post('/start', config)).json();
  db.exec('UPDATE race_sessions SET started_at = started_at - 130000');
  const run = { ...config, ...session, lapTimesMs: [55000, 60000] };
  assert.equal((await post('/finish', { ...run, lapTimesMs: [55000] })).status, 400);
  assert.equal((await post('/finish', { ...run, weatherId: 'rain' })).status, 403);
  db.exec("CREATE TRIGGER fail_write BEFORE INSERT ON event_bests BEGIN SELECT RAISE(ABORT, 'test failure'); END;");
  runsRoutes.onError((err, c) => c.text(err.message, 500));
  assert.equal((await post('/finish', run)).status, 500);
  assert.equal(db.prepare('SELECT status FROM race_sessions').get().status, 'active');
  assert.equal(db.prepare('SELECT coins FROM drivers').get().coins, 0);
  db.exec('DROP TRIGGER fail_write');
  const response = await post('/finish', run);
  const body = await response.text();
  assert.equal(response.status, 200, body);
  assert.equal(JSON.parse(body).lapMs, 55000);
  assert.equal((await post('/finish', run)).status, 409);
  const board = await (await leaderboardRoutes.request('/leaderboard/jakarta-scbd', {}, env)).json();
  assert.equal(board.entries.length, 1);
  assert.equal(board.entries[0].totalMs, 115000);
  assert.equal(db.prepare('SELECT SUM(runs_count) n FROM city_war_totals').get().n, 1);
  db.close();
});

test('Manual gas, auto gas and brake priority across input devices', () => {
  const { resolvePedals } = load('apps/web/src/engine/Pedals.ts');
  assert.equal(resolvePedals(false, false, false, 0, 0).throttle, 0);
  assert.equal(resolvePedals(false, true, false, 0, 0).throttle, 1);
  assert.equal(resolvePedals(true, false, false, 0, 0).throttle, 1);
  assert.deepEqual(resolvePedals(true, true, true, 1, 0), { throttle: 0, brake: 1 });
  assert.equal(resolvePedals(true, false, false, 0, 0.5).throttle, 0);
  assert.equal(resolvePedals(false, false, false, 0.6, 0).throttle, 0.6);
});

for (const [circuitId, weatherId] of [['jakarta-hi', 'dusk'], ['jakarta-scbd', 'rain'], ['surabaya-tunjungan', 'dusk'],
  ['malang-kayutangan', 'rain'], ['malang-veteran', 'heat42'], ['jogja-malioboro', 'dusk'], ['formula-fiktif', 'dusk']]) {
  test(circuitId + ' completes two laps with seven rivals and an exact PB replay', async () => {
    const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
    const { AiRacerManager } = load('apps/web/src/engine/AiRacer.ts');
    const engine = new RaceEngine();
    await engine.startRace({ circuitId, vehicleId: 'bajaj-turbo', weatherId, aiCount: 7 });
    const state = engine.getState();
    const player = state.racers[state.playerIndex];
    const driver = new AiRacerManager();
    driver.reset([player], player);
    assert.equal(state.racers.length, 8);
    for (let tick = 0; tick < 60 * 400 && state.phase !== 'finished'; tick++) { // 400 s cap: the 5.3 km loop takes ~273 s
      const input = driver.computeInput(player, { ...state, player, onEmitToast() {} }, 1 / 60);
      engine.setInput(input);
      engine.step(1 / 60);
    }
    assert.equal(state.phase, 'finished');
    assert.equal(player.lapTimesMs.length, 2);
    assert.ok(player.lapTimesMs.every(ms => ms > 0));
    assert.equal(player.lapTimesMs[0] + player.lapTimesMs[1], player.finishTimeMs);
    assert.equal(engine.getRecordedGhost().at(-1).timeMs, player.finishTimeMs);
    const finish = player.finishTimeMs;
    for (let i = 0; i < 90; i++) engine.step(1 / 60);
    assert.equal(player.finishTimeMs, finish);
    assert.equal(engine.getRecordedGhost().at(-1).timeMs, finish);
  });
}

test('Geographic laps use local metres, stay near OSM and close cleanly', () => {
  const { getTrackSpline } = load('packages/shared/src/tracks/index.ts');
  for (const [id, prefix] of [['jakarta-hi', 'hi'], ['jakarta-scbd', 'jkt'], ['surabaya-tunjungan', 'sby'],
    ['malang-kayutangan', 'kyt'], ['malang-veteran', 'vet'], ['jogja-malioboro', 'mlb']]) {
    const { raw } = load('packages/shared/src/tracks/' + prefix + '-line.ts').default;
    const spline = getTrackSpline(id);
    for (const feature of [...spline.circuit.ramps,...spline.circuit.boostPads]) {
      const a = spline.sample(feature.s).tangent;
      for(let d=-35;d<=('tier' in feature?170:205);d+=5) {
        const b=spline.sample(feature.s+d).tangent;
        assert.ok(a.x*b.x+a.z*b.z>=Math.cos(Math.PI/15));
      }
    }
    console.log(id, spline.circuit.ramps.length, spline.circuit.boostPads.length);
    assert.deepEqual(raw[0], raw.at(-1));
    let length = 0;
    for (let i = 1; i < raw.length; i++)
      length += Math.hypot(raw[i][0]-raw[i-1][0], raw[i][1]-raw[i-1][1]);
    const deviation = Math.max(...spline.samples.map(({pos}) => {
      let nearest = Infinity;
      for (let i = 1; i < raw.length; i++) {
        const [x,z] = raw[i-1], dx = raw[i][0]-x, dz = raw[i][1]-z;
        const t = Math.max(0, Math.min(1, ((pos.x-x)*dx+(pos.z-z)*dz)/(dx*dx+dz*dz || 1)));
        nearest = Math.min(nearest, Math.hypot(pos.x-x-t*dx, pos.z-z-t*dz));
      }
      return nearest;
    }));
    console.log(id, {length, lap: spline.length, deviation});
    assert.ok(Math.abs(spline.length / length - 1) < 0.01);
    assert.ok(deviation < 5);
  }
});

test('Portrait and landscape share a bounded render budget', () => {
  const { renderRatio } = load('apps/web/src/render/resolution.ts');
  for (const tier of [360, 540, 720, 1080]) {
    const ratio = renderRatio(390, 844, 3, tier);
    assert.equal(ratio, renderRatio(844, 390, 3, tier));
    assert.ok(ratio * ratio * 390 * 844 <= tier * tier * 16 / 9 + 1);
    assert.ok(ratio <= 2);
  }
  assert.ok(renderRatio(390, 844, 3, 720) > 1.5);
  assert.equal(renderRatio(1920, 1080, 1, 1080), 1);
});

test('Formula study has two distinct straights and a closed lap over 4 km', () => {
  const { audit, concept } = require('../scripts/geo/formula.cjs');
  const spline = concept();
  assert.ok(audit(spline).eligible);
  assert.equal(spline.computeMetrics().closeApproaches.length, 0);
  const loop = { length: 4500, sample: s => ({yaw: s < 600 || s > 4000 ? 0 : 2 * Math.PI * (s - 600) / 3400}) };
  assert.equal(audit(loop).straights.length, 1);
  assert.equal(audit(loop).eligible, false);
});

// Braking zones of the fictional loop. Corners are runs of radius under v²/LAT_G, where the
// bajaj top speed would exceed the corner speed. Each braking distance is (v² - vc²) / (2 · decel).
// LAT_G = 12 m/s² is an assumed street-tyre limit; the game's tuning has no lateral grip figure.
// shortcut: corner runs do not wrap across the finish line, safe while no corner sits on s = 0.
function formulaBrakeZones() {
  const { getTrackSpline, VEHICLES_BY_ID } = load('packages/shared/src/index.ts');
  const spline = getTrackSpline('formula-fiktif');
  const { baseMaxSpeedMs: vmax, brakeMs2: decel } = VEHICLES_BY_ID['bajaj-turbo'].physicsTuning;
  const LAT_G = 12, limit = vmax * vmax / LAT_G;
  const n = spline.sampleCount, span = 4, ds = spline.length / n;
  const radius = spline.samples.map((_, i) => {
    const a = spline.samples[(i - span + n) % n].tangent, b = spline.samples[(i + span) % n].tangent;
    const la = Math.hypot(a.x, a.z), lb = Math.hypot(b.x, b.z);
    const turn = Math.hypot(b.x / lb - a.x / la, b.z / lb - a.z / la);
    return turn > 1e-4 ? span * 2 * ds / turn : Infinity;
  });
  const corners = [];
  let open = null;
  radius.forEach((r, i) => {
    if (r >= limit) { if (open) corners.push(open); open = null; }
    else if (!open) open = { r, s: spline.samples[i].s };
    else if (r < open.r) Object.assign(open, { r, s: spline.samples[i].s });
  });
  if (open) corners.push(open);
  const L = spline.length;
  const zones = corners.map(({ r, s }) => {
    const vc = Math.sqrt(LAT_G * r), distM = (vmax * vmax - vc * vc) / (2 * decel);
    return { s, r, distM, at: (s - distM + L) % L };
  });
  return { spline, radius, zones };
}

test('Formula Fiktif braking points: every speed-limited corner has a finite, plausible braking distance', () => {
  const { spline, radius, zones } = formulaBrakeZones();
  assert.ok(zones.length >= 1);
  for (const z of zones) assert.ok(Number.isFinite(z.distM) && z.distM > 0 && z.distM < 300, JSON.stringify(z));
  // The same curvature estimate as computeMetrics(): the tightest corner must agree with it.
  assert.ok(Math.abs(Math.min(...radius) - spline.computeMetrics().minCurvatureRadiusM) < 0.5);
});

test('Formula Fiktif overtaking line: two straights of 1 km or more, lap 4 to 6 km, a braking point after one', () => {
  const { spline, zones } = formulaBrakeZones();
  const { audit } = require('../scripts/geo/formula.cjs');
  const result = audit(spline);
  const long = result.straights.filter(st => st.length >= 1000);
  assert.ok(long.length >= 2, JSON.stringify(result.straights));
  assert.ok(spline.length >= 4000 && spline.length <= 6000);
  const ahead = (from, to) => (to - from + spline.length) % spline.length;
  const gaps = long.map(st => Math.min(...zones.map(z => ahead((st.from + st.length) % spline.length, z.at))));
  assert.ok(gaps.some(gap => gap <= 250), 'gaps after each long straight: ' + gaps.map(Math.round));
});

test('Formula Fiktif has its own CircuitId and a record key no other circuit shares', () => {
  const { CIRCUITS, CIRCUITS_BY_ID, eventCircuit } = load('packages/shared/src/tracks/index.ts');
  assert.equal(CIRCUITS_BY_ID['formula-fiktif'].id, 'formula-fiktif');
  assert.ok(CIRCUITS.some(c => c.id === 'formula-fiktif'));
  assert.equal(eventCircuit('formula-fiktif'), 'geo-v2/formula-fiktif');
  assert.equal(new Set(CIRCUITS.map(c => eventCircuit(c.id))).size, CIRCUITS.length);
});

test('Prop octree skips distant and hidden objects and refreshes on camera turn', () => {
  const { PropTree } = load('apps/web/src/render/PropTree.ts');
  const THREE = require('../apps/web/node_modules/three');
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 800);
  let calls = 0, active = true;
  const entries = Array.from({length: 40}, (_, i) => ({
    mesh: new THREE.Group(), pos: new THREE.Vector3(0, 0, (i % 2 ? 1 : -1) * (20 + 10 * i)),
    animate() { calls++; return active; },
  }));
  const tree = new PropTree(entries);
  tree.update(camera, 0);
  assert.equal(calls, 9);
  assert.ok(entries[0].mesh.visible && !entries[1].mesh.visible);
  camera.rotation.y = Math.PI;
  tree.update(camera, 1);
  assert.ok(!entries[0].mesh.visible && entries[1].mesh.visible);
  active = false;
  tree.update(camera, 2);
  assert.ok(entries.every(e => !e.mesh.visible));
});

test('Tire effects follow contact, ignore teleports, pause and clear on reset', () => {
  const { RoadEffects } = load('apps/web/src/render/RoadEffects.ts');
  const THREE = require('../apps/web/node_modules/three');
  const fx = new RoadEffects();
  const axle = new THREE.Group(), wheel = new THREE.Group();
  axle.add(wheel);
  axle.position.z = -1;
  const car = { speedMs: 35, grounded: true, drifting: true, pos: {y: 0}, vel: {x: 0,z: 35}, yaw: 0 };
  const state = { phase: 'racing', playerIndex: 0, racers: [car], weatherId: 'heat42' };
  let lift = 0;
  const rig = { wheels: [wheel], rearLift: () => lift };
  const step = dt => fx.update(state, rig, dt, false);
  for (let i = 0; i < 60; i++) { axle.position.x += 0.5; step(1/60); }
  assert.equal(fx.marks.count, 59);
  assert.ok(fx.smoke.count && fx.paper.count);
  axle.position.x += 100;
  step(0);
  step(1/60);
  assert.equal(fx.marks.count, 59);
  car.grounded = false;
  step(1/60);
  assert.equal(fx.previous.size, 0);
  car.grounded = true;
  lift = 0.2; // brake dive has lifted the rear wheel: no marks or smoke from it
  for (let i = 0; i < 20; i++) { axle.position.x += 0.5; step(1/60); }
  assert.equal(fx.marks.count, 59);
  assert.equal(fx.previous.size, 0);
  lift = 0;
  fx.reset();
  assert.equal(fx.marks.count + fx.paper.count + fx.smoke.count, 0);
  fx.dispose();
});

test('Drift camera slides away from the drift direction and settles', () => {
  const { CameraRig } = load('apps/web/src/render/CameraRig.ts');
  const { getTrackSpline } = load('packages/shared/src/tracks/index.ts');
  const THREE = require('../apps/web/node_modules/three');
  const spline = getTrackSpline('jakarta-scbd');
  // Lateral offset of the camera along its own right vector, after 3 s of a steady drift.
  const lateral = driftDir => {
    const camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 1400);
    const car = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, speedMs: 35, grounded: true,
      drifting: driftDir !== 0, driftDir, airborneTimeMs: 0, fireTier: 0, nitroMode: 'none', splineS: 0,
      stuntRollAngle: 0, wrongWay: false };
    const state = { phase: 'racing', playerIndex: 0, racers: [car], introProgress: 1, shakeIntensity: 0, spline };
    const rig = new CameraRig(camera);
    for (let i = 1; i <= 180; i++) rig.update(state, 1 / 60, i / 60);
    camera.updateMatrixWorld();
    return camera.position.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion));
  };
  const neutral = lateral(0);
  assert.ok(lateral(1) < neutral - 0.5, 'drift to the right must slide the camera left');
  assert.ok(lateral(-1) > neutral + 0.5, 'drift to the left must slide the camera right');
});

test('Prop broad phase never drops a hit across signed cell boundaries', () => {
  const { PropGrid, PROP_RADIUS } = load('apps/web/src/engine/PropGrid.ts');
  const props = Array.from({length: 61}, (_, i) => ({pos:{x: (i-30)*8, y:0, z:(i%7-3)*16}}));
  const grid = new PropGrid(props);
  props.forEach(({pos}, i) => {
    for (let j = 0; j < 32; j++) {
      const angle = Math.PI * j / 16;
      const racer = {pos:{x:pos.x + Math.sin(angle)*PROP_RADIUS, z:pos.z + Math.cos(angle)*PROP_RADIUS}};
      assert.ok(grid.near([racer])[i]);
    }
  });
  assert.ok(!grid.near([]).some(Boolean));
});

test('Auto tier governor drops on low FPS, reverts a drop that gains under 6%, then holds', () => {
  const { TierGovernor, TIER_WINDOW_SEC } = load('apps/web/src/render/resolution.ts');
  const hold = Math.ceil(120 / TIER_WINDOW_SEC);
  const g = new TierGovernor();
  assert.equal(g.window(0, 40, 3), 1);            // low FPS: drop one tier
  assert.equal(g.window(1, 40.8, 3), 0);          // +2% after the drop: revert
  for (let i = 0; i < hold; i++) assert.equal(g.window(0, 40, 3), 0); // held, no new drop
  assert.equal(g.window(0, 40, 3), 1);            // hold expired
  assert.equal(g.window(1, 50, 3), 1);            // +25%: keep the lower tier
  assert.equal(g.window(1, 50, 3), 1);
  assert.equal(g.window(1, 60, 3), 1);
  assert.equal(g.window(1, 60, 3), 1);
  assert.equal(g.window(1, 60, 3), 0);            // 3 windows above 58 FPS: sharpen
  g.reset();
  assert.equal(g.window(3, 30, 3), 3);            // already at the last tier
});

test('Relative analog steer: neutral inside the dead zone, signed, capped at 1', () => {
  const { relativeSteer } = load('apps/web/src/ui/relativeSteer.ts');
  const w = 800; // radius 88 px, dead zone 24 px
  assert.equal(relativeSteer(0, w), 0);
  assert.equal(relativeSteer(24, w), 0);
  assert.equal(relativeSteer(-20, w), 0);
  const small = relativeSteer(40, w), half = relativeSteer(56, w);
  assert.ok(small > 0 && small < half && half < 1);
  assert.equal(relativeSteer(88, w), 1);
  assert.equal(relativeSteer(500, w), 1);
  assert.equal(relativeSteer(-88, w), -1);
  assert.equal(relativeSteer(96, 2000), 1); // radius caps at 96 px on wide screens
  assert.ok(Math.abs(relativeSteer(-500, 2000)) <= 1);
});

test('Wall contact check rejects empty, non-finite, no-Rapier and same-side results', () => {
  const { checkWallContact } = require('../scripts/geo/wall-contact.cjs');
  const row = (steer, nitro, travel = steer * 6) => ({ steer, nitro, rapier: true, racers: 1,
    circuitId: 'formula-fiktif', vehicleId: 'lcgc-scbd', weatherId: 'dusk', ticks: 720,
    countdownTicks: 162, racingTicks: 558, nonFiniteFrames: 0, contactFrames: 10, peakPenetrationM: 1.3,
    startLateralM: -3.2, extremeDevM: travel, nitroActiveRaceMs: nitro ? 2017 : null });
  const good = [row(-1, false), row(1, false), row(-1, true), row(1, true)];
  assert.equal(checkWallContact(good).length, 4);
  const edit = (i, patch) => good.map((r, j) => j === i ? { ...r, ...patch } : r);
  assert.throws(() => checkWallContact([]), /no results/);
  assert.throws(() => checkWallContact(edit(0, { rapier: false })), /without Rapier/);
  assert.throws(() => checkWallContact(edit(1, { peakPenetrationM: NaN })), /non-finite/);
  assert.throws(() => checkWallContact(edit(2, { nonFiniteFrames: 1 })), /non-finite/);
  assert.throws(() => checkWallContact(good.slice(0, 3)), /missing/);
  assert.throws(() => checkWallContact(edit(3, { extremeDevM: -6 })), /same side/);
  assert.throws(() => checkWallContact(edit(0, { extremeDevM: 0.2 })), /did not move/);
  assert.throws(() => checkWallContact(edit(3, { nitroActiveRaceMs: null })), /never activated/);
});

test('Formula guardrail: Rapier wall and barrier panels come from the same spline samples', async () => {
  const shared = load('packages/shared/src/index.ts');
  const { RapierWorld } = load('apps/web/src/engine/RapierWorld.ts');
  const { Kit } = load('apps/web/src/render/tracks/kit.ts');
  const { barrierLateral, PANEL_DEPTH } = load('apps/web/src/render/tracks/trackside.ts');
  const circuit = shared.getCircuit('formula-fiktif');
  const spline = shared.getTrackSpline('formula-fiktif');
  // Arcade keeps its legacy offsets: Rapier 0.8 m, controller 0.65 m, 480 wall vertices, whatever the yaw.
  for (const arcade of shared.CIRCUITS.filter(c => c.wallFaceInset === undefined)) {
    assert.equal(shared.guardrailInset(arcade), 0.8);
    assert.equal(shared.centreLimitInset(arcade, 1.9), 0.65);
    assert.equal(shared.guardrailSegments(arcade, 1000, 480), 480);
  }
  // Formula: the controller limit is the 0.8 m face minus the chassis reach at the current yaw (P3-03).
  assert.ok(Math.abs(shared.centreLimitInset(circuit, 0.5) - 0.3) < 1e-9);
  const n = shared.guardrailSegments(circuit, spline.length, 480);
  assert.equal(n, Math.round(spline.length / shared.GUARDRAIL_STEP_M));

  // Capture the trimesh vertices RapierWorld really builds: road, left wall, right wall.
  const rw = new RapierWorld();
  assert.equal(await rw.init(), true);
  const R = rw.rapier;
  const meshes = [];
  const originalTrimesh = R.ColliderDesc.trimesh;
  R.ColliderDesc.trimesh = (verts, indices, flags) => { meshes.push(verts); return originalTrimesh(verts, indices, flags); };
  try {
    rw.buildTrack(circuit, spline);
  } finally {
    R.ColliderDesc.trimesh = originalTrimesh;
    rw.disposeTrack();
  }
  const walls = { [-1]: meshes[1], [1]: meshes[2] };
  assert.equal(meshes.length, 3);

  // Visual panel inner face at each grid chainage must sit on the Rapier wall vertex (float32 tolerance).
  const kit = new Kit({}, circuit, spline, { buildings: [], roads: [], green: [] });
  for (const side of [-1, 1]) {
    assert.equal(walls[side].length, n * 2 * 3, `wall ${side} vertex count`);
    for (let i = 0; i < n; i++) {
      const s = (i / n) * spline.length;
      const inner = barrierLateral(circuit, spline.sample(s).halfWidth) - PANEL_DEPTH / 2;
      const visual = kit.at(s, side * inner);
      const rapierX = walls[side][i * 6], rapierZ = walls[side][i * 6 + 2];
      assert.ok(Math.abs(rapierX - visual.x) < 1e-3 && Math.abs(rapierZ - visual.z) < 1e-3,
        `side ${side} vertex ${i}: rapier (${rapierX}, ${rapierZ}) visual (${visual.x}, ${visual.z})`);
    }
    // Finish seam: the last vertex joins back to the first with one grid step, no gap.
    const last = (n - 1) * 6, first = 0;
    const seam = Math.hypot(walls[side][last] - walls[side][first], walls[side][last + 2] - walls[side][first + 2]);
    assert.ok(seam < shared.GUARDRAIL_STEP_M * 1.05, `side ${side} seam ${seam.toFixed(2)} m`);
  }
});

// P3-03 · chassis clamp and wall contact. Formula Fiktif, LCGC solo unless a rival is asked for.
const wall = require('../scripts/geo/wall-contact.cjs');
const PENETRATION_TARGET_M = 0.05;
const WALL_S = 150; // flat Formula straight, away from the finish line
const TOUCH_M = -0.01; // a frame touches the wall when the overlap is within 1 cm of the face

// Places the player on the spline. The yaw is aimed so a non-zero angle heads into the nearer wall.
function placeOnSpline(car, spline, lateral, yawRel, speedMs) {
  const smp = spline.sample(WALL_S);
  const world = spline.worldPos(WALL_S, lateral, 0);
  const velocityAt = rel => ({ x: Math.sin(smp.yaw + rel) * speedMs, y: 0, z: Math.cos(smp.yaw + rel) * speedMs });
  let rel = yawRel * Math.PI / 180;
  let vel = velocityAt(rel);
  if (rel !== 0 && (vel.x * smp.right.x + vel.z * smp.right.z) * Math.sign(lateral) < 0) {
    rel = -rel;
    vel = velocityAt(rel);
  }
  car.splineS = WALL_S;
  car.pos.x = world.x;
  car.pos.z = world.z;
  car.yaw = smp.yaw + rel;
  car.vel = vel;
  car.speedMs = speedMs;
}

// Keeps a rival 4 m to the track-centre side of the player, same speed and heading, so it is always nearby.
function parkBeside(rival, car, spline) {
  const { sample, lateralX } = spline.projectWorldToSpline(car.pos, car.splineS);
  const side = lateralX < 0 ? 1 : -1;
  rival.pos.x = car.pos.x + sample.right.x * 4 * side;
  rival.pos.z = car.pos.z + sample.right.z * 4 * side;
  rival.pos.y = car.pos.y;
  rival.yaw = car.yaw;
  rival.vel = { ...car.vel };
  rival.speedMs = car.speedMs;
  rival.splineS = car.splineS;
}

// One solo Formula race after the countdown. Returns per-frame overlap (geometric estimate), speed and rival gap.
async function wallRun({ lateral, yawRel = 0, speedMs = 0, throttle = 0, steps = 240, rival = false, resetAt = -1 }) {
  const shared = wall.load('packages/shared/src/index.ts');
  const { RaceEngine } = wall.load('apps/web/src/engine/RaceEngine.ts');
  const spline = shared.getTrackSpline(wall.CIRCUIT_ID);
  const size = shared.getVehicle(wall.VEHICLE_ID).physicsTuning.chassisSize;
  const face = shared.guardrailInset(shared.getCircuit(wall.CIRCUIT_ID));
  const input = (seq, extra = {}) => ({ throttle, brake: 0, steer: 0, nitroHeld: false, nitroJustPressed: false,
    hopHeld: false, hopJustPressed: false, driftBoostJustPressed: false, itemJustPressed: false, itemBackward: false,
    resetJustPressed: false, spin360JustPressed: false, airPitch: 0, airRoll: 0, seq, ...extra });
  const engine = new RaceEngine();
  try {
    await engine.startRace({ circuitId: wall.CIRCUIT_ID, vehicleId: wall.VEHICLE_ID, aiCount: rival ? 1 : 0, weatherId: wall.WEATHER_ID });
    const st = engine.getState();
    for (let t = 0; st.phase !== 'racing'; t++) {
      assert.ok(t < 400, 'countdown did not end');
      engine.setInput(input(t));
      engine.step(wall.DT);
    }
    const car = st.racers[st.playerIndex];
    const rivalCar = rival ? st.racers.find(r => r !== car) : null;
    placeOnSpline(car, spline, lateral, yawRel, speedMs);
    const trace = [];
    for (let t = 0; t < steps; t++) {
      if (rivalCar) parkBeside(rivalCar, car, spline);
      engine.setInput(input(1000 + t, { resetJustPressed: t === resetAt }));
      engine.step(wall.DT);
      const { sample, lateralX } = spline.projectWorldToSpline(car.pos, car.splineS);
      trace.push({
        overlap: wall.wallOverlap(lateralX, sample, car.yaw, size, face),
        lateral: lateralX,
        speed: car.speedMs,
        rivalGap: rivalCar ? Math.hypot(rivalCar.pos.x - car.pos.x, rivalCar.pos.z - car.pos.z) : null,
      });
    }
    return trace;
  } finally {
    engine.dispose();
  }
}

// Penetration stays under the target, the wall was really touched, and nothing rose above the start speed.
function assertWallTrace(trace, speed0, label) {
  assert.ok(trace.every(f => Number.isFinite(f.overlap) && Number.isFinite(f.speed)), `${label}: non-finite frame`);
  const peak = Math.max(...trace.map(f => f.overlap));
  assert.ok(peak <= PENETRATION_TARGET_M, `${label}: peak penetration ${peak.toFixed(4)} m`);
  assert.ok(trace.some(f => f.overlap >= TOUCH_M), `${label}: the wall was never touched`);
  const top = Math.max(...trace.map(f => f.speed));
  assert.ok(top <= speed0 + 0.05, `${label}: speed rose to ${top.toFixed(2)} m/s from ${speed0} without throttle`);
}

test('Formula chassis clamp: the four P3-01 scenarios keep peak penetration under 5 cm', async () => {
  const results = [];
  for (const wallCase of wall.WALL_CASES) results.push(await wall.measureWallContact(wallCase));
  wall.checkWallContact(results);
  for (const r of results) {
    assert.ok(r.peakPenetrationM <= PENETRATION_TARGET_M,
      `steer ${r.steer}, nitro ${r.nitro ? 'on' : 'off'}: peak ${r.peakPenetrationM} m`);
  }
});

test('Formula chassis clamp: the Rapier collider reaches exactly the support the controller clamps to', async () => {
  const shared = wall.load('packages/shared/src/index.ts');
  const { RapierWorld } = wall.load('apps/web/src/engine/RapierWorld.ts');
  const size = shared.getVehicle(wall.VEHICLE_ID).physicsTuning.chassisSize;
  const spline = shared.getTrackSpline(wall.CIRCUIT_ID);
  const rw = new RapierWorld();
  assert.equal(await rw.init(), true);
  rw.buildTrack(shared.getCircuit(wall.CIRCUIT_ID), spline);
  try {
    for (const s of [60, 1500]) { // two track headings, so the wall normal is not always the world axis
      const smp = spline.sample(s);
      for (let deg = -180; deg <= 180; deg += 7.5) {
        const yaw = smp.yaw + deg * Math.PI / 180;
        rw.createChassisBody('probe', { x: 0, y: 0, z: 0 }, yaw, size, 900);
        const { collider, body } = rw.chassisMap.get('probe');
        // Read Rapier's own shape and body rotation (rotation about Y only).
        const theta = 2 * Math.atan2(body.rotation().y, body.rotation().w);
        const xAxis = [Math.cos(theta), -Math.sin(theta)];
        const zAxis = [Math.sin(theta), Math.cos(theta)];
        const normal = [smp.right.x, smp.right.z];
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
        const { halfExtents, borderRadius } = collider.shape;
        const reach = Math.abs(dot(xAxis, normal)) * halfExtents.x + Math.abs(dot(zAxis, normal)) * halfExtents.z + borderRadius;
        const clamp = shared.chassisLateralSupport(size, yaw - smp.yaw);
        assert.ok(Math.abs(reach - clamp) < 1e-6, `s ${s} yaw ${deg}°: collider ${reach} vs clamp ${clamp}`);
        rw.clearChassisBodies();
      }
    }
  } finally {
    rw.disposeTrack();
  }
});

test('Formula chassis clamp: parallel friction, frontal and oblique impacts add no speed without throttle', async () => {
  for (const side of [-1, 1]) {
    const name = label => `${label} (${side < 0 ? 'left' : 'right'})`;
    assertWallTrace(await wallRun({ lateral: side * 7.9, yawRel: 2, speedMs: 30 }), 30, name('parallel friction'));
    assertWallTrace(await wallRun({ lateral: side * 7.9, yawRel: 90, speedMs: 25 }), 25, name('frontal impact'));
    assertWallTrace(await wallRun({ lateral: side * 7.9, yawRel: 35, speedMs: 30 }), 30, name('oblique impact'));
  }
});

test('Formula chassis clamp: a reset beside the wall returns to the centreline with no overlap', async () => {
  for (const side of [-1, 1]) {
    const trace = await wallRun({ lateral: side * 7.9, speedMs: 30, throttle: 1, steps: 120, resetAt: 60 });
    assert.ok(trace.every(f => f.overlap <= PENETRATION_TARGET_M), 'overlap before or after reset');
    assert.ok(Math.abs(trace[61].lateral) < 0.5, `lateral after reset ${trace[61].lateral.toFixed(3)} m`);
    assert.ok(trace[61].speed < 15, `speed after reset ${trace[61].speed.toFixed(2)} m/s`);
  }
});

test('Formula chassis clamp: a rival 4 m away on the wall side adds no penetration or speed', async () => {
  for (const side of [-1, 1]) {
    const trace = await wallRun({ lateral: side * 7.9, yawRel: 3, speedMs: 30, rival: true });
    assert.ok(trace.every(f => f.rivalGap <= 4.5), 'rival left the 4.5 m radius');
    assertWallTrace(trace, 30, `rival within 4.5 m (${side < 0 ? 'left' : 'right'})`);
  }
});

// P3-04 · race mode. Arcade is the default; Formula refuses hop, spin, drift boost, nitro, items, ramps, boost pads and traffic.
const MODE_DT = 1 / 60;
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, hopHeld: false, hopJustPressed: false, driftBoostJustPressed: false,
  nitroHeld: false, nitroJustPressed: false, spin360JustPressed: false, itemJustPressed: false, itemBackward: false,
  airPitch: 0, airRoll: 0, resetJustPressed: false, seq: 0 };
// Every button held and pressed on every tick, with a gentle weave so the car is not stuck on the centreline.
const PRESS_ALL = t => ({ ...NO_INPUT, throttle: 1, steer: Math.sin(t / 90) * 0.3, hopHeld: true, hopJustPressed: true,
  driftBoostJustPressed: true, nitroHeld: true, nitroJustPressed: true, spin360JustPressed: true,
  itemJustPressed: true, itemBackward: true, seq: t });

// Runs a race to the green flag with no input, then calls onTick(state) after every racing tick fed by input(t).
async function modeRace({ circuitId, mode, aiCount = 0, ticks, input = () => NO_INPUT, onStart, onTick }) {
  const shared = load('packages/shared/src/index.ts');
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const engine = new RaceEngine();
  try {
    await engine.startRace({ circuitId, mode, vehicleId: 'bajaj-turbo', aiCount,
      weatherId: shared.getCircuit(circuitId).defaultWeather });
    const st = engine.getState();
    for (let t = 0; st.phase !== 'racing'; t++) {
      assert.ok(t < 400, 'countdown did not end');
      engine.setInput(NO_INPUT);
      engine.step(MODE_DT);
    }
    if (onStart) onStart(st);
    for (let t = 0; t < ticks; t++) {
      engine.setInput(input(t));
      engine.step(MODE_DT);
      if (onTick) onTick(st, t);
    }
    return st;
  } finally {
    engine.dispose();
  }
}

test('Race mode: a missing mode is Arcade, bad modes and Formula off formula-fiktif are rejected', async () => {
  const shared = load('packages/shared/src/index.ts');
  assert.equal(shared.resolveRaceMode(undefined, 'jakarta-scbd'), 'arcade');
  assert.equal(shared.resolveRaceMode(null, 'formula-fiktif'), 'arcade');
  assert.equal(shared.resolveRaceMode('arcade', 'formula-fiktif'), 'arcade');
  assert.equal(shared.resolveRaceMode('formula', 'formula-fiktif'), 'formula');
  assert.throws(() => shared.resolveRaceMode('formula', 'jakarta-scbd'), /not enabled on circuit jakarta-scbd/);
  assert.throws(() => shared.resolveRaceMode('turbo', 'jakarta-scbd'), /Unknown race mode: turbo/);
  for (const c of shared.CIRCUITS) assert.equal(shared.circuitForMode(c, 'arcade'), c, `${c.id} Arcade view is the circuit itself`);
  await assert.rejects(modeRace({ circuitId: 'malang-veteran', mode: 'formula', ticks: 1 }), /not enabled on circuit malang-veteran/);
  // The same rejection must come before any track or Rapier state is built.
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const engine = new RaceEngine();
  await assert.rejects(engine.setupPreview({ circuitId: 'jogja-malioboro', mode: 'formula', vehicleId: 'bajaj-turbo', weatherId: 'dusk' }), /not enabled/);
  assert.equal(engine.getState(), null);
  engine.dispose();
});

test('Race mode: Formula clears refused presses and removes refused features from the circuit', () => {
  const shared = load('packages/shared/src/index.ts');
  const pressed = { ...PRESS_ALL(0) };
  const formula = shared.filterInputForMode('formula', pressed, true);
  for (const key of ['hopJustPressed', 'driftBoostJustPressed', 'nitroHeld', 'nitroJustPressed',
    'spin360JustPressed', 'itemJustPressed', 'itemBackward']) assert.equal(formula[key], false, key);
  assert.equal(formula.hopHeld, true, 'hop held on the ground is drift, which Formula keeps');
  assert.equal(shared.filterInputForMode('formula', pressed, false).hopHeld, false, 'hop held in the air is an air trick, which Formula refuses');
  assert.equal(formula.throttle, 1, 'throttle and steering are not refused');
  assert.equal(formula.steer, pressed.steer);
  assert.deepEqual(shared.filterInputForMode('arcade', pressed, true), pressed, 'Arcade input is unchanged on the ground');
  assert.deepEqual(shared.filterInputForMode('arcade', pressed, false), pressed, 'Arcade input is unchanged in the air');
  const base = shared.getCircuit('formula-fiktif');
  const view = shared.circuitForMode(base, 'formula');
  assert.deepEqual([view.ramps, view.boostPads, view.itemBoxes, view.hazards], [[], [], [], []]);
  assert.equal(base.ramps, shared.getCircuit('formula-fiktif').ramps, 'the shared circuit object is not edited');
  assert.equal(view.id, 'formula-fiktif');
});

test('Race mode: Formula refuses every feature for direct input except drift, and keeps refused state at zero', async () => {
  const st = await modeRace({ circuitId: 'formula-fiktif', mode: 'formula', ticks: 600, input: PRESS_ALL,
    onStart: s => { const p = s.racers[s.playerIndex]; p.nitro = 80; p.heldItem = 'gas-melon'; assert.equal(s.npcTraffic.length, 0, 'no NPC traffic'); assert.equal(s.hazards.length, 0, 'no hazards'); assert.equal(s.itemBoxes.length, 0, 'no item boxes'); },
    onTick: s => {
      const p = s.racers[s.playerIndex];
      assert.equal(p.nitroMode, 'none');
      assert.equal(p.spin360TimerMs, 0);
      assert.equal(p.grounded, true, 'no hop');
      assert.equal(p.heldItem, 'gas-melon', 'item not used');
      assert.equal(s.projectiles.length, 0);
      assert.equal(s.traps.length, 0);
      assert.ok(p.nitro >= 80, `nitro drained to ${p.nitro}`);
    } });
  assert.equal(st.mode, 'formula');
  assert.equal(st.racers[st.playerIndex].heldItem, 'gas-melon');
});

test('Race mode: Formula drift starts on a corner with hop held, boosts and air tricks stay refused', async () => {
  // Warm up to speed, then hold hop and steer for 50 ticks. Drift is still active when hop is released.
  const drive = t => ({ ...NO_INPUT, throttle: 1, steer: t >= 150 && t < 200 ? 0.5 : 0, hopHeld: t >= 150 && t < 200, seq: t });
  for (const [label, input] of [['hold', drive], ['hold with boost and nitro presses', t => ({ ...drive(t), driftBoostJustPressed: true, nitroJustPressed: true, nitroHeld: true })]]) {
    let base, driftTicks = 0;
    await modeRace({ circuitId: 'formula-fiktif', mode: 'formula', ticks: 300, input,
      onStart: s => { const p = s.racers[s.playerIndex]; base = { nitro: p.nitro, reserve: p.reserveTimerMs }; },
      onTick: s => {
        const p = s.racers[s.playerIndex];
        if (p.drifting) driftTicks += 1;
        assert.equal(p.nitro, base.nitro, `${label}: no nitro from drift`);
        assert.equal(p.reserveTimerMs, base.reserve, `${label}: no drift boost or release kick`);
        assert.equal(p.nitroMode, 'none', `${label}: no nitro mode`);
        assert.equal(p.spin360TimerMs, 0, `${label}: no spin`);
        assert.equal(p.grounded, true, `${label}: no hop or air trick`);
      } });
    assert.ok(driftTicks >= 20, `${label}: drift ran ${driftTicks} ticks in Formula`);
  }
  // Arcade control: the same input still gives the drift release kick, so the Formula gate is what differs.
  let arcadeBase, arcadeKick = false;
  await modeRace({ circuitId: 'formula-fiktif', mode: 'arcade', ticks: 300, input: drive,
    onStart: s => { arcadeBase = s.racers[s.playerIndex].reserveTimerMs; },
    onTick: s => { if (s.racers[s.playerIndex].reserveTimerMs > arcadeBase) arcadeKick = true; } });
  assert.ok(arcadeKick, 'Arcade still grants the drift release kick');
  // AI: no nitro activation, spin or hop in Formula. The AI runs the same filter as direct input.
  await modeRace({ circuitId: 'formula-fiktif', mode: 'formula', aiCount: 3, ticks: 900,
    onTick: s => {
      for (const r of s.racers) {
        assert.equal(r.nitroMode, 'none', `${r.id} nitro`);
        assert.equal(r.spin360TimerMs, 0, `${r.id} spin`);
        if (!r.isPlayer) assert.equal(r.grounded, true, `${r.id} hop`);
      }
    } });
});

test('Race mode: Formula refuses AI nitro, spin, items and hop jumps, and the same AI uses them in Arcade', async () => {
  const seedAi = s => { for (const r of s.racers) if (!r.isPlayer) { r.heldItem = 'gas-melon'; r.nitro = 80; } };
  // Formula AI may drift, and a slam takedown can knock one airborne. A launch with no rival within 3 m would be a hop.
  const counts = () => ({ nitro: 0, spin: 0, launchedWithoutContact: 0, drift: 0, item: 0, projectiles: 0 });
  const prevGrounded = new Map();
  const tally = (c, s) => {
    for (const r of s.racers) {
      if (r.isPlayer) continue;
      if (r.nitroMode !== 'none') c.nitro++;
      if (r.spin360TimerMs > 0) c.spin++;
      if (prevGrounded.get(r.id) && !r.grounded) {
        const rivalNear = s.racers.some(o => o.id !== r.id && Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) <= 3);
        if (!rivalNear) c.launchedWithoutContact++;
      }
      prevGrounded.set(r.id, r.grounded);
      if (r.drifting) c.drift++;
      if (r.heldItem !== 'gas-melon') c.item++;
    }
    if (s.projectiles.length > 0) c.projectiles++;
  };
  const formula = counts();
  await modeRace({ circuitId: 'formula-fiktif', mode: 'formula', aiCount: 7, ticks: 9000, onStart: seedAi,
    onTick: s => tally(formula, s) });
  assert.ok(formula.drift > 0, `Formula AI drift is allowed: ${JSON.stringify(formula)}`);
  assert.deepEqual({ ...formula, drift: 0 }, { nitro: 0, spin: 0, launchedWithoutContact: 0, drift: 0, item: 0, projectiles: 0 });

  const arcade = counts();
  await modeRace({ circuitId: 'jakarta-scbd', mode: 'arcade', aiCount: 7, ticks: 9000, onStart: seedAi,
    onTick: s => tally(arcade, s) });
  assert.ok(arcade.nitro + arcade.spin + arcade.item > 0, `Arcade AI used nothing: ${JSON.stringify(arcade)}`);
});

test('Race mode: Arcade keeps hop, nitro and item working for direct input, and a missing mode starts Arcade', async () => {
  let hopped = false, nitroed = false, itemUsed = false;
  const st = await modeRace({ circuitId: 'jakarta-scbd', ticks: 600, input: PRESS_ALL,
    onStart: s => { const p = s.racers[s.playerIndex]; p.nitro = 80; p.heldItem = 'gas-melon'; assert.ok(s.npcTraffic.length > 0, 'Arcade keeps NPC traffic'); assert.ok(s.itemBoxes.length > 0, 'Arcade keeps item boxes'); },
    onTick: s => {
      const p = s.racers[s.playerIndex];
      if (!p.grounded) hopped = true;
      if (p.nitroMode !== 'none') nitroed = true;
      if (p.heldItem !== 'gas-melon') itemUsed = true;
    } });
  assert.equal(st.mode, 'arcade', 'missing mode starts Arcade');
  assert.ok(hopped, 'Arcade hop');
  assert.ok(nitroed, 'Arcade nitro');
  assert.ok(itemUsed, 'Arcade item');
});

// P3-05 · records and ghosts per mode. Arcade keys are the legacy plain ids; everything else gets a longer key.
function storageMock(seed = {}) {
  const values = new Map(Object.entries(seed));
  global.window = { localStorage: {
    getItem: k => (values.has(k) ? values.get(k) : null), setItem: (k, v) => values.set(k, String(v))
  }};
  return values;
}

test('P3-05 record keys: Arcade keeps its plain circuit id, and mode, laps or geometry each give a distinct key', () => {
  const { recordKey } = load('apps/web/src/storage/ProgressionStore.ts');
  const { CIRCUITS } = load('packages/shared/src/tracks/index.ts');
  for (const c of CIRCUITS) assert.equal(recordKey(c.id), c.id, `${c.id} Arcade key is the legacy id`);
  assert.equal(recordKey('formula-fiktif', { mode: 'formula' }), 'formula-fiktif|formula|2lap|geo-v2');
  const keys = new Set();
  for (const c of CIRCUITS) for (const mode of ['arcade', 'formula']) for (const laps of [1, 2, 3]) for (const geometry of ['geo-v2', 'geo-v3']) {
    keys.add(recordKey(c.id, { mode, laps, geometry }));
  }
  assert.equal(keys.size, CIRCUITS.length * 12, 'every mode, lap count and geometry has its own key');
});

test('P3-05 old profile: Arcade bests, medals, leaderboard and ghost load from their legacy keys and are not rewritten', () => {
  const { ProgressionStore } = load('apps/web/src/storage/ProgressionStore.ts');
  const id = 'jakarta-scbd';
  const frames = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [88733, 1.5, 0, -2, 0.25, 0, 0, 40, 1, 2, 1]];
  const entry = { handle: '@DriverBrum', vehicleId: 'bajaj-turbo', lapMs: 88733, medal: 'silver', date: '2026-12-27', isPlayer: true };
  const profile = { handle: '@DriverBrum', xp: 120, coins: 900, unlockedVehicles: ['bajaj-turbo'], selectedVehicle: 'bajaj-turbo',
    selectedCircuit: id, selectedWeather: 'dusk', teamCity: 'jakarta', cityWarScores: { jakarta: 1, surabaya: 1 },
    completedMissions: [], bestTimesMs: { [id]: 88733 }, bestMedals: { [id]: 'silver' }, localLeaderboard: { [id]: [entry] },
    racesCompleted: 1, wins: 1, settings: {} };
  const stored = { 'brum-profile-geo-v2': JSON.stringify(profile),
    [`brum-ghost-geo-v2-${id}`]: JSON.stringify({ version: 2, vehicle: 'bajaj-turbo', weather: 'dusk', frames }) };
  const values = storageMock(stored);
  try {
    const store = new ProgressionStore();
    const p = store.getProfile();
    assert.equal(p.bestTimesMs[id], 88733);
    assert.equal(p.bestMedals[id], 'silver');
    assert.equal(p.localLeaderboard[id][0].lapMs, 88733);
    assert.equal(p.bestMedals['formula-fiktif'], 'none');
    assert.deepEqual(store.loadGhost(id, 'bajaj-turbo', 'dusk').map(f => f.timeMs), [0, 88733]);
    assert.equal(store.loadGhost(id, 'lcgc-scbd', 'dusk'), null, 'other vehicle: no rival');
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'rain'), null, 'other weather: no rival');
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'dusk', { mode: 'formula' }), null, 'Arcade ghost is not a Formula ghost');
    // Loading only reads: the stored profile and ghost are exactly as they were.
    assert.deepEqual([...values.keys()].sort(), Object.keys(stored).sort());
    for (const k of Object.keys(stored)) assert.equal(values.get(k), stored[k], k);
  } finally {
    delete global.window;
  }
});

// A full scripted finish with the AI driver, as in the two-lap test above. Returns what recordRaceResult needs.
async function finishRace(circuitId, mode) {
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const { AiRacerManager } = load('apps/web/src/engine/AiRacer.ts');
  const engine = new RaceEngine();
  try {
    await engine.startRace({ circuitId, mode, vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
    const state = engine.getState();
    const player = state.racers[state.playerIndex];
    const driver = new AiRacerManager();
    driver.reset([player], player);
    for (let tick = 0; tick < 60 * 400 && state.phase !== 'finished'; tick++) {
      engine.setInput(driver.computeInput(player, { ...state, player, onEmitToast() {} }, 1 / 60));
      engine.step(1 / 60);
    }
    assert.equal(state.phase, 'finished', `${mode} on ${circuitId} did not finish`);
    return { mode, circuitId, totalRacers: state.racers.length, laps: state.totalLaps, player: { ...player },
      finishMs: player.finishTimeMs, ghost: engine.getRecordedGhost() };
  } finally {
    engine.dispose();
  }
}

function recordFinish(store, run) {
  return store.recordRaceResult({ circuitId: run.circuitId, player: run.player, totalRacers: run.totalRacers,
    finishTimeMs: run.finishMs, maxStuntCombo: 0, itemHits: 0, spin360Takedowns: 0, weatherId: 'dusk',
    ghostFrames: run.ghost, mode: run.mode, laps: run.laps });
}

test('P3-05 playthrough: Arcade and Formula finishes on formula-fiktif save under their own keys and read back after reload', async () => {
  const { ProgressionStore, recordKey } = load('apps/web/src/storage/ProgressionStore.ts');
  const id = 'formula-fiktif';
  const arcade = await finishRace(id, 'arcade');
  const formula = await finishRace(id, 'formula');
  const values = storageMock();
  try {
    const store = new ProgressionStore();
    const arcadeKey = recordKey(id), formulaKey = recordKey(id, { mode: 'formula' });
    assert.notEqual(arcadeKey, formulaKey);
    assert.equal(recordFinish(store, arcade).isNewPb, true);
    assert.equal(store.getProfile().bestTimesMs[arcadeKey], arcade.finishMs);
    assert.equal(store.getProfile().bestTimesMs[formulaKey], undefined, 'an Arcade finish writes no Formula record');
    const outcome = recordFinish(store, formula);
    assert.equal(outcome.previousBestMs, null, 'Formula does not read the Arcade best');
    assert.equal(outcome.isNewPb, true);
    assert.equal(outcome.ghostSaved, true);
    assert.equal(store.getProfile().bestTimesMs[arcadeKey], arcade.finishMs, 'Arcade best untouched by Formula');
    assert.equal(store.getProfile().bestTimesMs[formulaKey], formula.finishMs);
    assert.ok(values.has(`brum-ghost-geo-v2-${formulaKey}`), 'Formula ghost under its own key');
    // Reload: each mode reads its own record and its own ghost.
    const reloaded = new ProgressionStore();
    const p = reloaded.getProfile();
    assert.equal(p.bestTimesMs[arcadeKey], arcade.finishMs);
    assert.equal(p.bestTimesMs[formulaKey], formula.finishMs);
    assert.equal(p.localLeaderboard[arcadeKey].length, 1);
    assert.equal(p.localLeaderboard[formulaKey].length, 1);
    assert.equal(reloaded.loadGhost(id, 'bajaj-turbo', 'dusk', { mode: 'arcade' }).at(-1).timeMs, arcade.finishMs);
    // P3-07: Formula races run the open-wheel car, so its ghost is saved for that car, not the requested bajaj.
    assert.equal(reloaded.loadGhost(id, formula.player.vehicleId, 'dusk', { mode: 'formula' }).at(-1).timeMs, formula.finishMs);
  } finally {
    delete global.window;
  }
});

test('P3-05 ghost playback: a ghost is returned only for the same vehicle, weather, mode and lap count', () => {
  const { ProgressionStore } = load('apps/web/src/storage/ProgressionStore.ts');
  const car = (timeMs) => ({ timeMs, pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, splineS: 0,
    fireTier: 0, nitroMode: 'none', drifting: false });
  const frames = [car(0), car(5000)];
  const id = 'formula-fiktif';
  const values = storageMock();
  try {
    const store = new ProgressionStore();
    assert.ok(store.saveGhost(id, frames, 'bajaj-turbo', 'dusk', { mode: 'formula' }));
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'dusk', { mode: 'formula' }).length, 2);
    assert.equal(store.loadGhost(id, 'lcgc-scbd', 'dusk', { mode: 'formula' }), null, 'other vehicle');
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'rain', { mode: 'formula' }), null, 'other weather');
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'dusk'), null, 'the Arcade slot is empty');
    assert.equal(store.loadGhost(id, 'bajaj-turbo', 'dusk', { mode: 'formula', laps: 3 }), null, 'other lap count');
    assert.equal(store.hasGhost(id), false);
    assert.ok(values.has('brum-ghost-geo-v2-formula-fiktif|formula|2lap|geo-v2'));
  } finally {
    delete global.window;
  }
});

test('P3-06 menu modes: Formula is offered only where the rule table allows it, and a choice falls back to Arcade elsewhere', () => {
  const shared = load('packages/shared/src/index.ts');
  for (const c of shared.CIRCUITS) {
    const formulaOk = c.id === 'formula-fiktif';
    assert.deepEqual(shared.modesForCircuit(c.id), formulaOk ? ['arcade', 'formula'] : ['arcade'], c.id);
    assert.equal(shared.availableMode('formula', c.id), formulaOk ? 'formula' : 'arcade', `${c.id} formula choice`);
    assert.equal(shared.availableMode('arcade', c.id), 'arcade', `${c.id} arcade choice`);
    for (const mode of shared.modesForCircuit(c.id)) assert.equal(shared.resolveRaceMode(mode, c.id), mode, `${c.id} ${mode} is accepted by the engine`);
  }
});

test('P3-06 controls: each mode shows what its rule table allows, and a hidden control is still refused when pressed', () => {
  const shared = load('packages/shared/src/index.ts');
  assert.deepEqual(shared.visibleControls('arcade'), { hop: true, drift: true, spin360: true, driftBoost: true, nitro: true,
    item: true });
  const formula = shared.visibleControls('formula');
  assert.equal(formula.drift, true, 'drift hold stays, Formula allows it');
  for (const action of ['hop', 'spin360', 'driftBoost', 'nitro', 'item']) assert.equal(formula[action], false, action);
  for (const mode of ['arcade', 'formula']) {
    for (const [action, shown] of Object.entries(shared.visibleControls(mode))) {
      assert.equal(shown, shared.isActionAllowed(mode, action), `${mode} ${action} comes from the rule table`);
    }
  }
  const pressed = shared.filterInputForMode('formula', PRESS_ALL(0), true);
  for (const key of ['hopJustPressed', 'driftBoostJustPressed', 'nitroHeld', 'nitroJustPressed', 'spin360JustPressed', 'itemJustPressed']) {
    assert.equal(pressed[key], false, `${key} is refused even when no button is drawn`);
  }
});

test('P3-06 input reset: a start after a mode switch begins with no input held, even when the last race ended mid-press', async () => {
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const engine = new RaceEngine();
  const holding = { ...NO_INPUT, throttle: 1, hopHeld: true, hopJustPressed: true, nitroHeld: true, nitroJustPressed: true,
    driftBoostJustPressed: true, itemJustPressed: true, spin360JustPressed: true, seq: 1 };
  // Runs countdown and the first racing ticks with no setInput call, so only the start can clear what was held.
  const runFromGreen = (ticks) => {
    for (let t = 0; engine.getState().phase !== 'racing'; t++) {
      assert.ok(t < 400, 'countdown did not end');
      engine.step(MODE_DT);
    }
    const st = engine.getState();
    const player = st.racers[st.playerIndex];
    const before = { nitro: player.nitro, nitroMode: player.nitroMode };
    for (let t = 0; t < ticks; t++) engine.step(MODE_DT);
    return { player, before };
  };
  try {
    // Arcade race that ends with the player still holding everything.
    await engine.startRace({ circuitId: 'formula-fiktif', mode: 'arcade', vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
    engine.setInput(holding);
    // Switch to Formula with a full start.
    await engine.startRace({ circuitId: 'formula-fiktif', mode: 'formula', vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
    let run = runFromGreen(60);
    assert.equal(run.player.speedMs < 0.5, true, `full start: no throttle carried over (speed ${run.player.speedMs})`);
    assert.equal(run.player.nitro, run.before.nitro, 'full start: nitro not spent');
    assert.equal(run.player.nitroMode, 'none');
    // Same mode again through the preview path, which keeps the state object: the held input must not survive it either.
    await engine.setupPreview({ circuitId: 'formula-fiktif', mode: 'formula', vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
    engine.setInput(holding);
    engine.beginCountdownFromPreview(null);
    run = runFromGreen(60);
    assert.equal(run.player.speedMs < 0.5, true, `preview start: no throttle carried over (speed ${run.player.speedMs})`);
    assert.equal(run.player.nitro, run.before.nitro, 'preview start: nitro not spent');
    assert.equal(run.player.nitroMode, 'none');
  } finally {
    engine.dispose();
  }
});

test('P3-06 Arcade, Formula, Arcade: each menu choice starts that mode, with the record key the mode reads', async () => {
  const shared = load('packages/shared/src/index.ts');
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const { recordKey } = load('apps/web/src/storage/ProgressionStore.ts');
  const id = 'formula-fiktif';
  const engine = new RaceEngine();
  try {
    for (const pick of ['arcade', 'formula', 'arcade']) {
      const mode = shared.availableMode(pick, id);
      await engine.setupPreview({ circuitId: id, mode, vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
      assert.equal(engine.getState().mode, pick, `${pick} preview`);
      await engine.startRace({ circuitId: id, mode, vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 0 });
      assert.equal(engine.getState().mode, pick, `${pick} start`);
      assert.equal(recordKey(id, { mode }), pick === 'arcade' ? id : `${id}|formula|2lap|geo-v2`, `${pick} record key`);
    }
    // Formula asked for on a circuit the rule table does not open falls back to Arcade before the engine sees it.
    assert.equal(shared.availableMode('formula', 'jakarta-scbd'), 'arcade');
  } finally {
    engine.dispose();
  }
});

// P3-07 · open-wheel Formula car. Dimensions and eye point come from vehicles.ts (FORMULA_WHEELS, FORMULA_BODY, cockpitEye).
const FORMULA_CAR = 'formula-openwheel';
const ARCADE_IDS = ['bajaj-turbo', 'angkot-lyn', 'ojol-gacor', 'matic-emak', 'tahu-bulat', 'lcgc-scbd', 'pajeroner-strobo', 'sound-horeg'];
const CAMERA_LOOK_M = 28;   // CameraRig bumper look target: 28 m ahead ...
const CAMERA_LOOK_Y_M = 1.1; // ... and 1.1 m above the origin, before the pitch term
const MIN_BUMPER_HALF_FOV_DEG = 30; // bumper FOV is at least 56 + 4 = 60 degrees vertical

test('P3-07 Arcade roster is unchanged: same eight IDs in order, same default unlocks, no P3-07 fields', () => {
  const shared = load('packages/shared/src/index.ts');
  assert.deepEqual(shared.VEHICLES.map(v => v.id), ARCADE_IDS);
  assert.deepEqual(shared.DEFAULT_UNLOCKED_VEHICLES, ['bajaj-turbo', 'angkot-lyn', 'ojol-gacor', 'matic-emak']);
  for (const v of shared.VEHICLES) {
    assert.equal(v.physicsTuning.colliderHalf, undefined, `${v.id} keeps the chassisBox collider`);
    assert.equal(v.cockpitEye, undefined, `${v.id} keeps the Arcade bumper camera`);
  }
});

test('P3-07 Formula car: its own ID, offered only through Formula, and Arcade refuses it in the engine', async () => {
  const shared = load('packages/shared/src/index.ts');
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  assert.ok(shared.VEHICLES_BY_ID[FORMULA_CAR], 'the car is in VEHICLES_BY_ID');
  assert.ok(!shared.VEHICLES.some(v => v.id === FORMULA_CAR), 'the car is not in the Arcade list');
  assert.deepEqual(shared.modesForCircuit('formula-fiktif'), ['arcade', 'formula']);
  assert.equal(shared.vehicleForMode('formula', 'bajaj-turbo'), FORMULA_CAR, 'Formula runs the car whatever was asked');
  assert.equal(shared.vehicleForMode('formula', FORMULA_CAR), FORMULA_CAR);
  assert.throws(() => shared.vehicleForMode('arcade', FORMULA_CAR), /only raced in Formula/);
  for (const id of ARCADE_IDS) assert.equal(shared.vehicleForMode('arcade', id), id);
  const engine = new RaceEngine();
  try {
    await engine.startRace({ circuitId: 'formula-fiktif', mode: 'formula', vehicleId: 'bajaj-turbo', weatherId: 'dusk', aiCount: 3 });
    const formulaRacers = engine.getState().racers;
    assert.deepEqual(formulaRacers.map(r => r.vehicleId), [FORMULA_CAR, FORMULA_CAR, FORMULA_CAR, FORMULA_CAR]);
    assert.equal(new Set(formulaRacers.map(r => r.id)).size, formulaRacers.length, 'Formula racer ids are unique');
    await assert.rejects(
      engine.startRace({ circuitId: 'formula-fiktif', mode: 'arcade', vehicleId: FORMULA_CAR, weatherId: 'dusk', aiCount: 0 }),
      /only raced in Formula/,
    );
    await engine.startRace({ circuitId: 'jakarta-scbd', mode: 'arcade', vehicleId: 'lcgc-scbd', weatherId: 'dusk', aiCount: 7 });
    const arcadeRacers = engine.getState().racers;
    assert.equal(arcadeRacers.length, 8);
    assert.ok(arcadeRacers.every(r => r.vehicleId !== FORMULA_CAR), 'no Arcade racer drives the Formula car');
    assert.ok(arcadeRacers.filter(r => r.id !== 'player').every(r => r.id === `ai-${r.vehicleId}`), 'Arcade AI ids keep their old form');
  } finally {
    engine.dispose();
  }
});

// Four tyre faces at the wheel positions FORMULA_WHEELS describes (x across the car, z along it).
function formulaWheelRects(W) {
  const rects = [];
  for (const [track, z, tyre] of [[W.frontTrackM, W.wheelbaseM / 2, W.front], [W.rearTrackM, -W.wheelbaseM / 2, W.rear]]) {
    for (const s of [-1, 1]) rects.push({ cx: s * track / 2, cz: z, hw: tyre.widthM / 2, hr: tyre.radiusM });
  }
  return rects;
}

test('P3-07 open-wheel dimensions: chassis, wheel faces and collision envelope agree', () => {
  const shared = load('packages/shared/src/index.ts');
  const def = shared.VEHICLES_BY_ID[FORMULA_CAR];
  const { chassisSize: size, colliderHalf: half, massKg } = def.physicsTuning;
  const W = shared.FORMULA_WHEELS, B = shared.FORMULA_BODY;
  assert.deepEqual(size, { x: 2.0, y: 0.95, z: 5.6 });
  assert.equal(massKg, 768);
  assert.deepEqual(half, { x: size.x / 2, z: size.z / 2 }, 'collision box is the full envelope');
  const rects = formulaWheelRects(W);
  const outer = Math.max(...rects.map(r => Math.abs(r.cx) + r.hw));
  assert.ok(2 * outer <= size.x + 1e-9, `overall width with tyres ${(2 * outer).toFixed(3)} m`);
  assert.ok(rects.every(r => Math.abs(r.cx) + r.hw <= half.x + 1e-9), 'every tyre face is inside the collision box');
  assert.ok(rects.every(r => Math.abs(r.cz) + r.hr <= half.z + 1e-9), 'every tyre stays inside the length');
  assert.ok(B.noseTipM <= half.z + 1e-9 && B.noseTipM <= size.z / 2 + 1e-9, 'nose inside the envelope');
  assert.ok(B.haloTopM <= size.y && B.rearWingTopM <= size.y, 'halo and rear wing inside the height');

  // Rounded collider from the same box Rapier builds. Each tyre corner must lie inside it, at every yaw the wall clamp uses.
  const { halfX, halfZ, radius: r } = shared.chassisBox(size, half);
  const corners = rects.flatMap(q => [-1, 1].flatMap(sx => [-1, 1].map(sz => ({ x: q.cx + sx * q.hw, z: q.cz + sz * q.hr }))));
  for (const c of corners) {
    const dx = Math.max(0, Math.abs(c.x) - (halfX - r)), dz = Math.max(0, Math.abs(c.z) - (halfZ - r));
    assert.ok(dx * dx + dz * dz <= r * r + 1e-12, `tyre corner (${c.x.toFixed(3)}, ${c.z.toFixed(3)}) outside the collider`);
  }
  for (let deg = -180; deg <= 180; deg++) {
    const a = deg * Math.PI / 180;
    const support = shared.chassisLateralSupport(size, a, half);
    const reach = Math.max(...corners.map(c => Math.abs(c.x * Math.cos(a) + c.z * Math.sin(a))));
    assert.ok(reach <= support + 1e-9, `yaw ${deg}: tyre reach ${reach.toFixed(4)} above clamp support ${support.toFixed(4)}`);
  }
});

test('P3-07 wall contact, no nitro: the open-wheel car keeps peak penetration under 5 cm at steer -1 and +1, two runs each', async () => {
  const runs = { '-1': [], '1': [] };
  for (const steer of [-1, 1]) {
    for (let run = 0; run < 2; run++) {
      runs[steer].push(await wall.measureWallContact({ steer, nitro: false, vehicleId: FORMULA_CAR, mode: 'formula' }));
    }
  }
  const results = [...runs['-1'], ...runs['1']];
  wall.checkWallContact(results, { vehicleId: FORMULA_CAR, nitroStates: [false] });
  for (const r of results) assert.equal(r.mode, 'formula', 'measured under Formula rules');
  for (const steer of [-1, 1]) {
    const [a, b] = runs[steer];
    assert.equal(a.peakPenetrationM, b.peakPenetrationM, `steer ${steer}: peak repeats between runs`);
    assert.equal(a.contactFrames, b.contactFrames, `steer ${steer}: contact frames repeat between runs`);
    assert.ok(a.peakPenetrationM <= PENETRATION_TARGET_M, `steer ${steer}: peak penetration ${a.peakPenetrationM} m`);
  }
});

test('P3-07 cockpit: the bumper eye is inside the body and the sight line to the look point clears the nose and wings', () => {
  const shared = load('packages/shared/src/index.ts');
  const def = shared.VEHICLES_BY_ID[FORMULA_CAR];
  const B = shared.FORMULA_BODY;
  const eye = def.cockpitEye;
  assert.ok(eye, 'the Formula car sets its own eye');
  // Inside the halo: between its bars front to back, above the tub and below the halo top.
  assert.ok(eye.forwardM > B.haloBackM && eye.forwardM < B.haloFrontM, `eye z ${eye.forwardM} between halo bars`);
  assert.ok(eye.heightM > B.tubTopM && eye.heightM < B.haloTopM, `eye y ${eye.heightM} between tub top and halo top`);
  // Sight line from the eye to the look point. Every forward body top must sit below it.
  const slope = (CAMERA_LOOK_Y_M - eye.heightM) / CAMERA_LOOK_M;
  assert.ok(slope > 0, 'the look point is above the eye');
  const forwardTops = { tubFront: [B.tubFrontM, B.tubTopM], nose: [B.noseTipM, B.noseTopM], frontWing: [B.noseTipM - 0.1, B.frontWingTopM], sidepod: [0.3, 0.33] };
  for (const [name, [z, top]] of Object.entries(forwardTops)) {
    const d = z - eye.forwardM;
    const sightY = eye.heightM + d * slope;
    assert.ok(top <= sightY, `${name}: top ${top} m above sight line ${sightY.toFixed(3)} m`);
  }
  const haloElevation = Math.atan2(B.haloTopM - eye.heightM, B.haloFrontM - eye.forwardM) * 180 / Math.PI;
  assert.ok(haloElevation > 0 && haloElevation < MIN_BUMPER_HALF_FOV_DEG, `halo bar at ${haloElevation.toFixed(1)}°, inside the frame above the horizon`);
  const noseBelow = Math.atan2(eye.heightM - B.noseTopM, B.noseTipM - eye.forwardM) * 180 / Math.PI;
  assert.ok(noseBelow > 0, `nose top ${noseBelow.toFixed(1)}° below the horizon`);
});

test('P3-07 Worker guard: the open-wheel car is refused by Arcade paths, every Arcade car passes, and runs reject it before any write', async () => {
  const shared = load('packages/shared/src/index.ts');
  assert.equal(shared.isArcadeVehicleId('formula-openwheel'), false);
  assert.equal(shared.isArcadeVehicleId('bajaj-turbo'), true);
  for (const v of shared.VEHICLES) assert.equal(shared.isArcadeVehicleId(v.id), true, v.id);
  const { runsRoutes } = load('apps/worker/src/routes/runs.ts');
  const noDb = { DB: {
    prepare() { throw new Error('no DB access expected'); },
    batch() { throw new Error('no DB access expected'); },
  }};
  const post = (path, data) => runsRoutes.request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
  }, noDb);
  const start = await post('/start', { circuitId: 'jakarta-scbd', vehicleId: 'formula-openwheel' });
  assert.equal(start.status, 400);
  assert.equal((await start.json()).error, 'INVALID_VEHICLE');
  const finish = await post('/finish', { sessionId: 's1', driverId: 'd1', nonce: 'n1',
    circuitId: 'jakarta-scbd', vehicleId: 'formula-openwheel', lapTimesMs: [55000, 60000] });
  assert.equal(finish.status, 400);
  assert.equal((await finish.json()).error, 'INVALID_VEHICLE');
});

// P3-08 · one Formula tyre, downforce and braking model for player and AI (shared/formulaGrip.ts). Arcade never reads it.
const formulaStop = require('../scripts/geo/formula-stop.cjs');
const STOP_TOLERANCE_M = 0.05;  // player and AI stop within 5 cm of each other from the same start speed
const LINE_TOLERANCE_M = 0.01;  // cornering offsets at 10, 20 and 30 m agree within 1 cm
const P308_NO_INPUT = { throttle: 0, brake: 0, steer: 0, hopHeld: false, hopJustPressed: false, driftBoostJustPressed: false,
  nitroHeld: false, nitroJustPressed: false, spin360JustPressed: false, itemJustPressed: false, itemBackward: false,
  airPitch: 0, airRoll: 0, resetJustPressed: false, seq: 0 };
// Pre-change Arcade traces (arcade-trace.cjs on main at 1bd61d3): 6 circuits x 2 vehicles, 900 ticks, 3 AI, seeded items.
const ARCADE_TRACE_SHA256 = {
  "jakarta-scbd|lcgc-scbd": "00ef37b8bfed749f592550b64d22b2e52506c51d29a9bda4ca9e711bd1d841a4",
  "jakarta-scbd|bajaj-turbo": "4b6fdb643cd6b962e5e6165a5a8c1b1f49de24c7a54dc24a654fa0ad97dbbce9",
  "jakarta-hi|lcgc-scbd": "85f5ed5b98a20013a5c57765d32f2f28c13eb07ca6f825a3d95370a3af42472e",
  "jakarta-hi|bajaj-turbo": "f975802436bb6c93b93436823b9ab1643257193f351789137f52650d1699ae94",
  "surabaya-tunjungan|lcgc-scbd": "f5419b4ac4eb691da8f39dee8a5eb3c4df2ec82f9d2a8649daf8cc2d192bb582",
  "surabaya-tunjungan|bajaj-turbo": "aa610203951099c3ecda0d71b4468fef757163cbf88c24d6e64332c1c905b978",
  "malang-kayutangan|lcgc-scbd": "b1b9d8eb39f282e2d11f7d053bdb02aba1f85e7fb465416cc24c059810c0084b",
  "malang-kayutangan|bajaj-turbo": "46cd1e9b592d7be6a8ca88ad06979921f88fba9d39843f5cacec50f118dbb893",
  "malang-veteran|lcgc-scbd": "43ff1832e1d18b099d9a96998c37add6ac5bf7d8e69647ef831768762b4ef171",
  "malang-veteran|bajaj-turbo": "a5c14a70d6898a0b1e50bfbcd48459d6f903dd8310318b15f83980a545a5fd01",
  "jogja-malioboro|lcgc-scbd": "0bc96858bbcba2823b1b3d2e9632598cded672d3be1357cf48b8be1d3fce78e2",
  "jogja-malioboro|bajaj-turbo": "81e58405a03dccfb7fd4569792a8e7c10e1af8b9169f0fd679fb8313b007936b",
};

// Same trace as scripts/geo/arcade-trace.cjs: fixed Math.random seed per run, same input script, same row flattening.
async function arcadeTraceHashes() {
  const crypto = require('node:crypto');
  const shared = load('packages/shared/src/index.ts');
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const realRandom = Math.random;
  let seed = 12345;
  Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const inputAt = tick => {
    let steer = Math.sin(tick / 90);
    if (tick >= 600 && tick < 720) steer = 1;
    if (tick >= 720 && tick < 780) steer = -1;
    return { throttle: tick < 880 ? 1 : 0, brake: tick >= 880 ? 1 : 0, steer, nitroHeld: tick >= 200 && tick < 220,
      nitroJustPressed: tick === 200, hopHeld: false, hopJustPressed: tick === 400, driftBoostJustPressed: false,
      itemJustPressed: false, itemBackward: false, resetJustPressed: false, spin360JustPressed: false,
      airPitch: 0, airRoll: 0, seq: tick };
  };
  const out = {};
  try {
    for (const circuit of shared.CIRCUITS.filter(c => c.wallFaceInset === undefined)) {
      for (const vehicleId of ['lcgc-scbd', shared.VEHICLES[0].id]) {
        seed = 12345;
        const engine = new RaceEngine();
        const rows = [];
        try {
          await engine.startRace({ circuitId: circuit.id, vehicleId, aiCount: 3, weatherId: circuit.defaultWeather });
          const state = engine.getState();
          for (let tick = 0; tick < 900; tick++) {
            engine.setInput(inputAt(tick));
            engine.step(1 / 60);
            for (const r of state.racers) {
              rows.push([tick, r.id, r.pos.x, r.pos.y, r.pos.z, r.yaw, r.vel.x, r.vel.y, r.vel.z, r.lateralX, r.splineS, r.speedMs]);
            }
          }
        } finally {
          engine.dispose();
        }
        const flat = Float64Array.from(rows.flatMap(row => row.filter(v => typeof v === 'number')));
        out[`${circuit.id}|${vehicleId}`] = crypto.createHash('sha256').update(Buffer.from(flat.buffer)).digest('hex');
      }
    }
  } finally {
    Math.random = realRandom;
  }
  return out;
}

// Solo Formula run at a start speed, throttle fixed, no steer and no brake. Returns the speed after the run.
async function formulaCoast({ speedKmh, throttle, ticks }) {
  const { engine, st } = await formulaStop.startFormula(0);
  try {
    const car = st.racers[st.playerIndex];
    formulaStop.placeRacer(car, st.spline, formulaStop.kmhToMs(speedKmh));
    const start = car.speedMs;
    let peak = start;
    for (let t = 0; t < ticks; t++) {
      engine.setInput({ ...P308_NO_INPUT, throttle, seq: t });
      engine.step(formulaStop.DT);
      peak = Math.max(peak, car.speedMs);
    }
    return { start, peak, end: car.speedMs };
  } finally {
    engine.dispose();
  }
}

test('P3-08 downforce and grip: downforce scales with speed squared and the grip limit rises with speed', () => {
  const shared = load('packages/shared/src/index.ts');
  const m = shared.FORMULA_VEHICLE.physicsTuning.massKg;
  assert.equal(shared.formulaDownforceN(0), 0);
  assert.ok(Math.abs(shared.formulaDownforceN(2 * 40) / shared.formulaDownforceN(40) - 4) < 1e-9, 'downforce is v squared');
  const speeds = [0, 60, 120, 200].map(kmh => kmh / 3.6);
  const limits = speeds.map(s => shared.formulaGripLimitMs2(s, m));
  for (let i = 1; i < limits.length; i++) assert.ok(limits[i] > limits[i - 1], `grip limit rises from ${speeds[i - 1]} to ${speeds[i]} m/s`);
  assert.equal(shared.formulaGripLoad(0, m), 1);
  assert.ok(shared.formulaGripLoad(200 / 3.6, m) > shared.formulaGripLoad(60 / 3.6, m) && shared.formulaGripLoad(60 / 3.6, m) > 1);
  // Estimate check from the comment in formulaGrip.ts: downforce at 300 km/h is about 1.7 x weight.
  const ratio = shared.formulaDownforceN(300 / 3.6) / (m * shared.FORMULA_GRIP.gravityMs2);
  assert.ok(ratio > 1.6 && ratio < 1.8, `downforce at 300 km/h is ${ratio.toFixed(2)} x weight`);
});

test('P3-08 stopping: player and AI stop within 5 cm of each other from 60, 120 and 200 km/h, two runs each', async () => {
  const runs = [];
  for (let run = 0; run < 2; run++) runs.push(await formulaStop.recordAll());
  for (const { aiBrake } of runs) assert.equal(aiBrake, 1, 'AI brakes with the full command in Formula');
  assert.deepEqual(runs[0].rows.map(r => r.speedKmh), formulaStop.START_SPEEDS_KMH);
  for (let i = 0; i < formulaStop.START_SPEEDS_KMH.length; i++) {
    const [a, b] = runs.map(r => r.rows[i]);
    const label = `${a.speedKmh} km/h`;
    assert.ok(a.player.stopped && a.ai.stopped, `${label}: both stop`);
    assert.ok(Math.abs(a.player.stopDistanceM - a.ai.stopDistanceM) <= STOP_TOLERANCE_M,
      `${label}: player ${a.player.stopDistanceM} m, AI ${a.ai.stopDistanceM} m`);
    assert.equal(a.player.stopDistanceM, b.player.stopDistanceM, `${label}: player repeats between runs`);
    assert.equal(a.ai.stopDistanceM, b.ai.stopDistanceM, `${label}: AI repeats between runs`);
    for (const d of [10, 20, 30]) {
      const diff = Math.abs(formulaStop.lateralAt(a.playerCorner.line, d) - formulaStop.lateralAt(a.aiCorner.line, d));
      assert.ok(diff <= LINE_TOLERANCE_M, `${label}: cornering line at ${d} m differs by ${diff.toFixed(4)} m`);
    }
  }
  const stops = runs[0].rows.map(r => r.player.stopDistanceM);
  assert.ok(stops[0] < stops[1] && stops[1] < stops[2], `stopping distance grows with speed: ${stops}`);
});

test('P3-08 Arcade unchanged: all twelve Arcade traces match their pre-change SHA-256', async () => {
  const hashes = await arcadeTraceHashes();
  assert.deepEqual(Object.keys(hashes), Object.keys(ARCADE_TRACE_SHA256));
  for (const key of Object.keys(ARCADE_TRACE_SHA256)) assert.equal(hashes[key], ARCADE_TRACE_SHA256[key], key);
});

test('P3-08 refused input: with throttle 0 the Formula car adds no speed, and throttle 1 does (control)', async () => {
  for (const speedKmh of [60, 120, 200]) {
    const { start, peak, end } = await formulaCoast({ speedKmh, throttle: 0, ticks: 240 });
    assert.ok(peak <= start + 0.05, `${speedKmh} km/h: speed rose to ${peak.toFixed(3)} m/s from ${start.toFixed(3)}`);
    assert.ok(end < start, `${speedKmh} km/h: the car slows without throttle`);
  }
  const driven = await formulaCoast({ speedKmh: 60, throttle: 1, ticks: 240 });
  assert.ok(driven.end > driven.start + 1, 'throttle 1 accelerates, so the zero-throttle check is not trivially true');
});

// P3-09 brake boards: distances come from the headless calibration (scripts/geo/formula-brake-boards.cjs).
const brakeBoards = require('../scripts/geo/formula-brake-boards.cjs');
let brakeCalibration = null;
async function calibratedBrakeBoards() { brakeCalibration ??= await brakeBoards.calibrate(); return brakeCalibration; }

test('P3-09 brake boards: one board on each Formula straight, at the calibrated distance before its corner entry', async () => {
  const shared = load('packages/shared/src/index.ts');
  const { audit } = require('../scripts/geo/formula.cjs');
  const spline = shared.getTrackSpline('formula-fiktif');
  const cal = await calibratedBrakeBoards();
  assert.deepEqual(await brakeBoards.calibrate(), cal, 'the calibration repeats exactly');
  const boards = shared.formulaBrakeBoards('formula-fiktif', 'formula', spline);
  assert.equal(boards.length, 2);
  const straights = audit(spline).straights;
  boards.forEach((board, i) => {
    const c = cal.corners[i];
    assert.equal(board.cornerS, c.cornerS);
    assert.equal(board.distanceM, c.distanceM, 'stored board distance equals the calibrated one');
    assert.equal(c.distanceM, Math.ceil((c.probe.find(r => r.speedKmh === 200).distanceM + cal.marginM) / cal.stepM) * cal.stepM,
      'board = full-brake distance from 200 km/h + margin, rounded up to the step');
    assert.ok(Math.abs(((board.cornerS - board.s) % spline.length + spline.length) % spline.length - board.distanceM) < 1e-9,
      'the station sits exactly distanceM before the corner entry on the spline');
    // The corner entry is where a straight ends (within 2 m), and the board station lies inside that straight.
    const straight = straights.find(st => Math.abs((st.from + st.length) % spline.length - board.cornerS) <= 2);
    assert.ok(straight, `corner entry ${board.cornerS} closes a straight: ${JSON.stringify(straights)}`);
    assert.ok((board.s - straight.from + spline.length) % spline.length <= straight.length, `board at s=${board.s} is on the straight`);
  });
});

test('P3-09 full brake: from the board, 120 and 200 km/h reach the corner entry speed before the corner with the stated margin', async () => {
  const cal = await calibratedBrakeBoards();
  for (const corner of cal.corners) {
    for (const speedKmh of [120, 200]) {
      const run = corner.verify.find(r => r.speedKmh === speedKmh);
      const label = `corner ${corner.cornerS}, ${speedKmh} km/h`;
      assert.ok(run.reached, `${label}: target ${corner.targetKmh} km/h not reached`);
      assert.ok(run.speedAtReachKmh <= corner.targetKmh + 0.01, `${label}: ${run.speedAtReachKmh} km/h at the target point`);
      assert.ok(run.marginM >= cal.marginM, `${label}: margin ${run.marginM} m, needs ${cal.marginM} m`);
    }
    const braked = corner.verify.find(r => r.speedKmh === 200);
    assert.ok(braked.distanceM > 0 && braked.ticks > 0, 'the 200 km/h run really brakes, so the margin is not trivially met');
  }
});

test('P3-09 Arcade unchanged: Formula boards exist only in Formula mode on formula-fiktif', () => {
  const shared = load('packages/shared/src/index.ts');
  assert.deepEqual(shared.formulaBrakeBoards('formula-fiktif', 'arcade', shared.getTrackSpline('formula-fiktif')), []);
  for (const circuit of shared.CIRCUITS.filter(c => c.id !== 'formula-fiktif')) {
    assert.deepEqual(shared.formulaBrakeBoards(circuit.id, 'formula', shared.getTrackSpline(circuit.id)), [], circuit.id);
  }
  assert.equal(shared.BRAKE_BOARD.latMs2, 12, 'the target uses the P3 study assumption, unchanged');
});

// P3-10 · release check. Two laps with seven rivals, a reset 30 s after the green flag, the finish, then the records
// and ghost are saved and reloaded. Every CIRCUITS entry runs in Arcade; formula-fiktif also runs in Formula.
const P310_DT = 1 / 60;
const P310_RESET_AT_TICK = 60 * 30;  // racing ticks after the green flag
const P310_RESET_SPEED_MS = 12;      // VehicleController.resetToTrack sets this speed and nothing faster
const P310_ARCADE_IDS = load('packages/shared/src/index.ts').CIRCUITS.map(c => c.id);
const P310_PROFILE_KEY = 'brum-profile-geo-v2';
const ghostKey = key => `brum-ghost-geo-v2-${key}`;

// Each (mode, circuit) race runs once. The per-circuit test and the key test share the result.
const p310Runs = new Map();
function p310Race(circuitId, mode) {
  const key = `${mode}|${circuitId}`;
  if (!p310Runs.has(key)) p310Runs.set(key, runP310Race(circuitId, mode));
  return p310Runs.get(key);
}

// Item boxes and traffic draw from Math.random, so each race uses a fixed seed and repeats exactly.
function seededRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function runP310Race(circuitId, mode) {
  const shared = load('packages/shared/src/index.ts');
  const { RaceEngine } = load('apps/web/src/engine/RaceEngine.ts');
  const { AiRacerManager } = load('apps/web/src/engine/AiRacer.ts');
  const engine = new RaceEngine();
  const weatherId = shared.getCircuit(circuitId).defaultWeather;
  const label = `${mode} on ${circuitId}`;
  const realRandom = Math.random;
  Math.random = seededRandom(12345);
  try {
    await engine.startRace({ circuitId, mode, vehicleId: 'bajaj-turbo', aiCount: 7, weatherId });
    const state = engine.getState();
    const player = state.racers[state.playerIndex];
    const { spline } = state;
    const sectorCount = state.circuit.sectors.length;
    const driver = new AiRacerManager();
    driver.reset([player], player);
    const sectorSeq = [];
    let racingTicks = 0, reset = null;
    for (let tick = 0; state.phase !== 'finished'; tick++) {
      assert.ok(tick < 60 * 400, `${label}: not finished after 400 s`);
      const racing = state.phase === 'racing';
      const before = { splineS: player.splineS, lapProgress: player.lapProgress, lap: player.lap,
        laps: player.lapTimesMs.length, sector: player.sectorIndex, speedMs: player.speedMs };
      const resetNow = racing && racingTicks === P310_RESET_AT_TICK;
      const input = driver.computeInput(player, { ...state, player, onEmitToast() {} }, P310_DT);
      engine.setInput(resetNow ? { ...input, resetJustPressed: true } : input);
      engine.step(P310_DT);
      if (racing) racingTicks++;
      if (resetNow) {
        const world = spline.worldPos(player.splineS, 0, 0);
        reset = { splineS: player.splineS, speedBefore: before.speedMs, speedAfter: player.speedMs,
          lapProgressDelta: player.lapProgress - before.lapProgress, lapDelta: player.lap - before.lap,
          lapsDelta: player.lapTimesMs.length - before.laps, lateralX: player.lateralX,
          offCentreM: Math.hypot(player.pos.x - world.x, player.pos.z - world.z) };
        assert.ok(before.speedMs > P310_RESET_SPEED_MS, `${label}: reset pressed at ${before.speedMs} m/s, not at speed`);
        assert.ok(Math.abs(player.splineS - before.splineS) < 1e-6, `${label}: reset moved the spline position`);
        assert.ok(player.splineS >= 0 && player.splineS < spline.length, `${label}: spline position ${player.splineS} out of range`);
        assert.ok(reset.offCentreM < 0.5 && Math.abs(reset.lateralX) < 0.5, `${label}: reset off the centreline by ${reset.offCentreM} m`);
        assert.ok(player.speedMs <= P310_RESET_SPEED_MS + 1e-6, `${label}: reset speed ${player.speedMs} m/s is above the reset speed`);
        assert.equal(reset.lapProgressDelta, 0, `${label}: reset changed lap progress`);
        assert.equal(reset.lapDelta, 0, `${label}: reset changed the lap`);
        assert.equal(reset.lapsDelta, 0, `${label}: reset changed the lap times`);
      } else if (racing) {
        // Projection is nearest-sample with a refinement clamped to one sample step, so one step of error is allowed.
        const ds = spline.deltaS(before.splineS, player.splineS);
        const slack = Math.max(before.speedMs, player.speedMs) * P310_DT + spline.stepS;
        assert.ok(Math.abs(ds) <= slack, `${label}: progress jumped ${ds.toFixed(2)} m on racing tick ${racingTicks}`);
        assert.ok(player.lapProgress >= before.lapProgress - spline.stepS, `${label}: lap progress went backwards`);
        if (player.sectorIndex !== before.sector) {
          assert.equal(player.sectorIndex, (before.sector + 1) % sectorCount,
            `${label}: sector ${before.sector} jumped to ${player.sectorIndex} on racing tick ${racingTicks}`);
          sectorSeq.push(player.sectorIndex);
        }
      }
    }
    return { circuitId, mode, weatherId, laps: state.totalLaps, sectorCount, totalRacers: state.racers.length,
      player: { ...player, lapTimesMs: [...player.lapTimesMs], sectorBestMs: [...player.sectorBestMs] },
      finishMs: player.finishTimeMs, sectorSeq, reset, ghost: engine.getRecordedGhost() };
  } finally {
    Math.random = realRandom;
    engine.dispose();
  }
}

function assertP310Run(run) {
  const label = `${run.mode} on ${run.circuitId}`;
  assert.equal(run.laps, 2, `${label}: two laps`);
  assert.equal(run.totalRacers, 8, `${label}: player and seven rivals`);
  assert.equal(run.player.finished, true, `${label}: finished`);
  assert.equal(run.player.lapTimesMs.length, 2, `${label}: lap times ${run.player.lapTimesMs}`);
  assert.ok(run.player.lapTimesMs.every(ms => ms > 0), `${label}: lap times ${run.player.lapTimesMs}`);
  assert.equal(run.player.lapTimesMs[0] + run.player.lapTimesMs[1], run.finishMs, `${label}: finish is not the sum of the laps`);
  assert.ok(run.sectorSeq.length >= 2 * run.sectorCount - 1, `${label}: only ${run.sectorSeq.length} sector changes`);
  assert.ok(run.player.sectorBestMs.every(ms => ms > 0), `${label}: a sector split is missing ${run.player.sectorBestMs}`);
  assert.equal(run.ghost.at(-1).timeMs, run.finishMs, `${label}: ghost does not end at the finish`);
  assert.ok(run.reset, `${label}: reset was not pressed`);
  assert.equal(run.player.vehicleId, run.mode === 'formula' ? 'formula-openwheel' : 'bajaj-turbo', `${label}: vehicle`);
}

function recordP310(store, run) {
  return store.recordRaceResult({ circuitId: run.circuitId, player: run.player, totalRacers: run.totalRacers,
    finishTimeMs: run.finishMs, maxStuntCombo: 0, itemHits: 0, spin360Takedowns: 0, weatherId: run.weatherId,
    ghostFrames: run.ghost, mode: run.mode, laps: run.laps });
}

async function checkP310Records(circuitId, mode) {
  const { ProgressionStore, recordKey } = load('apps/web/src/storage/ProgressionStore.ts');
  const run = await p310Race(circuitId, mode);
  assertP310Run(run);
  storageMock();
  try {
    const store = new ProgressionStore();
    const key = recordKey(circuitId, { mode, laps: run.laps });
    const outcome = recordP310(store, run);
    assert.equal(outcome.isNewPb, true, 'first finish is a PB');
    assert.equal(outcome.ghostSaved, true, 'PB ghost saved');
    assert.equal(store.getProfile().bestTimesMs[key], run.finishMs);
    const reloaded = new ProgressionStore();
    const p = reloaded.getProfile();
    assert.equal(p.bestTimesMs[key], run.finishMs, 'PB reloaded from its key');
    assert.equal(p.localLeaderboard[key][0].lapMs, run.finishMs, 'leaderboard reloaded from its key');
    const ghost = reloaded.loadGhost(circuitId, run.player.vehicleId, run.weatherId, { mode, laps: run.laps });
    assert.ok(ghost, 'ghost reloaded from its key');
    assert.equal(ghost[0].timeMs, run.ghost[0].timeMs, 'ghost reloaded starts at its first recorded frame');
    assert.equal(ghost.length, run.ghost.length > 2400 ? 2400 : run.ghost.length, 'ghost reloaded with its saved frame count');
    assert.equal(ghost.at(-1).timeMs, run.finishMs, 'ghost reloaded ends at the finish');
  } finally {
    delete global.window;
  }
}

for (const circuitId of P310_ARCADE_IDS) {
  test(`P3-10 Arcade ${circuitId}: two laps with seven rivals, a reset, the finish, then PB and ghost reload`, async () => {
    await checkP310Records(circuitId, 'arcade');
  });
}

test('P3-10 Formula formula-fiktif: two laps with seven rivals, a reset, the finish, then PB and ghost reload', async () => {
  await checkP310Records('formula-fiktif', 'formula');
});

test('P3-10 key separation: a Formula finish touches no Arcade key and an Arcade finish touches no Formula key', async () => {
  const { ProgressionStore, recordKey } = load('apps/web/src/storage/ProgressionStore.ts');
  const id = 'formula-fiktif';
  const arcade = await p310Race(id, 'arcade');
  const formula = await p310Race(id, 'formula');
  assertP310Run(arcade);
  assertP310Run(formula);
  const arcadeKey = recordKey(id, { mode: 'arcade', laps: 2 });
  const formulaKey = recordKey(id, { mode: 'formula', laps: 2 });
  assert.equal(arcadeKey, id, 'Arcade key is the plain circuit id');
  assert.notEqual(formulaKey, arcadeKey);
  // Each order: the first finish is saved, then the second. Nothing the first one owns may change.
  for (const [first, second, firstKey, secondKey] of [[arcade, formula, arcadeKey, formulaKey], [formula, arcade, formulaKey, arcadeKey]]) {
    const label = `${first.mode} then ${second.mode}`;
    const values = storageMock();
    try {
      const store = new ProgressionStore();
      recordP310(store, first);
      assert.equal(store.getProfile().bestTimesMs[secondKey], undefined, `${label}: first finish wrote the other mode's best`);
      assert.equal(values.has(ghostKey(secondKey)), false, `${label}: first finish wrote the other mode's ghost`);
      const owned = () => JSON.stringify([store.getProfile().bestTimesMs[firstKey], store.getProfile().bestMedals[firstKey],
        store.getProfile().localLeaderboard[firstKey], values.get(ghostKey(firstKey)) ?? null]);
      const before = owned();
      const storedBefore = new Map(values);
      recordP310(store, second);
      assert.equal(owned(), before, `${label}: second finish changed the first mode's records or ghost`);
      const changed = [...values.keys()].filter(k => values.get(k) !== storedBefore.get(k));
      for (const k of changed) assert.ok(k === P310_PROFILE_KEY || k === ghostKey(secondKey), `${label}: wrote ${k}`);
      assert.equal(store.getProfile().bestTimesMs[secondKey], second.finishMs, `${label}: second best under its key`);

      const reloaded = new ProgressionStore();
      const p = reloaded.getProfile();
      assert.equal(p.bestTimesMs[arcadeKey], arcade.finishMs, `${label}: Arcade best after reload`);
      assert.equal(p.bestTimesMs[formulaKey], formula.finishMs, `${label}: Formula best after reload`);
      assert.equal(p.localLeaderboard[arcadeKey].length, 1, `${label}: Arcade leaderboard after reload`);
      assert.equal(p.localLeaderboard[formulaKey].length, 1, `${label}: Formula leaderboard after reload`);
      const arcadeGhost = reloaded.loadGhost(id, arcade.player.vehicleId, arcade.weatherId, { mode: 'arcade', laps: 2 });
      const formulaGhost = reloaded.loadGhost(id, formula.player.vehicleId, formula.weatherId, { mode: 'formula', laps: 2 });
      assert.equal(arcadeGhost.at(-1).timeMs, arcade.finishMs, `${label}: Arcade ghost after reload`);
      assert.equal(formulaGhost.at(-1).timeMs, formula.finishMs, `${label}: Formula ghost after reload`);
      // Each mode's ghost is invisible to the other mode's scope, even with the other car asked for.
      assert.equal(reloaded.loadGhost(id, formula.player.vehicleId, formula.weatherId, { mode: 'arcade', laps: 2 }), null, `${label}: Formula car against Arcade ghost`);
      assert.equal(reloaded.loadGhost(id, arcade.player.vehicleId, arcade.weatherId, { mode: 'formula', laps: 2 }), null, `${label}: Arcade car against Formula ghost`);
    } finally {
      delete global.window;
    }
  }
});
