import {
  CIRCUITS,
  DEFAULT_UNLOCKED_VEHICLES,
  VEHICLES_BY_ID,
  computeMedalForTime,
  computeRaceRewards,
  getCircuit,
  getRankForXp,
  type CircuitId,
  type CityId,
  type GhostFrame,
  type MedalTier,
  type RaceMode,
  type RaceRewardSummary,
  type RankProgressInfo,
  type VehicleId,
  type VehicleSimState,
  type WeatherId,
} from '@brum/shared';
import type { QualityPreset } from '../contracts';

export interface LocalLeaderboardEntry {
  handle: string;
  vehicleId: VehicleId;
  lapMs: number;
  medal: MedalTier;
  date: string;
  isPlayer?: boolean;
}

export interface UserSettings {
  quality: QualityPreset;
  compactTouch: boolean;
  analogSteer: boolean;
  autoAccel: boolean;
  musicOn: boolean;
  sfxOn: boolean;
  ghostOn: boolean;
}

export interface PlayerProfile {
  handle: string;
  xp: number;
  coins: number;
  unlockedVehicles: VehicleId[];
  selectedVehicle: VehicleId;
  selectedCircuit: CircuitId;
  selectedWeather: WeatherId;
  teamCity: CityId;
  cityWarScores: {
    jakarta: number;
    surabaya: number;
  };
  completedMissions: string[];
  // Keyed by recordKey(): a plain circuit id for Arcade, a longer key for every other mode, laps or geometry.
  bestTimesMs: Partial<Record<string, number>>;
  bestMedals: Record<string, MedalTier>;
  localLeaderboard: Record<string, LocalLeaderboardEntry[]>;
  racesCompleted: number;
  wins: number;
  settings: UserSettings;
}

export interface RecordedRaceOutcome {
  rewards: RaceRewardSummary;
  isNewPb: boolean;
  previousBestMs: number | null;
  ghostSaved: boolean;
  leaderboardRank: number;
  teamCityCredited: CityId;
}

const PROFILE_STORAGE_KEY = 'brum-profile-geo-v2';
const GHOST_KEY_PREFIX = 'brum-ghost-geo-v2-';

export interface RecordScope {
  mode?: RaceMode;
  laps?: number;
  geometry?: string;
}

/**
 * Key for bests, medals, leaderboards and ghosts. A plain circuit id is Arcade at the track's default laps on geo-v2,
 * which is how every record saved before P3-05 is keyed, so those records keep their key. Anything else gets all four parts.
 */
export function recordKey(
  circuitId: CircuitId,
  { mode = 'arcade', laps = getCircuit(circuitId).laps, geometry = 'geo-v2' }: RecordScope = {},
): string {
  if (mode === 'arcade' && laps === getCircuit(circuitId).laps && geometry === 'geo-v2') return circuitId;
  return `${circuitId}|${mode}|${laps}lap|${geometry}`;
}

const MEDAL_ORDER: Record<MedalTier, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
  gacor: 4,
};

function perCircuit<T>(value: (id: CircuitId) => T): Record<CircuitId, T> {
  return Object.fromEntries(CIRCUITS.map(c => [c.id, value(c.id)])) as Record<CircuitId, T>;
}

function createSeedLeaderboards(): Record<CircuitId, LocalLeaderboardEntry[]> {
  return perCircuit(() => []);

}

function createDefaultProfile(): PlayerProfile {
  return {
    handle: '@DriverBrum',
    xp: 0,
    coins: 250,
    unlockedVehicles: [...DEFAULT_UNLOCKED_VEHICLES],
    selectedVehicle: 'bajaj-turbo',
    selectedCircuit: 'jakarta-scbd',
    selectedWeather: 'dusk',
    teamCity: 'jakarta',
    cityWarScores: {
      jakarta: 14_820,
      surabaya: 14_690,
    },
    completedMissions: [],
    bestTimesMs: {},
    bestMedals: perCircuit(() => 'none'),
    localLeaderboard: createSeedLeaderboards(),
    racesCompleted: 0,
    wins: 0,
    settings: {
      quality: 'auto',
      compactTouch: true,
      analogSteer: false,
      autoAccel: false,
      musicOn: true,
      sfxOn: true,
      ghostOn: true,
    },
  };
}

// Compact tuple encoding for GhostFrame to keep localStorage tiny and fast
type CompactGhostTuple = [
  number, // timeMs
  number, // x
  number, // y
  number, // z
  number, // yaw
  number, // pitch
  number, // roll
  number, // splineS
  number, // fireTier
  number, // nitroCode: 0 none, 1 yellow, 2 perfect, 3 shockwave
  number, // drifting: 0 | 1
];

const NITRO_TO_CODE: Record<GhostFrame['nitroMode'], number> = {
  none: 0,
  yellow: 1,
  perfect: 2,
  shockwave: 3,
};

const CODE_TO_NITRO: GhostFrame['nitroMode'][] = ['none', 'yellow', 'perfect', 'shockwave'];

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export class ProgressionStore {
  private profile: PlayerProfile;

  constructor() {
    this.profile = this.loadProfile();
  }

  public getProfile(): PlayerProfile {
    return this.profile;
  }

  public getRankInfo(): RankProgressInfo {
    return getRankForXp(this.profile.xp);
  }

  public setHandle(rawHandle: string): string {
    const cleaned = rawHandle.trim().replace(/\s+/g, '').slice(0, 18);
    if (!cleaned) return this.profile.handle;
    const formatted = cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
    this.profile.handle = formatted;
    this.saveProfile();
    return formatted;
  }

  public setSelectedVehicle(vehicleId: VehicleId): boolean {
    if (!this.isVehicleUnlocked(vehicleId)) return false;
    this.profile.selectedVehicle = vehicleId;
    this.saveProfile();
    return true;
  }

  public setSelectedCircuit(circuitId: CircuitId): void {
    this.profile.selectedCircuit = circuitId;
    this.saveProfile();
  }

  public setSelectedWeather(weatherId: WeatherId): void {
    this.profile.selectedWeather = weatherId;
    this.saveProfile();
  }

  public setTeamCity(city: CityId): void {
    this.profile.teamCity = city;
    this.saveProfile();
  }

  public updateSettings(partial: Partial<UserSettings>): UserSettings {
    this.profile.settings = { ...this.profile.settings, ...partial };
    this.saveProfile();
    return this.profile.settings;
  }

  public isVehicleUnlocked(vehicleId: VehicleId): boolean {
    return this.profile.unlockedVehicles.includes(vehicleId);
  }

  public unlockVehicle(vehicleId: VehicleId): { ok: boolean; reason?: string } {
    if (this.isVehicleUnlocked(vehicleId)) {
      return { ok: true };
    }
    const def = VEHICLES_BY_ID[vehicleId];
    if (!def) {
      return { ok: false, reason: 'Kendaraan tidak ditemukan.' };
    }
    if (this.profile.coins < def.unlockCostCoins) {
      return {
        ok: false,
        reason: `Butuh Rp ${def.unlockCostCoins.toLocaleString('id-ID')} (kurang Rp ${(def.unlockCostCoins - this.profile.coins).toLocaleString('id-ID')}).`,
      };
    }
    this.profile.coins -= def.unlockCostCoins;
    this.profile.unlockedVehicles = [...this.profile.unlockedVehicles, vehicleId];
    this.profile.selectedVehicle = vehicleId;
    this.saveProfile();
    return { ok: true };
  }

  public hasGhost(circuitId: CircuitId, scope: RecordScope = {}): boolean {
    return this.loadGhost(circuitId, undefined, undefined, scope) !== null;
  }

  public saveGhost(circuitId: CircuitId, frames: GhostFrame[], vehicle = this.profile.selectedVehicle, weather = this.profile.selectedWeather, scope: RecordScope = {}): boolean {
    if (!frames.length) return false;
    try {
      // Uniform sampling retains both endpoints, including the exact finish.
      const capped = frames.length > 2400 ? Array.from({ length: 2400 }, (_, i) => frames[Math.round(i * (frames.length - 1) / 2399)]!) : frames;
      const packed: CompactGhostTuple[] = capped.map((f) => [
        Math.round(f.timeMs),
        r2(f.pos.x),
        r2(f.pos.y),
        r2(f.pos.z),
        r3(f.yaw),
        r3(f.pitch),
        r3(f.roll),
        r2(f.splineS),
        f.fireTier,
        NITRO_TO_CODE[f.nitroMode] ?? 0,
        f.drifting ? 1 : 0,
      ]);
      window.localStorage.setItem(`${GHOST_KEY_PREFIX}${recordKey(circuitId, scope)}`, JSON.stringify({ version: 2, vehicle, weather, frames: packed }));
      return true;
    } catch {
      return false;
    }
  }

  public loadGhost(circuitId: CircuitId, vehicle = this.profile.selectedVehicle, weather = this.profile.selectedWeather, scope: RecordScope = {}): GhostFrame[] | null {
    try {
      const key = recordKey(circuitId, scope);
      const raw = window.localStorage.getItem(`${GHOST_KEY_PREFIX}${key}`);
      if (!raw) return null;
      const data = JSON.parse(raw);
      // Old tuples have no vehicle, weather or trustworthy finish metadata.
      // A ghost from another vehicle or weather is not returned at all (no marked rival).
      if (data?.version !== 2 || data.vehicle !== vehicle || data.weather !== weather) return null;
      const parsed = data.frames as CompactGhostTuple[];
      if (!Array.isArray(parsed) || parsed.length === 0) return null;
      const best = this.profile.bestTimesMs[key];
      if (best != null && parsed[parsed.length - 1]?.[0] !== best) return null;
      if (parsed.some((row, i) => !Array.isArray(row) || row.length !== 11 ||
          !row.every(Number.isFinite) || (i > 0 && row[0] <= parsed[i - 1]![0]))) return null;
      return parsed.map((row) => ({
        timeMs: Number(row[0]) || 0,
        pos: {
          x: Number(row[1]) || 0,
          y: Number(row[2]) || 0,
          z: Number(row[3]) || 0,
        },
        yaw: Number(row[4]) || 0,
        pitch: Number(row[5]) || 0,
        roll: Number(row[6]) || 0,
        splineS: Number(row[7]) || 0,
        fireTier: (Math.max(0, Math.min(3, Number(row[8]) || 0)) as GhostFrame['fireTier']),
        nitroMode: CODE_TO_NITRO[Number(row[9]) || 0] ?? 'none',
        drifting: Boolean(row[10]),
      }));
    } catch {
      return null;
    }
  }

  public recordRaceResult(params: {
    circuitId: CircuitId;
    player: VehicleSimState;
    totalRacers: number;
    finishTimeMs: number;
    maxStuntCombo: number;
    itemHits: number;
    spin360Takedowns: number;
    weatherId: WeatherId;
    ghostFrames: GhostFrame[];
    mode: RaceMode;
    laps: number;
  }): RecordedRaceOutcome {
    const circuit = getCircuit(params.circuitId);
    const finishMs = Math.max(1000, Math.round(params.finishTimeMs));
    const key = recordKey(params.circuitId, { mode: params.mode, laps: params.laps });

    const rewards = computeRaceRewards({
      circuitId: params.circuitId,
      vehicleId: params.player.vehicleId,
      rank: params.player.rank,
      totalRacers: params.totalRacers,
      finishTimeMs: finishMs,
      medalTimesMs: circuit.medalTimesMs,
      propsSmashed: params.player.propsSmashed,
      takedowns: params.player.takedowns,
      itemHits: params.itemHits,
      driftTier3Count: params.player.driftTier3Count,
      blueFireTimeMs: params.player.blueFireTimeMs,
      buswayTimeMs: params.player.buswayTimeMs,
      fountainJumps: params.player.fountainJumps,
      maxStuntCombo: params.maxStuntCombo,
      spin360Takedowns: params.spin360Takedowns,
      tokens: params.player.tokens,
      alreadyCompletedMissionIds: this.profile.completedMissions,
      currentXp: this.profile.xp,
    });

    // Apply Coins, XP, Missions, Race Counters
    this.profile.coins += rewards.coins;
    this.profile.xp += rewards.xp;
    this.profile.racesCompleted += 1;
    if (params.player.rank === 1) {
      this.profile.wins += 1;
    }

    if (rewards.newlyCompletedMissions.length > 0) {
      const merged = new Set(this.profile.completedMissions);
      for (const m of rewards.newlyCompletedMissions) {
        merged.add(m.id);
      }
      this.profile.completedMissions = Array.from(merged);
    }

    // Credit City War score to player's chosen team city
    const teamCityCredited = this.profile.teamCity;
    this.profile.cityWarScores[teamCityCredited] += rewards.cityWarPoints.points;

    // Best Time, Best Medal & PB Ghost
    const previousBestMs = this.profile.bestTimesMs[key] ?? null;
    const isNewPb = previousBestMs === null || finishMs < previousBestMs;
    if (isNewPb) {
      this.profile.bestTimesMs[key] = finishMs;
    }

    const earnedMedal = computeMedalForTime(finishMs, circuit.medalTimesMs);
    const prevMedal = this.profile.bestMedals[key] ?? 'none';
    if (MEDAL_ORDER[earnedMedal] > MEDAL_ORDER[prevMedal]) {
      this.profile.bestMedals[key] = earnedMedal;
    }

    let ghostSaved = false;
    if (isNewPb && params.ghostFrames.length > 5 && params.ghostFrames[params.ghostFrames.length - 1]?.timeMs === finishMs) {
      ghostSaved = this.saveGhost(params.circuitId, params.ghostFrames, params.player.vehicleId, params.weatherId, { mode: params.mode, laps: params.laps });
    }

    // Update Local Leaderboard (sorted fastest first, keep top 15)
    const today = new Date().toISOString().slice(0, 10);
    const entry: LocalLeaderboardEntry = {
      handle: this.profile.handle,
      vehicleId: params.player.vehicleId,
      lapMs: finishMs,
      medal: earnedMedal,
      date: today,
      isPlayer: true,
    };

    const board = [...(this.profile.localLeaderboard[key] ?? [])];
    // Keep only the player's best entry per local handle across vehicles
    const existingIdx = board.findIndex(
      (e) => e.isPlayer && e.handle === entry.handle,
    );
    if (existingIdx >= 0) {
      if (entry.lapMs < board[existingIdx]!.lapMs) {
        board[existingIdx] = entry;
      }
    } else {
      board.push(entry);
    }

    board.sort((a, b) => a.lapMs - b.lapMs);
    const trimmed = board.slice(0, 15);
    this.profile.localLeaderboard[key] = trimmed;

    const leaderboardRank =
      trimmed.findIndex((e) => e.isPlayer && e.handle === entry.handle) + 1 ||
      trimmed.length + 1;

    this.saveProfile();

    return {
      rewards,
      isNewPb,
      previousBestMs,
      ghostSaved,
      leaderboardRank,
      teamCityCredited,
    };
  }

  private loadProfile(): PlayerProfile {
    const fallback = createDefaultProfile();
    try {
      const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      const legacy = raw ? null : window.localStorage.getItem('brum-profile-geo-v1') ?? window.localStorage.getItem('brum-profile-v1');
      if (!raw && !legacy) return fallback;
      const parsed = JSON.parse(raw ?? legacy!) as Partial<PlayerProfile>;
      if (legacy && parsed) {
        parsed.bestTimesMs = {};
        parsed.bestMedals = fallback.bestMedals;
        parsed.localLeaderboard = fallback.localLeaderboard;
      }
      if (!parsed || typeof parsed !== 'object') return fallback;

      const unlockedSet = new Set<VehicleId>([
        ...DEFAULT_UNLOCKED_VEHICLES,
        ...(Array.isArray(parsed.unlockedVehicles) ? parsed.unlockedVehicles : []),
      ]);
      const validUnlocked = Array.from(unlockedSet).filter((id) => Boolean(VEHICLES_BY_ID[id]));

      const selectedVehicle =
        parsed.selectedVehicle && validUnlocked.includes(parsed.selectedVehicle)
          ? parsed.selectedVehicle
          : fallback.selectedVehicle;

      const selectedCircuit: CircuitId =
        CIRCUITS.find(c => c.id === parsed.selectedCircuit)?.id ?? 'jakarta-scbd';

      const selectedWeather: WeatherId =
        parsed.selectedWeather === 'rain' || parsed.selectedWeather === 'heat42'
          ? parsed.selectedWeather
          : 'dusk';

      const teamCity: CityId = parsed.teamCity === 'surabaya' ? 'surabaya' : 'jakarta';

      // Every saved key is kept, Formula and other record keys included, so nothing an older build wrote is dropped.
      const localLeaderboard: Record<string, LocalLeaderboardEntry[]> = createSeedLeaderboards();
      for (const [key, saved] of Object.entries(parsed.localLeaderboard ?? {})) {
        if (Array.isArray(saved) && saved.length > 0) localLeaderboard[key] = saved;
      }
      const bestMedals: Record<string, MedalTier> = perCircuit((): MedalTier => 'none');
      for (const [key, medal] of Object.entries(parsed.bestMedals ?? {})) bestMedals[key] = medal ?? 'none';

      return {
        handle: typeof parsed.handle === 'string' && parsed.handle.trim() ? parsed.handle : fallback.handle,
        xp: typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) ? Math.max(0, parsed.xp) : fallback.xp,
        coins:
          typeof parsed.coins === 'number' && Number.isFinite(parsed.coins)
            ? Math.max(0, Math.floor(parsed.coins))
            : fallback.coins,
        unlockedVehicles: validUnlocked,
        selectedVehicle,
        selectedCircuit,
        selectedWeather,
        teamCity,
        cityWarScores: {
          jakarta:
            typeof parsed.cityWarScores?.jakarta === 'number'
              ? parsed.cityWarScores.jakarta
              : fallback.cityWarScores.jakarta,
          surabaya:
            typeof parsed.cityWarScores?.surabaya === 'number'
              ? parsed.cityWarScores.surabaya
              : fallback.cityWarScores.surabaya,
        },
        completedMissions: Array.isArray(parsed.completedMissions)
          ? parsed.completedMissions.filter((m): m is string => typeof m === 'string')
          : [],
        bestTimesMs:
          parsed.bestTimesMs && typeof parsed.bestTimesMs === 'object'
            ? { ...parsed.bestTimesMs }
            : {},
        bestMedals,
        localLeaderboard,
        racesCompleted: typeof parsed.racesCompleted === 'number' ? parsed.racesCompleted : 0,
        wins: typeof parsed.wins === 'number' ? parsed.wins : 0,
        settings: {
          ...fallback.settings,
          ...(parsed.settings ?? {}),
        },
      };
    } catch {
      return fallback;
    }
  }

  private saveProfile(): void {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
    } catch {
      // Ignore quota / privacy-mode errors gracefully
    }
  }
}

export function formatRaceTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--.--';
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${min}:${sec.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

export function medalLabel(medal: MedalTier): string {
  switch (medal) {
    case 'gacor':
      return 'GACOR!';
    case 'gold':
      return 'EMAS';
    case 'silver':
      return 'PERAK';
    case 'bronze':
      return 'PERUNGGU';
    default:
      return 'BELUM ADA';
  }
}
