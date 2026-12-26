import { Hono } from 'hono';
import { eventCircuit, CIRCUITS_BY_ID, type CircuitId, type CityId } from '@brum/shared';
import type { Env } from '../env.js';

const MAX_LEADERBOARD_LIMIT = 100;
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

interface LeaderboardRow {
  driver_id: string;
  driver_name: string;
  vehicle_id: string;
  weather_id: string;
  lap_ms: number;
  total_ms: number;
  max_speed_kmh: number;
  medal: string;
  best_run_id: string;
  ghost_r2_key: string | null;
  updated_at: number;
}

interface CityWarRow {
  city_id: CityId;
  points: number;
  runs_count: number;
  updated_at: number;
}

function isCircuitId(value: string): value is CircuitId {
  return Object.prototype.hasOwnProperty.call(CIRCUITS_BY_ID, value);
}

function formatCityWars(rows: CityWarRow[]): Record<
  CityId,
  { points: number; runsCount: number; updatedAt: number }
> {
  const result: Record<CityId, { points: number; runsCount: number; updatedAt: number }> = {
    jakarta: { points: 0, runsCount: 0, updatedAt: 0 },
    surabaya: { points: 0, runsCount: 0, updatedAt: 0 },
  };
  for (const row of rows) {
    if (row.city_id === 'jakarta' || row.city_id === 'surabaya') {
      result[row.city_id] = {
        points: row.points,
        runsCount: row.runs_count,
        updatedAt: row.updated_at,
      };
    }
  }
  return result;
}

export const leaderboardRoutes = new Hono<{ Bindings: Env }>();

/**
 * GET /api/leaderboard/:circuit
 * Event ranking by total time. Optional vehicleId and weatherId select the class.
 * with short edge cache (`Cache-Control: public, max-age=10`).
 */
leaderboardRoutes.get('/leaderboard/:circuit', async (c) => {
  const circuitParam = c.req.param('circuit');
  if (!isCircuitId(circuitParam)) {
    return c.json(
      { ok: false, error: 'INVALID_CIRCUIT', message: `Unknown circuit "${circuitParam}".` },
      400,
    );
  }

  const vehicle = c.req.query('vehicleId') ?? 'bajaj-turbo';
  const weather = c.req.query('weatherId') ?? 'dusk';
  const rawLimit = Number(c.req.query('limit') ?? MAX_LEADERBOARD_LIMIT);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_LEADERBOARD_LIMIT, Math.floor(rawLimit)))
    : MAX_LEADERBOARD_LIMIT;

  const [lbRes, cityWarRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT
        driver_id,
        driver_name,
        vehicle_id,
        weather_id,
        lap_ms,
        total_ms,
        max_speed_kmh,
        medal,
        best_run_id,
        ghost_r2_key,
        updated_at
       FROM event_bests
       WHERE circuit_id = ? AND vehicle_id = ? AND weather_id = ?
       ORDER BY total_ms, updated_at, driver_id
       LIMIT ?`,
    ).bind(eventCircuit(circuitParam), vehicle, weather, limit),
    c.env.DB.prepare(
      `SELECT city_id, points, runs_count, updated_at FROM city_war_totals ORDER BY city_id ASC`,
    ),
  ]);

  const rows = (lbRes?.results ?? []) as LeaderboardRow[];
  const entries = rows.map((row, idx) => ({
    rank: idx + 1,
    driverId: row.driver_id,
    driverName: row.driver_name,
    vehicleId: row.vehicle_id,
    weatherId: row.weather_id,
    lapMs: row.lap_ms,
    totalMs: row.total_ms,
    maxSpeedKmh: row.max_speed_kmh,
    medal: row.medal,
    runId: row.best_run_id,
    ghostUrl: row.ghost_r2_key ? `/api/ghost/${circuitParam}/${row.best_run_id}` : null,
    updatedAt: row.updated_at,
  }));

  const cityWars = formatCityWars((cityWarRes?.results ?? []) as CityWarRow[]);

  c.header('Cache-Control', 'public, max-age=10');
  return c.json({
    ok: true,
    circuitId: circuitParam,
    vehicleId: vehicle,
    weatherId: weather,
    count: entries.length,
    entries,
    cityWars,
  });
});

/**
 * GET /api/city-wars
 * Lightweight Jakarta vs Surabaya City Wars aggregate standings.
 */
leaderboardRoutes.get('/city-wars', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT city_id, points, runs_count, updated_at FROM city_war_totals ORDER BY city_id ASC`,
  ).all<CityWarRow>();

  c.header('Cache-Control', 'public, max-age=10');
  return c.json({
    ok: true,
    cityWars: formatCityWars(results),
  });
});

/**
 * GET /api/ghost/:circuit/:runId
 * Streams compact binary ghost replay directly from R2 (`ghosts/{circuit}/{runId}.brum`)
 * with zero in-memory buffering.
 */
leaderboardRoutes.get('/ghost/:circuit/:runId', async (c) => {
  const circuitParam = c.req.param('circuit');
  const runIdParam = c.req.param('runId');

  if (!isCircuitId(circuitParam)) {
    return c.json(
      { ok: false, error: 'INVALID_CIRCUIT', message: `Unknown circuit "${circuitParam}".` },
      400,
    );
  }
  if (!RUN_ID_PATTERN.test(runIdParam)) {
    return c.json(
      { ok: false, error: 'INVALID_RUN_ID', message: 'Malformed runId parameter.' },
      400,
    );
  }

  const key = `ghosts/${circuitParam}/${runIdParam}.brum`;
  const object = await c.env.ASSETS_BUCKET.get(key);
  if (!object) {
    return c.json({ ok: false, error: 'GHOST_NOT_FOUND', message: 'Ghost replay not found.' }, 404);
  }

  const ifNoneMatch = c.req.header('If-None-Match');
  if (ifNoneMatch && ifNoneMatch === object.httpEtag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: object.httpEtag,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/octet-stream');
  }
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  }
  headers.set('ETag', object.httpEtag);
  headers.set('Content-Length', String(object.size));
  headers.set('X-Brum-Circuit', circuitParam);
  headers.set('X-Brum-Run-Id', runIdParam);

  return new Response(object.body, {
    status: 200,
    headers,
  });
});
