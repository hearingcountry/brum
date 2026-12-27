import { geographicCircuit } from './geographic.js';
import type { CircuitDef, TrackControlPoint } from '../types.js';

/**
 * Surabaya: Tunjungan Romansa GP (~2,360 m, 9 authentic sectors).
 *
 * Coordinate convention: +X = East, -Z = North, +Z = South, +Y = Up.
 * Start/Finish is at (0, 0, 0) beneath Siola Skybridge heading South (+Z) down Jl. Tunjungan.
 * Clean non-self-intersecting heritage loop featuring subterranean Alun-Alun Surabaya tunnel (-3.2m)
 * and elevated crimson Jembatan Merah bridge (+4.8m) over Kalimas River.
 */
const CONTROL_POINTS: TrackControlPoint[] = [
  // S1 — Tunjungan Romansa Straight (Gedung Siola, Skybridge, Art Deco shophouses, Hotel Majapahit)
  { x: 0, y: 0.0, z: 0, halfWidth: 10.6, bank: 0.0, surface: 'asphalt' },
  { x: 0, y: 0.0, z: 105, halfWidth: 10.6, bank: 0.0, surface: 'asphalt' },
  { x: 8, y: 0.0, z: 210, halfWidth: 10.8, bank: 0.03, surface: 'asphalt' }, // Hotel Majapahit Merah-Putih

  // S2 — Tunjungan Plaza Glass Canyon & Rawon Setan Sweeper
  { x: 28, y: 0.2, z: 312, halfWidth: 11.2, bank: 0.09, surface: 'asphalt' }, // TP 1-6 glass towers
  { x: 84, y: 0.2, z: 388, halfWidth: 11.4, bank: 0.13, surface: 'asphalt' }, // Rawon Setan sweeper
  { x: 172, y: 0.0, z: 422, halfWidth: 11.6, bank: 0.04, surface: 'asphalt' },

  // S3 — Grahadi, Balai Pemuda & Zangrandi (Alun-Alun subterranean tunnel + boost!)
  { x: 268, y: -1.2, z: 422, halfWidth: 10.6, bank: 0.0, surface: 'tunnel' }, // Gedung Negara Grahadi -> Tunnel dive
  { x: 362, y: -3.2, z: 412, halfWidth: 10.2, bank: 0.05, surface: 'tunnel' }, // Alun-Alun subterranean gallery
  { x: 450, y: -0.4, z: 378, halfWidth: 11.2, bank: 0.09, surface: 'asphalt' }, // Balai Pemuda dome & Zangrandi

  // S4 — Bambu Runcing & Tabebuya Blvd (5 bamboo spears jump + pink/yellow Tabebuya petals!)
  { x: 522, y: 0.6, z: 312, halfWidth: 12.4, bank: 0.12, surface: 'asphalt' }, // Monumen Bambu Runcing
  { x: 554, y: 0.8, z: 218, halfWidth: 12.4, bank: 0.14, surface: 'asphalt' }, // Tabebuya blossom bowl
  { x: 532, y: 0.5, z: 120, halfWidth: 12.0, bank: 0.12, surface: 'asphalt' }, // Patung Jenderal Sudirman sweep

  // S5 — Kalimas: Monkasel & Suro-Boyo Park (skatepark barrel-roll ramp through shark water jet!)
  { x: 478, y: 0.2, z: 28, halfWidth: 11.5, bank: -0.05, surface: 'asphalt' }, // Monkasel KRI Pasopati submarine
  { x: 450, y: 0.0, z: -76, halfWidth: 11.5, bank: 0.04, surface: 'asphalt' }, // Suroboyo Skatepark & Suro-Boyo
  { x: 432, y: 0.8, z: -180, halfWidth: 11.0, bank: 0.09, surface: 'asphalt' }, // Kalimas / Kembang Jepun lanterns

  // S6 — Jembatan Merah Crossing (crimson steel bridge over Kalimas River, +4.8m!)
  { x: 378, y: 3.1, z: -256, halfWidth: 9.8, bank: 0.06, surface: 'bridge' }, // Bridge east ramp
  { x: 286, y: 4.8, z: -290, halfWidth: 9.6, bank: 0.0, surface: 'bridge' }, // Jembatan Merah crest (+4.8m)
  { x: 186, y: 3.2, z: -296, halfWidth: 10.2, bank: -0.04, surface: 'bridge' }, // Gedung Internatio descent

  // S7 — Tugu Pahlawan Heroic Sweep (41m fluted monument + Museum 10 Nopember pyramid mega-ramp!)
  { x: 88, y: 1.5, z: -296, halfWidth: 11.6, bank: 0.06, surface: 'asphalt' }, // Open hero sightline
  { x: -16, y: 1.8, z: -290, halfWidth: 12.0, bank: 0.10, surface: 'asphalt' }, // Tugu Pahlawan & Museum pyramid
  { x: -112, y: 1.2, z: -246, halfWidth: 11.4, bank: 0.11, surface: 'asphalt' }, // Kantor Gubernur Jatim

  // S8 — Kranggan Street-Food Chicane (Es Degan, Lontong Balap, Pentol + Angkot Lyn ngetem!)
  { x: -160, y: 0.6, z: -172, halfWidth: 9.8, bank: 0.09, surface: 'cobble' }, // Jl. Kramat Gantung entry
  { x: -138, y: 0.3, z: -102, halfWidth: 9.6, bank: -0.08, surface: 'cobble' }, // Kranggan street-food chicane
  { x: -78, y: 0.2, z: -72, halfWidth: 10.0, bank: 0.08, surface: 'cobble' }, // Lontong Balap Pak Gendut bend

  // S9 — Siola Corner & Final Dash (curved colonial arcade back under Siola Skybridge!)
  { x: -26, y: 0.1, z: -58, halfWidth: 10.4, bank: -0.10, surface: 'asphalt' }, // Siola curved corner apex
  { x: -4, y: 0.0, z: -32, halfWidth: 10.6, bank: -0.03, surface: 'asphalt' }, // Sprint under Siola Skybridge
];

export const SURABAYA_BASE: CircuitDef = {
  id: 'surabaya-tunjungan',
  name: 'Tunjungan Romansa GP',
  city: 'Surabaya',
  cityId: 'surabaya',
  tagline: 'Drift di Bawah Tabebuya, Terbang di Suro-Boyo, Gaspol di Jembatan Merah!',
  defaultWeather: 'heat42',
  laps: 2,
  lengthMeters: 2368,
  controlPoints: CONTROL_POINTS,
  sectors: [
    {
      index: 0,
      name: 'Jl. Tunjungan',
      subtitle: 'Gedung Siola · Skybridge · Ruko Art Deco · Hotel Majapahit',
      sStart: 0,
      sEnd: 265,
      landmark: 'Gedung Siola & Hotel Majapahit',
    },
    {
      index: 1,
      name: 'Tunjungan Plaza',
      subtitle: 'Tunjungan Plaza 1–6 · Tikungan Rawon Setan',
      sStart: 265,
      sEnd: 560,
      landmark: 'Tunjungan Plaza & Rawon Setan',
    },
    {
      index: 2,
      name: 'Jl. Gubernur Suryo',
      subtitle: 'Terowongan Alun-Alun Surabaya · Kubah Balai Pemuda',
      sStart: 560,
      sEnd: 840,
      landmark: 'Alun-Alun & Balai Pemuda',
    },
    {
      index: 3,
      name: 'Jl. Panglima Sudirman',
      subtitle: '5 Bambu Runcing · Sakura Tabebuya · Jl. Panglima Sudirman',
      sStart: 840,
      sEnd: 1145,
      landmark: 'Monumen Bambu Runcing',
    },
    {
      index: 4,
      name: 'Pemuda · Monkasel',
      subtitle: 'KRI Pasopati · Skatepark Kalimas · Patung Suro & Boyo',
      sStart: 1145,
      sEnd: 1455,
      landmark: 'Monkasel & Suro-Boyo',
    },
    {
      index: 5,
      name: 'Kota Lama · Jembatan Merah',
      subtitle: 'Kembang Jepun · Jembatan Merah +4.8m · Gedung Internatio',
      sStart: 1455,
      sEnd: 1755,
      landmark: 'Jembatan Merah',
    },
    {
      index: 6,
      name: 'Jl. Pahlawan',
      subtitle: 'Monumen 41m · Piramida Museum 10 Nopember',
      sStart: 1755,
      sEnd: 2055,
      landmark: 'Tugu Pahlawan',
    },
    {
      index: 7,
      name: 'Kranggan',
      subtitle: 'Es Degan · Lontong Balap · Pentol · Angkot Lyn Ngetem',
      sStart: 2055,
      sEnd: 2245,
      landmark: 'Kuliner Kranggan',
    },
    {
      index: 8,
      name: 'Siola · Tunjungan',
      subtitle: 'Tikungan Gedung Siola · Finish Skybridge Tunjungan',
      sStart: 2245,
      sEnd: 2368,
      landmark: 'Museum Surabaya Siola',
    },
  ],
  ramps: [
    {
      id: 'sby-ramp-pasar-cut',
      s: 145,
      x: 6.2,
      width: 5.4,
      length: 14,
      height: 2.2,
      kind: 'shortcut',
      label: 'ARCADE PASAR TUNJUNGAN',
    },
    {
      id: 'sby-ramp-alun-exit',
      s: 760,
      x: 0.0,
      width: 6.8,
      length: 16,
      height: 3.1,
      kind: 'kicker',
      label: 'ALUN-ALUN SKY LAUNCH',
    },
    {
      id: 'sby-ramp-bambu-runcing',
      s: 905,
      x: 0.0,
      width: 6.5,
      length: 18,
      height: 3.6,
      kind: 'mega',
      label: 'BAMBU RUNCING AIRTIME!',
    },
    {
      id: 'sby-ramp-suroboyo-barrel',
      s: 1275,
      x: -4.5,
      width: 7.0,
      length: 18,
      height: 3.5,
      kind: 'barrel',
      label: 'SURO-BOYO SHARK ROLL',
      bankAngle: 0.44,
    },
    {
      id: 'sby-ramp-jembatan-rail',
      s: 1585,
      x: 5.2,
      width: 4.8,
      length: 15,
      height: 2.5,
      kind: 'kicker',
      label: 'STUNT JEMBATAN MERAH',
    },
    {
      id: 'sby-ramp-museum-pyramid',
      s: 1845,
      x: -5.5,
      width: 7.6,
      length: 19,
      height: 4.0,
      kind: 'mega',
      label: 'PIRAMIDA 10 NOPEMBER!',
    },
    {
      id: 'sby-ramp-siola-kicker',
      s: 2305,
      x: 0.0,
      width: 6.6,
      length: 14,
      height: 2.4,
      kind: 'kicker',
      label: 'SIOLA FINAL LEAP',
    },
  ],
  boostPads: [
    { id: 'sby-pad-tunjungan', s: 90, x: -4.5, tier: 'sacred', width: 4.8, length: 12, label: 'TUNJUNGAN ROMANSA' },
    { id: 'sby-pad-tp-apex', s: 370, x: -3.0, tier: 'sacred', width: 5.0, length: 12 },
    { id: 'sby-pad-alun-blue', s: 690, x: 0.0, tier: 'blue', width: 5.8, length: 15, label: 'ALUN-ALUN BLUE FIRE' },
    { id: 'sby-pad-tabebuya', s: 1030, x: -4.0, tier: 'sacred', width: 5.5, length: 14, label: 'DRIFT TABEBUYA' },
    { id: 'sby-pad-monkasel', s: 1200, x: 3.5, tier: 'sacred', width: 5.0, length: 12 },
    { id: 'sby-pad-suroboyo-blue', s: 1365, x: 0.0, tier: 'blue', width: 5.6, length: 14, label: 'GASPOL KALIMAS' },
    { id: 'sby-pad-jembatan', s: 1545, x: 0.0, tier: 'sacred', width: 5.2, length: 13, label: 'MERAH MEMBARA' },
    { id: 'sby-pad-tugu-blue', s: 1790, x: -3.5, tier: 'blue', width: 5.8, length: 15, label: 'SEMANGAT PAHLAWAN' },
    { id: 'sby-pad-kranggan', s: 2110, x: 2.5, tier: 'sacred', width: 4.6, length: 12 },
    { id: 'sby-pad-siola-apex', s: 2235, x: -4.5, tier: 'blue', width: 4.8, length: 12, label: 'SIOLA PHOTO FINISH' },
  ],
  itemBoxes: [
    { id: 'sby-box-1', s: 225, lanes: [-5.5, -1.8, 1.8, 5.5] },
    { id: 'sby-box-2', s: 560, lanes: [-6, -2, 2, 6] },
    { id: 'sby-box-3', s: 970, lanes: [-6.5, -2.2, 2.2, 6.5] },
    { id: 'sby-box-4', s: 1395, lanes: [-5.5, 0, 5.5] },
    { id: 'sby-box-5', s: 1745, lanes: [-6, -2, 2, 6] },
    { id: 'sby-box-6', s: 2065, lanes: [-4.8, 0, 4.8] },
  ],
  tokens: [
    { id: 'sby-tok-1', s: 115, x: -4.5, count: 5, spacing: 8 },
    { id: 'sby-tok-2', s: 665, x: 0.0, count: 5, spacing: 8 },
    { id: 'sby-tok-3', s: 915, x: 0.0, count: 6, spacing: 7, arcHeight: 4.2 },
    { id: 'sby-tok-4', s: 1285, x: -4.5, count: 6, spacing: 7, arcHeight: 4.1 },
    { id: 'sby-tok-5', s: 1565, x: 0.0, count: 5, spacing: 9 },
    { id: 'sby-tok-6', s: 1855, x: -5.5, count: 6, spacing: 7, arcHeight: 4.5 },
    { id: 'sby-tok-7', s: 2245, x: -3.5, count: 4, spacing: 8 },
  ],
  destructibles: [
    { id: 'sby-dest-pasar-tables', s: 130, x: -6.2, kind: 'cafe-tables', count: 6, spreadX: 3.0, spreadS: 18 },
    { id: 'sby-dest-rawon-stools', s: 415, x: 6.5, kind: 'gultik-stools', count: 8, spreadX: 3.5, spreadS: 20 },
    { id: 'sby-dest-zangrandi-tables', s: 805, x: 6.0, kind: 'cafe-tables', count: 5, spreadX: 3.0, spreadS: 15 },
    { id: 'sby-dest-tabebuya-planters', s: 1005, x: 7.5, kind: 'planters', count: 6, spreadX: 3.0, spreadS: 22 },
    { id: 'sby-dest-kalimas-bottles', s: 1330, x: 5.5, kind: 'plastic-bottles', count: 7, spreadX: 3.2, spreadS: 18 },
    { id: 'sby-dest-tugu-cones', s: 1920, x: 6.5, kind: 'cones', count: 6, spreadX: 3.2, spreadS: 16 },
    { id: 'sby-dest-kranggan-esdegan', s: 2025, x: -5.0, kind: 'es-degan', count: 10, spreadX: 3.6, spreadS: 22 },
    { id: 'sby-dest-kranggan-stools', s: 2135, x: 4.8, kind: 'gultik-stools', count: 8, spreadX: 3.2, spreadS: 18 },
  ],
  hazards: [
    { id: 'sby-haz-majapahit-bump', s: 200, x: 0.0, kind: 'polisi-tidur', width: 14.0, length: 2.2, label: 'Polisi Tidur Tunjungan' },
    { id: 'sby-haz-rawon-pakogah', s: 455, x: 3.5, kind: 'pak-ogah', width: 2.4, length: 2.4, label: 'Pak Ogah Embong Malang' },
    { id: 'sby-haz-tabebuya-puddle', s: 1095, x: 3.8, kind: 'flood-puddle', width: 5.0, length: 11, label: 'Genangan Air Mancur' },
    { id: 'sby-haz-jembatan-angkot', s: 1515, x: -3.8, kind: 'angkot-ngetem', width: 2.5, length: 5.5, label: 'Angkot Lyn Z Ngetem' },
    { id: 'sby-haz-kranggan-pothole', s: 2045, x: 2.0, kind: 'pothole', width: 3.5, length: 4.2, label: 'Jalan Berlubang Kranggan' },
    { id: 'sby-haz-kranggan-angkot', s: 2150, x: -3.6, kind: 'angkot-ngetem', width: 2.5, length: 5.5, label: 'Wira-Wiri Ngetem' },
  ],
  tunnels: [
    {
      id: 'sby-tun-alun-alun',
      sStart: 602,
      sEnd: 775,
      name: 'Terowongan Alun-Alun Surabaya',
      ceilingHeight: 5.8,
    },
  ],
  // 2 laps (~4,708 m) target arcade medals:
  medalTimesMs: {
    bronze: 130_000,
    silver: 116_000,
    gold: 104_000,
    gacor: 94_000,
  },
  palette: {
    skyTop: '#2B6CB8',
    skyMid: '#7BB6E0',
    skyHorizon: '#FFE6AE',
    fogColor: '#F5D8A8',
    fogNear: 155,
    fogFar: 700,
    sunColor: '#FFF0C4',
    ambientColor: '#DCEBFF',
    shadowTint: '#4A433D',
    asphalt: '#35363C',
    curbA: '#F4F1EA',
    curbB: '#23252C',
    accentNeon: '#F774A8',
    secondaryNeon: '#FFB84C',
  },
  cardImage: '/assets/art/card-surabaya.jpg',
  skyImage: '/assets/art/sky-surabaya.jpg',
};
export const SURABAYA_TUNJUNGAN_CIRCUIT = geographicCircuit(SURABAYA_BASE);
