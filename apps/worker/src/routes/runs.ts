import { Hono } from 'hono';
import {
  CIRCUITS_BY_ID,
  VEHICLES_BY_ID,
  computeRaceRewards,
  getCircuit,
  validateTimeTrialRun,
  type CircuitId,
  type CityId,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import type { Env } from '../env.js';

const SESSION_TTL_MS = 15 * 60_000;
const MAX_GHOST_BYTES = 256 * 1024; // 256 KiB cap on compact binary ghosts
const VALID_WEATHERS = new Set<WeatherId>(['dusk', 'rain', 'heat42']);

interface StartRunBody {
  driverId?: string;
  driverName?: string;
  circuitId?: string;
  vehicleId?: string;
  weatherId?: string;
}

interface FinishRunBody {
  sessionId?: string;
  nonce?: string;
  driverId?: string;
  driverName?: string;
  circuitId?: string;
  vehicleId?: string;
  weatherId?: string;
  lapMs?: number | number[];
  lapTimesMs?: number[];
  sectorMs?: number[];
  maxSpeedKmh?: number;
  rank?: number;
  totalRacers?: number;
  propsSmashed?: number;
  takedowns?: number;
  itemHits?: number;
  driftTier3Count?: number;
  blueFireTimeMs?: number;
  buswayTimeMs?: number;
  fountainJumps?: number;
  maxStuntCombo?: number;
  spin360Takedowns?: number;
  tokens?: number;
  ghostBase64?: string;
}

interface SessionRow {
  session_id: string;
  driver_id: string;
  circuit_id: string;
  vehicle_id: string;
  weather_id: string;
  nonce: string;
  status: string;
  started_at: number;
  expires_at: number;
}

interface DriverRow {
  driver_id: string;
  xp: number;
  coins: number;
}

interface ExistingBestRow {
  lap_ms: number;
  updated_at: number;
}

interface CityWarRow {
  city_id: CityId;
  points: number;
  runs_count: number;
  updated_at: number;
}

function isCircuitId(value: unknown): value is CircuitId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CIRCUITS_BY_ID, value);
}

function isVehicleId(value: unknown): value is VehicleId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(VEHICLES_BY_ID, value);
}

function isWeatherId(value: unknown): value is WeatherId {
  return typeof value === 'string' && VALID_WEATHERS.has(value as WeatherId);
}

function sanitizeId(raw: unknown, maxLen: number = 64): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  if (!/^[A-Za-z0-9_.:-]+$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned.slice(0, 24) : 'Driver';
}

function generateNonceHex(byteLength: number = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Constant-time string comparison via SHA-256 digest XOR (prevents timing side-channels). */
async function timingSafeStringEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0 && a.length === b.length;
}

function decodeBase64Strict(base64: string, maxBytes: number): Uint8Array | null {
  const trimmed = base64.trim();
  if (!trimmed) return null;
  // Rough pre-check before decoding to prevent memory spikes
  const estimatedBytes = Math.ceil((trimmed.length * 3) / 4);
  if (estimatedBytes > maxBytes + 4) return null;

  try {
    const binary = atob(trimmed);
    if (binary.length === 0 || binary.length > maxBytes) return null;
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function nonNegInt(val: unknown, max: number = 1_000_000): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(max, Math.round(val)));
}

export const runsRoutes = new Hono<{ Bindings: Env }>();

/**
 * POST /api/runs/start
 * Issues a signed anti-cheat `race_sessions` token (`sessionId`, `nonce`) before a time trial begins.
 */
runsRoutes.post('/start', async (c) => {
  let body: StartRunBody;
  try {
    body = (await c.req.json()) as StartRunBody;
  } catch {
    return c.json({ ok: false, error: 'INVALID_JSON', message: 'Request body must be valid JSON.' }, 400);
  }

  if (!isCircuitId(body.circuitId)) {
    return c.json(
      { ok: false, error: 'INVALID_CIRCUIT', message: 'Unknown circuitId.' },
      400,
    );
  }
  if (!isVehicleId(body.vehicleId)) {
    return c.json(
      { ok: false, error: 'INVALID_VEHICLE', message: 'Unknown vehicleId.' },
      400,
    );
  }

  const circuit = getCircuit(body.circuitId);
  const weatherId: WeatherId = isWeatherId(body.weatherId)
    ? body.weatherId
    : circuit.defaultWeather;
  const driverId = sanitizeId(body.driverId) ?? `guest_${crypto.randomUUID()}`;
  const driverName = sanitizeName(body.driverName);
  const homeCity: CityId = VEHICLES_BY_ID[body.vehicleId].cityOrigin;

  const sessionId = crypto.randomUUID();
  const nonce = generateNonceHex(16);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO drivers (
        driver_id, handle, home_city, coins, xp, selected_vehicle_id, created_at, updated_at
      ) VALUES (?, ?, ?, 0, 0, ?, ?, ?)
      ON CONFLICT(driver_id) DO UPDATE SET
        handle = excluded.handle,
        selected_vehicle_id = excluded.selected_vehicle_id,
        updated_at = excluded.updated_at`,
    ).bind(driverId, driverName, homeCity, body.vehicleId, now, now),
    c.env.DB.prepare(
      `INSERT INTO race_sessions (
        session_id, driver_id, circuit_id, vehicle_id, weather_id,
        nonce, status, started_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).bind(sessionId, driverId, body.circuitId, body.vehicleId, weatherId, nonce, now, expiresAt),
  ]);

  return c.json(
    {
      ok: true,
      sessionId,
      nonce,
      driverId,
      circuitId: body.circuitId,
      vehicleId: body.vehicleId,
      weatherId,
      startedAt: now,
      expiresAt,
    },
    201,
  );
});

/**
 * POST /api/runs/finish
 * Verifies session nonce & physics plausibility via `@brum/shared`'s `validateTimeTrialRun`,
 * persists `time_trial_runs`, upserts `leaderboard_best`, optionally stores ghost binary in R2,
 * increments `city_war_totals` (Jakarta vs Surabaya), and returns rank & rewards.
 */
runsRoutes.post('/finish', async (c) => {
  let body: FinishRunBody;
  try {
    body = (await c.req.json()) as FinishRunBody;
  } catch {
    return c.json({ ok: false, error: 'INVALID_JSON', message: 'Request body must be valid JSON.' }, 400);
  }

  const sessionId = sanitizeId(body.sessionId);
  const driverId = sanitizeId(body.driverId);
  const nonce = typeof body.nonce === 'string' ? body.nonce.trim() : '';

  if (!sessionId || !driverId || !nonce) {
    return c.json(
      { ok: false, error: 'MISSING_SESSION_CREDENTIALS', message: 'sessionId, driverId, and nonce are required.' },
      400,
    );
  }
  if (!isCircuitId(body.circuitId)) {
    return c.json({ ok: false, error: 'INVALID_CIRCUIT', message: 'Unknown circuitId.' }, 400);
  }
  if (!isVehicleId(body.vehicleId)) {
    return c.json({ ok: false, error: 'INVALID_VEHICLE', message: 'Unknown vehicleId.' }, 400);
  }

  const lapInput: number | number[] | null =
    Array.isArray(body.lapTimesMs) && body.lapTimesMs.length > 0
      ? body.lapTimesMs
      : body.lapMs !== undefined
        ? body.lapMs
        : null;

  if (lapInput === null) {
    return c.json(
      { ok: false, error: 'MISSING_LAP_TIME', message: 'Provide lapMs or lapTimesMs.' },
      400,
    );
  }

  const now = Date.now();
  const [sessionRes, driverRes, existingBestRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT session_id, driver_id, circuit_id, vehicle_id, weather_id, nonce, status, started_at, expires_at
       FROM race_sessions WHERE session_id = ?`,
    ).bind(sessionId),
    c.env.DB.prepare(`SELECT driver_id, xp, coins FROM drivers WHERE driver_id = ?`).bind(driverId),
    c.env.DB.prepare(
      `SELECT lap_ms, updated_at FROM leaderboard_best WHERE circuit_id = ? AND driver_id = ?`,
    ).bind(body.circuitId, driverId),
  ]);

  const session = (sessionRes?.results?.[0] as SessionRow | undefined) ?? null;
  if (!session) {
    return c.json({ ok: false, error: 'SESSION_NOT_FOUND', message: 'Unknown race session.' }, 404);
  }
  if (session.status !== 'active') {
    return c.json(
      { ok: false, error: 'SESSION_ALREADY_USED', message: `Race session status is "${session.status}".` },
      409,
    );
  }
  if (now > session.expires_at) {
    await c.env.DB.prepare(`UPDATE race_sessions SET status = 'expired' WHERE session_id = ?`)
      .bind(sessionId)
      .run();
    return c.json({ ok: false, error: 'SESSION_EXPIRED', message: 'Race session expired.' }, 410);
  }

  const nonceMatches = await timingSafeStringEqual(session.nonce, nonce);
  if (
    !nonceMatches ||
    session.driver_id !== driverId ||
    session.circuit_id !== body.circuitId ||
    session.vehicle_id !== body.vehicleId
  ) {
    return c.json(
      { ok: false, error: 'SESSION_MISMATCH', message: 'Session nonce or run metadata does not match.' },
      403,
    );
  }

  const circuit = getCircuit(body.circuitId);
  const weatherId: WeatherId = isWeatherId(body.weatherId)
    ? body.weatherId
    : (session.weather_id as WeatherId);
  const driverName = sanitizeName(body.driverName);

  // Authoritative physics plausibility check from @brum/shared
  const validation = validateTimeTrialRun(circuit, lapInput, body.sectorMs, body.maxSpeedKmh);
  const wallElapsedMs = now - session.started_at;
  const reasons = [...validation.reasons];
  let cheatScore = validation.suspectedCheatScore;

  // Reject impossible wall-clock shortcuts (e.g. submitting a 90s run 5s after /start)
  if (validation.computedTotalMs > 0 && wallElapsedMs < validation.computedTotalMs * 0.7) {
    reasons.push(
      `Wall-clock elapsed (${wallElapsedMs}ms) is shorter than claimed run time (${validation.computedTotalMs}ms).`,
    );
    cheatScore = Math.min(100, cheatScore + 60);
  }

  if (!validation.valid || reasons.length > 0) {
    await c.env.DB.prepare(
      `UPDATE race_sessions SET status = 'rejected', completed_at = ? WHERE session_id = ?`,
    )
      .bind(now, sessionId)
      .run();

    return c.json(
      {
        ok: false,
        error: 'RUN_VALIDATION_FAILED',
        reasons,
        suspectedCheatScore: cheatScore,
      },
      422,
    );
  }

  const runId = crypto.randomUUID();
  const lapTimesArray = Array.isArray(lapInput)
    ? lapInput.map((v) => Math.round(v))
    : [validation.computedTotalMs];
  const leaderboardLapMs = validation.computedTotalMs;
  const maxSpeedKmh =
    typeof body.maxSpeedKmh === 'number' && Number.isFinite(body.maxSpeedKmh)
      ? Number(body.maxSpeedKmh.toFixed(1))
      : validation.computedAvgSpeedKmh;

  const existingDriver = (driverRes?.results?.[0] as DriverRow | undefined) ?? null;
  const existingBest = (existingBestRes?.results?.[0] as ExistingBestRow | undefined) ?? null;
  const isPersonalBest = !existingBest || leaderboardLapMs < existingBest.lap_ms;

  // Compute authoritative Coins, XP, Medal, Star Rating, and Jakarta vs Surabaya City War points
  const rewards = computeRaceRewards({
    circuitId: body.circuitId,
    vehicleId: body.vehicleId,
    rank: nonNegInt(body.rank ?? 1, 12) || 1,
    totalRacers: nonNegInt(body.totalRacers ?? 1, 12) || 1,
    finishTimeMs: validation.computedTotalMs,
    medalTimesMs: circuit.medalTimesMs,
    propsSmashed: nonNegInt(body.propsSmashed, 500),
    takedowns: nonNegInt(body.takedowns, 50),
    itemHits: nonNegInt(body.itemHits, 50),
    driftTier3Count: nonNegInt(body.driftTier3Count, 200),
    blueFireTimeMs: nonNegInt(body.blueFireTimeMs, 600_000),
    buswayTimeMs: nonNegInt(body.buswayTimeMs, 600_000),
    fountainJumps: nonNegInt(body.fountainJumps, 50),
    maxStuntCombo: nonNegInt(body.maxStuntCombo, 100),
    spin360Takedowns: nonNegInt(body.spin360Takedowns, 50),
    tokens: nonNegInt(body.tokens, 10),
    currentXp: existingDriver?.xp ?? 0,
  });

  // Validate optional ghost payload BEFORE claiming the session so malformed payloads don't consume it
  let ghostBytes: Uint8Array | null = null;
  if (typeof body.ghostBase64 === 'string' && body.ghostBase64.trim().length > 0) {
    ghostBytes = decodeBase64Strict(body.ghostBase64, MAX_GHOST_BYTES);
    if (!ghostBytes) {
      return c.json(
        {
          ok: false,
          error: 'INVALID_GHOST_PAYLOAD',
          message: `Ghost binary must be valid base64 <= ${MAX_GHOST_BYTES} bytes.`,
        },
        400,
      );
    }
  }

  // Atomically claim the active session before mutating R2/D1 to prevent concurrent replay double-awards
  const claimResult = await c.env.DB.prepare(
    `UPDATE race_sessions
     SET status = 'completed', completed_at = ?
     WHERE session_id = ? AND status = 'active'`,
  )
    .bind(now, sessionId)
    .run();

  if (!claimResult.meta.changes) {
    return c.json(
      {
        ok: false,
        error: 'SESSION_ALREADY_USED',
        message: 'Race session was already finalized.',
      },
      409,
    );
  }

  // Optional compact ghost replay upload to R2 (`ghosts/{circuit}/{runId}.brum`)
  let ghostR2Key: string | null = null;
  if (ghostBytes) {
    ghostR2Key = `ghosts/${body.circuitId}/${runId}.brum`;
    await c.env.ASSETS_BUCKET.put(ghostR2Key, ghostBytes, {
      httpMetadata: {
        contentType: 'application/octet-stream',
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        circuitId: body.circuitId,
        runId,
        driverId,
        vehicleId: body.vehicleId,
        lapMs: String(leaderboardLapMs),
      },
    });
  }

  const homeCity: CityId = VEHICLES_BY_ID[body.vehicleId].cityOrigin;

  // Atomic D1 batch write across driver, time_trial_runs, leaderboard_best & city_war_totals
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO drivers (
        driver_id, handle, home_city, coins, xp, selected_vehicle_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(driver_id) DO UPDATE SET
        handle = excluded.handle,
        coins = drivers.coins + excluded.coins,
        xp = drivers.xp + excluded.xp,
        selected_vehicle_id = excluded.selected_vehicle_id,
        updated_at = excluded.updated_at`,
    ).bind(driverId, driverName, homeCity, rewards.coins, rewards.xp, body.vehicleId, now, now),

    c.env.DB.prepare(
      `INSERT INTO time_trial_runs (
        run_id, session_id, driver_id, driver_name, circuit_id, vehicle_id, weather_id,
        lap_ms, total_ms, lap_times_json, sector_times_json,
        max_speed_kmh, avg_speed_kmh, medal, ghost_r2_key, cheat_score, verified, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).bind(
      runId,
      sessionId,
      driverId,
      driverName,
      body.circuitId,
      body.vehicleId,
      weatherId,
      leaderboardLapMs,
      validation.computedTotalMs,
      JSON.stringify(lapTimesArray),
      body.sectorMs ? JSON.stringify(body.sectorMs.map((s) => Math.round(s))) : null,
      maxSpeedKmh,
      validation.computedAvgSpeedKmh,
      rewards.medal,
      ghostR2Key,
      cheatScore,
      now,
    ),

    c.env.DB.prepare(
      `INSERT INTO leaderboard_best (
        circuit_id, driver_id, driver_name, vehicle_id, weather_id,
        lap_ms, total_ms, max_speed_kmh, medal, best_run_id, ghost_r2_key, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(circuit_id, driver_id) DO UPDATE SET
        driver_name = excluded.driver_name,
        vehicle_id = excluded.vehicle_id,
        weather_id = excluded.weather_id,
        lap_ms = excluded.lap_ms,
        total_ms = excluded.total_ms,
        max_speed_kmh = excluded.max_speed_kmh,
        medal = excluded.medal,
        best_run_id = excluded.best_run_id,
        ghost_r2_key = COALESCE(excluded.ghost_r2_key, leaderboard_best.ghost_r2_key),
        updated_at = excluded.updated_at
      WHERE excluded.lap_ms < leaderboard_best.lap_ms`,
    ).bind(
      body.circuitId,
      driverId,
      driverName,
      body.vehicleId,
      weatherId,
      leaderboardLapMs,
      validation.computedTotalMs,
      maxSpeedKmh,
      rewards.medal,
      runId,
      ghostR2Key,
      now,
    ),

    c.env.DB.prepare(
      `INSERT INTO city_war_totals (city_id, points, runs_count, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(city_id) DO UPDATE SET
         points = city_war_totals.points + excluded.points,
         runs_count = city_war_totals.runs_count + 1,
         updated_at = excluded.updated_at`,
    ).bind(rewards.cityWarPoints.city, rewards.cityWarPoints.points, now),
  ]);

  // Read updated leaderboard rank (using idx_lb_rank) & City Wars standings
  const effectiveBestLapMs = isPersonalBest ? leaderboardLapMs : existingBest!.lap_ms;
  const effectiveBestUpdatedAt = isPersonalBest ? now : existingBest!.updated_at;

  const [rankRes, cityWarRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT COUNT(*) + 1 AS rank
       FROM leaderboard_best
       WHERE circuit_id = ?
         AND (lap_ms < ? OR (lap_ms = ? AND updated_at < ?))`,
    ).bind(body.circuitId, effectiveBestLapMs, effectiveBestLapMs, effectiveBestUpdatedAt),
    c.env.DB.prepare(
      `SELECT city_id, points, runs_count, updated_at FROM city_war_totals ORDER BY city_id ASC`,
    ),
  ]);

  const rankRow = rankRes?.results?.[0] as { rank: number } | undefined;
  const rank = rankRow?.rank ?? 1;

  const cityWars: Record<CityId, { points: number; runsCount: number; updatedAt: number }> = {
    jakarta: { points: 0, runsCount: 0, updatedAt: now },
    surabaya: { points: 0, runsCount: 0, updatedAt: now },
  };
  for (const row of (cityWarRes?.results ?? []) as CityWarRow[]) {
    if (row.city_id === 'jakarta' || row.city_id === 'surabaya') {
      cityWars[row.city_id] = {
        points: row.points,
        runsCount: row.runs_count,
        updatedAt: row.updated_at,
      };
    }
  }

  return c.json(
    {
      ok: true,
      runId,
      circuitId: body.circuitId,
      vehicleId: body.vehicleId,
      isPersonalBest,
      rank,
      lapMs: leaderboardLapMs,
      totalMs: validation.computedTotalMs,
      avgSpeedKmh: validation.computedAvgSpeedKmh,
      maxSpeedKmh,
      ghostUrl: ghostR2Key ? `/api/ghost/${body.circuitId}/${runId}` : null,
      rewards,
      cityWars,
    },
    200,
  );
});
