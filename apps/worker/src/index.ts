import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { CIRCUITS } from '@brum/shared';
import type { Env } from './env.js';
import { leaderboardRoutes } from './routes/leaderboard.js';
import { roomsApiRoutes, roomsWsRoutes } from './routes/rooms.js';
import { runsRoutes } from './routes/runs.js';

const app = new Hono<{ Bindings: Env }>();

// Structured JSON request telemetry & error boundary
app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: 'worker_unhandled_error',
      method: c.req.method,
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  return c.json(
    {
      ok: false,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Unexpected server error.',
    },
    500,
  );
});

// Enable safe CORS for browser API clients (local Vite dev + production)
app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'If-None-Match'],
    maxAge: 600,
  }),
);

// Health check
app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'brum-worker',
    circuits: CIRCUITS.map(c => c.id),
  });
});

// Phase-1 Time Trials, Leaderboards, Ghost Replays & City Wars
app.route('/api/runs', runsRoutes);
app.route('/api', leaderboardRoutes);

// Phase-2 Multiplayer Rooms, Sharded Matchmaker & Hibernatable WebSocket Rooms
app.route('/api/rooms', roomsApiRoutes);
app.route('/ws', roomsWsRoutes);

// Return explicit JSON 404 for unknown API or WS paths instead of falling through to SPA HTML
app.all('/api/*', (c) => {
  return c.json(
    {
      ok: false,
      error: 'NOT_FOUND',
      message: `API route not found: ${c.req.method} ${c.req.path}`,
    },
    404,
  );
});

app.all('/ws/*', (c) => {
  return c.json(
    {
      ok: false,
      error: 'NOT_FOUND',
      message: `WebSocket route not found: ${c.req.path}`,
    },
    404,
  );
});

// Fallback cleanly to Cloudflare Workers Static Assets SPA serving
app.all('*', async (c) => {
  if (!c.env.ASSETS) {
    return c.text('Static assets binding (ASSETS) not configured.', 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

// Export SQLite-backed Durable Object classes for Workers runtime bindings
export { MatchmakerDO } from './do/MatchmakerDO.js';
export { RaceRoomDO } from './do/RaceRoomDO.js';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
