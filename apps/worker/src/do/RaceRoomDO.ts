import { DurableObject } from 'cloudflare:workers';
import {
  CIRCUITS_BY_ID,
  PLAYER_TICK_BYTE_LENGTH,
  VEHICLES_BY_ID,
  computeRaceRewards,
  decodePlayerTick,
  encodeRoomTickBatch,
  getCircuit,
  getTrackSpline,
  rollItemForRank,
  validateSplineDelta,
  validateTimeTrialRun,
  type CircuitId,
  type ClientControlMessage,
  type CombatEvent,
  type CombatEventMsg,
  type ItemId,
  type PlayerTickPacket,
  type RaceFinishMsg,
  type RoomErrorMsg,
  type RoomJoin,
  type RoomMemberInfo,
  type RoomReady,
  type RoomStart,
  type RoomStateMsg,
  type ServerControlMessage,
  type TrackSpline,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import type { Env } from '../env.js';

const MAX_ROOM_PLAYERS = 8;
const MIN_PLAYERS_TO_AUTO_START = 2;
const COUNTDOWN_MS = 3_500;
const TICK_INTERVAL_MS = 50; // 20 Hz active race broadcast
const FINISH_GRACE_MS = 15_000;
const MAX_MATCH_DURATION_MS = 8 * 60_000;
const EMPTY_RACE_ABORT_MS = 30_000;
const ITEM_BOX_COOLDOWN_MS = 4_000;
const MAX_SPEED_VIOLATIONS = 20;

const VALID_WEATHERS = new Set<WeatherId>(['dusk', 'rain', 'heat42']);

export type RoomStatus = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface InitRoomInput {
  roomCode: string;
  circuitId?: CircuitId;
  weatherId?: WeatherId;
  laps?: number;
  region?: string;
}

export interface RoomSummary {
  roomCode: string;
  region: string;
  circuitId: CircuitId;
  weatherId: WeatherId;
  laps: number;
  status: RoomStatus;
  matchId: string | null;
  playerCount: number;
  maxPlayers: number;
  members: RoomMemberInfo[];
  wsUrl: string;
}

interface SocketAttachment {
  playerId: string | null;
  slot: number;
  roomCode: string;
}

interface RoomMetaRow extends Record<string, SqlStorageValue> {
  id: number;
  room_code: string;
  region: string;
  circuit_id: string;
  weather_id: string;
  laps: number;
  status: string;
  seed: number;
  roll_seq: number;
  match_id: string | null;
  start_epoch_ms: number | null;
  started_at: number | null;
  first_finish_at: number | null;
  finished_at: number | null;
  d1_flushed: number;
}

interface RoomMemberRow extends Record<string, SqlStorageValue> {
  player_id: string;
  slot: number;
  name: string;
  vehicle_id: string;
  ready: number;
  is_host: number;
  connected: number;
  takedowns: number;
  max_speed_kmh: number;
  joined_at: number;
}

interface RoomFinishRow extends Record<string, SqlStorageValue> {
  player_id: string;
  slot: number;
  finish_rank: number;
  finish_time_ms: number;
  lap_times_json: string;
  max_speed_kmh: number;
  takedowns: number;
  recorded_at: number;
}

interface LastSplineObservation {
  s: number;
  timeMs: number;
  violations: number;
}

type ExtendedClientMessage =
  | ClientControlMessage
  | { type: 'race:item_roll'; playerId: string }
  | { type: 'room:force_start'; playerId: string };

function isCircuitId(value: unknown): value is CircuitId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CIRCUITS_BY_ID, value);
}

function isVehicleId(value: unknown): value is VehicleId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(VEHICLES_BY_ID, value);
}

function isWeatherId(value: unknown): value is WeatherId {
  return typeof value === 'string' && VALID_WEATHERS.has(value as WeatherId);
}

function sanitizeDisplayName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  return trimmed.length > 0 ? trimmed.slice(0, 24) : 'Driver';
}

function sanitizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 12) : 'BRUM01';
}

function randomUint32(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] ?? 1;
}

/** Deterministic Mulberry32 PRNG step for authoritative DO item rolls. */
function seededUnitRandom(seed: number, seq: number): () => number {
  let state = (seed ^ Math.imul(seq + 1, 0x9e3779b1)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Authoritative multiplayer race room Durable Object (`room:{CODE}`).
 *
 * Key Cloudflare DO best practices applied:
 * - SQLite-backed durable state (`ctx.storage.sql`), schema initialized once in `blockConcurrencyWhile`.
 * - WebSocket Hibernation API (`ctx.acceptWebSocket` + `serializeAttachment`) so idle lobbies incur
 *   zero duration billing.
 * - Zero Rapier WASM inside the DO: live anti-cheat uses `@brum/shared` `TrackSpline` + `validateSplineDelta`
 *   with compact 32-byte binary packets (`decodePlayerTick` / `encodeRoomTickBatch`) at 20 Hz.
 * - Single D1 `batch()` flush for `mp_matches` + `mp_match_results` + `city_war_totals` on race completion.
 */
export class RaceRoomDO extends DurableObject<Env> {
  // Ephemeral race-loop caches — always reconstructible from SQLite + WS attachments after hibernation
  private latestTicks = new Map<number, PlayerTickPacket>();
  private lastSplineObs = new Map<number, LastSplineObservation>();
  private authoritativeItems = new Map<number, ItemId | null>();
  private itemBoxCooldowns = new Map<string, number>();
  private serverTick = 0;
  private emptyRaceSinceMs: number | null = null;
  private cachedSplineCircuit: CircuitId | null = null;
  private cachedSpline: TrackSpline | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    // Schema initialization ONLY inside blockConcurrencyWhile (never external I/O)
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          room_code TEXT NOT NULL,
          region TEXT NOT NULL DEFAULT 'sea',
          circuit_id TEXT NOT NULL DEFAULT 'jakarta-scbd',
          weather_id TEXT NOT NULL DEFAULT 'dusk',
          laps INTEGER NOT NULL DEFAULT 2,
          status TEXT NOT NULL DEFAULT 'lobby',
          seed INTEGER NOT NULL DEFAULT 1,
          roll_seq INTEGER NOT NULL DEFAULT 0,
          match_id TEXT,
          start_epoch_ms INTEGER,
          started_at INTEGER,
          first_finish_at INTEGER,
          finished_at INTEGER,
          d1_flushed INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS room_members (
          player_id TEXT PRIMARY KEY,
          slot INTEGER NOT NULL UNIQUE,
          name TEXT NOT NULL,
          vehicle_id TEXT NOT NULL,
          ready INTEGER NOT NULL DEFAULT 0,
          is_host INTEGER NOT NULL DEFAULT 0,
          connected INTEGER NOT NULL DEFAULT 1,
          takedowns INTEGER NOT NULL DEFAULT 0,
          max_speed_kmh REAL NOT NULL DEFAULT 0,
          joined_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS room_finishes (
          player_id TEXT PRIMARY KEY,
          slot INTEGER NOT NULL,
          finish_rank INTEGER NOT NULL,
          finish_time_ms INTEGER NOT NULL,
          lap_times_json TEXT NOT NULL,
          max_speed_kmh REAL NOT NULL DEFAULT 0,
          takedowns INTEGER NOT NULL DEFAULT 0,
          recorded_at INTEGER NOT NULL
        );
      `);
    });

    // Free hibernatable keepalive response for lightweight text "ping" frames
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ---------------------------------------------------------------------------
  // RPC Methods (invoked by Worker routes & MatchmakerDO)
  // ---------------------------------------------------------------------------

  async initializeRoom(input: InitRoomInput): Promise<RoomSummary> {
    const code = sanitizeRoomCode(input.roomCode);
    const circuitId: CircuitId = isCircuitId(input.circuitId) ? input.circuitId : 'jakarta-scbd';
    const circuit = getCircuit(circuitId);
    const weatherId: WeatherId = isWeatherId(input.weatherId)
      ? input.weatherId
      : circuit.defaultWeather;
    const laps = Math.max(1, Math.min(5, Math.round(input.laps ?? circuit.laps)));
    const region = (input.region ?? 'sea').toLowerCase().slice(0, 16);

    const existing = this.getMeta();
    if (!existing) {
      this.ctx.storage.sql.exec(
        `INSERT INTO room_meta (
          id, room_code, region, circuit_id, weather_id, laps, status, seed, roll_seq, d1_flushed
        ) VALUES (1, ?, ?, ?, ?, ?, 'lobby', ?, 0, 0)`,
        code,
        region,
        circuitId,
        weatherId,
        laps,
        randomUint32(),
      );
    } else if (
      (existing.status === 'lobby' && this.listMembers().length === 0) ||
      (existing.status === 'finished' && this.ctx.getWebSockets().length === 0)
    ) {
      // Allow reconfiguring an empty lobby or reusing a completed custom room code
      this.ctx.storage.sql.exec(`DELETE FROM room_members`);
      this.ctx.storage.sql.exec(`DELETE FROM room_finishes`);
      this.ctx.storage.sql.exec(
        `UPDATE room_meta
         SET room_code = ?, region = ?, circuit_id = ?, weather_id = ?, laps = ?,
             status = 'lobby', seed = ?, roll_seq = 0, match_id = NULL,
             start_epoch_ms = NULL, started_at = NULL, first_finish_at = NULL,
             finished_at = NULL, d1_flushed = 0
         WHERE id = 1`,
        code,
        region,
        circuitId,
        weatherId,
        laps,
        randomUint32(),
      );
    }

    return this.buildSummary();
  }

  async getRoomSummary(): Promise<RoomSummary | null> {
    const meta = this.getMeta();
    if (!meta) return null;
    return this.buildSummary();
  }

  async requestItemRoll(playerId: string): Promise<{ item: ItemId; rank: number } | null> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'racing') return null;

    const member = this.getMemberByPlayerId(playerId);
    if (!member) return null;

    return this.rollAuthoritativeItemForSlot(meta, member.slot);
  }

  // ---------------------------------------------------------------------------
  // HTTP Fetch Handler (WebSocket Upgrade -> Hibernation API)
  // ---------------------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      const summary = await this.getRoomSummary();
      return Response.json(
        {
          ok: true,
          room: summary,
          hint: 'Connect with Upgrade: websocket to join this race room.',
        },
        { status: 200 },
      );
    }

    const url = new URL(request.url);
    const pathMatch = url.pathname.match(/\/ws\/room\/([A-Za-z0-9_-]+)/);
    const roomCode = sanitizeRoomCode(
      url.searchParams.get('code') ?? pathMatch?.[1] ?? this.getMeta()?.room_code ?? 'BRUM01',
    );

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // Accept via Hibernation API so idle lobbies cost zero DO duration
    this.ctx.acceptWebSocket(server, [`room:${roomCode}`]);
    const initialAttachment: SocketAttachment = {
      playerId: null,
      slot: -1,
      roomCode,
    };
    server.serializeAttachment(initialAttachment);

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  // ---------------------------------------------------------------------------
  // WebSocket Hibernation Callbacks
  // ---------------------------------------------------------------------------

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message instanceof ArrayBuffer) {
      await this.handleBinaryTick(ws, message);
      return;
    }

    let parsed: ExtendedClientMessage;
    try {
      parsed = JSON.parse(message) as ExtendedClientMessage;
    } catch {
      this.sendJson(ws, {
        type: 'room:error',
        code: 'INVALID_JSON',
        message: 'Malformed JSON control message.',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      this.sendJson(ws, {
        type: 'room:error',
        code: 'INVALID_MESSAGE',
        message: 'Control message missing type field.',
      });
      return;
    }

    switch (parsed.type) {
      case 'sys:ping':
        this.sendJson(ws, {
          type: 'sys:pong',
          clientTimeMs: Number.isFinite(parsed.clientTimeMs) ? parsed.clientTimeMs : 0,
          serverTimeMs: Date.now(),
        });
        return;

      case 'room:join':
        await this.handleRoomJoin(ws, parsed);
        return;

      case 'room:ready':
        await this.handleRoomReady(ws, parsed);
        return;

      case 'room:force_start':
        await this.handleForceStart(ws, parsed.playerId);
        return;

      case 'race:item_roll':
        await this.handleClientItemRoll(ws, parsed.playerId);
        return;

      case 'race:combat':
        await this.handleCombatEvent(ws, parsed);
        return;

      case 'race:finish':
        await this.handleRaceFinish(ws, parsed);
        return;

      default:
        this.sendJson(ws, {
          type: 'room:error',
          code: 'UNKNOWN_TYPE',
          message: 'Unsupported control message type.',
        });
    }
  }

  async webSocketClose(
    ws: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error(
      JSON.stringify({
        event: 'race_room_ws_error',
        roomCode: this.getMeta()?.room_code ?? null,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    await this.handleDisconnect(ws);
  }

  // ---------------------------------------------------------------------------
  // 20 Hz Active Race Loop & Lifecycle Alarm
  // ---------------------------------------------------------------------------

  async alarm(): Promise<void> {
    const meta = this.getMeta();
    if (!meta) return;

    const now = Date.now();

    if (meta.status === 'lobby' || meta.status === 'finished') {
      // Idle lobby or completed match -> no further alarms, allow instant hibernation
      return;
    }

    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) {
      if (this.emptyRaceSinceMs === null) {
        this.emptyRaceSinceMs = now;
      } else if (now - this.emptyRaceSinceMs >= EMPTY_RACE_ABORT_MS) {
        await this.finalizeMatch('abandoned_empty');
        return;
      }
    } else {
      this.emptyRaceSinceMs = null;
    }

    if (meta.status === 'countdown') {
      const startEpoch = meta.start_epoch_ms ?? now;
      if (now >= startEpoch) {
        this.ctx.storage.sql.exec(
          `UPDATE room_meta SET status = 'racing', started_at = ? WHERE id = 1`,
          now,
        );
        this.broadcastRoomState();
      }
      await this.ctx.storage.setAlarm(Date.now() + TICK_INTERVAL_MS);
      return;
    }

    if (meta.status === 'racing') {
      const circuitId = meta.circuit_id as CircuitId;
      const spline = this.getSpline(circuitId);

      // Recompute authoritative standings from latest spline positions & recorded finishes
      const rankedTicks = this.computeRankedTicks(spline);
      if (rankedTicks.length > 0 && sockets.length > 0) {
        this.serverTick = (this.serverTick + 1) & 0xffff;
        const batch = encodeRoomTickBatch(this.serverTick, rankedTicks);
        this.broadcastBinary(batch);
      }

      // Check finish grace period (15s after first player crosses finish) or hard match cap
      const startedAt = meta.started_at ?? now;
      const graceExpired =
        meta.first_finish_at !== null && now - meta.first_finish_at >= FINISH_GRACE_MS;
      const hardTimeout = now - startedAt >= MAX_MATCH_DURATION_MS;

      if (graceExpired || hardTimeout) {
        await this.finalizeMatch(hardTimeout ? 'timeout' : 'completed');
        return;
      }

      // Schedule next 20 Hz tick (50 ms)
      await this.ctx.storage.setAlarm(Date.now() + TICK_INTERVAL_MS);
    }
  }

  // ---------------------------------------------------------------------------
  // Message Handlers
  // ---------------------------------------------------------------------------

  private async handleRoomJoin(ws: WebSocket, msg: RoomJoin): Promise<void> {
    const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim().slice(0, 64) : '';
    if (!playerId) {
      this.sendError(ws, 'INVALID_PLAYER', 'playerId is required.');
      return;
    }

    const attachment = this.getAttachment(ws);
    const roomCode = sanitizeRoomCode(msg.roomCode || attachment.roomCode);
    const vehicleId: VehicleId = isVehicleId(msg.vehicleId) ? msg.vehicleId : 'bajaj-turbo';
    const name = sanitizeDisplayName(msg.name || 'Driver');

    let meta = this.getMeta();
    if (!meta) {
      const circuitId: CircuitId = isCircuitId(msg.circuitId) ? msg.circuitId : 'jakarta-scbd';
      const circuit = getCircuit(circuitId);
      const weatherId: WeatherId = isWeatherId(msg.weatherId)
        ? msg.weatherId
        : circuit.defaultWeather;
      this.ctx.storage.sql.exec(
        `INSERT INTO room_meta (
          id, room_code, region, circuit_id, weather_id, laps, status, seed, roll_seq, d1_flushed
        ) VALUES (1, ?, 'sea', ?, ?, ?, 'lobby', ?, 0, 0)`,
        roomCode,
        circuitId,
        weatherId,
        circuit.laps,
        randomUint32(),
      );
      meta = this.getMeta()!;
    } else if (meta.status === 'lobby' && this.listMembers().length === 0) {
      // First joiner in an empty lobby may override circuit/weather if supplied
      const nextCircuit: CircuitId = isCircuitId(msg.circuitId)
        ? msg.circuitId
        : (meta.circuit_id as CircuitId);
      const nextWeather: WeatherId = isWeatherId(msg.weatherId)
        ? msg.weatherId
        : (meta.weather_id as WeatherId);
      const nextLaps = getCircuit(nextCircuit).laps;
      this.ctx.storage.sql.exec(
        `UPDATE room_meta SET circuit_id = ?, weather_id = ?, laps = ? WHERE id = 1`,
        nextCircuit,
        nextWeather,
        nextLaps,
      );
      meta = this.getMeta()!;
    }

    const existingMember = this.getMemberByPlayerId(playerId);
    if (!existingMember && meta.status !== 'lobby') {
      const errCode = meta.status === 'finished' ? 'ROOM_FINISHED' : 'RACE_IN_PROGRESS';
      const errMessage =
        meta.status === 'finished'
          ? 'This race room has already finished.'
          : 'Cannot join a race that has already started.';
      this.sendError(ws, errCode, errMessage);
      return;
    }

    let slot: number;
    if (existingMember) {
      slot = existingMember.slot;
      this.ctx.storage.sql.exec(
        `UPDATE room_members
         SET name = ?, vehicle_id = ?, connected = 1
         WHERE player_id = ?`,
        name,
        meta.status === 'lobby' ? vehicleId : existingMember.vehicle_id,
        playerId,
      );
    } else {
      const members = this.listMembers();
      if (members.length >= MAX_ROOM_PLAYERS) {
        this.sendError(ws, 'ROOM_FULL', `Room is full (max ${MAX_ROOM_PLAYERS} drivers).`);
        return;
      }
      const usedSlots = new Set(members.map((m) => m.slot));
      slot = 0;
      while (usedSlots.has(slot) && slot < MAX_ROOM_PLAYERS) {
        slot++;
      }
      const isHost = members.length === 0 ? 1 : 0;
      this.ctx.storage.sql.exec(
        `INSERT INTO room_members (
          player_id, slot, name, vehicle_id, ready, is_host, connected, takedowns, max_speed_kmh, joined_at
        ) VALUES (?, ?, ?, ?, 0, ?, 1, 0, 0, ?)`,
        playerId,
        slot,
        name,
        vehicleId,
        isHost,
        Date.now(),
      );
    }

    // Bind identity to hibernatable WebSocket attachment
    const updatedAttachment: SocketAttachment = {
      playerId,
      slot,
      roomCode: meta.room_code,
    };
    ws.serializeAttachment(updatedAttachment);

    this.broadcastRoomState();

    // If reconnecting during countdown/racing, re-send RoomStart so client syncs clock & seed
    if (meta.status === 'countdown' || meta.status === 'racing') {
      this.sendJson(ws, this.buildRoomStartMessage(meta));
    }
  }

  private async handleRoomReady(ws: WebSocket, msg: RoomReady): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'lobby') return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || attachment.playerId !== msg.playerId) {
      this.sendError(ws, 'UNAUTHORIZED', 'Socket identity does not match playerId.');
      return;
    }

    const member = this.getMemberByPlayerId(attachment.playerId);
    if (!member) {
      this.sendError(ws, 'NOT_IN_ROOM', 'Join the room before toggling ready.');
      return;
    }

    const nextVehicle: VehicleId = isVehicleId(msg.vehicleId)
      ? msg.vehicleId
      : (member.vehicle_id as VehicleId);
    const readyInt = msg.ready ? 1 : 0;

    this.ctx.storage.sql.exec(
      `UPDATE room_members SET ready = ?, vehicle_id = ? WHERE player_id = ?`,
      readyInt,
      nextVehicle,
      attachment.playerId,
    );

    this.broadcastRoomState();

    // Auto-start when >= 2 connected players are all ready
    const connectedMembers = this.listMembers().filter((m) => m.connected === 1);
    if (
      connectedMembers.length >= MIN_PLAYERS_TO_AUTO_START &&
      connectedMembers.every((m) => m.ready === 1)
    ) {
      await this.startRaceCountdown();
    }
  }

  private async handleForceStart(ws: WebSocket, playerId: string): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'lobby') return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || attachment.playerId !== playerId) {
      this.sendError(ws, 'UNAUTHORIZED', 'Socket identity does not match playerId.');
      return;
    }

    const member = this.getMemberByPlayerId(attachment.playerId);
    if (!member || member.is_host !== 1) {
      this.sendError(ws, 'HOST_ONLY', 'Only the room host can force-start the race.');
      return;
    }

    if (this.listMembers().filter((m) => m.connected === 1).length < 1) {
      this.sendError(ws, 'NO_PLAYERS', 'At least 1 connected driver is required to start.');
      return;
    }

    await this.startRaceCountdown();
  }

  private async startRaceCountdown(): Promise<void> {
    const now = Date.now();
    const startEpochMs = now + COUNTDOWN_MS;
    const seed = randomUint32();
    const matchId = crypto.randomUUID();

    this.latestTicks.clear();
    this.lastSplineObs.clear();
    this.authoritativeItems.clear();
    this.itemBoxCooldowns.clear();
    this.serverTick = 0;
    this.emptyRaceSinceMs = null;

    this.ctx.storage.sql.exec(`DELETE FROM room_finishes`);
    this.ctx.storage.sql.exec(
      `UPDATE room_meta
       SET status = 'countdown',
           seed = ?,
           roll_seq = 0,
           match_id = ?,
           start_epoch_ms = ?,
           started_at = NULL,
           first_finish_at = NULL,
           finished_at = NULL,
           d1_flushed = 0
       WHERE id = 1`,
      seed,
      matchId,
      startEpochMs,
    );

    const updatedMeta = this.getMeta()!;
    this.broadcastRoomState();
    this.broadcastJson(this.buildRoomStartMessage(updatedMeta));

    // Kick off the alarm-driven countdown + 20 Hz race broadcast loop
    await this.ctx.storage.setAlarm(now + TICK_INTERVAL_MS);
  }

  private async handleBinaryTick(ws: WebSocket, buffer: ArrayBuffer): Promise<void> {
    if (buffer.byteLength < PLAYER_TICK_BYTE_LENGTH) return;

    const meta = this.getMeta();
    if (!meta || (meta.status !== 'racing' && meta.status !== 'countdown')) return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || attachment.slot < 0) return;

    let tick: PlayerTickPacket;
    try {
      tick = decodePlayerTick(buffer, 0);
    } catch {
      return;
    }

    // Prevent slot spoofing: bind packet strictly to the authenticated socket's slot
    if (tick.slot !== attachment.slot) {
      tick.slot = attachment.slot;
    }

    const circuitId = meta.circuit_id as CircuitId;
    const spline = this.getSpline(circuitId);
    const now = Date.now();

    // Authoritative spline delta sanity check (ZERO Rapier WASM)
    const wrappedS = spline.wrapS(tick.splineS);
    tick.splineS = wrappedS;

    const prevObs = this.lastSplineObs.get(attachment.slot);
    if (prevObs && meta.status === 'racing') {
      const dtSeconds = Math.max(0.016, (now - prevObs.timeMs) / 1000);
      const check = validateSplineDelta(spline, prevObs.s, wrappedS, dtSeconds);
      if (!check.valid) {
        prevObs.violations += 1;
        prevObs.timeMs = now;
        if (prevObs.violations === 1 || prevObs.violations % 5 === 0) {
          this.sendError(
            ws,
            'SPEED_ANOMALY',
            `Spline delta rejected (${Math.round(check.impliedSpeedMs * 3.6)} km/h implied).`,
          );
        }
        if (prevObs.violations >= MAX_SPEED_VIOLATIONS) {
          console.error(
            JSON.stringify({
              event: 'race_room_speed_violation_threshold',
              roomCode: meta.room_code,
              playerId: attachment.playerId,
              violations: prevObs.violations,
            }),
          );
        }
        return;
      }
      prevObs.s = wrappedS;
      prevObs.timeMs = now;
    } else {
      this.lastSplineObs.set(attachment.slot, { s: wrappedS, timeMs: now, violations: 0 });
    }

    // Track peak telemetry speed for end-of-match D1 summary
    const speedKmh = Math.hypot(tick.vel.x, tick.vel.y, tick.vel.z) * 3.6;
    if (Number.isFinite(speedKmh) && speedKmh <= 340) {
      const member = this.getMemberByPlayerId(attachment.playerId);
      if (member && speedKmh > member.max_speed_kmh) {
        this.ctx.storage.sql.exec(
          `UPDATE room_members SET max_speed_kmh = ? WHERE player_id = ?`,
          Number(speedKmh.toFixed(1)),
          attachment.playerId,
        );
      }
    }

    // Check Paket COD item-box crossings for authoritative server item rolls
    const currentItem = this.authoritativeItems.get(attachment.slot) ?? null;
    if (meta.status === 'racing' && currentItem === null) {
      const crossedBox = this.checkItemBoxPickup(spline, tick, now);
      if (crossedBox) {
        this.rollAuthoritativeItemForSlot(meta, attachment.slot);
      }
    }

    const serverItem = this.authoritativeItems.get(attachment.slot) ?? null;
    tick.item = serverItem;

    this.latestTicks.set(attachment.slot, tick);
  }

  private async handleClientItemRoll(ws: WebSocket, playerId: string): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'racing') return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || attachment.playerId !== playerId) return;

    const existing = this.authoritativeItems.get(attachment.slot) ?? null;
    if (existing !== null) return;

    const rolled = this.rollAuthoritativeItemForSlot(meta, attachment.slot);
    if (!rolled) return;

    const tick = this.latestTicks.get(attachment.slot);
    const pos = tick?.pos ?? { x: 0, y: 0, z: 0 };
    const combatGrant: CombatEventMsg = {
      type: 'race:combat',
      event: {
        id: crypto.randomUUID(),
        timeMs: Date.now() - (meta.started_at ?? Date.now()),
        kind: 'item-used',
        actorId: attachment.playerId,
        itemId: rolled.item,
        pos,
        callout: 'PAKET COD ROLL',
      },
    };
    this.broadcastJson(combatGrant);
  }

  private async handleCombatEvent(ws: WebSocket, msg: CombatEventMsg): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'racing') return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || !msg.event || msg.event.actorId !== attachment.playerId) {
      this.sendError(ws, 'INVALID_COMBAT_EVENT', 'Combat actor does not match connected driver.');
      return;
    }

    const evt: CombatEvent = {
      ...msg.event,
      id: msg.event.id || crypto.randomUUID(),
      timeMs: Math.max(0, Date.now() - (meta.started_at ?? Date.now())),
    };

    // Consume server-held item when actor uses an item
    if (evt.kind === 'item-used') {
      const held = this.authoritativeItems.get(attachment.slot) ?? null;
      if (held) {
        evt.itemId = held;
        this.authoritativeItems.set(attachment.slot, null);
        const latest = this.latestTicks.get(attachment.slot);
        if (latest) latest.item = null;
      } else if (!evt.itemId) {
        const rolled = this.rollAuthoritativeItemForSlot(meta, attachment.slot);
        if (rolled) {
          evt.itemId = rolled.item;
        }
      }
    }

    // Track authoritative takedowns per driver
    if (evt.kind === 'takedown') {
      this.ctx.storage.sql.exec(
        `UPDATE room_members SET takedowns = takedowns + 1 WHERE player_id = ?`,
        attachment.playerId,
      );
    }

    const broadcastMsg: CombatEventMsg = {
      type: 'race:combat',
      event: evt,
    };
    this.broadcastJson(broadcastMsg);
  }

  private async handleRaceFinish(ws: WebSocket, msg: RaceFinishMsg): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status !== 'racing') return;

    const attachment = this.getAttachment(ws);
    if (!attachment.playerId || attachment.playerId !== msg.playerId) {
      this.sendError(ws, 'UNAUTHORIZED', 'Socket identity does not match finish playerId.');
      return;
    }

    // Idempotent: ignore duplicate finish messages from the same player
    const alreadyFinished = this.ctx.storage.sql
      .exec<RoomFinishRow>(
        `SELECT * FROM room_finishes WHERE player_id = ?`,
        attachment.playerId,
      )
      .toArray();
    if (alreadyFinished.length > 0) return;

    const circuit = getCircuit(meta.circuit_id as CircuitId);
    const lapTimes =
      Array.isArray(msg.lapTimesMs) && msg.lapTimesMs.length > 0
        ? msg.lapTimesMs.map((t) => Math.round(t))
        : [Math.round(msg.finishTimeMs)];

    const validation = validateTimeTrialRun(
      circuit,
      lapTimes.length > 1 ? lapTimes : msg.finishTimeMs,
      undefined,
      msg.maxSpeedKmh,
    );

    if (!validation.valid) {
      this.sendError(
        ws,
        'INVALID_FINISH',
        `Finish time rejected by anti-cheat: ${validation.reasons.join('; ')}`,
      );
      return;
    }

    const now = Date.now();
    const existingFinishes = this.listFinishes();
    const finishRank = existingFinishes.length + 1;
    const member = this.getMemberByPlayerId(attachment.playerId);
    const recordedMaxSpeed = Math.max(
      member?.max_speed_kmh ?? 0,
      Number.isFinite(msg.maxSpeedKmh) ? msg.maxSpeedKmh : 0,
    );

    this.ctx.storage.sql.exec(
      `INSERT INTO room_finishes (
        player_id, slot, finish_rank, finish_time_ms, lap_times_json, max_speed_kmh, takedowns, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      attachment.playerId,
      attachment.slot,
      finishRank,
      validation.computedTotalMs,
      JSON.stringify(lapTimes),
      Number(recordedMaxSpeed.toFixed(1)),
      member?.takedowns ?? 0,
      now,
    );

    if (meta.first_finish_at === null) {
      this.ctx.storage.sql.exec(`UPDATE room_meta SET first_finish_at = ? WHERE id = 1`, now);
    }

    const latestTick = this.latestTicks.get(attachment.slot);
    if (latestTick) {
      latestTick.flags.finished = true;
      latestTick.rank = finishRank;
    }

    const authoritativeFinish: RaceFinishMsg = {
      type: 'race:finish',
      playerId: attachment.playerId,
      slot: attachment.slot,
      finishTimeMs: validation.computedTotalMs,
      lapTimesMs: lapTimes,
      rank: finishRank,
      maxSpeedKmh: Number(recordedMaxSpeed.toFixed(1)),
    };
    this.broadcastJson(authoritativeFinish);

    const activePlayers = this.listMembers().filter((m) => m.connected === 1);
    const totalFinished = this.listFinishes().length;
    if (totalFinished >= Math.max(1, activePlayers.length)) {
      await this.finalizeMatch('completed');
    }
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const attachment = this.getAttachment(ws);
    if (!attachment.playerId) return;

    const meta = this.getMeta();
    if (!meta) return;

    if (meta.status === 'lobby') {
      const leaving = this.getMemberByPlayerId(attachment.playerId);
      this.ctx.storage.sql.exec(
        `DELETE FROM room_members WHERE player_id = ?`,
        attachment.playerId,
      );

      // Promote next member to host if host left lobby
      if (leaving?.is_host === 1) {
        const remaining = this.listMembers();
        if (remaining.length > 0) {
          this.ctx.storage.sql.exec(
            `UPDATE room_members SET is_host = 1 WHERE player_id = ?`,
            remaining[0]!.player_id,
          );
        }
      }
      this.broadcastRoomState();
      return;
    }

    // During active race, keep member slot for potential reconnect
    this.ctx.storage.sql.exec(
      `UPDATE room_members SET connected = 0 WHERE player_id = ?`,
      attachment.playerId,
    );

    if (meta.status === 'racing') {
      const remainingConnected = this.listMembers().filter((m) => m.connected === 1);
      const finishedIds = new Set(this.listFinishes().map((f) => f.player_id));
      if (
        remainingConnected.length > 0 &&
        remainingConnected.every((m) => finishedIds.has(m.player_id))
      ) {
        await this.finalizeMatch('completed');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Match Completion & Atomic D1 Batch Flush
  // ---------------------------------------------------------------------------

  private async finalizeMatch(reason: string): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.status === 'finished') return;

    const now = Date.now();
    this.ctx.storage.sql.exec(
      `UPDATE room_meta SET status = 'finished', finished_at = ? WHERE id = 1`,
      now,
    );

    // Stop the 20 Hz tick alarm immediately so the room can hibernate
    await this.ctx.storage.deleteAlarm();
    this.broadcastRoomState();

    if (meta.d1_flushed === 0) {
      await this.flushResultsToD1(reason, now);
    }
  }

  private async flushResultsToD1(reason: string, finishedAt: number): Promise<void> {
    const meta = this.getMeta();
    if (!meta || meta.d1_flushed === 1) return;

    const matchId = meta.match_id ?? crypto.randomUUID();
    const circuitId = meta.circuit_id as CircuitId;
    const circuit = getCircuit(circuitId);
    const members = this.listMembers();
    const finishes = this.listFinishes();
    const finishByPlayer = new Map(finishes.map((f) => [f.player_id, f]));

    const spline = this.getSpline(circuitId);
    const rankedTicks = this.computeRankedTicks(spline);
    const rankBySlot = new Map(rankedTicks.map((t) => [t.slot, t.rank]));

    const startedAt = meta.started_at ?? meta.start_epoch_ms ?? finishedAt;
    const elapsedMs = Math.max(1_000, finishedAt - startedAt);

    const statements: D1PreparedStatement[] = [
      this.env.DB.prepare(
        `INSERT OR IGNORE INTO mp_matches (
          match_id, room_code, region, circuit_id, weather_id, laps, seed, player_count, status, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        matchId,
        meta.room_code,
        meta.region,
        circuitId,
        meta.weather_id,
        meta.laps,
        meta.seed,
        members.length,
        reason,
        startedAt,
        finishedAt,
      ),
    ];

    const cityWarAdds: Record<'jakarta' | 'surabaya', number> = {
      jakarta: 0,
      surabaya: 0,
    };

    let nextDnfRank = finishes.length + 1;
    const sortedMembers = [...members].sort((a, b) => {
      const fa = finishByPlayer.get(a.player_id);
      const fb = finishByPlayer.get(b.player_id);
      if (fa && fb) return fa.finish_rank - fb.finish_rank;
      if (fa) return -1;
      if (fb) return 1;
      return (rankBySlot.get(a.slot) ?? 99) - (rankBySlot.get(b.slot) ?? 99);
    });

    for (const member of sortedMembers) {
      const fin = finishByPlayer.get(member.player_id);
      const finishRank = fin ? fin.finish_rank : nextDnfRank++;
      const finishTimeMs = fin ? fin.finish_time_ms : elapsedMs;
      const lapTimesJson = fin ? fin.lap_times_json : JSON.stringify([]);
      const maxSpeedKmh = fin ? fin.max_speed_kmh : member.max_speed_kmh;
      const takedowns = fin ? fin.takedowns : member.takedowns;
      const vehicleId: VehicleId = isVehicleId(member.vehicle_id)
        ? member.vehicle_id
        : 'bajaj-turbo';

      const rewards = computeRaceRewards({
        circuitId,
        vehicleId,
        rank: finishRank,
        totalRacers: Math.max(1, members.length),
        finishTimeMs: fin ? finishTimeMs : circuit.medalTimesMs.bronze + 60_000,
        medalTimesMs: circuit.medalTimesMs,
        propsSmashed: 0,
        takedowns,
        driftTier3Count: 0,
        blueFireTimeMs: 0,
        buswayTimeMs: 0,
        fountainJumps: 0,
        maxStuntCombo: 0,
        tokens: 0,
      });

      cityWarAdds[rewards.cityWarPoints.city] += rewards.cityWarPoints.points;

      statements.push(
        this.env.DB.prepare(
          `INSERT OR IGNORE INTO mp_match_results (
            match_id, driver_id, driver_name, slot, vehicle_id,
            finish_rank, finish_time_ms, lap_times_json, max_speed_kmh,
            takedowns, coins_awarded, xp_awarded, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          matchId,
          member.player_id,
          member.name,
          member.slot,
          vehicleId,
          finishRank,
          finishTimeMs,
          lapTimesJson,
          maxSpeedKmh,
          takedowns,
          rewards.coins,
          rewards.xp,
          finishedAt,
        ),
      );
    }

    for (const cityId of ['jakarta', 'surabaya'] as const) {
      if (cityWarAdds[cityId] > 0) {
        statements.push(
          this.env.DB.prepare(
            `INSERT INTO city_war_totals (city_id, points, runs_count, updated_at)
             VALUES (?, ?, 1, ?)
             ON CONFLICT(city_id) DO UPDATE SET
               points = city_war_totals.points + excluded.points,
               runs_count = city_war_totals.runs_count + 1,
               updated_at = excluded.updated_at`,
          ).bind(cityId, cityWarAdds[cityId], finishedAt),
        );
      }
    }

    try {
      await this.env.DB.batch(statements);
      this.ctx.storage.sql.exec(`UPDATE room_meta SET d1_flushed = 1 WHERE id = 1`);
      console.log(
        JSON.stringify({
          event: 'race_room_d1_flushed',
          matchId,
          roomCode: meta.room_code,
          circuitId,
          playerCount: members.length,
          reason,
        }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'race_room_d1_flush_failed',
          matchId,
          roomCode: meta.room_code,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  private getMeta(): RoomMetaRow | null {
    const rows = this.ctx.storage.sql
      .exec<RoomMetaRow>(`SELECT * FROM room_meta WHERE id = 1`)
      .toArray();
    return rows[0] ?? null;
  }

  private listMembers(): RoomMemberRow[] {
    return this.ctx.storage.sql
      .exec<RoomMemberRow>(`SELECT * FROM room_members ORDER BY slot ASC`)
      .toArray();
  }

  private getMemberByPlayerId(playerId: string): RoomMemberRow | null {
    const rows = this.ctx.storage.sql
      .exec<RoomMemberRow>(`SELECT * FROM room_members WHERE player_id = ?`, playerId)
      .toArray();
    return rows[0] ?? null;
  }

  private listFinishes(): RoomFinishRow[] {
    return this.ctx.storage.sql
      .exec<RoomFinishRow>(`SELECT * FROM room_finishes ORDER BY finish_rank ASC`)
      .toArray();
  }

  private toMemberInfos(rows: RoomMemberRow[]): RoomMemberInfo[] {
    return rows.map((row) => ({
      playerId: row.player_id,
      slot: row.slot,
      name: row.name,
      vehicleId: isVehicleId(row.vehicle_id) ? row.vehicle_id : 'bajaj-turbo',
      ready: row.ready === 1,
      isHost: row.is_host === 1,
    }));
  }

  private buildSummary(): RoomSummary {
    const meta = this.getMeta()!;
    const members = this.toMemberInfos(this.listMembers());
    return {
      roomCode: meta.room_code,
      region: meta.region,
      circuitId: meta.circuit_id as CircuitId,
      weatherId: meta.weather_id as WeatherId,
      laps: meta.laps,
      status: meta.status as RoomStatus,
      matchId: meta.match_id,
      playerCount: members.length,
      maxPlayers: MAX_ROOM_PLAYERS,
      members,
      wsUrl: `/ws/room/${meta.room_code}`,
    };
  }

  private buildRoomStartMessage(meta: RoomMetaRow): RoomStart {
    return {
      type: 'room:start',
      roomCode: meta.room_code,
      circuitId: meta.circuit_id as CircuitId,
      weatherId: meta.weather_id as WeatherId,
      laps: meta.laps,
      startEpochMs: meta.start_epoch_ms ?? Date.now(),
      seed: meta.seed,
      members: this.toMemberInfos(this.listMembers()),
    };
  }

  private getSpline(circuitId: CircuitId): TrackSpline {
    if (this.cachedSpline && this.cachedSplineCircuit === circuitId) {
      return this.cachedSpline;
    }
    const spline = getTrackSpline(circuitId);
    this.cachedSplineCircuit = circuitId;
    this.cachedSpline = spline;
    return spline;
  }

  private getAttachment(ws: WebSocket): SocketAttachment {
    const raw = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
    return {
      playerId: typeof raw?.playerId === 'string' ? raw.playerId : null,
      slot: typeof raw?.slot === 'number' ? raw.slot : -1,
      roomCode: typeof raw?.roomCode === 'string' ? raw.roomCode : 'BRUM01',
    };
  }

  private checkItemBoxPickup(spline: TrackSpline, tick: PlayerTickPacket, now: number): boolean {
    const boxes = spline.circuit.itemBoxes;
    for (const row of boxes) {
      if (Math.abs(spline.deltaS(row.s, tick.splineS)) > 4.2) continue;
      const sample = spline.sample(row.s);
      const dx = tick.pos.x - sample.pos.x;
      const dy = tick.pos.y - sample.pos.y;
      const dz = tick.pos.z - sample.pos.z;
      const lateralX = dx * sample.right.x + dy * sample.right.y + dz * sample.right.z;

      for (let laneIdx = 0; laneIdx < row.lanes.length; laneIdx++) {
        const laneX = row.lanes[laneIdx]!;
        if (Math.abs(lateralX - laneX) <= 2.4) {
          const boxKey = `${row.id}:${laneIdx}`;
          const readyAt = this.itemBoxCooldowns.get(boxKey) ?? 0;
          if (now >= readyAt) {
            this.itemBoxCooldowns.set(boxKey, now + ITEM_BOX_COOLDOWN_MS);
            return true;
          }
        }
      }
    }
    return false;
  }

  private rollAuthoritativeItemForSlot(
    meta: RoomMetaRow,
    slot: number,
  ): { item: ItemId; rank: number } | null {
    const spline = this.getSpline(meta.circuit_id as CircuitId);
    const ranked = this.computeRankedTicks(spline);
    const totalRacers = Math.max(1, this.listMembers().length);
    const myTick = ranked.find((t) => t.slot === slot);
    const rank = myTick?.rank ?? Math.min(totalRacers, slot + 1);

    const nextSeq = this.ctx.storage.sql
      .exec<{ roll_seq: number }>(
        `UPDATE room_meta SET roll_seq = roll_seq + 1 WHERE id = 1 RETURNING roll_seq`,
      )
      .one().roll_seq;

    const rng = seededUnitRandom(meta.seed, nextSeq);
    const item = rollItemForRank(rank, totalRacers, rng);
    this.authoritativeItems.set(slot, item);
    if (myTick) {
      myTick.item = item;
    }
    return { item, rank };
  }

  private computeRankedTicks(spline: TrackSpline): PlayerTickPacket[] {
    const ticks = Array.from(this.latestTicks.values());
    if (ticks.length === 0) return ticks;

    const finishes = this.listFinishes();
    const finishRankBySlot = new Map(finishes.map((f) => [f.slot, f.finish_rank]));

    ticks.sort((a, b) => {
      const fa = finishRankBySlot.get(a.slot);
      const fb = finishRankBySlot.get(b.slot);
      if (fa !== undefined && fb !== undefined) return fa - fb;
      if (fa !== undefined) return -1;
      if (fb !== undefined) return 1;

      const progA = Math.max(0, a.lap - 1) * spline.length + a.splineS;
      const progB = Math.max(0, b.lap - 1) * spline.length + b.splineS;
      return progB - progA;
    });

    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i]!;
      t.rank = finishRankBySlot.get(t.slot) ?? i + 1;
      t.item = this.authoritativeItems.get(t.slot) ?? t.item;
    }

    return ticks;
  }

  private broadcastRoomState(): void {
    const meta = this.getMeta();
    if (!meta) return;

    const msg: RoomStateMsg = {
      type: 'room:state',
      roomCode: meta.room_code,
      circuitId: meta.circuit_id as CircuitId,
      weatherId: meta.weather_id as WeatherId,
      laps: meta.laps,
      status: meta.status as RoomStatus,
      members: this.toMemberInfos(this.listMembers()),
    };
    this.broadcastJson(msg);
  }

  private sendJson(ws: WebSocket, msg: ServerControlMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Closed socket will be cleaned up by webSocketClose
    }
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    const errMsg: RoomErrorMsg = { type: 'room:error', code, message };
    this.sendJson(ws, errMsg);
  }

  private broadcastJson(msg: ServerControlMessage): void {
    const payload = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore dead sockets; webSocketClose handles cleanup
      }
    }
  }

  private broadcastBinary(frame: Uint8Array): void {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(frame);
      } catch {
        // Ignore dead sockets; webSocketClose handles cleanup
      }
    }
  }
}
