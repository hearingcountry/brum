import { DurableObject } from 'cloudflare:workers';
import {
  CIRCUITS_BY_ID,
  VEHICLES_BY_ID,
  getCircuit,
  type CircuitId,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import type { Env } from '../env.js';

const MIN_MATCH_PLAYERS = 2;
const MAX_MATCH_PLAYERS = 8;
const FILL_WINDOW_MS = 5_000;
const STALE_TICKET_MS = 90_000;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Unambiguous uppercase chars
const ROOM_CODE_LENGTH = 6;

const VALID_WEATHERS = new Set<WeatherId>(['dusk', 'rain', 'heat42']);

export type MatchRegion = 'sea' | 'apac' | 'eu' | 'na';

export interface MatchmakerEnqueueInput {
  playerId: string;
  name: string;
  vehicleId: VehicleId;
  circuitId: CircuitId;
  weatherId?: WeatherId;
  region: MatchRegion;
  skillRating?: number;
}

export interface MatchmakerTicketStatus {
  ticketId: string;
  playerId: string;
  status: 'waiting' | 'matched' | 'cancelled' | 'expired';
  region: MatchRegion;
  circuitId: CircuitId;
  weatherId: WeatherId;
  roomCode: string | null;
  wsUrl: string | null;
  queueSize: number;
  enqueuedAt: number;
  matchedAt: number | null;
}

interface QueueRow extends Record<string, SqlStorageValue> {
  ticket_id: string;
  player_id: string;
  name: string;
  vehicle_id: string;
  weather_id: string;
  region: string;
  circuit_id: string;
  skill_rating: number;
  status: string;
  room_code: string | null;
  ws_url: string | null;
  enqueued_at: number;
  matched_at: number | null;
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

export function generateRoomCode(length: number = ROOM_CODE_LENGTH): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function regionToLocationHint(region: MatchRegion): DurableObjectLocationHint {
  switch (region) {
    case 'sea':
      return 'apac-se';
    case 'apac':
      return 'apac';
    case 'eu':
      return 'weur';
    case 'na':
      return 'enam';
  }
}

/**
 * Sharded matchmaking Durable Object — ALWAYS addressed per `mm:{region}:{circuitId}`
 * (e.g., `mm:sea:jakarta-scbd`), never a single global DO bottleneck.
 *
 * Queues waiting drivers in embedded DO SQLite, forms lobbies of 2–8 players,
 * pre-initializes the assigned `RaceRoomDO` (`room:{CODE}`), and returns its WebSocket URL.
 */
export class MatchmakerDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    // Schema creation ONLY inside blockConcurrencyWhile
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS mm_queue (
          ticket_id TEXT PRIMARY KEY,
          player_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          vehicle_id TEXT NOT NULL,
          weather_id TEXT NOT NULL DEFAULT 'dusk',
          region TEXT NOT NULL DEFAULT 'sea',
          circuit_id TEXT NOT NULL DEFAULT 'jakarta-scbd',
          skill_rating INTEGER NOT NULL DEFAULT 1000,
          status TEXT NOT NULL DEFAULT 'waiting',
          room_code TEXT,
          ws_url TEXT,
          enqueued_at INTEGER NOT NULL,
          matched_at INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_mm_queue_status_enqueued
          ON mm_queue (status, enqueued_at ASC);

        CREATE TABLE IF NOT EXISTS mm_batches (
          room_code TEXT PRIMARY KEY,
          region TEXT NOT NULL,
          circuit_id TEXT NOT NULL,
          weather_id TEXT NOT NULL,
          player_count INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // RPC Methods
  // ---------------------------------------------------------------------------

  async enqueue(input: MatchmakerEnqueueInput): Promise<MatchmakerTicketStatus> {
    const now = Date.now();
    this.pruneStaleTickets(now);

    const circuitId: CircuitId = isCircuitId(input.circuitId) ? input.circuitId : 'jakarta-scbd';
    const circuit = getCircuit(circuitId);
    const vehicleId: VehicleId = isVehicleId(input.vehicleId) ? input.vehicleId : 'bajaj-turbo';
    const weatherId: WeatherId = isWeatherId(input.weatherId)
      ? input.weatherId
      : circuit.defaultWeather;
    const region: MatchRegion = input.region ?? 'sea';
    const name = input.name.trim().slice(0, 24) || 'Driver';
    const skillRating = Math.max(0, Math.min(9999, Math.round(input.skillRating ?? 1000)));

    // Reuse active waiting ticket if this driver is already queued in this shard
    const existing = this.ctx.storage.sql
      .exec<QueueRow>(`SELECT * FROM mm_queue WHERE player_id = ?`, input.playerId)
      .toArray()[0];

    let ticketId: string;
    if (existing && existing.status === 'waiting') {
      ticketId = existing.ticket_id;
      this.ctx.storage.sql.exec(
        `UPDATE mm_queue
         SET name = ?, vehicle_id = ?, weather_id = ?, skill_rating = ?
         WHERE ticket_id = ?`,
        name,
        vehicleId,
        weatherId,
        skillRating,
        ticketId,
      );
    } else {
      ticketId = crypto.randomUUID();
      this.ctx.storage.sql.exec(
        `INSERT INTO mm_queue (
          ticket_id, player_id, name, vehicle_id, weather_id,
          region, circuit_id, skill_rating, status, room_code, ws_url, enqueued_at, matched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', NULL, NULL, ?, NULL)
        ON CONFLICT(player_id) DO UPDATE SET
          ticket_id = excluded.ticket_id,
          name = excluded.name,
          vehicle_id = excluded.vehicle_id,
          weather_id = excluded.weather_id,
          region = excluded.region,
          circuit_id = excluded.circuit_id,
          skill_rating = excluded.skill_rating,
          status = 'waiting',
          room_code = NULL,
          ws_url = NULL,
          enqueued_at = excluded.enqueued_at,
          matched_at = NULL`,
        ticketId,
        input.playerId,
        name,
        vehicleId,
        weatherId,
        region,
        circuitId,
        skillRating,
        now,
      );
    }

    // Attempt immediate match formation (full lobby of 8, or >=2 after fill window)
    await this.tryFormMatches(now);
    await this.scheduleNextAlarm(now);

    const row = this.getTicketRow(ticketId)!;
    return this.toTicketStatus(row);
  }

  async getTicketStatus(ticketId: string): Promise<MatchmakerTicketStatus | null> {
    const now = Date.now();
    this.pruneStaleTickets(now);
    await this.tryFormMatches(now);

    const row = this.getTicketRow(ticketId);
    if (!row) return null;
    return this.toTicketStatus(row);
  }

  async cancelTicket(ticketId: string, playerId?: string): Promise<{ cancelled: boolean }> {
    const row = this.getTicketRow(ticketId);
    if (!row || row.status !== 'waiting') {
      return { cancelled: false };
    }
    if (playerId && row.player_id !== playerId) {
      return { cancelled: false };
    }

    this.ctx.storage.sql.exec(
      `UPDATE mm_queue SET status = 'cancelled' WHERE ticket_id = ? AND status = 'waiting'`,
      ticketId,
    );
    await this.scheduleNextAlarm(Date.now());
    return { cancelled: true };
  }

  async getQueueStats(): Promise<{ waiting: number; recentMatches: number }> {
    const now = Date.now();
    this.pruneStaleTickets(now);
    const waiting = this.countWaiting();
    const recentMatches =
      this.ctx.storage.sql
        .exec<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM mm_batches WHERE created_at >= ?`,
          now - 10 * 60_000,
        )
        .one().cnt ?? 0;

    return { waiting, recentMatches };
  }

  // ---------------------------------------------------------------------------
  // Alarm Handler (Fill-Window Match Formation & Stale Cleanup)
  // ---------------------------------------------------------------------------

  async alarm(): Promise<void> {
    const now = Date.now();
    this.pruneStaleTickets(now);
    await this.tryFormMatches(now);
    await this.scheduleNextAlarm(now);
  }

  // ---------------------------------------------------------------------------
  // Internal Matchmaking Logic
  // ---------------------------------------------------------------------------

  private async tryFormMatches(now: number): Promise<void> {
    while (true) {
      const waiting = this.ctx.storage.sql
        .exec<QueueRow>(
          `SELECT * FROM mm_queue
           WHERE status = 'waiting'
           ORDER BY enqueued_at ASC
           LIMIT ?`,
          MAX_MATCH_PLAYERS,
        )
        .toArray();

      if (waiting.length < MIN_MATCH_PLAYERS) {
        return;
      }

      const oldest = waiting[0]!;
      const isFullLobby = waiting.length >= MAX_MATCH_PLAYERS;
      const fillWindowElapsed = now - oldest.enqueued_at >= FILL_WINDOW_MS;

      if (!isFullLobby && !fillWindowElapsed) {
        return;
      }

      // Generate a unique 6-character room code for this shard batch
      let roomCode = generateRoomCode(ROOM_CODE_LENGTH);
      for (let attempt = 0; attempt < 5; attempt++) {
        const collision = this.ctx.storage.sql
          .exec<{ room_code: string }>(
            `SELECT room_code FROM mm_batches WHERE room_code = ?`,
            roomCode,
          )
          .toArray();
        if (collision.length === 0) break;
        roomCode = generateRoomCode(ROOM_CODE_LENGTH);
      }
      const wsUrl = `/ws/room/${roomCode}`;
      const region = (oldest.region as MatchRegion) || 'sea';
      const circuitId = isCircuitId(oldest.circuit_id) ? oldest.circuit_id : 'jakarta-scbd';
      const weatherId = isWeatherId(oldest.weather_id)
        ? oldest.weather_id
        : getCircuit(circuitId).defaultWeather;

      // Persist match assignment first (persist first, external RPC second)
      const ticketIds = waiting.map((w) => w.ticket_id);
      const placeholders = ticketIds.map(() => '?').join(', ');

      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO mm_batches (room_code, region, circuit_id, weather_id, player_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        roomCode,
        region,
        circuitId,
        weatherId,
        waiting.length,
        now,
      );

      this.ctx.storage.sql.exec(
        `UPDATE mm_queue
         SET status = 'matched', room_code = ?, ws_url = ?, matched_at = ?
         WHERE ticket_id IN (${placeholders}) AND status = 'waiting'`,
        roomCode,
        wsUrl,
        now,
        ...ticketIds,
      );

      // Pre-initialize the target RaceRoomDO instance using deterministic `room:{CODE}` routing
      const roomStub = this.env.RACE_ROOM.getByName(`room:${roomCode}`, {
        locationHint: regionToLocationHint(region),
      });
      await roomStub.initializeRoom({
        roomCode,
        circuitId,
        weatherId,
        region,
        laps: getCircuit(circuitId).laps,
      });

      console.log(
        JSON.stringify({
          event: 'matchmaker_room_formed',
          roomCode,
          region,
          circuitId,
          playerCount: waiting.length,
        }),
      );
    }
  }

  private pruneStaleTickets(now: number): void {
    this.ctx.storage.sql.exec(
      `UPDATE mm_queue
       SET status = 'expired'
       WHERE status = 'waiting' AND enqueued_at < ?`,
      now - STALE_TICKET_MS,
    );
    // Clean up old terminal records (> 15 min) to keep DO SQLite tiny
    this.ctx.storage.sql.exec(
      `DELETE FROM mm_queue
       WHERE status IN ('matched', 'cancelled', 'expired') AND enqueued_at < ?`,
      now - 15 * 60_000,
    );
  }

  private async scheduleNextAlarm(now: number): Promise<void> {
    const oldestWaiting = this.ctx.storage.sql
      .exec<{ enqueued_at: number }>(
        `SELECT enqueued_at FROM mm_queue WHERE status = 'waiting' ORDER BY enqueued_at ASC LIMIT 1`,
      )
      .toArray()[0];

    if (!oldestWaiting) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const waitingCount = this.countWaiting();
    const wakeAt =
      waitingCount >= MIN_MATCH_PLAYERS
        ? Math.max(now + 500, oldestWaiting.enqueued_at + FILL_WINDOW_MS)
        : oldestWaiting.enqueued_at + STALE_TICKET_MS;

    await this.ctx.storage.setAlarm(wakeAt);
  }

  private getTicketRow(ticketId: string): QueueRow | null {
    return (
      this.ctx.storage.sql
        .exec<QueueRow>(`SELECT * FROM mm_queue WHERE ticket_id = ?`, ticketId)
        .toArray()[0] ?? null
    );
  }

  private countWaiting(): number {
    return (
      this.ctx.storage.sql
        .exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM mm_queue WHERE status = 'waiting'`)
        .one().cnt ?? 0
    );
  }

  private toTicketStatus(row: QueueRow): MatchmakerTicketStatus {
    return {
      ticketId: row.ticket_id,
      playerId: row.player_id,
      status: row.status as MatchmakerTicketStatus['status'],
      region: (row.region as MatchRegion) || 'sea',
      circuitId: (row.circuit_id as CircuitId) || 'jakarta-scbd',
      weatherId: (row.weather_id as WeatherId) || 'dusk',
      roomCode: row.room_code,
      wsUrl: row.ws_url,
      queueSize: this.countWaiting(),
      enqueuedAt: row.enqueued_at,
      matchedAt: row.matched_at,
    };
  }
}
