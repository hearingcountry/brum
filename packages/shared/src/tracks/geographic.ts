import type { CircuitDef, TrackControlPoint } from '../types.js';
import { measureControlPointsLength } from '../spline.js';
import jakarta from './jkt-line.js';
import surabaya from './sby-line.js';

export function geographicCircuit(base: CircuitDef): CircuitDef {
  const j = base.cityId === 'jakarta';
  // Leave room for the entire grid beyond the Praban junction in Surabaya.
  const track = j ? jakarta.track : [...surabaya.track.slice(25), ...surabaya.track.slice(0, 25)];
  // Smooth sharp junctions locally without stretching the map or its footprint.
  const controlPoints = track.map((_, i): TrackControlPoint => {
    const axis = (k: number) => [1, 4, 6, 4, 1].reduce((sum, w, t) =>
      sum + w * track[(i + t - 2 + track.length) % track.length]![k]!, 0) / 16;
    return { x: axis(0), z: axis(1), y: 0, bank: 0, halfWidth: 7.5, surface: 'asphalt' };
  });
  const lengthMeters = measureControlPointsLength(controlPoints);
  const ratio = lengthMeters / base.lengthMeters;
  const marks: [number, string][] = j ? [
    [0, 'SCBD Northway'], [150, 'Equity Tower'], [295, 'Bursa Efek'],
    [485, 'SCBD Southway'], [595, 'Pacific Place'], [778, 'SCBD Eastway'],
    [1008, 'SCBD Westway'], [1271, 'Southway · Tulodong'], [1576, 'Northway · SCBD'],
  ] : [
    [0, 'Siola · Tunjungan'], [200, 'Jl. Tunjungan'], [560, 'Tunjungan Plaza'],
    [765, 'Jl. Gubernur Suryo'], [1000, 'Gedung Grahadi'], [1321, 'Jl. Yos Sudarso'],
    [1741, 'Jl. Walikota Mustajab'], [2098, 'Genteng Besar'], [2260, 'Genteng Kali'],
  ];
  const at = (i: number) => (marks[i]?.[0] ?? (j ? 1895 : 3357)) * lengthMeters / (j ? 1895 : 3357);
  const scale = <T extends { s: number }>(v: T) => ({ ...v, s: v.s * ratio });
  const lane = (x: number) => Math.max(-5, Math.min(5, x * 0.65));
  const place = <T extends { s: number; x: number }>(v: T) => ({ ...scale(v), x: lane(v.x) });
  const time = (ms: number) => Math.round(ms * ratio * 1.12);
  const m = base.medalTimesMs;
  return {
    ...base, lengthMeters, controlPoints,
    name: j ? 'SCBD · Four Ways' : 'Tunjungan · Genteng Kali',
    tagline: j ? 'Northway – Southway – Eastway – Westway' : 'Siola – Grahadi – Yos Sudarso – Genteng Kali',
    sectors: marks.map(([, name], index) => ({ index, name, landmark: name, subtitle: name,
      sStart: at(index), sEnd: at(index + 1) })),
    tunnels: [],
    ramps: base.ramps.map(v => ({ ...place(v), width: Math.min(v.width, 5), x: lane(v.x) * 0.8, label: 'Ramp' })),
    boostPads: base.boostPads.map(v => ({ ...place(v), label: 'Boost' })),
    tokens: base.tokens.map(place),
    itemBoxes: base.itemBoxes.map(v => ({ ...scale(v), lanes: v.lanes.map(lane) })),
    destructibles: base.destructibles.map(place),
    hazards: base.hazards.map(v => ({ ...place(v), label: v.kind.replaceAll('-', ' ') })),
    medalTimesMs: { bronze: time(m.bronze), silver: time(m.silver), gold: time(m.gold), gacor: time(m.gacor) },
  };
}
