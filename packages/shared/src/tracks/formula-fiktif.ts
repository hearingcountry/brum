import type { CircuitDef, TrackControlPoint } from '../types.js';
import { measureControlPointsLength } from '../spline.js';
import { SURABAYA_BASE } from './surabaya-tunjungan.js';

// Fictional Formula-style loop (5.3 km, two straights over 1 km). Geometry is the concept in
// scripts/geo/formula.cjs. No OSM data, no real landmarks, no real-city records.
const POINTS: [number, number][] = [
  [0,0],[350,0],[700,0],[1050,0],[1250,0],[1380,45],[1430,150],
  [1370,275],[1230,320],[1090,290],[970,340],[940,470],[1040,590],
  [1160,660],[1180,790],[1100,890],[940,920],[650,920],[350,920],
  [50,920],[-110,920],[-240,860],[-270,740],[-210,610],[-70,520],
  [10,400],[-45,290],[-150,210],[-170,100],[-110,25],
];
const CONTROL_POINTS: TrackControlPoint[] = POINTS.map(([x, z]) =>
  ({ x, y: 0, z, halfWidth: 8, bank: 0, surface: 'asphalt' }));
const LENGTH_M = measureControlPointsLength(CONTROL_POINTS);
// Medals scale with lap length like the geographic circuits (same 1.12 factor). Estimate, not measured.
const medal = (ms: number) => Math.round(ms * LENGTH_M / SURABAYA_BASE.lengthMeters * 1.12);
const SECTOR_MARKS: [number, string][] = [
  [0, 'Lurus Start-Finish'], [1200, 'Kelok Barat'], [2868, 'Lurus Timur'], [3952, 'Kelok Selatan'],
];

export const FORMULA_FIKTIF_CIRCUIT: CircuitDef = {
  id: 'formula-fiktif',
  name: 'Formula Fiktif',
  city: 'Fiktif',
  cityId: 'fiktif',
  tagline: 'Dua lurusan panjang, rem di ujungnya, tanpa peta kota asli.',
  defaultWeather: 'dusk',
  laps: 2,
  lengthMeters: LENGTH_M,
  wallFaceInset: 0.8,
  controlPoints: CONTROL_POINTS,
  sectors: SECTOR_MARKS.map(([sStart, name], index) => ({
    index, name, subtitle: name, landmark: name,
    sStart, sEnd: SECTOR_MARKS[index + 1]?.[0] ?? LENGTH_M,
  })),
  ramps: [],
  boostPads: [],
  itemBoxes: [],
  tokens: [],
  destructibles: [],
  hazards: [],
  tunnels: [],
  medalTimesMs: {
    bronze: medal(SURABAYA_BASE.medalTimesMs.bronze),
    silver: medal(SURABAYA_BASE.medalTimesMs.silver),
    gold: medal(SURABAYA_BASE.medalTimesMs.gold),
    gacor: medal(SURABAYA_BASE.medalTimesMs.gacor),
  },
  // No Formula-specific art yet: reuse the Surabaya sky and card. Replace before a public release.
  palette: SURABAYA_BASE.palette,
  cardImage: '/assets/art/card-surabaya.jpg',
  skyImage: '/assets/art/sky-surabaya.jpg',
};
