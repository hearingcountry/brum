import { bindings, defineConfig, exports as cfExports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

/**
 * Cloudflare CLI (`cf`) programmatic configuration for Brum (`brum-worker`).
 *
 * Provisioning quickstart (using `cf`, no wrangler.toml needed):
 *   1. cf d1 create brum-db
 *   2. cf d1 migrations apply brum-db --local   (or remote once provisioned)
 *   3. cf r2 bucket create brum-assets
 *   4. Secrets (Phase 2 OAuth & Turnstile — NEVER commit secrets here):
 *      - Upload with `cf deploy --secrets-file .secrets.json`, or
 *      - `pnpm dlx wrangler secret put X_CLIENT_ID --name brum-worker`
 *      - `pnpm dlx wrangler secret put X_CLIENT_SECRET --name brum-worker`
 *      - `pnpm dlx wrangler secret put TURNSTILE_SECRET --name brum-worker`
 */
export default defineConfig(({ isPreview }) => ({
  worker: {
    name: isPreview ? 'brum-worker-preview' : 'brum-worker',
    entrypoint,
    compatibilityDate: '2026-12-19',
    compatibilityFlags: ['nodejs_compat'],

    // Workers Logs & Traces enabled for structured JSON observability
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: isPreview ? 1 : 0.1,
      },
    },

    // Workers Static Assets serving apps/web Vite SPA build; API & WebSocket routes run Worker first
    assets: {
      directory: '../web/dist',
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/ws/*'],
    },

    // SQLite-backed Durable Object class exports (replaces legacy wrangler migrations)
    exports: {
      RaceRoomDO: cfExports.durableObject({
        storage: 'sqlite',
      }),
      MatchmakerDO: cfExports.durableObject({
        storage: 'sqlite',
      }),
    },

    // Runtime bindings — must stay 1:1 with `apps/worker/src/env.ts`
    env: {
      DB: bindings.d1({
        name: isPreview ? 'brum-db-preview' : 'brum-db',
        id: isPreview ? '<PREVIEW_D1_DATABASE_ID>' : '<PRODUCTION_D1_DATABASE_ID>',
      }),

      ASSETS_BUCKET: bindings.r2({
        name: isPreview ? 'brum-assets-preview' : 'brum-assets',
      }),

      RACE_ROOM: bindings.durableObject({
        worker: isPreview ? 'brum-worker-preview' : 'brum-worker',
        exportName: 'RaceRoomDO',
      }),

      MATCHMAKER: bindings.durableObject({
        worker: isPreview ? 'brum-worker-preview' : 'brum-worker',
        exportName: 'MatchmakerDO',
      }),

      ASSETS: bindings.assets(),
    },
  },
}));
