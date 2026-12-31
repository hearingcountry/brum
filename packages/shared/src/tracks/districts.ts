import type { CircuitDef } from '../types.js';
import { geographicCircuit } from './geographic.js';
import { SURABAYA_BASE } from './surabaya-tunjungan.js';

// Malang and Yogyakarta reuse one item / hazard layout, rescaled to each lap.
const sky = (colors: Partial<CircuitDef['palette']>) => ({ ...SURABAYA_BASE.palette, ...colors });
export const KAYUTANGAN_CIRCUIT: CircuitDef = geographicCircuit({
  ...SURABAYA_BASE, id: 'malang-kayutangan', city: 'Malang', cityId: 'malang', defaultWeather: 'dusk',
  cardImage: '/assets/art/card-kayutangan.jpg',
  palette: sky({ skyTop: '#3B5B92', skyMid: '#E09A7E', skyHorizon: '#FFD29A', fogColor: '#E4B99A',
    sunColor: '#FFC98A', ambientColor: '#BFC4E6', shadowTint: '#4A3B45' }),
});

export const VETERAN_CIRCUIT: CircuitDef = geographicCircuit({
  ...SURABAYA_BASE, id: 'malang-veteran', city: 'Malang', cityId: 'malang', defaultWeather: 'heat42',
  cardImage: '/assets/art/card-veteran.jpg',
});

export const MALANG_VET_KYT_CIRCUIT: CircuitDef = geographicCircuit({
  ...SURABAYA_BASE, id: 'malang-vet-kyt', city: 'Malang', cityId: 'malang', defaultWeather: 'dusk',
  cardImage: '/assets/art/card-kayutangan.jpg',
  palette: sky({ skyTop: '#3B5B92', skyMid: '#E09A7E', skyHorizon: '#FFD29A', fogColor: '#E4B99A',
    sunColor: '#FFC98A', ambientColor: '#BFC4E6', shadowTint: '#4A3B45' }),
});

export const JAKARTA_SCBD_HI_CIRCUIT: CircuitDef = geographicCircuit({
  ...SURABAYA_BASE, id: 'jakarta-scbd-hi', city: 'Jakarta', cityId: 'jakarta', defaultWeather: 'dusk',
  cardImage: '/assets/art/card-jakarta.jpg',
  skyImage: '/assets/art/sky-jakarta.jpg',
});

export const MALIOBORO_CIRCUIT: CircuitDef = geographicCircuit({
  ...SURABAYA_BASE, id: 'jogja-malioboro', city: 'Yogyakarta', cityId: 'jogja', defaultWeather: 'dusk',
  cardImage: '/assets/art/card-malioboro.jpg',
  palette: sky({ skyTop: '#2C3A66', skyMid: '#9A7090', skyHorizon: '#F4A976', fogColor: '#C79A8E',
    sunColor: '#FFB57A', ambientColor: '#A7B0DA', shadowTint: '#3A3350' }),
});
