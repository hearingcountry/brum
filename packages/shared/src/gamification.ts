import type { CircuitId, CityId, MedalTier, MedalTimesMs, VehicleId } from './types.js';
import { VEHICLES_BY_ID } from './vehicles.js';

export interface PlayerRankDef {
  level: number;
  title: string;
  minXp: number;
  badge: string;
  color: string;
}

export const PLAYER_RANKS: readonly PlayerRankDef[] = [
  { level: 1, title: 'Supir Magang', minXp: 0, badge: '🛵', color: '#94A3B8' },
  { level: 2, title: 'Driver Baru', minXp: 250, badge: '🚖', color: '#38BDF8' },
  { level: 3, title: 'Akun Gacor', minXp: 700, badge: '⭐', color: '#22C55E' },
  { level: 4, title: 'Raja Busway', minXp: 1500, badge: '🚌', color: '#F59E0B' },
  { level: 5, title: 'Jagoan Tunjungan', minXp: 2800, badge: '🔥', color: '#F97316' },
  { level: 6, title: 'Dewa Drift', minXp: 4600, badge: '⚡', color: '#EC4899' },
  { level: 7, title: 'Legenda Pantura', minXp: 7000, badge: '👑', color: '#A855F7' },
];

export interface RankProgressInfo {
  current: PlayerRankDef;
  next: PlayerRankDef | null;
  levelIndex: number;
  progress01: number;
  xpToNext: number;
}

export function getRankForXp(xp: number): RankProgressInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  let idx = 0;
  for (let i = PLAYER_RANKS.length - 1; i >= 0; i--) {
    if (safeXp >= PLAYER_RANKS[i]!.minXp) {
      idx = i;
      break;
    }
  }
  const current = PLAYER_RANKS[idx]!;
  const next = idx + 1 < PLAYER_RANKS.length ? PLAYER_RANKS[idx + 1]! : null;
  if (!next) {
    return { current, next: null, levelIndex: idx, progress01: 1, xpToNext: 0 };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const into = safeXp - current.minXp;
  return {
    current,
    next,
    levelIndex: idx,
    progress01: Math.min(1, Math.max(0, into / span)),
    xpToNext: Math.max(0, next.minXp - safeXp),
  };
}

export type DailyMissionId =
  | 'menyala-abangkuh'
  | 'lompati-bundaran-hi'
  | 'hancurkan-props'
  | 'terobos-busway'
  | 'bhoom-rival'
  | 'juara-tunjungan'
  | 'takedown-360'
  | 'gaspol-biru';

export interface DailyMissionDef {
  id: DailyMissionId;
  title: string;
  description: string;
  icon: string;
  rewardCoins: number;
  rewardXp: number;
  targetCount: number;
  circuitFilter?: CircuitId;
}

export const DAILY_MISSIONS: readonly DailyMissionDef[] = [
  {
    id: 'menyala-abangkuh',
    title: 'MENYALA ABANGKUH!',
    description: 'Lakukan 3× Tier-3 CTR Drift Boost dalam 1 balapan.',
    icon: '🔥',
    rewardCoins: 180,
    rewardXp: 120,
    targetCount: 3,
  },
  {
    id: 'lompati-bundaran-hi',
    title: 'LOMPATI BUNDARAN HI',
    description: 'Melompat lewat air mancur Bundaran HI di sirkuit Jakarta SCBD.',
    icon: '⛲',
    rewardCoins: 200,
    rewardXp: 140,
    targetCount: 1,
    circuitFilter: 'jakarta-scbd',
  },
  {
    id: 'hancurkan-props',
    title: 'HANCURKAN 15 PROPS',
    description: 'Tabrak 15 properti jalanan (kursi gultik, es degan, cone, meja kafe).',
    icon: '💥',
    rewardCoins: 160,
    rewardXp: 110,
    targetCount: 15,
  },
  {
    id: 'terobos-busway',
    title: 'TEROBOS BUSWAY',
    description: 'Ngebut di jalur Busway Sudirman minimal 4 detik dalam 1 balapan.',
    icon: '🚌',
    rewardCoins: 170,
    rewardXp: 120,
    targetCount: 4,
    circuitFilter: 'jakarta-scbd',
  },
  {
    id: 'bhoom-rival',
    title: 'BHOOM! HANTAM RIVAL',
    description: 'Kena 2× Takedown atau hantaman item ke lawan dalam 1 balapan.',
    icon: '💣',
    rewardCoins: 190,
    rewardXp: 130,
    targetCount: 2,
  },
  {
    id: 'juara-tunjungan',
    title: 'JUARA 1 DI TUNJUNGAN',
    description: 'Finis Juara 1 di sirkuit Surabaya: Tunjungan Romansa GP.',
    icon: '🏆',
    rewardCoins: 240,
    rewardXp: 180,
    targetCount: 1,
    circuitFilter: 'surabaya-tunjungan',
  },
  {
    id: 'takedown-360',
    title: '360 TAKEDOWN',
    description: 'Catat minimal 1× 360 Takedown atau 3× Stunt Combo di udara.',
    icon: '🌀',
    rewardCoins: 210,
    rewardXp: 150,
    targetCount: 1,
  },
  {
    id: 'gaspol-biru',
    title: 'GASPOL BIRU 5 DETIK',
    description: 'Pertahankan Api Biru (Blue Fire) total minimal 5 detik.',
    icon: '⚡',
    rewardCoins: 220,
    rewardXp: 160,
    targetCount: 5,
  },
];

export interface RaceRewardInput {
  circuitId: CircuitId;
  vehicleId: VehicleId;
  rank: number;
  totalRacers: number;
  finishTimeMs: number;
  medalTimesMs: MedalTimesMs;
  propsSmashed: number;
  takedowns: number;
  itemHits?: number;
  driftTier3Count: number;
  blueFireTimeMs: number;
  buswayTimeMs: number;
  fountainJumps: number;
  maxStuntCombo: number;
  spin360Takedowns?: number;
  tokens: number;
  alreadyCompletedMissionIds?: readonly string[];
  currentXp?: number;
}

export interface RewardLineItem {
  label: string;
  coins: number;
  xp: number;
}

export interface RaceRewardSummary {
  coins: number;
  xp: number;
  stars: 1 | 2 | 3 | 4 | 5;
  medal: MedalTier;
  cityWarPoints: {
    city: CityId;
    points: number;
  };
  newlyCompletedMissions: DailyMissionDef[];
  rankUp: {
    from: PlayerRankDef;
    to: PlayerRankDef;
  } | null;
  breakdown: RewardLineItem[];
}

export function computeMedalForTime(
  finishTimeMs: number,
  medalTimesMs: MedalTimesMs,
): MedalTier {
  if (!Number.isFinite(finishTimeMs) || finishTimeMs <= 0) return 'none';
  if (finishTimeMs <= medalTimesMs.gacor) return 'gacor';
  if (finishTimeMs <= medalTimesMs.gold) return 'gold';
  if (finishTimeMs <= medalTimesMs.silver) return 'silver';
  if (finishTimeMs <= medalTimesMs.bronze) return 'bronze';
  return 'none';
}

function evaluateMissionProgress(
  mission: DailyMissionDef,
  input: RaceRewardInput,
): boolean {
  if (mission.circuitFilter && mission.circuitFilter !== input.circuitId) {
    return false;
  }
  switch (mission.id) {
    case 'menyala-abangkuh':
      return input.driftTier3Count >= 3;
    case 'lompati-bundaran-hi':
      return input.fountainJumps >= 1;
    case 'hancurkan-props':
      return input.propsSmashed >= 15;
    case 'terobos-busway':
      return input.buswayTimeMs >= 4000;
    case 'bhoom-rival':
      return input.takedowns + (input.itemHits ?? 0) >= 2;
    case 'juara-tunjungan':
      return input.rank === 1;
    case 'takedown-360':
      return (input.spin360Takedowns ?? 0) >= 1 || input.maxStuntCombo >= 3;
    case 'gaspol-biru':
      return input.blueFireTimeMs >= 5000;
  }
}

const RANK_COIN_TABLE = [220, 160, 120, 95, 80, 70] as const;
const RANK_XP_TABLE = [160, 120, 95, 75, 60, 50] as const;

const MEDAL_REWARDS: Record<MedalTier, { coins: number; xp: number; label: string }> = {
  none: { coins: 0, xp: 0, label: '' },
  bronze: { coins: 35, xp: 30, label: 'Medali Perunggu' },
  silver: { coins: 70, xp: 55, label: 'Medali Perak' },
  gold: { coins: 115, xp: 90, label: 'Medali Emas' },
  gacor: { coins: 170, xp: 140, label: 'Medali GACOR!' },
};

/**
 * Compute end-of-race Coins (Rp), XP, 1..5 Star Rating, Medal, City Wars points,
 * newly completed daily challenges, and rank-up transitions.
 */
export function computeRaceRewards(input: RaceRewardInput): RaceRewardSummary {
  const clampedRank = Math.max(1, Math.min(Math.max(1, input.totalRacers), Math.round(input.rank)));
  const rankIdx = Math.min(RANK_COIN_TABLE.length - 1, clampedRank - 1);

  const breakdown: RewardLineItem[] = [];

  const finishCoins = RANK_COIN_TABLE[rankIdx]!;
  const finishXp = RANK_XP_TABLE[rankIdx]!;
  breakdown.push({
    label: `Finis Posisi #${clampedRank}`,
    coins: finishCoins,
    xp: finishXp,
  });

  const medal = computeMedalForTime(input.finishTimeMs, input.medalTimesMs);
  const medalBonus = MEDAL_REWARDS[medal];
  if (medalBonus.coins > 0 || medalBonus.xp > 0) {
    breakdown.push({
      label: medalBonus.label,
      coins: medalBonus.coins,
      xp: medalBonus.xp,
    });
  }

  const styleCoins =
    Math.min(100, input.propsSmashed * 4) +
    input.takedowns * 30 +
    input.driftTier3Count * 15 +
    Math.min(10, input.tokens) * 5 +
    Math.min(60, Math.floor(input.blueFireTimeMs / 1000) * 6);
  const styleXp =
    Math.min(60, input.propsSmashed * 2) +
    input.takedowns * 20 +
    input.driftTier3Count * 12 +
    Math.min(50, Math.floor(input.blueFireTimeMs / 1000) * 5);
  if (styleCoins > 0 || styleXp > 0) {
    breakdown.push({
      label: 'Bonus Aksi (Drift · Props · Takedown)',
      coins: styleCoins,
      xp: styleXp,
    });
  }

  const completedSet = new Set(input.alreadyCompletedMissionIds ?? []);
  const newlyCompletedMissions: DailyMissionDef[] = [];
  for (const mission of DAILY_MISSIONS) {
    if (completedSet.has(mission.id)) continue;
    if (evaluateMissionProgress(mission, input)) {
      newlyCompletedMissions.push(mission);
      breakdown.push({
        label: `Misi: ${mission.title}`,
        coins: mission.rewardCoins,
        xp: mission.rewardXp,
      });
    }
  }

  let totalCoins = 0;
  let totalXp = 0;
  for (const line of breakdown) {
    totalCoins += line.coins;
    totalXp += line.xp;
  }

  // Pick-Up Tahu Bulat perk: +15% Coin bonus!
  if (input.vehicleId === 'tahu-bulat') {
    const perkCoins = Math.round(totalCoins * 0.15);
    totalCoins += perkCoins;
    breakdown.push({
      label: 'Perk Tahu Bulat (+15% Rp)',
      coins: perkCoins,
      xp: 0,
    });
  }

  // Star rating (1..5)
  let starScore = 1;
  if (clampedRank === 1) starScore += 2;
  else if (clampedRank === 2) starScore += 1.5;
  else if (clampedRank === 3) starScore += 1;

  if (medal === 'gacor') starScore += 1.5;
  else if (medal === 'gold') starScore += 1.0;
  else if (medal === 'silver') starScore += 0.6;
  else if (medal === 'bronze') starScore += 0.3;

  if (input.driftTier3Count >= 2 || input.takedowns >= 1 || input.propsSmashed >= 10) {
    starScore += 0.5;
  }
  const stars = Math.max(1, Math.min(5, Math.round(starScore))) as 1 | 2 | 3 | 4 | 5;

  // City Wars points contributed to player's vehicle home city
  const vehicle = VEHICLES_BY_ID[input.vehicleId];
  const cityWarBase = clampedRank === 1 ? 100 : clampedRank === 2 ? 70 : clampedRank === 3 ? 50 : 30;
  const cityWarMedal = medal === 'gacor' ? 50 : medal === 'gold' ? 35 : medal === 'silver' ? 20 : 10;
  const cityWarPoints = {
    city: vehicle.cityOrigin,
    points: cityWarBase + cityWarMedal + newlyCompletedMissions.length * 25,
  };

  // Rank-up check
  let rankUp: RaceRewardSummary['rankUp'] = null;
  if (input.currentXp !== undefined) {
    const before = getRankForXp(input.currentXp);
    const after = getRankForXp(input.currentXp + totalXp);
    if (after.current.level > before.current.level) {
      rankUp = { from: before.current, to: after.current };
    }
  }

  return {
    coins: totalCoins,
    xp: totalXp,
    stars,
    medal,
    cityWarPoints,
    newlyCompletedMissions,
    rankUp,
    breakdown,
  };
}
