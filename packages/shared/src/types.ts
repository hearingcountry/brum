/**
 * Core pure-TypeScript shared types for Brum (Jakarta SCBD & Surabaya Tunjungan).
 * ZERO Three.js, ZERO DOM, ZERO Rapier imports — shared verbatim between browser & Cloudflare Workers/DOs.
 */

export type CircuitId =
  | 'jakarta-hi'
  | 'jakarta-scbd'
  | 'jakarta-scbd-hi'
  | 'surabaya-tunjungan'
  | 'malang-kayutangan'
  | 'malang-veteran'
  | 'malang-vet-kyt'
  | 'jogja-malioboro'
  | 'formula-fiktif';

/** Driver home teams for City Wars. */
export type CityId = 'jakarta' | 'surabaya';

/** Where a circuit is; wider than the two City Wars teams. */
export type CircuitCityId = CityId | 'malang' | 'jogja' | 'fiktif';

export type WeatherId = 'dusk' | 'rain' | 'heat42';

export type VehicleId =
  | 'bajaj-turbo'
  | 'angkot-lyn'
  | 'tahu-bulat'
  | 'matic-emak'
  | 'pajeroner-strobo'
  | 'ojol-gacor'
  | 'lcgc-scbd'
  | 'sound-horeg'
  | 'formula-openwheel';

export type ItemId =
  | 'gas-melon'
  | 'tahu-bulat-shot'
  | 'telolet-basuri'
  | 'emak-curse'
  | 'jukir-gaib'
  | 'kopi-nitro'
  | 'strobo-shield';

/**
 * CTR-inspired Fire Tier multipliers:
 * - 0: None (100% base top speed)
 * - 1: Api Kuning / Yellow Fire (112%)
 * - 2: Api Sakti / Sacred Fire (125%)
 * - 3: Gaspol Biru / Blue Fire (140%)
 */
export type FireTier = 0 | 1 | 2 | 3;

export const FIRE_TIER_SPEED_MULT: Record<FireTier, number> = {
  0: 1.0,
  1: 1.12,
  2: 1.25,
  3: 1.4,
};

export const FIRE_TIER_LABELS: Record<FireTier, string> = {
  0: '',
  1: 'API KUNING',
  2: 'API SAKTI',
  3: 'GASPOL BIRU',
};

export type NitroMode = 'none' | 'yellow' | 'perfect' | 'shockwave';

export type SurfaceType = 'asphalt' | 'busway' | 'cobble' | 'bridge' | 'tunnel' | 'ramp';

export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold' | 'gacor';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  /** Half-width of drivable tarmac in meters (typically 9..12.5m) */
  halfWidth: number;
  /** Road banking angle in radians (+ raises right edge, banking into left turns) */
  bank: number;
  /** Surface type for the segment starting at this control point */
  surface: SurfaceType;
}

export interface SplineSample {
  /** Arc-length distance along closed loop in meters [0, length) */
  s: number;
  pos: Vec3;
  /** Unit forward tangent along driving direction */
  tangent: Vec3;
  /** Unit right vector (orthogonal to tangent, rotated by bank) */
  right: Vec3;
  /** Unit surface normal / up vector (orthogonal to tangent & right) */
  up: Vec3;
  /** Heading angle atan2(tangent.x, tangent.z) in radians */
  yaw: number;
  /** Elevation slope asin(tangent.y) in radians */
  pitch: number;
  /** Road banking angle in radians */
  bank: number;
  halfWidth: number;
  surface: SurfaceType;
}

export interface SplineProjection {
  s: number;
  lateralX: number;
  distSq: number;
  sample: SplineSample;
}

export type RampKind = 'kicker' | 'barrel' | 'mega' | 'shortcut';

export interface RampDef {
  id: string;
  s: number;
  /** Lateral offset from centerline in meters (- left, + right) */
  x: number;
  width: number;
  length: number;
  height: number;
  kind: RampKind;
  label: string;
  /** Optional lateral roll angle in radians for curved barrel-roll ramps */
  bankAngle?: number;
}

export type BoostPadTier = 'sacred' | 'blue';

export interface BoostPadDef {
  id: string;
  s: number;
  x: number;
  tier: BoostPadTier;
  width: number;
  length: number;
  label?: string;
}

export interface ItemBoxRowDef {
  id: string;
  s: number;
  /** Lateral offsets (meters) where Paket COD item boxes float */
  lanes: number[];
}

export interface TokenRowDef {
  id: string;
  s: number;
  x: number;
  count: number;
  spacing: number;
  /** Optional peak elevation above road for aerial token arcs */
  arcHeight?: number;
}

export type DestructibleKind =
  | 'gultik-stools'
  | 'cones'
  | 'planters'
  | 'es-degan'
  | 'galian-barriers'
  | 'cafe-tables'
  | 'plastic-bottles';

export interface DestructibleClusterDef {
  id: string;
  s: number;
  x: number;
  kind: DestructibleKind;
  count: number;
  spreadX: number;
  spreadS: number;
}

export type HazardKind =
  | 'pothole'
  | 'polisi-tidur'
  | 'angkot-ngetem'
  | 'pak-ogah'
  | 'flood-puddle';

export interface HazardDef {
  id: string;
  s: number;
  x: number;
  kind: HazardKind;
  width?: number;
  length?: number;
  label?: string;
}

export interface TunnelZoneDef {
  id: string;
  sStart: number;
  sEnd: number;
  name: string;
  ceilingHeight?: number;
}

export interface SectorDef {
  index: number;
  name: string;
  subtitle: string;
  sStart: number;
  sEnd: number;
  landmark: string;
}

export type TrackFeature =
  | { featureType: 'ramp'; data: RampDef }
  | { featureType: 'boostPad'; data: BoostPadDef }
  | { featureType: 'itemBoxRow'; data: ItemBoxRowDef }
  | { featureType: 'tokenRow'; data: TokenRowDef }
  | { featureType: 'destructible'; data: DestructibleClusterDef }
  | { featureType: 'hazard'; data: HazardDef }
  | { featureType: 'tunnel'; data: TunnelZoneDef };

export interface MedalTimesMs {
  bronze: number;
  silver: number;
  gold: number;
  gacor: number;
}

export interface CircuitPalette {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  sunColor: string;
  ambientColor: string;
  shadowTint: string;
  asphalt: string;
  curbA: string;
  curbB: string;
  accentNeon: string;
  secondaryNeon: string;
}

export interface CircuitDef {
  id: CircuitId;
  name: string;
  city: 'Jakarta' | 'Surabaya' | 'Malang' | 'Yogyakarta' | 'Fiktif';
  cityId: CircuitCityId;
  tagline: string;
  defaultWeather: WeatherId;
  laps: number;
  lengthMeters: number;
  /** Inner guardrail face, metres beyond halfWidth. Set = one shared face for Rapier, barrier panels and controller. */
  wallFaceInset?: number;
  controlPoints: TrackControlPoint[];
  sectors: SectorDef[];
  ramps: RampDef[];
  boostPads: BoostPadDef[];
  itemBoxes: ItemBoxRowDef[];
  tokens: TokenRowDef[];
  destructibles: DestructibleClusterDef[];
  hazards: HazardDef[];
  tunnels: TunnelZoneDef[];
  medalTimesMs: MedalTimesMs;
  palette: CircuitPalette;
  cardImage: string;
  skyImage: string;
}

export interface VehicleStats {
  /** Top speed rating (1..5) */
  speed: number;
  /** Acceleration rating (1..5) */
  accel: number;
  /** Drift handling & boost charge rating (1..5) */
  drift: number;
  /** Mass & ramming resilience rating (1..5) */
  weight: number;
}

export interface VehiclePhysicsTuning {
  /** Base cruising top speed in m/s (~45..52 m/s => ~162..187 km/h; Blue Fire 1.4x => ~227..262 km/h) */
  baseMaxSpeedMs: number;
  /** Forward acceleration in m/s^2 */
  accelMs2: number;
  /** Braking / reverse force in m/s^2 */
  brakeMs2: number;
  /** Normal ground turn angular speed in rad/s */
  turnRateRadS: number;
  /** Normal lateral velocity cancellation per tick [0.84..0.96] */
  lateralGrip: number;
  /** Drift lateral velocity cancellation [0.30..0.46] */
  driftLateralGrip: number;
  /** Extra yaw authority while power-sliding */
  driftTurnBoost: number;
  /** CTR drift bar charge speed multiplier */
  driftChargeRate: number;
  /** Vehicle mass in kg for takedowns & bump impulses */
  massKg: number;
  /** Hop impulse in m/s */
  hopImpulseMs: number;
  /** Nitro burn duration multiplier */
  nitroEfficiency: number;
  /** Collider/visual full dimensions (width, height, length in meters) */
  chassisSize: Vec3;
  /** Half extents of the rounded collision box (x: half width, z: half length). Absent: chassisBox from chassisSize. */
  colliderHalf?: { x: number; z: number };
}

export interface VehicleColors {
  primary: string;
  secondary: string;
  accent: string;
  ink: string;
}

export interface VehicleDef {
  id: VehicleId;
  name: string;
  shortName: string;
  driverName: string;
  driverTitle: string;
  /** 0..7 index inside drivers-sheet.png (4 columns x 2 rows) */
  portraitIndex: number;
  cityOrigin: CityId;
  bumperQuote: string;
  perkName: string;
  perkDesc: string;
  stats: VehicleStats;
  physicsTuning: VehiclePhysicsTuning;
  colors: VehicleColors;
  unlockCostCoins: number;
  /** Bumper camera eye, metres forward of and above the car origin. Absent: Arcade's 1.4 m and 1.25 m. */
  cockpitEye?: { forwardM: number; heightM: number };
}

export interface VehicleInput {
  throttle: number;
  brake: number;
  steer: number;
  hopHeld: boolean;
  hopJustPressed: boolean;
  driftBoostJustPressed: boolean;
  nitroHeld: boolean;
  nitroJustPressed: boolean;
  spin360JustPressed: boolean;
  itemJustPressed: boolean;
  itemBackward: boolean;
  airPitch: number;
  airRoll: number;
  resetJustPressed: boolean;
  seq: number;
}

export interface VehicleSimState {
  id: string;
  slot: number;
  name: string;
  vehicleId: VehicleId;
  isPlayer: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  speedMs: number;
  splineS: number;
  lateralX: number;
  /** 1-indexed lap number; exceeds totalLaps once finished */
  lap: number;
  /** Monotonic race progress distance in meters */
  lapProgress: number;
  sectorIndex: number;
  /** 1-indexed standing (1 = 1st place) */
  rank: number;
  grounded: boolean;
  inTunnel: boolean;
  wrongWay: boolean;
  // CTR drift + fire reserve
  drifting: boolean;
  driftDir: -1 | 0 | 1;
  driftGauge: number;
  driftStage: 0 | 1 | 2 | 3;
  fireTier: FireTier;
  reserveTimerMs: number;
  // Asphalt nitro & stunts
  nitro: number;
  nitroMode: NitroMode;
  perfectWindowActive: boolean;
  airborneTimeMs: number;
  stuntCombo: number;
  stuntPitchAngle: number;
  stuntRollAngle: number;
  spin360TimerMs: number;
  // Combat, tokens & weather
  tokens: number;
  heldItem: ItemId | null;
  shieldTimerMs: number;
  stunTimerMs: number;
  emakCurseTimerMs: number;
  jukirTimerMs: number;
  heatLevel: number;
  // Timing & telemetry
  finished: boolean;
  finishTimeMs: number;
  currentLapStartMs: number;
  lapTimesMs: number[];
  sectorBestMs: number[];
  propsSmashed: number;
  takedowns: number;
  maxSpeedKmh: number;
  blueFireTimeMs: number;
  driftTier3Count: number;
  buswayTimeMs: number;
  fountainJumps: number;
  /** Optional realistic driving telemetry populated by client engine for audio, HUD & brake lights */
  throttle?: number;
  brake?: number;
  steerVisual?: number;
  gear?: number;
  rpm01?: number;
  latSlipMs?: number;
}

export type CombatEventKind =
  | 'item-used'
  | 'item-hit'
  | 'takedown'
  | 'shield-block'
  | 'shockwave-blast'
  | 'prop-smash'
  | 'stunt-landed'
  | 'boost-pad';

export interface CombatEvent {
  id: string;
  timeMs: number;
  kind: CombatEventKind;
  actorId: string;
  targetId?: string;
  itemId?: ItemId;
  juiced?: boolean;
  pos: Vec3;
  callout?: string;
  points?: number;
}

export interface GhostFrame {
  timeMs: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  splineS: number;
  fireTier: FireTier;
  nitroMode: NitroMode;
  drifting: boolean;
}

export type RacePhase = 'preview' | 'countdown' | 'racing' | 'finished';

export interface RaceSnapshot {
  circuitId: CircuitId;
  weatherId: WeatherId;
  phase: RacePhase;
  raceTimeMs: number;
  countdownMs: number;
  totalLaps: number;
  racers: VehicleSimState[];
  recentEvents: CombatEvent[];
}
