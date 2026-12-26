CREATE TABLE IF NOT EXISTS event_bests (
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
  PRIMARY KEY (circuit_id, vehicle_id, weather_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_event_rank
  ON event_bests(circuit_id, vehicle_id, weather_id, total_ms, updated_at, driver_id);

-- Preserve the old board. Only unambiguous two-lap results qualify.
INSERT OR IGNORE INTO event_bests
SELECT circuit_id, driver_id, driver_name, vehicle_id, weather_id,
       MIN(first_ms, second_ms), total_ms, max_speed_kmh, medal, run_id, ghost_r2_key, created_at
FROM (
  SELECT *, json_extract(lap_times_json, '$[0]') AS first_ms,
         json_extract(lap_times_json, '$[1]') AS second_ms
  FROM time_trial_runs
  WHERE verified = 1 AND json_array_length(lap_times_json) = 2
)
WHERE first_ms > 0 AND second_ms > 0 AND first_ms + second_ms = total_ms
ORDER BY total_ms, created_at, run_id;

CREATE TRIGGER IF NOT EXISTS claim_race_session BEFORE INSERT ON time_trial_runs
WHEN NEW.session_id IS NOT NULL
BEGIN
  UPDATE race_sessions SET status = 'completed', completed_at = NEW.created_at
  WHERE session_id = NEW.session_id AND status = 'active';
  SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT, 'SESSION_ALREADY_USED') END;
END;
