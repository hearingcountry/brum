import type { MatchmakerDO } from './do/MatchmakerDO.js';
import type { RaceRoomDO } from './do/RaceRoomDO.js';

/**
 * Strongly-typed Cloudflare Worker environment bindings for Brum.
 * Keep in 1:1 lockstep with `apps/worker/cloudflare.config.ts`.
 */
export interface Env {
  /** Cloudflare D1 SQLite database for leaderboards, sessions, drivers, matches & City Wars. */
  DB: D1Database;
  /** Cloudflare R2 bucket for compact binary ghost replays (`ghosts/{circuit}/{runId}.brum`) & UGC. */
  ASSETS_BUCKET: R2Bucket;
  /** SQLite-backed hibernatable WebSocket Durable Object (one instance per room code `room:{CODE}`). */
  RACE_ROOM: DurableObjectNamespace<RaceRoomDO>;
  /** Sharded matchmaking Durable Object (one instance per `mm:{region}:{circuitId}`). */
  MATCHMAKER: DurableObjectNamespace<MatchmakerDO>;
  /** Cloudflare Workers Static Assets fetcher serving the `apps/web` Vite SPA. */
  ASSETS: Fetcher;

  /** Phase 2 optional OAuth & Turnstile secrets (configured via Workers secrets, never committed). */
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  TURNSTILE_SECRET?: string;
}
