import type * as THREE from 'three';
import type {
  CircuitDef,
  CircuitId,
  CombatEvent,
  DestructibleKind,
  GhostFrame,
  HazardKind,
  ItemId,
  RaceMode,
  RacePhase,
  TrackSpline,
  Vec3,
  VehicleId,
  VehicleInput,
  VehicleSimState,
  WeatherId,
} from '@brum/shared';

export type QualityPreset = 'auto' | '1080p' | '720p' | '540p' | '360p';

export type CameraMode = 'chase' | 'far' | 'bumper' | 'cinematic';

export type AudioCueKind =
  | 'countdown-beep'
  | 'countdown-go'
  | 'hop'
  | 'drift-stage-1'
  | 'drift-stage-2'
  | 'drift-stage-3'
  | 'nitro-yellow'
  | 'nitro-perfect'
  | 'nitro-shockwave'
  | 'stunt-trick'
  | 'stunt-land'
  | 'item-pickup'
  | 'token-pickup'
  | 'gas-melon-launch'
  | 'gas-melon-boom'
  | 'tahu-throw'
  | 'basuri-horn'
  | 'strobo-siren'
  | 'emak-curse'
  | 'jukir-whistle'
  | 'prop-smash'
  | 'takedown'
  | 'bump'
  | 'paper-popup'
  | 'gear-shift'
  | 'lap-complete'
  | 'race-finish';

export interface AudioCueEvent {
  kind: AudioCueKind;
  intensity?: number;
  pitch?: number;
}

export interface HudCallout {
  id: string;
  text: string;
  subtext?: string;
  color: string;
  createdAtMs: number;
  durationMs: number;
  scale?: number;
}

export interface RivalToast {
  id: string;
  driverName: string;
  portraitIndex: number;
  quote: string;
  createdAtMs: number;
  durationMs: number;
}

export interface ActiveItemBox {
  id: string;
  pos: Vec3;
  splineS: number;
  lateralX: number;
  active: boolean;
  respawnTimerMs: number;
}

export interface ActiveToken {
  id: string;
  pos: Vec3;
  splineS: number;
  lateralX: number;
  active: boolean;
  respawnTimerMs: number;
}

export interface ActiveDestructible {
  id: string;
  kind: DestructibleKind;
  pos: Vec3;
  yaw: number;
  splineS: number;
  lateralX: number;
  intact: boolean;
  respawnTimerMs: number;
}

export interface ActiveDebris {
  id: string;
  kind: DestructibleKind;
  pos: Vec3;
  vel: Vec3;
  rot: Vec3;
  angVel: Vec3;
  color: string;
  lifeMs: number;
  maxLifeMs: number;
}

export interface ActiveHazard {
  id: string;
  kind: HazardKind;
  pos: Vec3;
  yaw: number;
  splineS: number;
  lateralX: number;
  width: number;
  length: number;
  label?: string;
}

export interface ActiveProjectile {
  id: string;
  itemId: ItemId;
  ownerId: string;
  targetId?: string;
  juiced: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  ageMs: number;
  maxAgeMs: number;
}

export interface ActiveTrap {
  id: string;
  kind: 'jukir-gaib' | 'oil-slick';
  ownerId: string;
  pos: Vec3;
  splineS: number;
  lateralX: number;
  radius: number;
  ageMs: number;
  maxAgeMs: number;
  triggered: boolean;
}

export interface ActiveNpcVehicle {
  id: string;
  kind: 'transjakarta' | 'suroboyo-bus' | 'angkot-npc' | 'ojol-npc';
  splineS: number;
  lateralX: number;
  speedMs: number;
  direction: 1 | -1;
  pos: Vec3;
  yaw: number;
  color: string;
}

export interface RaceRuntimeState {
  circuit: CircuitDef;
  spline: TrackSpline;
  weatherId: WeatherId;
  mode: RaceMode;
  phase: RacePhase;
  raceTimeMs: number;
  countdownMs: number;
  introProgress01: number;
  totalLaps: number;
  paused: boolean;
  racers: VehicleSimState[];
  playerIndex: number;
  ghostFrame: GhostFrame | null;
  ghostEnabled: boolean;
  itemBoxes: ActiveItemBox[];
  tokens: ActiveToken[];
  destructibles: ActiveDestructible[];
  debris: ActiveDebris[];
  hazards: ActiveHazard[];
  projectiles: ActiveProjectile[];
  traps: ActiveTrap[];
  npcTraffic: ActiveNpcVehicle[];
  recentEvents: CombatEvent[];
  callouts: HudCallout[];
  toasts: RivalToast[];
  /** Non-zero when a homing Gas Melon is locking onto a target visible ahead */
  homingTargetId: string | null;
  /** Short hitstop / slow-mo factor (1.0 = normal, 0.35 = dramatic takedown/mega-jump) */
  timeScale: number;
  /** Screen shake intensity [0..1] */
  shakeIntensity: number;
  /** Triggered audio cues for the current frame (consumed by main loop) */
  audioCues: AudioCueEvent[];
}

export interface RaceStartOptions {
  circuitId: CircuitId;
  /** Missing means Arcade. */
  mode?: RaceMode;
  vehicleId: VehicleId;
  weatherId: WeatherId;
  laps?: number;
  aiCount?: number;
  ghostFrames?: GhostFrame[] | null;
}

export interface PopUpPiece {
  object: THREE.Object3D;
  targetScaleY: number;
  targetRotX: number;
  delay01: number;
  kind: 'rise' | 'hinge';
}

export interface WorldTrackBuild {
  root: THREE.Group;
  popUpPieces: PopUpPiece[];
  /** Called each frame to animate moving landmarks (MRT train, fountains, Tabebuya, RGB Semanggi, etc.) and chunk culling */
  update: (dt: number, elapsedSec: number, playerS: number, playerPos: THREE.Vector3, weatherId: WeatherId) => void;
  /** Clean up GPU resources when switching circuits */
  dispose: () => void;
}
