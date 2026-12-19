import type { ItemId } from './types.js';

export type ItemCategory = 'offense' | 'trap' | 'defense' | 'boost';

export interface ItemDef {
  id: ItemId;
  /** Compact 1..7 numeric code used in the 32-byte binary network packet (0 = empty) */
  code: number;
  name: string;
  shortLabel: string;
  icon: string;
  color: string;
  category: ItemCategory;
  normalDesc: string;
  /** Juiced-up upgrade triggered at 10 ⭐ tokens (CTR Wumpa-style!) */
  gacorDesc: string;
  durationMs: number;
  radiusM: number;
  canDropBackward: boolean;
}

export const ITEMS: readonly ItemDef[] = [
  {
    id: 'gas-melon',
    code: 1,
    name: 'Gas Melon 3kg',
    shortLabel: 'GAS MELON',
    icon: '🟢',
    color: '#22C55E',
    category: 'offense',
    normalDesc: 'Lempar tabung gas melon meledak ke depan (atau S+E jatuhkan ke belakang).',
    gacorDesc: 'DUAR SUPER! Radius ledakan 2x lebih besar + memicu dorongan Api Kuning.',
    durationMs: 4500,
    radiusM: 6.5,
    canDropBackward: true,
  },
  {
    id: 'tahu-bulat-shot',
    code: 2,
    name: 'Tembakan Tahu Bulat',
    shortLabel: 'TAHU SHOT',
    icon: '🟡',
    color: '#F59E0B',
    category: 'offense',
    normalDesc: 'Tahu bulat renyah memantul cepat mengincar pembalap di depan.',
    gacorDesc: 'TRIPLE DADAKAN! Menembakkan 3 bola tahu bulat homing sekaligus.',
    durationMs: 5000,
    radiusM: 3.0,
    canDropBackward: false,
  },
  {
    id: 'telolet-basuri',
    code: 3,
    name: 'Telolet Basuri',
    shortLabel: 'BASURI',
    icon: '📯',
    color: '#EC4899',
    category: 'offense',
    normalDesc: 'Gelombang klakson nada Basuri mementalkan rival di sekitarmu ke samping.',
    gacorDesc: 'SUPER HOREG! Mementalkan rival lebih jauh + isi ulang +30% Nitro!',
    durationMs: 1200,
    radiusM: 12.0,
    canDropBackward: false,
  },
  {
    id: 'emak-curse',
    code: 4,
    name: 'Kutukan Sein Emak',
    shortLabel: 'SEIN EMAK',
    icon: '⚠️',
    color: '#EF4444',
    category: 'offense',
    normalDesc: 'Mengacaukan kendali & memperlambat rival di depan dengan sein misterius.',
    gacorDesc: 'SEIN MASSAL! Mengenai SEMUA rival di depanmu sekaligus lebih lama!',
    durationMs: 3600,
    radiusM: 0,
    canDropBackward: false,
  },
  {
    id: 'jukir-gaib',
    code: 5,
    name: 'Jukir Gaib',
    shortLabel: 'JUKIR GAIB',
    icon: '🦺',
    color: '#F97316',
    category: 'trap',
    normalDesc: 'Pasang jukir bersiul mendadak di belakang — siapa kena langsung dipalak & melambat.',
    gacorDesc: 'GENG PARKIR! Memasang barisan 3 Jukir Gaib melintang yang juga mencuri 2 token!',
    durationMs: 12000,
    radiusM: 3.4,
    canDropBackward: true,
  },
  {
    id: 'kopi-nitro',
    code: 6,
    name: 'Kopi Gula Aren Nitro',
    shortLabel: 'KOPI NITRO',
    icon: '🧋',
    color: '#00E5FF',
    category: 'boost',
    normalDesc: 'Langsung mengisi +55% Nitro & menyalakan Api Sakti (Tier 2).',
    gacorDesc: 'ES KOPI EXTRA SHOT! Nitro langsung 100% + menyalakan GASPOL BIRU (Blue Fire)!',
    durationMs: 3800,
    radiusM: 0,
    canDropBackward: false,
  },
  {
    id: 'strobo-shield',
    code: 7,
    name: 'Perisai Strobo',
    shortLabel: 'STROBO',
    icon: '🚨',
    color: '#3B82F6',
    category: 'defense',
    normalDesc: 'Aura strobo tot-tot memblokir 1 serangan item & menyingkirkan rintangan.',
    gacorDesc: 'PATWAL VIP! Durasi lebih panjang & menabrak rival saat aktif langsung Takedown!',
    durationMs: 6500,
    radiusM: 4.0,
    canDropBackward: false,
  },
];

export const ITEM_ID_LIST: readonly ItemId[] = ITEMS.map((i) => i.id);

export const ITEMS_BY_ID: Record<ItemId, ItemDef> = {
  'gas-melon': ITEMS[0]!,
  'tahu-bulat-shot': ITEMS[1]!,
  'telolet-basuri': ITEMS[2]!,
  'emak-curse': ITEMS[3]!,
  'jukir-gaib': ITEMS[4]!,
  'kopi-nitro': ITEMS[5]!,
  'strobo-shield': ITEMS[6]!,
};

export function itemIdToCode(item: ItemId | null): number {
  return item ? ITEMS_BY_ID[item].code : 0;
}

export function codeToItemId(code: number): ItemId | null {
  if (code <= 0 || code > ITEMS.length) return null;
  return ITEMS[code - 1]!.id;
}

export function getItem(id: ItemId): ItemDef {
  return ITEMS_BY_ID[id];
}

interface WeightedItem {
  id: ItemId;
  weight: number;
}

const LEADER_WEIGHTS: readonly WeightedItem[] = [
  { id: 'strobo-shield', weight: 30 },
  { id: 'jukir-gaib', weight: 28 },
  { id: 'gas-melon', weight: 20 },
  { id: 'telolet-basuri', weight: 14 },
  { id: 'kopi-nitro', weight: 8 },
];

const MIDPACK_WEIGHTS: readonly WeightedItem[] = [
  { id: 'tahu-bulat-shot', weight: 22 },
  { id: 'gas-melon', weight: 18 },
  { id: 'telolet-basuri', weight: 16 },
  { id: 'kopi-nitro', weight: 15 },
  { id: 'strobo-shield', weight: 11 },
  { id: 'emak-curse', weight: 10 },
  { id: 'jukir-gaib', weight: 8 },
];

const BACKMARKER_WEIGHTS: readonly WeightedItem[] = [
  { id: 'kopi-nitro', weight: 32 },
  { id: 'emak-curse', weight: 24 },
  { id: 'telolet-basuri', weight: 16 },
  { id: 'tahu-bulat-shot', weight: 14 },
  { id: 'strobo-shield', weight: 9 },
  { id: 'gas-melon', weight: 5 },
];

function pickWeighted(pool: readonly WeightedItem[], rng: () => number): ItemId {
  let total = 0;
  for (const entry of pool) total += entry.weight;
  let roll = rng() * total;
  for (const entry of pool) {
    roll -= entry.weight;
    if (roll <= 0) return entry.id;
  }
  return pool[pool.length - 1]!.id;
}

/**
 * CTR / Rumble-style position-weighted item roll.
 * Pass a seeded `rng` in Cloudflare Durable Objects or deterministic tests.
 */
export function rollItemForRank(
  rank: number,
  totalRacers: number,
  rng: () => number = Math.random,
): ItemId {
  const safeTotal = Math.max(1, totalRacers);
  const clampedRank = Math.max(1, Math.min(safeTotal, Math.round(rank)));

  if (clampedRank === 1) {
    return pickWeighted(LEADER_WEIGHTS, rng);
  }
  const backThreshold = Math.max(2, Math.ceil(safeTotal * 0.65));
  if (clampedRank > backThreshold || (safeTotal >= 4 && clampedRank >= safeTotal - 1)) {
    return pickWeighted(BACKMARKER_WEIGHTS, rng);
  }
  return pickWeighted(MIDPACK_WEIGHTS, rng);
}
