import { geographicCircuit } from './geographic.js';
import type { CircuitDef, TrackControlPoint } from '../types.js';

/**
 * Jakarta: SCBD – Sudirman – Bundaran HI – Blok M Loop (~2,360 m, 9 authentic sectors).
 *
 * Coordinate convention: +X = East, -Z = North, +Z = South, +Y = Up.
 * Start/Finish is at (0, 0, 0) in SCBD Corporate Canyon heading North (-Z).
 * Sector 5 (Simpang Susun Semanggi RGB Sky-Loop) elevates to y = +9.4m and
 * crosses cleanly ABOVE the lower S1/S2 corridor (y = 0m) with >9m vertical clearance.
 */
const CONTROL_POINTS: TrackControlPoint[] = [
  // S1 — SCBD Corporate Canyon (Start/Finish: Pacific Place, Equity Tower, IDX, ASHTA)
  { x: 0, y: 0.0, z: 0, halfWidth: 11.2, bank: 0.0, surface: 'asphalt' },
  { x: 0, y: 0.0, z: -74, halfWidth: 11.2, bank: 0.0, surface: 'asphalt' },
  { x: -12, y: 0.0, z: -148, halfWidth: 11.6, bank: 0.04, surface: 'asphalt' }, // Under Semanggi Sky-Loop (y=0 vs y=9.4m)
  { x: -46, y: 0.0, z: -216, halfWidth: 12.0, bank: 0.05, surface: 'busway' },

  // S2 — Sudirman Northbound & JPO Phinisi (Busway boost lane + ramp beside orange arches)
  { x: -64, y: 0.2, z: -298, halfWidth: 12.4, bank: 0.0, surface: 'busway' },
  { x: -68, y: 0.5, z: -384, halfWidth: 12.4, bank: 0.0, surface: 'busway' }, // Directly under JPO Phinisi
  { x: -72, y: 0.8, z: -462, halfWidth: 12.0, bank: 0.08, surface: 'asphalt' }, // Past Halte Bundaran HI Astra

  // S3 — Bundaran HI Fountain Bowl (Patung Selamat Datang, Kempinski, GI, Plaza Indonesia)
  { x: -94, y: 1.0, z: -528, halfWidth: 11.5, bank: 0.14, surface: 'asphalt' },
  { x: -148, y: 1.2, z: -556, halfWidth: 11.5, bank: 0.15, surface: 'asphalt' }, // North apex fountain jump
  { x: -202, y: 1.0, z: -524, halfWidth: 11.5, bank: 0.14, surface: 'asphalt' }, // Past Hotel Indonesia Kempinski
  { x: -218, y: 0.5, z: -462, halfWidth: 12.0, bank: 0.08, surface: 'asphalt' },

  // S4 — Sudirman Southbound Slalom (Jalur Sepeda green boost strip + MRT canopies)
  { x: -208, y: 0.2, z: -376, halfWidth: 12.0, bank: -0.04, surface: 'asphalt' },
  { x: -180, y: 0.4, z: -294, halfWidth: 12.0, bank: 0.04, surface: 'asphalt' },
  { x: -174, y: 2.0, z: -212, halfWidth: 11.2, bank: 0.08, surface: 'bridge' }, // Climbing Semanggi approach

  // S5 — Simpang Susun Semanggi RGB Sky-Loop (+9.4m elevated flyover + barrel-roll jump!)
  { x: -134, y: 5.8, z: -158, halfWidth: 10.6, bank: 0.12, surface: 'bridge' },
  { x: -72, y: 8.8, z: -136, halfWidth: 10.6, bank: 0.09, surface: 'bridge' },
  { x: -10, y: 9.4, z: -142, halfWidth: 10.6, bank: 0.04, surface: 'bridge' }, // Flyover deck crossing S1/S2
  { x: 64, y: 8.4, z: -130, halfWidth: 10.6, bank: -0.10, surface: 'bridge' },
  { x: 126, y: 4.8, z: -84, halfWidth: 11.0, bank: -0.11, surface: 'bridge' },
  { x: 154, y: 1.4, z: -18, halfWidth: 11.5, bank: -0.04, surface: 'asphalt' },

  // S6 — Senayan / GBK & Patung Pemuda ("Pizza Man")
  { x: 162, y: 0.4, z: 60, halfWidth: 11.6, bank: 0.04, surface: 'asphalt' }, // GBK Stadion Utama vista
  { x: 146, y: 0.2, z: 138, halfWidth: 11.0, bank: -0.08, surface: 'asphalt' }, // fX Sudirman sweep
  { x: 104, y: 0.0, z: 196, halfWidth: 10.6, bank: 0.08, surface: 'asphalt' }, // Patung Pemuda chicane

  // S7 — Sisingamangaraja MRT Portal & CSW Glowing Disc (echo tunnel + elevated viaduct)
  { x: 84, y: -2.4, z: 262, halfWidth: 9.8, bank: 0.0, surface: 'tunnel' }, // MRT tunnel portal entry
  { x: 70, y: -2.2, z: 326, halfWidth: 10.0, bank: 0.06, surface: 'tunnel' }, // Tunnel exit climbing to CSW
  { x: 32, y: 1.6, z: 374, halfWidth: 10.6, bank: 0.11, surface: 'asphalt' }, // Under CSW-ASEAN glowing disc

  // S8 — Blok M Neon Gauntlet (M Bloc Space, Little Tokyo Melawai, Gultik Mahakam)
  { x: -30, y: 0.8, z: 382, halfWidth: 9.8, bank: 0.11, surface: 'cobble' }, // M Bloc Space courtyard
  { x: -78, y: 0.4, z: 336, halfWidth: 9.6, bank: 0.12, surface: 'asphalt' }, // Little Tokyo Melawai
  { x: -86, y: 0.2, z: 270, halfWidth: 9.8, bank: 0.08, surface: 'asphalt' }, // Gultik Mahakam curb

  // S9 — Senopati / District 8 Final Dash (valet mega-jump to SCBD Finish!)
  { x: -58, y: 0.4, z: 196, halfWidth: 10.6, bank: -0.06, surface: 'asphalt' }, // Jl. Senopati bistros
  { x: -18, y: 0.6, z: 126, halfWidth: 11.0, bank: 0.04, surface: 'asphalt' }, // District 8 / Treasury Tower
  { x: 0, y: 0.2, z: 62, halfWidth: 11.2, bank: 0.0, surface: 'asphalt' }, // ASHTA valet mega-jump
];

export const JAKARTA_BASE: CircuitDef = {
  id: 'jakarta-scbd',
  name: 'SCBD – Sudirman – HI – Blok M',
  city: 'Jakarta',
  cityId: 'jakarta',
  tagline: 'Terobos Busway, Lompati Bundaran HI, Gaspol di Semanggi RGB!',
  defaultWeather: 'dusk',
  laps: 2,
  lengthMeters: 2331,
  controlPoints: CONTROL_POINTS,
  sectors: [
    {
      index: 0,
      name: 'SCBD · Bursa Efek',
      subtitle: 'Pacific Place · Equity Tower · IDX · The Energy',
      sStart: 0,
      sEnd: 225,
      landmark: 'Pacific Place & Equity Tower',
    },
    {
      index: 1,
      name: 'Jl. Sudirman · Karet',
      subtitle: 'Jalur Busway TransJakarta · JPO Phinisi Oranye',
      sStart: 225,
      sEnd: 480,
      landmark: 'JPO Phinisi Karet Sudirman',
    },
    {
      index: 2,
      name: 'Bundaran HI',
      subtitle: 'Halte Astra · Patung Selamat Datang · Kempinski',
      sStart: 480,
      sEnd: 745,
      landmark: 'Patung Selamat Datang',
    },
    {
      index: 3,
      name: 'Dukuh Atas · Setiabudi',
      subtitle: 'Jalur Sepeda Boost · Kanopi MRT · RPPJ Hijau',
      sStart: 745,
      sEnd: 995,
      landmark: 'Jalur Sepeda Sudirman',
    },
    {
      index: 4,
      name: 'Simpang Semanggi',
      subtitle: 'Flyover +9.4m LED RGBW · Sky-Loop Barrel Roll',
      sStart: 995,
      sEnd: 1415,
      landmark: 'Simpang Susun Semanggi',
    },
    {
      index: 5,
      name: 'Senayan · GBK',
      subtitle: 'Stadion Utama GBK · fX Sudirman · Patung Pemuda',
      sStart: 1415,
      sEnd: 1685,
      landmark: 'GBK & Patung Pemuda',
    },
    {
      index: 6,
      name: 'ASEAN · CSW',
      subtitle: 'Terowongan MRT Sisingamangaraja · Skybridge CSW',
      sStart: 1685,
      sEnd: 1885,
      landmark: 'CSW–ASEAN Glowing Disc',
    },
    {
      index: 7,
      name: 'Blok M · Melawai',
      subtitle: 'M Bloc Space · Little Tokyo Melawai · Gultik Mahakam',
      sStart: 1885,
      sEnd: 2095,
      landmark: 'Little Tokyo & Gultik Mahakam',
    },
    {
      index: 8,
      name: 'Senopati · District 8',
      subtitle: 'Treasury Tower · ASHTA Valet Mega-Jump',
      sStart: 2095,
      sEnd: 2331,
      landmark: 'ASHTA District 8',
    },
  ],
  ramps: [
    {
      id: 'jkt-ramp-ashta-cut',
      s: 165,
      x: -7.0,
      width: 5.5,
      length: 14,
      height: 2.3,
      kind: 'shortcut',
      label: 'ASHTA TERRACE CUT',
    },
    {
      id: 'jkt-ramp-phinisi',
      s: 360,
      x: 5.5,
      width: 6.2,
      length: 16,
      height: 3.1,
      kind: 'kicker',
      label: 'LOMPATAN JPO PHINISI',
    },
    {
      id: 'jkt-ramp-hi-fountain',
      s: 615,
      x: -6.5,
      width: 6.8,
      length: 18,
      height: 3.8,
      kind: 'mega',
      label: 'LOMPATI BUNDARAN HI!',
    },
    {
      id: 'jkt-ramp-semanggi-barrel',
      s: 1185,
      x: 0.0,
      width: 7.4,
      length: 18,
      height: 3.6,
      kind: 'barrel',
      label: 'SEMANGGI BARREL ROLL',
      bankAngle: 0.42,
    },
    {
      id: 'jkt-ramp-gbk-apron',
      s: 1585,
      x: 6.0,
      width: 6.0,
      length: 15,
      height: 2.6,
      kind: 'shortcut',
      label: 'GBK PLAZA JUMP',
    },
    {
      id: 'jkt-ramp-csw-viaduct',
      s: 1835,
      x: -5.0,
      width: 5.8,
      length: 16,
      height: 2.9,
      kind: 'barrel',
      label: 'CSW VIADUCT SPIN',
      bankAngle: -0.38,
    },
    {
      id: 'jkt-ramp-valet-finish',
      s: 2262,
      x: 0.0,
      width: 8.0,
      length: 18,
      height: 3.4,
      kind: 'mega',
      label: 'SCBD PHOTO FINISH!',
    },
  ],
  boostPads: [
    { id: 'jkt-pad-scbd-launch', s: 95, x: 0.0, tier: 'sacred', width: 5.0, length: 12, label: 'SCBD LAUNCH' },
    { id: 'jkt-pad-busway-1', s: 285, x: -5.5, tier: 'sacred', width: 4.5, length: 14, label: 'BUSWAY EXPRESS' },
    { id: 'jkt-pad-busway-2', s: 445, x: -5.5, tier: 'blue', width: 4.5, length: 14, label: 'GASPOL PHINISI' },
    { id: 'jkt-pad-hi-exit', s: 735, x: 2.5, tier: 'sacred', width: 5.2, length: 12 },
    { id: 'jkt-pad-sepeda', s: 925, x: 7.2, tier: 'sacred', width: 4.2, length: 14, label: 'JALUR SEPEDA TURBO' },
    { id: 'jkt-pad-semanggi-blue', s: 1185, x: 0.0, tier: 'blue', width: 6.0, length: 16, label: 'SEMANGGI BLUE FIRE' },
    { id: 'jkt-pad-semanggi-drop', s: 1410, x: -2.0, tier: 'sacred', width: 5.2, length: 12 },
    { id: 'jkt-pad-mrt-tunnel', s: 1805, x: 0.0, tier: 'blue', width: 5.4, length: 14, label: 'MRT RATANGGA BOOST' },
    { id: 'jkt-pad-mbloc-cut', s: 2005, x: -5.0, tier: 'sacred', width: 4.6, length: 12 },
    { id: 'jkt-pad-senopati', s: 2225, x: 1.5, tier: 'blue', width: 5.5, length: 14, label: 'SENOPATI SPRINT' },
  ],
  itemBoxes: [
    { id: 'jkt-box-1', s: 215, lanes: [-6, -2, 2, 6] },
    { id: 'jkt-box-2', s: 525, lanes: [-6.5, -2.2, 2.2, 6.5] },
    { id: 'jkt-box-3', s: 880, lanes: [-6, -2, 2, 6] },
    { id: 'jkt-box-4', s: 1320, lanes: [-5.5, 0, 5.5] },
    { id: 'jkt-box-5', s: 1680, lanes: [-6, -2, 2, 6] },
    { id: 'jkt-box-6', s: 2050, lanes: [-5, 0, 5] },
  ],
  tokens: [
    { id: 'jkt-tok-1', s: 125, x: 3.5, count: 5, spacing: 8 },
    { id: 'jkt-tok-2', s: 365, x: 5.5, count: 5, spacing: 7, arcHeight: 3.6 },
    { id: 'jkt-tok-3', s: 625, x: -6.5, count: 6, spacing: 7, arcHeight: 4.4 },
    { id: 'jkt-tok-4', s: 940, x: 7.2, count: 5, spacing: 9 },
    { id: 'jkt-tok-5', s: 1255, x: 0.0, count: 6, spacing: 7, arcHeight: 4.2 },
    { id: 'jkt-tok-6', s: 1790, x: 0.0, count: 5, spacing: 8 },
    { id: 'jkt-tok-7', s: 2110, x: 4.5, count: 5, spacing: 7 },
  ],
  destructibles: [
    { id: 'jkt-dest-scbd-cones', s: 150, x: -7.5, kind: 'cones', count: 6, spreadX: 3.0, spreadS: 16 },
    { id: 'jkt-dest-ashta-planters', s: 185, x: -6.5, kind: 'planters', count: 5, spreadX: 3.5, spreadS: 14 },
    { id: 'jkt-dest-kempinski-planters', s: 685, x: 7.5, kind: 'planters', count: 6, spreadX: 3.0, spreadS: 20 },
    { id: 'jkt-dest-sepeda-planters', s: 905, x: 7.5, kind: 'planters', count: 7, spreadX: 2.5, spreadS: 24 },
    { id: 'jkt-dest-semanggi-barriers', s: 1120, x: -5.5, kind: 'galian-barriers', count: 5, spreadX: 3.2, spreadS: 16 },
    { id: 'jkt-dest-gbk-barriers', s: 1595, x: 6.5, kind: 'cones', count: 6, spreadX: 3.5, spreadS: 18 },
    { id: 'jkt-dest-mbloc-tables', s: 1985, x: -5.5, kind: 'cafe-tables', count: 6, spreadX: 3.2, spreadS: 18 },
    { id: 'jkt-dest-gultik-stools', s: 2125, x: 5.5, kind: 'gultik-stools', count: 10, spreadX: 3.8, spreadS: 22 },
    { id: 'jkt-dest-senopati-tables', s: 2200, x: -6.0, kind: 'cafe-tables', count: 5, spreadX: 3.0, spreadS: 15 },
  ],
  hazards: [
    { id: 'jkt-haz-busway-puddle', s: 335, x: -4.5, kind: 'flood-puddle', width: 5.0, length: 12, label: 'Genangan Sudirman' },
    { id: 'jkt-haz-pak-ogah-hi', s: 760, x: -3.5, kind: 'pak-ogah', width: 2.4, length: 2.4, label: 'Pak Ogah Putaran' },
    { id: 'jkt-haz-galian-pothole', s: 995, x: -2.0, kind: 'pothole', width: 3.6, length: 4.5, label: 'Galian Kabel Sudirman' },
    { id: 'jkt-haz-gbk-bump', s: 1545, x: 0.0, kind: 'polisi-tidur', width: 14.0, length: 2.4, label: 'Polisi Tidur Senayan' },
    { id: 'jkt-haz-mrt-puddle', s: 1845, x: 3.2, kind: 'flood-puddle', width: 4.8, length: 10, label: 'Genangan Portal MRT' },
    { id: 'jkt-haz-blokm-angkot', s: 2085, x: -4.2, kind: 'angkot-ngetem', width: 2.5, length: 5.5, label: 'Mikrolet Ngetem Blok M' },
  ],
  tunnels: [
    {
      id: 'jkt-tun-semanggi-under',
      sStart: 118,
      sEnd: 168,
      name: 'Kolong Flyover Semanggi',
      ceilingHeight: 9.0,
    },
    {
      id: 'jkt-tun-mrt-portal',
      sStart: 1705,
      sEnd: 1815,
      name: 'Terowongan MRT Sisingamangaraja',
      ceilingHeight: 6.2,
    },
  ],
  // 2 laps (~4,736 m) target arcade medals:
  // Bronze ~2:12, Silver ~1:58, Gold ~1:46, Gacor ~1:36
  medalTimesMs: {
    bronze: 132_000,
    silver: 118_000,
    gold: 106_000,
    gacor: 96_000,
  },
  palette: {
    skyTop: '#243B6B',
    skyMid: '#C87868',
    skyHorizon: '#F9C482',
    fogColor: '#E8B892',
    fogNear: 145,
    fogFar: 680,
    sunColor: '#FFD49E',
    ambientColor: '#9DB8E0',
    shadowTint: '#343A52',
    asphalt: '#2C3038',
    curbA: '#F2C94C',
    curbB: '#1F232B',
    accentNeon: '#FF5C2B',
    secondaryNeon: '#00E5FF',
  },
  cardImage: '/assets/art/card-jakarta.jpg',
  skyImage: '/assets/art/sky-jakarta.jpg',
};
export const JAKARTA_SCBD_CIRCUIT = geographicCircuit(JAKARTA_BASE);
