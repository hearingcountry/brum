import type {
  CircuitId,
  CombatEvent,
  FireTier,
  ItemId,
  NitroMode,
  Vec3,
  VehicleId,
  VehicleSimState,
  WeatherId,
} from './types.js';
import { codeToItemId, itemIdToCode } from './items.js';

/**
 * Exact compact 32-byte binary state packet per racer per tick (20 Hz over WebSocket DO).
 *
 * Byte layout (big-endian DataView):
 *  0..5   pos.x, pos.y, pos.z   (3 × i16, scale 0.05 m -> range ±1638.35 m)
 *  6..11  yaw, pitch, roll      (3 × i16, scale 0.0001 rad -> range ±3.2767 rad)
 * 12..17  vel.x, vel.y, vel.z   (3 × i16, scale 0.01 m/s -> range ±327.67 m/s)
 * 18..19  splineS               (u16, scale 0.1 m -> range 0..6553.5 m)
 * 20..21  flags                 (u16 bitmask: fireTier/nitroMode/drift/air/shield/360/stun/finish/driftStage)
 * 22..23  seq                   (u16 wrapping sequence counter)
 * 24      slot                  (u8 racer slot 0..255)
 * 25      item                  (u8 item code 0..7)
 * 26      lap                   (u8 1-indexed lap)
 * 27      tokens                (u8 0..10)
 * 28      nitro                 (u8 0..100%)
 * 29      rank                  (u8 1..12)
 * 30..31  timestampOffsetMs     (u16 low 16 bits of race clock ms)
 * Total = 32 bytes exact!
 */
export const PLAYER_TICK_BYTE_LENGTH = 32;
export const ROOM_BATCH_HEADER_BYTES = 4;
export const PROTOCOL_VERSION = 1;

const POS_SCALE = 20; // 0.05 m resolution
const ROT_SCALE = 10000; // 0.0001 rad resolution
const VEL_SCALE = 100; // 0.01 m/s resolution
const SPLINE_SCALE = 10; // 0.1 m resolution

const NITRO_MODE_TO_CODE: Record<NitroMode, number> = {
  none: 0,
  yellow: 1,
  perfect: 2,
  shockwave: 3,
};

const CODE_TO_NITRO_MODE: readonly NitroMode[] = ['none', 'yellow', 'perfect', 'shockwave'];

export interface PlayerTickFlags {
  fireTier: FireTier;
  nitroMode: NitroMode;
  drifting: boolean;
  driftDir: -1 | 0 | 1;
  grounded: boolean;
  inTunnel: boolean;
  shieldActive: boolean;
  spin360Active: boolean;
  stunned: boolean;
  finished: boolean;
  driftStage: 0 | 1 | 2 | 3;
}

export interface PlayerTickPacket {
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  vel: Vec3;
  splineS: number;
  flags: PlayerTickFlags;
  seq: number;
  slot: number;
  item: ItemId | null;
  lap: number;
  tokens: number;
  nitro: number;
  rank: number;
  timestampOffsetMs: number;
}

function clampI16(v: number): number {
  const r = Math.round(v);
  return r < -32768 ? -32768 : r > 32767 ? 32767 : r;
}

function clampU16(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 65535 ? 65535 : r;
}

function clampU8(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

function wrapAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function packTickFlags(f: PlayerTickFlags): number {
  let mask = 0;
  mask |= f.fireTier & 0x3;
  mask |= (NITRO_MODE_TO_CODE[f.nitroMode] & 0x3) << 2;
  if (f.drifting) mask |= 1 << 4;
  if (f.driftDir > 0) mask |= 1 << 5;
  if (f.grounded) mask |= 1 << 6;
  if (f.inTunnel) mask |= 1 << 7;
  if (f.shieldActive) mask |= 1 << 8;
  if (f.spin360Active) mask |= 1 << 9;
  if (f.stunned) mask |= 1 << 10;
  if (f.finished) mask |= 1 << 11;
  mask |= (f.driftStage & 0x3) << 12;
  return mask;
}

export function unpackTickFlags(mask: number): PlayerTickFlags {
  const drifting = (mask & (1 << 4)) !== 0;
  const driftRight = (mask & (1 << 5)) !== 0;
  return {
    fireTier: (mask & 0x3) as FireTier,
    nitroMode: CODE_TO_NITRO_MODE[(mask >> 2) & 0x3] ?? 'none',
    drifting,
    driftDir: drifting ? (driftRight ? 1 : -1) : 0,
    grounded: (mask & (1 << 6)) !== 0,
    inTunnel: (mask & (1 << 7)) !== 0,
    shieldActive: (mask & (1 << 8)) !== 0,
    spin360Active: (mask & (1 << 9)) !== 0,
    stunned: (mask & (1 << 10)) !== 0,
    finished: (mask & (1 << 11)) !== 0,
    driftStage: ((mask >> 12) & 0x3) as 0 | 1 | 2 | 3,
  };
}

/**
 * Encode one racer state into exactly 32 bytes (big-endian DataView).
 */
export function encodePlayerTick(
  tick: PlayerTickPacket,
  target?: Uint8Array,
  byteOffset: number = 0,
): Uint8Array {
  const out = target ?? new Uint8Array(PLAYER_TICK_BYTE_LENGTH);
  const view = new DataView(out.buffer, out.byteOffset + byteOffset, PLAYER_TICK_BYTE_LENGTH);

  view.setInt16(0, clampI16(tick.pos.x * POS_SCALE), false);
  view.setInt16(2, clampI16(tick.pos.y * POS_SCALE), false);
  view.setInt16(4, clampI16(tick.pos.z * POS_SCALE), false);

  view.setInt16(6, clampI16(wrapAngleRad(tick.yaw) * ROT_SCALE), false);
  view.setInt16(8, clampI16(wrapAngleRad(tick.pitch) * ROT_SCALE), false);
  view.setInt16(10, clampI16(wrapAngleRad(tick.roll) * ROT_SCALE), false);

  view.setInt16(12, clampI16(tick.vel.x * VEL_SCALE), false);
  view.setInt16(14, clampI16(tick.vel.y * VEL_SCALE), false);
  view.setInt16(16, clampI16(tick.vel.z * VEL_SCALE), false);

  view.setUint16(18, clampU16(tick.splineS * SPLINE_SCALE), false);
  view.setUint16(20, packTickFlags(tick.flags), false);
  view.setUint16(22, tick.seq & 0xffff, false);

  view.setUint8(24, clampU8(tick.slot));
  view.setUint8(25, itemIdToCode(tick.item));
  view.setUint8(26, clampU8(tick.lap));
  view.setUint8(27, clampU8(tick.tokens));
  view.setUint8(28, clampU8(tick.nitro));
  view.setUint8(29, clampU8(tick.rank));
  view.setUint16(30, tick.timestampOffsetMs & 0xffff, false);

  return out;
}

/**
 * Decode one 32-byte binary racer packet back into a PlayerTickPacket.
 */
export function decodePlayerTick(
  buffer: ArrayBuffer | Uint8Array,
  byteOffset: number = 0,
): PlayerTickPacket {
  const view =
    buffer instanceof Uint8Array
      ? new DataView(buffer.buffer, buffer.byteOffset + byteOffset, PLAYER_TICK_BYTE_LENGTH)
      : new DataView(buffer, byteOffset, PLAYER_TICK_BYTE_LENGTH);

  return {
    pos: {
      x: view.getInt16(0, false) / POS_SCALE,
      y: view.getInt16(2, false) / POS_SCALE,
      z: view.getInt16(4, false) / POS_SCALE,
    },
    yaw: view.getInt16(6, false) / ROT_SCALE,
    pitch: view.getInt16(8, false) / ROT_SCALE,
    roll: view.getInt16(10, false) / ROT_SCALE,
    vel: {
      x: view.getInt16(12, false) / VEL_SCALE,
      y: view.getInt16(14, false) / VEL_SCALE,
      z: view.getInt16(16, false) / VEL_SCALE,
    },
    splineS: view.getUint16(18, false) / SPLINE_SCALE,
    flags: unpackTickFlags(view.getUint16(20, false)),
    seq: view.getUint16(22, false),
    slot: view.getUint8(24),
    item: codeToItemId(view.getUint8(25)),
    lap: view.getUint8(26),
    tokens: view.getUint8(27),
    nitro: view.getUint8(28),
    rank: view.getUint8(29),
    timestampOffsetMs: view.getUint16(30, false),
  };
}

/**
 * Encode a room broadcast frame (4-byte header + N × 32-byte player ticks) for Durable Object WS.
 */
export function encodeRoomTickBatch(
  serverTick: number,
  ticks: readonly PlayerTickPacket[],
): Uint8Array {
  const count = Math.min(255, ticks.length);
  const out = new Uint8Array(ROOM_BATCH_HEADER_BYTES + count * PLAYER_TICK_BYTE_LENGTH);
  const header = new DataView(out.buffer, out.byteOffset, ROOM_BATCH_HEADER_BYTES);
  header.setUint8(0, PROTOCOL_VERSION);
  header.setUint8(1, count);
  header.setUint16(2, serverTick & 0xffff, false);

  for (let i = 0; i < count; i++) {
    encodePlayerTick(ticks[i]!, out, ROOM_BATCH_HEADER_BYTES + i * PLAYER_TICK_BYTE_LENGTH);
  }
  return out;
}

export interface RoomTickBatch {
  version: number;
  serverTick: number;
  ticks: PlayerTickPacket[];
}

export function decodeRoomTickBatch(buffer: ArrayBuffer | Uint8Array): RoomTickBatch {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < ROOM_BATCH_HEADER_BYTES) {
    throw new Error('RoomTickBatch buffer truncated (< 4 bytes).');
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, ROOM_BATCH_HEADER_BYTES);
  const version = header.getUint8(0);
  const count = header.getUint8(1);
  const serverTick = header.getUint16(2, false);
  const expectedBytes = ROOM_BATCH_HEADER_BYTES + count * PLAYER_TICK_BYTE_LENGTH;
  if (bytes.byteLength < expectedBytes) {
    throw new Error(`RoomTickBatch truncated: expected ${expectedBytes}, got ${bytes.byteLength}.`);
  }
  const ticks: PlayerTickPacket[] = new Array(count);
  for (let i = 0; i < count; i++) {
    ticks[i] = decodePlayerTick(bytes, ROOM_BATCH_HEADER_BYTES + i * PLAYER_TICK_BYTE_LENGTH);
  }
  return { version, serverTick, ticks };
}

/**
 * Helper to convert a plain VehicleSimState into a compact PlayerTickPacket.
 */
export function simStateToPlayerTick(
  state: VehicleSimState,
  seq: number,
  raceTimeMs: number,
): PlayerTickPacket {
  return {
    pos: state.pos,
    yaw: state.yaw,
    pitch: state.pitch,
    roll: state.roll,
    vel: state.vel,
    splineS: state.splineS,
    flags: {
      fireTier: state.fireTier,
      nitroMode: state.nitroMode,
      drifting: state.drifting,
      driftDir: state.driftDir,
      grounded: state.grounded,
      inTunnel: state.inTunnel,
      shieldActive: state.shieldTimerMs > 0,
      spin360Active: state.spin360TimerMs > 0,
      stunned: state.stunTimerMs > 0,
      finished: state.finished,
      driftStage: state.driftStage,
    },
    seq: seq & 0xffff,
    slot: state.slot,
    item: state.heldItem,
    lap: state.lap,
    tokens: state.tokens,
    nitro: Math.round(state.nitro),
    rank: state.rank,
    timestampOffsetMs: Math.floor(raceTimeMs) & 0xffff,
  };
}

// ---------------------------------------------------------------------------
// JSON Control Messages (Lobby, Countdown, Combat Events, Finish) for DO WS
// ---------------------------------------------------------------------------

export interface RoomMemberInfo {
  playerId: string;
  slot: number;
  name: string;
  vehicleId: VehicleId;
  ready: boolean;
  isHost: boolean;
}

export interface RoomJoin {
  type: 'room:join';
  roomCode: string;
  playerId: string;
  name: string;
  vehicleId: VehicleId;
  circuitId?: CircuitId;
  weatherId?: WeatherId;
}

export interface RoomReady {
  type: 'room:ready';
  playerId: string;
  ready: boolean;
  vehicleId?: VehicleId;
}

export interface RoomStart {
  type: 'room:start';
  roomCode: string;
  circuitId: CircuitId;
  weatherId: WeatherId;
  laps: number;
  startEpochMs: number;
  seed: number;
  members: RoomMemberInfo[];
}

export interface RoomStateMsg {
  type: 'room:state';
  roomCode: string;
  circuitId: CircuitId;
  weatherId: WeatherId;
  laps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  members: RoomMemberInfo[];
}

export interface CombatEventMsg {
  type: 'race:combat';
  event: CombatEvent;
}

export interface RaceFinishMsg {
  type: 'race:finish';
  playerId: string;
  slot: number;
  finishTimeMs: number;
  lapTimesMs: number[];
  rank: number;
  maxSpeedKmh: number;
}

export interface PingMsg {
  type: 'sys:ping';
  clientTimeMs: number;
}

export interface PongMsg {
  type: 'sys:pong';
  clientTimeMs: number;
  serverTimeMs: number;
}

export interface RoomErrorMsg {
  type: 'room:error';
  code: string;
  message: string;
}

export type ClientControlMessage =
  | RoomJoin
  | RoomReady
  | CombatEventMsg
  | RaceFinishMsg
  | PingMsg;

export type ServerControlMessage =
  | RoomStateMsg
  | RoomStart
  | CombatEventMsg
  | RaceFinishMsg
  | PongMsg
  | RoomErrorMsg;
