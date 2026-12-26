import type { CircuitDef, TrackControlPoint } from '../types.js';
import hiLine from './hi-line.js';
import { TrackSpline, measureControlPointsLength } from '../spline.js';
import jakarta from './jkt-line.js';
import surabaya from './sby-line.js';

export function geographicCircuit(base: CircuitDef): CircuitDef {
  const j = base.cityId === 'jakarta';
  // Leave room for the entire grid beyond the Praban junction in Surabaya.
  const hi = base.id === 'jakarta-hi';
  const track = hi ? [...hiLine.track.slice(24), ...hiLine.track.slice(0,24)] : j ? jakarta.track : [...surabaya.track.slice(25), ...surabaya.track.slice(0, 25)];
  // Smooth sharp junctions locally without stretching the map or its footprint.
  const controlPoints = track.map((_, i): TrackControlPoint => {
    const axis = (k: number) => [1, 4, 6, 4, 1].reduce((sum, w, t) =>
      sum + w * track[(i + t - 2 + track.length) % track.length]![k]!, 0) / 16;
    return { x: axis(0), z: axis(1), y: 0, bank: 0, halfWidth: 7.5, surface: 'asphalt' };
  });
  const lengthMeters = measureControlPointsLength(controlPoints);
  const ratio = lengthMeters / base.lengthMeters;
  const marks: [number, string][] = hi ? [
    [0,'Sudirman'], [212,'Hotel Indonesia'], [310,'Selamat Datang'],
    [425,'Thamrin Utara'], [730,'Hairpin Thamrin'], [860,'Thamrin Selatan'],
    [1190,'Bundaran HI'], [1330,'Imam Bonjol'], [1490,'Dukuh Atas'],
  ] : j ? [
    [0, 'SCBD Northway'], [150, 'Equity Tower'], [295, 'Bursa Efek'],
    [485, 'SCBD Southway'], [595, 'Pacific Place'], [778, 'SCBD Eastway'],
    [1008, 'SCBD Westway'], [1271, 'Southway · Tulodong'], [1576, 'Northway · SCBD'],
  ] : [
    [0, 'Siola · Tunjungan'], [200, 'Jl. Tunjungan'], [560, 'Tunjungan Plaza'],
    [765, 'Jl. Gubernur Suryo'], [1000, 'Gedung Grahadi'], [1321, 'Jl. Yos Sudarso'],
    [1741, 'Jl. Walikota Mustajab'], [2098, 'Genteng Besar'], [2260, 'Genteng Kali'],
  ];
  const at = (i: number) => (marks[i]?.[0] ?? (hi ? 1834 : j ? 1895 : 3357)) * lengthMeters / (hi ? 1834 : j ? 1895 : 3357);
  const scale = <T extends { s: number }>(v: T) => ({ ...v, s: v.s * ratio });
  const lane = (x: number) => Math.max(-5, Math.min(5, x * 0.65));
  const place = <T extends { s: number; x: number }>(v: T) => ({ ...scale(v), x: lane(v.x) });
  const time = (ms: number) => Math.round(ms * ratio * 1.12);
  const m = base.medalTimesMs;
  const circuit: CircuitDef = {
    ...base, lengthMeters, controlPoints,
    name: hi ? 'Bundaran HI · Sudirman' : j ? 'SCBD · Four Ways' : 'Tunjungan · Genteng Kali',
    tagline: hi ? 'Hotel Indonesia – Selamat Datang – Thamrin' : j ? 'Northway – Southway – Eastway – Westway' : 'Siola – Grahadi – Yos Sudarso – Genteng Kali',
    sectors: marks.map(([, name], index) => ({ index, name, landmark: name, subtitle: name,
      sStart: at(index), sEnd: at(index + 1) })),
    tunnels: [],
    ramps: base.ramps.map(v => ({ ...place(v), width: Math.min(v.width, 5), x: lane(v.x) * 0.8, label: 'Ramp' })),
    boostPads: base.boostPads.map(v => ({ ...place(v), label: 'Boost' })),
    tokens: base.tokens.map(place),
    itemBoxes: base.itemBoxes.map(v => ({ ...scale(v), lanes: v.lanes.map(lane) })),
    destructibles: base.destructibles.map(place).filter(v=>!hi || v.s > 450),
    hazards: base.hazards.map(v => ({ ...place(v), label: v.kind.replaceAll('-', ' ') })),
    medalTimesMs: { bronze: time(m.bronze), silver: time(m.silver), gold: time(m.gold), gacor: time(m.gacor) },
  };
  // Reserve a straight approach and a full landing / braking zone. Never
  // move a speed feature to an unsafe fallback if no suitable gap remains.
  const spline = new TrackSpline(circuit);
  const occupied: number[] = [];
  const placeStraight = (clear: number) => {
    for (let s = 85; s + clear < spline.length - 35; s += 10) {
      if (occupied.some(other => Math.abs(other-s)<250)) continue;
      const a = spline.sample(s).tangent;
      let straight = true;
      for (let d=-35; d<=clear; d+=5) {
        const b = spline.sample(s+d).tangent;
        if (a.x*b.x + a.z*b.z < Math.cos(12*Math.PI/180)) { straight=false; break; }
      }
      if (straight) { occupied.push(s); return s; }
    }
    return null;
  };
  const launch = hi ? null : placeStraight(205);
  const ramp = circuit.ramps.find(v=>v.id==='jkt-ramp-hi-fountain') ?? circuit.ramps[0];
  circuit.ramps = launch === null || !ramp ? [] : [{...ramp,s:launch,x:-3.8,width:3.8,length:14,height:2.1}];
  circuit.boostPads = circuit.boostPads.flatMap((pad,i)=>{
    const s=placeStraight(170);
    return s===null ? [] : [{...pad,s,x:i%2?3.4:-3.4,width:3.6,length:10}];
  });
  return circuit;
}
