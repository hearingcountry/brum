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
  ['malang-kayutangan', 'rain'], ['malang-veteran', 'heat42'], ['jogja-malioboro', 'dusk']]) {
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
    for (let tick = 0; tick < 60 * 240 && state.phase !== 'finished'; tick++) {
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
