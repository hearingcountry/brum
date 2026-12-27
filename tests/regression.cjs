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
  // Arcade keeps its legacy offsets: Rapier 0.8 m, controller 0.65 m, 480 wall vertices.
  for (const arcade of shared.CIRCUITS.filter(c => c.wallFaceInset === undefined)) {
    assert.equal(shared.guardrailInset(arcade), 0.8);
    assert.equal(shared.centreLimitInset(arcade), 0.65);
    assert.equal(shared.guardrailSegments(arcade, 1000, 480), 480);
  }
  assert.ok(Math.abs(shared.centreLimitInset(circuit) - 0.65) < 1e-9); // 0.8 face - 0.15 clearance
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
