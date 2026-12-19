import { Hono } from 'hono';
import {
  CIRCUITS_BY_ID,
  VEHICLES_BY_ID,
  type CircuitId,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import {
  generateRoomCode,
  regionToLocationHint,
  type MatchRegion,
} from '../do/MatchmakerDO.js';
import type { Env } from '../env.js';

const ROOM_CODE_REGEX = /^[A-Z0-9]{4,12}$/;
const VALID_REGIONS = new Set<MatchRegion>(['sea', 'apac', 'eu', 'na']);
const VALID_WEATHERS = new Set<WeatherId>(['dusk', 'rain', 'heat42']);

interface CreateRoomBody {
  circuitId?: string;
  weatherId?: string;
  laps?: number;
  region?: string;
  customCode?: string;
}

interface MatchmakeBody {
  playerId?: string;
  name?: string;
  vehicleId?: string;
  circuitId?: string;
  weatherId?: string;
  region?: string;
  skillRating?: number;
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

function normalizeRegion(raw: unknown): MatchRegion {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase() as MatchRegion;
    if (VALID_REGIONS.has(lower)) return lower;
  }
  return 'sea';
}

function normalizeRoomCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(code) ? code : null;
}

/**
 * REST endpoints mounted at `/api/rooms`:
 * - `POST /api/rooms` — create/initialize a room (supports custom room codes via `room:{CODE}`)
 * - `GET  /api/rooms/:code` — inspect a room's lobby summary
 * - `POST /api/rooms/matchmake` — enqueue in sharded `mm:{region}:{circuit}` MatchmakerDO
 * - `GET  /api/rooms/matchmake/:region/:circuit/:ticketId` — poll matchmaking ticket
 * - `DELETE /api/rooms/matchmake/:region/:circuit/:ticketId` — cancel matchmaking ticket
 */
export const roomsApiRoutes = new Hono<{ Bindings: Env }>();

roomsApiRoutes.post('/', async (c) => {
  let body: CreateRoomBody = {};
  const contentLength = c.req.header('Content-Length');
  if (contentLength !== '0') {
    try {
      body = (await c.req.json()) as CreateRoomBody;
    } catch {
      body = {};
    }
  }

  const circuitId: CircuitId = isCircuitId(body.circuitId) ? body.circuitId : 'jakarta-scbd';
  const weatherId: WeatherId | undefined = isWeatherId(body.weatherId) ? body.weatherId : undefined;
  const region = normalizeRegion(body.region);

  let code: string;
  if (typeof body.customCode === 'string' && body.customCode.trim().length > 0) {
    const normalized = normalizeRoomCode(body.customCode);
    if (!normalized) {
      return c.json(
        {
          ok: false,
          error: 'INVALID_ROOM_CODE',
          message: 'Room code must be 4–12 uppercase alphanumeric characters.',
        },
        400,
      );
    }
    code = normalized;
  } else {
    code = generateRoomCode(6);
  }

  const stub = c.env.RACE_ROOM.getByName(`room:${code}`, {
    locationHint: regionToLocationHint(region),
  });
  const room = await stub.initializeRoom({
    roomCode: code,
    circuitId,
    weatherId,
    laps: typeof body.laps === 'number' && Number.isFinite(body.laps) ? body.laps : undefined,
    region,
  });

  return c.json(
    {
      ok: true,
      roomCode: room.roomCode,
      wsUrl: room.wsUrl,
      room,
    },
    201,
  );
});

/**
 * POST /api/rooms/matchmake
 * Enqueues a driver into the regional + circuit MatchmakerDO shard (`mm:{region}:{circuit}`).
 */
roomsApiRoutes.post('/matchmake', async (c) => {
  let body: MatchmakeBody;
  try {
    body = (await c.req.json()) as MatchmakeBody;
  } catch {
    return c.json({ ok: false, error: 'INVALID_JSON', message: 'Request body must be valid JSON.' }, 400);
  }

  const playerId = typeof body.playerId === 'string' ? body.playerId.trim().slice(0, 64) : '';
  if (!playerId) {
    return c.json({ ok: false, error: 'MISSING_PLAYER_ID', message: 'playerId is required.' }, 400);
  }
  if (!isCircuitId(body.circuitId)) {
    return c.json({ ok: false, error: 'INVALID_CIRCUIT', message: 'Unknown circuitId.' }, 400);
  }
  if (!isVehicleId(body.vehicleId)) {
    return c.json({ ok: false, error: 'INVALID_VEHICLE', message: 'Unknown vehicleId.' }, 400);
  }

  const region = normalizeRegion(body.region);
  const weatherId = isWeatherId(body.weatherId) ? body.weatherId : undefined;
  const shardName = `mm:${region}:${body.circuitId}`;

  const stub = c.env.MATCHMAKER.getByName(shardName, {
    locationHint: regionToLocationHint(region),
  });
  const ticket = await stub.enqueue({
    playerId,
    name: typeof body.name === 'string' ? body.name : 'Driver',
    vehicleId: body.vehicleId,
    circuitId: body.circuitId,
    weatherId,
    region,
    skillRating: typeof body.skillRating === 'number' ? body.skillRating : undefined,
  });

  return c.json({ ok: true, shard: shardName, ticket }, 200);
});

roomsApiRoutes.get('/matchmake/:region/:circuit/:ticketId', async (c) => {
  const region = normalizeRegion(c.req.param('region'));
  const circuitParam = c.req.param('circuit');
  const ticketId = c.req.param('ticketId');

  if (!isCircuitId(circuitParam)) {
    return c.json({ ok: false, error: 'INVALID_CIRCUIT', message: 'Unknown circuit.' }, 400);
  }

  const stub = c.env.MATCHMAKER.getByName(`mm:${region}:${circuitParam}`, {
    locationHint: regionToLocationHint(region),
  });
  const ticket = await stub.getTicketStatus(ticketId);
  if (!ticket) {
    return c.json({ ok: false, error: 'TICKET_NOT_FOUND', message: 'Matchmaking ticket not found.' }, 404);
  }

  return c.json({ ok: true, ticket }, 200);
});

roomsApiRoutes.delete('/matchmake/:region/:circuit/:ticketId', async (c) => {
  const region = normalizeRegion(c.req.param('region'));
  const circuitParam = c.req.param('circuit');
  const ticketId = c.req.param('ticketId');
  const playerId = c.req.query('playerId');

  if (!isCircuitId(circuitParam)) {
    return c.json({ ok: false, error: 'INVALID_CIRCUIT', message: 'Unknown circuit.' }, 400);
  }

  const stub = c.env.MATCHMAKER.getByName(`mm:${region}:${circuitParam}`, {
    locationHint: regionToLocationHint(region),
  });
  const result = await stub.cancelTicket(ticketId, playerId ?? undefined);
  return c.json({ ok: true, ...result }, 200);
});

roomsApiRoutes.get('/:code', async (c) => {
  const code = normalizeRoomCode(c.req.param('code'));
  if (!code) {
    return c.json(
      { ok: false, error: 'INVALID_ROOM_CODE', message: 'Invalid room code format.' },
      400,
    );
  }

  const stub = c.env.RACE_ROOM.getByName(`room:${code}`, { locationHint: 'apac-se' });
  const room = await stub.getRoomSummary();
  if (!room) {
    return c.json({ ok: false, error: 'ROOM_NOT_FOUND', message: `Room ${code} does not exist yet.` }, 404);
  }

  return c.json({ ok: true, room }, 200);
});

/**
 * WebSocket upgrade routes mounted at `/ws`:
 * - `GET /ws/room/:code` — routes WebSocket upgrade directly to `env.RACE_ROOM.getByName(\`room:\${code}\`)`.
 */
export const roomsWsRoutes = new Hono<{ Bindings: Env }>();

roomsWsRoutes.get('/room/:code', async (c) => {
  const upgradeHeader = c.req.header('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return c.json(
      {
        ok: false,
        error: 'UPGRADE_REQUIRED',
        message: 'Expected WebSocket upgrade request (Upgrade: websocket).',
      },
      426,
    );
  }

  const code = normalizeRoomCode(c.req.param('code'));
  if (!code) {
    return c.json(
      {
        ok: false,
        error: 'INVALID_ROOM_CODE',
        message: 'Room code must be 4–12 uppercase alphanumeric characters.',
      },
      400,
    );
  }

  const region = normalizeRegion(c.req.query('region'));
  const stub = c.env.RACE_ROOM.getByName(`room:${code}`, {
    locationHint: regionToLocationHint(region),
  });

  // Forward the raw WebSocket upgrade request directly to the Durable Object
  return stub.fetch(c.req.raw);
});
