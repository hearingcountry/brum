-- Brum initial D1 SQLite schema (Jakarta SCBD & Surabaya Tunjungan)
-- Phase-1 Time Trials + Ghost Replays + City Wars + Phase-2 Multiplayer Ready
-- Note: Cloudflare D1 enforces foreign key constraints by default across migrations & queries.

-- 1. Driver profiles (guest or Phase-2 X OAuth linked)
CREATE TABLE IF NOT EXISTS drivers (
  driver_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  x_user_id TEXT UNIQUE,
  avatar_url TEXT,
  home_city TEXT NOT NULL DEFAULT 'jakarta' CHECK (home_city IN ('jakarta', 'surabaya')),
  coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  selected_vehicle_id TEXT NOT NULL DEFAULT 'bajaj-turbo',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drivers_handle ON drivers (handle);
CREATE INDEX IF NOT EXISTS idx_drivers_xp ON drivers (xp DESC, updated_at ASC);

-- 2. Anti-cheat server-issued race session nonces (/api/runs/start -> /api/runs/finish)
CREATE TABLE IF NOT EXISTS race_sessions (
  session_id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL,
  circuit_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  weather_id TEXT NOT NULL DEFAULT 'dusk',
  nonce TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired', 'rejected')),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_race_sessions_driver_started
  ON race_sessions (driver_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_race_sessions_status_expires
  ON race_sessions (status, expires_at);

-- 3. Validated historical time-trial runs
CREATE TABLE IF NOT EXISTS time_trial_runs (
  run_id TEXT PRIMARY KEY,
  session_id TEXT,
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  circuit_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  weather_id TEXT NOT NULL DEFAULT 'dusk',
  lap_ms INTEGER NOT NULL CHECK (lap_ms > 0),
  total_ms INTEGER NOT NULL CHECK (total_ms > 0),
  lap_times_json TEXT NOT NULL,
  sector_times_json TEXT,
  max_speed_kmh REAL NOT NULL DEFAULT 0,
  avg_speed_kmh REAL NOT NULL DEFAULT 0,
  medal TEXT NOT NULL DEFAULT 'none',
  ghost_r2_key TEXT,
  cheat_score INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES race_sessions(session_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_tt_runs_circuit_lap
  ON time_trial_runs (circuit_id, lap_ms ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_tt_runs_driver_circuit
  ON time_trial_runs (driver_id, circuit_id, created_at DESC);

-- 4. Materialized personal-best leaderboard per (circuit_id, driver_id)
CREATE TABLE IF NOT EXISTS leaderboard_best (
  circuit_id TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  weather_id TEXT NOT NULL DEFAULT 'dusk',
  lap_ms INTEGER NOT NULL CHECK (lap_ms > 0),
  total_ms INTEGER NOT NULL CHECK (total_ms > 0),
  max_speed_kmh REAL NOT NULL DEFAULT 0,
  medal TEXT NOT NULL DEFAULT 'none',
  best_run_id TEXT NOT NULL,
  ghost_r2_key TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (circuit_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_lb_rank
  ON leaderboard_best (circuit_id, lap_ms ASC, updated_at ASC);

-- 5. Multiplayer match summaries (batch-flushed from RaceRoomDO on finish)
CREATE TABLE IF NOT EXISTS mp_matches (
  match_id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'sea',
  circuit_id TEXT NOT NULL,
  weather_id TEXT NOT NULL DEFAULT 'dusk',
  laps INTEGER NOT NULL DEFAULT 2,
  seed INTEGER NOT NULL,
  player_count INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'finished',
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mp_matches_circuit_finished
  ON mp_matches (circuit_id, finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_mp_matches_room_code
  ON mp_matches (room_code, started_at DESC);

-- 6. Multiplayer per-driver match results
CREATE TABLE IF NOT EXISTS mp_match_results (
  match_id TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  slot INTEGER NOT NULL,
  vehicle_id TEXT NOT NULL,
  finish_rank INTEGER NOT NULL,
  finish_time_ms INTEGER NOT NULL,
  lap_times_json TEXT NOT NULL,
  max_speed_kmh REAL NOT NULL DEFAULT 0,
  takedowns INTEGER NOT NULL DEFAULT 0,
  coins_awarded INTEGER NOT NULL DEFAULT 0,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, driver_id),
  FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mp_results_driver_created
  ON mp_match_results (driver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mp_results_match_rank
  ON mp_match_results (match_id, finish_rank ASC);

-- 7. Unlocked vehicles, liveries, badges, and completed missions
CREATE TABLE IF NOT EXISTS driver_unlocks (
  driver_id TEXT NOT NULL,
  unlock_type TEXT NOT NULL CHECK (unlock_type IN ('vehicle', 'livery', 'badge', 'mission')),
  unlock_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (driver_id, unlock_type, unlock_id)
);

CREATE INDEX IF NOT EXISTS idx_driver_unlocks_driver
  ON driver_unlocks (driver_id, unlocked_at DESC);

-- 8. Jakarta vs Surabaya City Wars aggregate scoreboard
CREATE TABLE IF NOT EXISTS city_war_totals (
  city_id TEXT PRIMARY KEY CHECK (city_id IN ('jakarta', 'surabaya')),
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  runs_count INTEGER NOT NULL DEFAULT 0 CHECK (runs_count >= 0),
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO city_war_totals (city_id, points, runs_count, updated_at)
VALUES
  ('jakarta', 0, 0, 0),
  ('surabaya', 0, 0, 0);
