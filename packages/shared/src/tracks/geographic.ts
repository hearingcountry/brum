import type { CircuitDef, CircuitId, TrackControlPoint } from '../types.js';
import hiLine from './hi-line.js';
import { TrackSpline } from '../spline.js';
import jakarta from './jkt-line.js';
import surabaya from './sby-line.js';
import kayutangan from './kyt-line.js';
import veteran from './vet-line.js';
import vetkyt from './vetkyt-line.js';
import jkthi from './jkthi-line.js';
import malioboro from './mlb-line.js';

interface District {
  line: { track: number[][] };
  /** Samples to rotate so the grid sits on a straight approach. */
  offset: number;
  /** Lap length in metres that the sector marks were measured against. */
  sourceLength: number;
  /** Optional road half-width override (default 7.5 m). */
  halfWidth?: number;
  /** Medal time multiplier where length alone mispredicts speed (long straights). */
  pace?: number;
  name: string;
  tagline: string;
  marks: [number, string][];
}

// Partial: fictional circuits (formula-fiktif) have no OSM district and skip geographicCircuit().
const DISTRICTS: Partial<Record<CircuitId, District>> = {
  'jakarta-hi': { line: hiLine, offset: 24, sourceLength: 1834,
    name: 'Bundaran HI · Sudirman', tagline: 'Hotel Indonesia – Selamat Datang – Thamrin', marks: [
      [0,'Sudirman'], [212,'Hotel Indonesia'], [310,'Selamat Datang'],
      [425,'Thamrin Utara'], [730,'Hairpin Thamrin'], [860,'Thamrin Selatan'],
      [1190,'Bundaran HI'], [1330,'Imam Bonjol'], [1490,'Dukuh Atas'],
    ] },
  'jakarta-scbd': { line: jakarta, offset: 0, sourceLength: 1895,
    name: 'SCBD · Four Ways', tagline: 'Northway – Southway – Eastway – Westway', marks: [
      [0, 'SCBD Northway'], [150, 'Equity Tower'], [295, 'Bursa Efek'],
      [485, 'SCBD Southway'], [595, 'Pacific Place'], [778, 'SCBD Eastway'],
      [1008, 'SCBD Westway'], [1271, 'Southway · Tulodong'], [1576, 'Northway · SCBD'],
    ] },
  // Leave room for the entire grid beyond the Praban junction.
  'surabaya-tunjungan': { line: surabaya, offset: 25, sourceLength: 3357,
    name: 'Tunjungan · Genteng Kali', tagline: 'Siola – Grahadi – Yos Sudarso – Genteng Kali', marks: [
      [0, 'Siola · Tunjungan'], [200, 'Jl. Tunjungan'], [560, 'Tunjungan Plaza'],
      [765, 'Jl. Gubernur Suryo'], [1000, 'Gedung Grahadi'], [1321, 'Jl. Yos Sudarso'],
      [1741, 'Jl. Walikota Mustajab'], [2098, 'Genteng Besar'], [2260, 'Genteng Kali'],
    ] },
  'malang-kayutangan': { line: kayutangan, offset: 28, sourceLength: 2404,
    name: 'Kayutangan · Alun-Alun', tagline: 'Basuki Rahmat – Alun-Alun Merdeka – Tugu', marks: [
      [0, 'Basuki Rahmat'], [170, 'Kayutangan Heritage'], [430, 'Sarinah'],
      [580, 'Alun-Alun Merdeka'], [830, 'Kantor Pos'], [1080, 'Merdeka Timur'],
      [1260, 'Gereja Kayutangan'], [1500, 'Majapahit'], [1740, 'Balai Kota · Tugu'],
      [2050, 'Kahuripan'],
    ] },
  'malang-veteran': { line: veteran, offset: 30, sourceLength: 3317,
    name: 'Veteran · Kampus UB', tagline: 'Jalan Kampus UB – MT Haryono – Panjaitan – Veteran', marks: [
      [0, 'Kampus Brawijaya'], [250, 'Bundaran UB'], [450, 'Ekonomi & Bisnis'],
      [700, 'MT Haryono'], [900, 'Jl. Panjaitan'], [1450, 'Penanggungan'],
      [1950, 'Jl. Bogor'], [2400, 'Jalan Veteran'], [3000, 'Gerbang Veteran UB'],
    ] },
  'malang-vet-kyt': { line: vetkyt, offset: 0, sourceLength: 10051, pace: 0.9,
    name: 'Malang · Veteran – Kayutangan', tagline: 'Kampus UB – MT Haryono – Panjaitan – Kayutangan – Ijen – Veteran', marks: [
      [0, 'Gerbang Veteran UB'], [480, 'Bundaran Tugu UB'], [950, 'Jl. MT Haryono'],
      [1850, 'Jl. Panjaitan'], [2900, 'Slamet Riyadi'], [3850, 'Kayutangan Heritage'],
      [4850, 'Alun-Alun · Tugu'], [5700, 'Jl. Kawi'], [6850, 'Jl. Besar Ijen'],
      [8400, 'Jl. Bandung'], [9300, 'Jl. Veteran'],
    ] },
  'jakarta-scbd-hi': { line: jkthi, offset: 0, sourceLength: 7133, halfWidth: 7.0, pace: 0.85,
    name: 'Jakarta · SCBD – Bundaran HI', tagline: 'SCBD – Sudirman Utara – Bundaran HI – Sudirman Selatan', marks: [
      [0, 'Sudirman · SCBD'], [1150, 'Semanggi Utara'], [2250, 'Bendungan Hilir'],
      [3400, 'Bundaran HI'], [4200, 'Dukuh Atas'], [5500, 'Setiabudi · Karet'],
      [6450, 'Sudirman Selatan'],
    ] },
  'jogja-malioboro': { line: malioboro, offset: 20, sourceLength: 3231, pace: 0.86,
    name: 'Malioboro · Titik Nol', tagline: 'Malioboro – Margo Mulyo – Titik Nol – Mataram', marks: [
      [0, 'Malioboro'], [300, 'Plaza Malioboro'], [640, 'Kampung Ketandan'],
      [880, 'Pasar Beringharjo'], [1130, 'Titik Nol'], [1450, 'Panembahan Senopati'],
      [1800, 'Suryotomo'], [2350, 'Mataram'], [2950, 'Abu Bakar Ali'],
    ] },
};

export function geographicCircuit(base: CircuitDef): CircuitDef {
  const district = DISTRICTS[base.id]!;
  const hi = base.id === 'jakarta-hi';
  const { offset } = district;
  const track = [...district.line.track.slice(offset), ...district.line.track.slice(0, offset)];
  // Smooth sharp junctions locally without stretching the map or its footprint.
  const controlPoints = track.map((_, i): TrackControlPoint => {
    const axis = (k: number) => [1, 4, 6, 4, 1].reduce((sum, w, t) =>
      sum + w * track[(i + t - 2 + track.length) % track.length]![k]!, 0) / 16;
    return { x: axis(0), z: axis(1), y: 0, bank: 0, halfWidth: district.halfWidth ?? 7.5, surface: 'asphalt' };
  });
  // One spline per circuit (it only reads the control points): the worker pays this at startup.
  const spline = new TrackSpline({ ...base, controlPoints });
  const lengthMeters = spline.length;
  const ratio = lengthMeters / base.lengthMeters;
  const { marks, sourceLength } = district;
  const at = (i: number) => (marks[i]?.[0] ?? sourceLength) * lengthMeters / sourceLength;
  const scale = <T extends { s: number }>(v: T) => ({ ...v, s: v.s * ratio });
  const lane = (x: number) => Math.max(-5, Math.min(5, x * 0.65));
  const place = <T extends { s: number; x: number }>(v: T) => ({ ...scale(v), x: lane(v.x) });
  const time = (ms: number) => Math.round(ms * ratio * 1.12 * (district.pace ?? 1));
  const m = base.medalTimesMs;
  const circuit: CircuitDef = {
    ...base, lengthMeters, controlPoints,
    name: district.name,
    tagline: district.tagline,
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
