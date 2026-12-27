import type {
  Vec3,
  VehicleDef,
  VehicleId,
  VehiclePhysicsTuning,
  VehicleStats,
} from './types.js';

/**
 * Derive grounded street-racing vehicle tuning from 1..5 stat ratings with optional per-vehicle overrides.
 * Tuned for ~131..159 km/h cruising top speed and ~165..245 km/h with CTR Fire Tiers + Asphalt Nitro/Shockwave.
 */
export function derivePhysicsTuning(
  stats: VehicleStats,
  chassisSize: Vec3,
  overrides: Partial<VehiclePhysicsTuning> = {},
): VehiclePhysicsTuning {
  const s = stats.speed - 1; // 0..4
  const a = stats.accel - 1;
  const d = stats.drift - 1;
  const w = stats.weight - 1;

  return {
    baseMaxSpeedMs: Number((36.5 + s * 1.65).toFixed(2)), // 36.5 .. 43.1 m/s (131.4 .. 155.2 km/h)
    accelMs2: Number((16.5 + a * 1.9).toFixed(2)), // 16.5 .. 24.1 m/s^2 (shaped by torque curve)
    brakeMs2: Number((28.0 + a * 1.4).toFixed(2)),
    turnRateRadS: Number((2.05 + d * 0.14).toFixed(2)),
    lateralGrip: Number((0.88 + d * 0.015).toFixed(3)),
    driftLateralGrip: Number((0.42 - d * 0.025).toFixed(3)),
    driftTurnBoost: Number((1.22 + d * 0.06).toFixed(3)),
    driftChargeRate: Number((0.92 + d * 0.08).toFixed(3)),
    massKg: Math.round(780 + w * 260), // 780 .. 1820 kg
    hopImpulseMs: Number((7.6 - w * 0.25 + a * 0.12).toFixed(2)),
    nitroEfficiency: Number((0.94 + a * 0.03 + d * 0.02).toFixed(3)),
    chassisSize,
    ...overrides,
  };
}

export const VEHICLES: readonly VehicleDef[] = [
  {
    id: 'bajaj-turbo',
    name: 'Bajaj BBG Turbo',
    shortName: 'BAJAJ TURBO',
    driverName: 'Bang Jali',
    driverTitle: 'Pembalap Tiga Roda Sudirman',
    portraitIndex: 0,
    cityOrigin: 'jakarta',
    bumperQuote: 'Kanan Kosong, Kiri Gaspol!',
    perkName: 'Selap-Selip Gang',
    perkDesc: 'Gauge CTR drift terisi +15% lebih cepat dan radius belok paling lincah.',
    stats: { speed: 3, accel: 5, drift: 5, weight: 2 },
    physicsTuning: derivePhysicsTuning(
      { speed: 3, accel: 5, drift: 5, weight: 2 },
      { x: 1.75, y: 1.85, z: 3.1 },
      { driftChargeRate: 1.32, turnRateRadS: 2.68 },
    ),
    colors: {
      primary: '#0095D9',
      secondary: '#F5C400',
      accent: '#FF5C2B',
      ink: '#141720',
    },
    unlockCostCoins: 0,
  },
  {
    id: 'angkot-lyn',
    name: 'Angkot Lyn Biru',
    shortName: 'ANGKOT LYN',
    driverName: 'Cak Tono',
    driverTitle: 'Raja Drift Tunjungan',
    portraitIndex: 1,
    cityOrigin: 'surabaya',
    bumperQuote: 'Kiri Boss! Ongkos Pas Ya!',
    perkName: 'Ngetem Nitro',
    perkDesc: 'Menabrak properti jalan & slipstream mengisi Nitro +25% lebih deras.',
    stats: { speed: 4, accel: 3, drift: 4, weight: 4 },
    physicsTuning: derivePhysicsTuning(
      { speed: 4, accel: 3, drift: 4, weight: 4 },
      { x: 1.9, y: 2.05, z: 4.05 },
      { nitroEfficiency: 1.15 },
    ),
    colors: {
      primary: '#1E78C8',
      secondary: '#F8F6F0',
      accent: '#FFCB2B',
      ink: '#151924',
    },
    unlockCostCoins: 0,
  },
  {
    id: 'ojol-gacor',
    name: 'Ojol Gacor Sport',
    shortName: 'OJOL GACOR',
    driverName: 'Mas Dika',
    driverTitle: 'Rating Bintang 5.00',
    portraitIndex: 2,
    cityOrigin: 'jakarta',
    bumperQuote: 'Sesuai Titik Ya Kak, OTW Ngebut!',
    perkName: 'Orderan Prioritas',
    perkDesc: 'Mulai balapan dengan 35% Nitro siap pakai & lompatan Hop +10% lebih tinggi.',
    stats: { speed: 4, accel: 5, drift: 4, weight: 2 },
    physicsTuning: derivePhysicsTuning(
      { speed: 4, accel: 5, drift: 4, weight: 2 },
      { x: 1.45, y: 1.7, z: 2.85 },
      { hopImpulseMs: 8.6, accelMs2: 24.6 },
    ),
    colors: {
      primary: '#00AA13',
      secondary: '#1B1F23',
      accent: '#B6FF2E',
      ink: '#0F1512',
    },
    unlockCostCoins: 0,
  },
  {
    id: 'matic-emak',
    name: 'Matic Emak Sein Kiri',
    shortName: 'MATIC EMAK',
    driverName: 'Bu Rina',
    driverTitle: 'Penguasa Jalanan Sejati',
    portraitIndex: 3,
    cityOrigin: 'surabaya',
    bumperQuote: 'Sein Kiri Belok Kanan, Minggir!',
    perkName: 'Kebal Kutukan Sein',
    perkDesc: 'Kebal terhadap Emak Curse & radius hantaman 360 Spin +25% lebih luas.',
    stats: { speed: 3, accel: 4, drift: 5, weight: 3 },
    physicsTuning: derivePhysicsTuning(
      { speed: 3, accel: 4, drift: 5, weight: 3 },
      { x: 1.5, y: 1.72, z: 2.95 },
      { driftTurnBoost: 1.48 },
    ),
    colors: {
      primary: '#E63963',
      secondary: '#FFF3E6',
      accent: '#FFBF00',
      ink: '#1E141A',
    },
    unlockCostCoins: 0,
  },
  {
    id: 'tahu-bulat',
    name: 'Pick-Up Tahu Bulat',
    shortName: 'TAHU BULAT',
    driverName: 'Mang Ujang',
    driverTitle: 'Digoreng Dadakan 500-an',
    portraitIndex: 4,
    cityOrigin: 'jakarta',
    bumperQuote: 'Digoreng Dadakan, Hangat-Hangat!',
    perkName: 'Lima Ratusan Gacor',
    perkDesc: 'Bonus +15% Koin Rp di akhir balapan & tembakan Tahu Bulat memantul lebih jauh.',
    stats: { speed: 4, accel: 4, drift: 3, weight: 4 },
    physicsTuning: derivePhysicsTuning(
      { speed: 4, accel: 4, drift: 3, weight: 4 },
      { x: 1.98, y: 2.1, z: 4.35 },
    ),
    colors: {
      primary: '#F29F05',
      secondary: '#2B59C3',
      accent: '#FFE566',
      ink: '#1C1610',
    },
    unlockCostCoins: 400,
  },
  {
    id: 'lcgc-scbd',
    name: 'LCGC Stiker SCBD',
    shortName: 'LCGC SCBD',
    driverName: 'Kevin Senopati',
    driverTitle: 'Anak Agensi Kena Deadline',
    portraitIndex: 5,
    cityOrigin: 'jakarta',
    bumperQuote: 'Meeting 5 Menit Lagi di Pacific Place!',
    perkName: 'Kopi Susu Gula Aren',
    perkDesc: 'Jendela Perfect Nitro +30% lebih lebar & Fire Reserve bertahan +12% lebih lama.',
    stats: { speed: 5, accel: 4, drift: 4, weight: 3 },
    physicsTuning: derivePhysicsTuning(
      { speed: 5, accel: 4, drift: 4, weight: 3 },
      { x: 1.88, y: 1.56, z: 3.95 },
      { nitroEfficiency: 1.18 },
    ),
    colors: {
      primary: '#F4F6FA',
      secondary: '#1D2230',
      accent: '#00E5FF',
      ink: '#12151E',
    },
    unlockCostCoins: 600,
  },
  {
    id: 'pajeroner-strobo',
    name: 'Pajeroner Strobo',
    shortName: 'PAJERONER',
    driverName: 'Bos Hendra',
    driverTitle: 'Tot-Tot Wuk-Wuk Jalur Kanan',
    portraitIndex: 6,
    cityOrigin: 'jakarta',
    bumperQuote: 'Minggir! Mau Lewat Jalur Busway!',
    perkName: 'Buka Jalan Strobo',
    perkDesc: 'Durasi Strobo Shield +30% & Takedown tubrukan mengisi +60% Nitro.',
    stats: { speed: 5, accel: 3, drift: 3, weight: 5 },
    physicsTuning: derivePhysicsTuning(
      { speed: 5, accel: 3, drift: 3, weight: 5 },
      { x: 2.12, y: 1.98, z: 4.75 },
      { baseMaxSpeedMs: 43.6, massKg: 1950 },
    ),
    colors: {
      primary: '#191D26',
      secondary: '#C8D1DC',
      accent: '#2B7BFF',
      ink: '#090B10',
    },
    unlockCostCoins: 900,
  },
  {
    id: 'sound-horeg',
    name: 'Truk Sound Horeg',
    shortName: 'SOUND HOREG',
    driverName: 'Mas Brewog',
    driverTitle: 'Bass 100.000 Watt Jawa Timur',
    portraitIndex: 7,
    cityOrigin: 'surabaya',
    bumperQuote: 'Kaca Pecah Bukan Tanggung Jawab Kami!',
    perkName: 'Getaran Bass Horeg',
    perkDesc: 'Radius Shockwave & Telolet Basuri +35%, nyaris mustahil terpental tabrakan.',
    stats: { speed: 5, accel: 2, drift: 3, weight: 5 },
    physicsTuning: derivePhysicsTuning(
      { speed: 5, accel: 2, drift: 3, weight: 5 },
      { x: 2.28, y: 2.65, z: 5.2 },
      { baseMaxSpeedMs: 44.2, massKg: 2300, accelMs2: 19.6 },
    ),
    colors: {
      primary: '#FF3B30',
      secondary: '#FFD60A',
      accent: '#B5179E',
      ink: '#150C14',
    },
    unlockCostCoins: 1500,
  },
];

/**
 * Open-wheel Formula car. Figures are estimates from typical open-wheel dimensions, not from a model file:
 * overall width 2.0 m with tyres, length 5.6 m, height 0.95 m, wheelbase 3.6 m. Tyre faces reach ±0.985 m.
 * Mass 768 kg is the 2026 F1 minimum with driver, from memory and not checked online. Stats only feed the
 * placeholder tuning; grip and aero stay as derived until P3-08.
 */
export const FORMULA_WHEELS = {
  frontTrackM: 1.6,
  rearTrackM: 1.5,
  wheelbaseM: 3.6,
  front: { radiusM: 0.335, widthM: 0.365 },
  rear: { radiusM: 0.36, widthM: 0.47 },
} as const;

/** Body heights and reaches, metres from the car origin (z forward, y up). Used by the mesh, cockpit and tests. */
export const FORMULA_BODY = {
  noseTipM: 2.8,
  tubFrontM: 1.2,
  tubBackM: -1.0,
  tubTopM: 0.55,
  tubHalfWidthM: 0.25,
  noseTopM: 0.3,
  frontWingTopM: 0.12,
  haloFrontM: 0.42,
  haloBackM: -0.2,
  haloTopM: 0.8,
  haloHalfWidthM: 0.16,
  rearWingTopM: 0.86,
} as const;

/** Formula only. Not in VEHICLES, so Arcade's garage, AI roster and unlocks never see it. */
export const FORMULA_VEHICLE: VehicleDef = {
  id: 'formula-openwheel',
  name: 'Formula Fiktif Open-Wheel',
  shortName: 'FORMULA',
  driverName: 'Pembalap Formula',
  driverTitle: 'Mobil Roda Terbuka',
  portraitIndex: 0, // The drivers sheet has eight faces; the Formula car reuses the first one.
  cityOrigin: 'jakarta',
  bumperQuote: 'Tikungan Kami, Minggir!',
  perkName: 'Tanpa Perk',
  perkDesc: 'Hanya aturan Formula: tanpa item, nitro, hop, drift boost dan lalu lintas.',
  stats: { speed: 5, accel: 5, drift: 1, weight: 1 },
  physicsTuning: derivePhysicsTuning(
    { speed: 5, accel: 5, drift: 1, weight: 1 },
    { x: 2.0, y: 0.95, z: 5.6 },
    // Collision box is the whole envelope: wheel faces at ±0.985 m and nose and tail at ±2.8 m.
    { massKg: 768, colliderHalf: { x: 1.0, z: 2.8 } },
  ),
  colors: {
    primary: '#E10600',
    secondary: '#F5F5F5',
    accent: '#FFD60A',
    ink: '#15151A',
  },
  unlockCostCoins: 0,
  // Eye above the tub (0.55) and below the halo top (0.8), so the uprights pass behind eye level. Checked in tests/regression.cjs.
  cockpitEye: { forwardM: 0, heightM: 0.62 },
};

export const VEHICLES_BY_ID: Record<VehicleId, VehicleDef> = {
  'bajaj-turbo': VEHICLES[0]!,
  'angkot-lyn': VEHICLES[1]!,
  'ojol-gacor': VEHICLES[2]!,
  'matic-emak': VEHICLES[3]!,
  'tahu-bulat': VEHICLES[4]!,
  'lcgc-scbd': VEHICLES[5]!,
  'pajeroner-strobo': VEHICLES[6]!,
  'sound-horeg': VEHICLES[7]!,
  'formula-openwheel': FORMULA_VEHICLE,
};

export const DEFAULT_UNLOCKED_VEHICLES: readonly VehicleId[] = VEHICLES.filter(
  (v) => v.unlockCostCoins === 0,
).map((v) => v.id);

export function getVehicle(id: VehicleId): VehicleDef {
  return VEHICLES_BY_ID[id];
}

/** True only for Arcade garage vehicles. Worker paths without a race mode use this, so Formula-only cars are refused. */
export function isArcadeVehicleId(value: unknown): value is VehicleId {
  return typeof value === 'string' && VEHICLES.some((v) => v.id === value);
}
