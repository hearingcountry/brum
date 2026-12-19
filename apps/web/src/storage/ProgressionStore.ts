import {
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
  bestTimesMs: Partial<Record<CircuitId, number>>;
  bestMedals: Record<CircuitId, MedalTier>;
  localLeaderboard: Record<CircuitId, LocalLeaderboardEntry[]>;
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

const PROFILE_STORAGE_KEY = 'brum-profile-v1';
const GHOST_KEY_PREFIX = 'brum-ghost-';

const MEDAL_ORDER: Record<MedalTier, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
  gacor: 4,
};

function createSeedLeaderboards(): Record<CircuitId, LocalLeaderboardEntry[]> {
  return {
    'jakarta-scbd': [
      {
        handle: '@KevinSenopati',
        vehicleId: 'lcgc-scbd',
        lapMs: 95_420,
        medal: 'gacor',
        date: '2026-12-18',
      },
      {
        handle: '@BosHendraVIP',
        vehicleId: 'pajeroner-strobo',
        lapMs: 103_180,
        medal: 'gold',
        date: '2026-12-17',
      },
      {
        handle: '@MasDika5Star',
        vehicleId: 'ojol-gacor',
        lapMs: 109_650,
        medal: 'silver',
        date: '2026-12-17',
      },
      {
        handle: '@BangJaliSCBD',
        vehicleId: 'bajaj-turbo',
        lapMs: 116_340,
        medal: 'silver',
        date: '2026-12-16',
      },
      {
        handle: '@MangUjang500',
        vehicleId: 'tahu-bulat',
        lapMs: 123_890,
        medal: 'bronze',
        date: '2026-12-16',
      },
      {
        handle: '@BuRinaSeinKiri',
        vehicleId: 'matic-emak',
        lapMs: 130_750,
        medal: 'bronze',
        date: '2026-12-15',
      },
    ],
    'surabaya-tunjungan': [
      {
        handle: '@MasBrewogHoreg',
        vehicleId: 'sound-horeg',
        lapMs: 93_260,
        medal: 'gacor',
        date: '2026-12-18',
      },
      {
        handle: '@CakTonoTunjungan',
        vehicleId: 'angkot-lyn',
        lapMs: 101_540,
        medal: 'gold',
        date: '2026-12-17',
      },
      {
        handle: '@BuRinaSeinKiri',
        vehicleId: 'matic-emak',
        lapMs: 108_410,
        medal: 'silver',
        date: '2026-12-17',
      },
      {
        handle: '@MasDika5Star',
        vehicleId: 'ojol-gacor',
        lapMs: 114_920,
        medal: 'silver',
        date: '2026-12-16',
      },
      {
        handle: '@BangJaliSCBD',
        vehicleId: 'bajaj-turbo',
        lapMs: 122_640,
        medal: 'bronze',
        date: '2026-12-16',
      },
      {
        handle: '@MangUjang500',
        vehicleId: 'tahu-bulat',
        lapMs: 128_980,
        medal: 'bronze',
        date: '2026-12-15',
      },
    ],
  };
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
    bestMedals: {
      'jakarta-scbd': 'none',
      'surabaya-tunjungan': 'none',
    },
    localLeaderboard: createSeedLeaderboards(),
    racesCompleted: 0,
    wins: 0,
    settings: {
      quality: 'auto',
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

  public hasGhost(circuitId: CircuitId): boolean {
    try {
      return window.localStorage.getItem(`${GHOST_KEY_PREFIX}${circuitId}`) !== null;
    } catch {
      return false;
    }
  }

  public saveGhost(circuitId: CircuitId, frames: GhostFrame[]): boolean {
    if (!frames.length) return false;
    try {
      // Cap stored frames at ~2400 (4 minutes at 10Hz) to stay compact
      const capped = frames.length > 2400 ? frames.slice(0, 2400) : frames;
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
      window.localStorage.setItem(`${GHOST_KEY_PREFIX}${circuitId}`, JSON.stringify(packed));
      return true;
    } catch {
      return false;
    }
  }

  public loadGhost(circuitId: CircuitId): GhostFrame[] | null {
    try {
      const raw = window.localStorage.getItem(`${GHOST_KEY_PREFIX}${circuitId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CompactGhostTuple[];
      if (!Array.isArray(parsed) || parsed.length === 0) return null;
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
    ghostFrames: GhostFrame[];
  }): RecordedRaceOutcome {
    const circuit = getCircuit(params.circuitId);
    const finishMs = Math.max(1000, Math.round(params.finishTimeMs));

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
    const previousBestMs = this.profile.bestTimesMs[params.circuitId] ?? null;
    const isNewPb = previousBestMs === null || finishMs < previousBestMs;
    if (isNewPb) {
      this.profile.bestTimesMs[params.circuitId] = finishMs;
    }

    const earnedMedal = computeMedalForTime(finishMs, circuit.medalTimesMs);
    const prevMedal = this.profile.bestMedals[params.circuitId] ?? 'none';
    if (MEDAL_ORDER[earnedMedal] > MEDAL_ORDER[prevMedal]) {
      this.profile.bestMedals[params.circuitId] = earnedMedal;
    }

    let ghostSaved = false;
    if (isNewPb && params.ghostFrames.length > 5) {
      ghostSaved = this.saveGhost(params.circuitId, params.ghostFrames);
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

    const board = [...(this.profile.localLeaderboard[params.circuitId] ?? [])];
    // Keep only the player's best entry per handle+vehicle or add new PB cleanly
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
    this.profile.localLeaderboard[params.circuitId] = trimmed;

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
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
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
        parsed.selectedCircuit === 'surabaya-tunjungan' ? 'surabaya-tunjungan' : 'jakarta-scbd';

      const selectedWeather: WeatherId =
        parsed.selectedWeather === 'rain' || parsed.selectedWeather === 'heat42'
          ? parsed.selectedWeather
          : 'dusk';

      const teamCity: CityId = parsed.teamCity === 'surabaya' ? 'surabaya' : 'jakarta';

      const seedBoards = createSeedLeaderboards();
      const localLeaderboard: Record<CircuitId, LocalLeaderboardEntry[]> = {
        'jakarta-scbd':
          Array.isArray(parsed.localLeaderboard?.['jakarta-scbd']) &&
          parsed.localLeaderboard!['jakarta-scbd']!.length > 0
            ? parsed.localLeaderboard!['jakarta-scbd']!
            : seedBoards['jakarta-scbd'],
        'surabaya-tunjungan':
          Array.isArray(parsed.localLeaderboard?.['surabaya-tunjungan']) &&
          parsed.localLeaderboard!['surabaya-tunjungan']!.length > 0
            ? parsed.localLeaderboard!['surabaya-tunjungan']!
            : seedBoards['surabaya-tunjungan'],
      };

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
        bestMedals: {
          'jakarta-scbd': parsed.bestMedals?.['jakarta-scbd'] ?? 'none',
          'surabaya-tunjungan': parsed.bestMedals?.['surabaya-tunjungan'] ?? 'none',
        },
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
