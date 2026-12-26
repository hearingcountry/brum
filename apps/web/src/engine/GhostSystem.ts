import type { GhostFrame, VehicleSimState } from '@brum/shared';

const RECORD_INTERVAL_MS = 100; // 10 Hz compact PB ghost recording
const MAX_RECORDED_FRAMES = 4000; // >6.5 minutes cap

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Records player GhostFrames at 10 Hz (100ms) and smoothly interpolates
 * a saved Personal Best GhostFrame[] track during live races.
 */
export class GhostSystem {
  private recorded: GhostFrame[] = [];
  private playback: GhostFrame[] = [];
  private intervalMs = RECORD_INTERVAL_MS;
  private lastRecordTimeMs = -RECORD_INTERVAL_MS;
  private playbackCursor = 0;

  public reset(playbackFrames?: GhostFrame[] | null): void {
    this.recorded = [];
    this.intervalMs = RECORD_INTERVAL_MS;
    this.lastRecordTimeMs = -RECORD_INTERVAL_MS;
    this.playbackCursor = 0;
    this.playback =
      playbackFrames && playbackFrames.length > 0
        ? playbackFrames.slice().sort((a, b) => a.timeMs - b.timeMs)
        : [];
  }

  public isPlaybackEnabled(): boolean {
    return this.playback.length >= 2;
  }

  /**
   * Record a player ghost sample at 10 Hz during active racing.
   */
  public record(raceTimeMs: number, player: VehicleSimState): void {
    if (player.finished) return;
    if (this.recorded.length >= MAX_RECORDED_FRAMES) {
      this.recorded = this.recorded.filter((_, i) => i % 2 === 0);
      this.intervalMs *= 2;
    }
    if (raceTimeMs - this.lastRecordTimeMs < this.intervalMs) return;

    this.lastRecordTimeMs = raceTimeMs;
    this.recorded.push({
      timeMs: Math.round(raceTimeMs),
      pos: {
        x: Number(player.pos.x.toFixed(2)),
        y: Number(player.pos.y.toFixed(2)),
        z: Number(player.pos.z.toFixed(2)),
      },
      yaw: Number(player.yaw.toFixed(3)),
      pitch: Number(player.pitch.toFixed(3)),
      roll: Number(player.roll.toFixed(3)),
      splineS: Number(player.splineS.toFixed(1)),
      fireTier: player.fireTier,
      nitroMode: player.nitroMode,
      drifting: player.drifting,
    });
  }

  /**
   * Append a final exact frame when the player crosses the finish line.
   */
  public recordFinal(raceTimeMs: number, player: VehicleSimState): void {
    if (this.recorded.length >= MAX_RECORDED_FRAMES) {
      this.recorded = this.recorded.filter((_, i) => i % 2 === 0);
      this.intervalMs *= 2;
    }
    this.recorded.push({
      timeMs: Math.round(raceTimeMs),
      pos: {
        x: Number(player.pos.x.toFixed(2)),
        y: Number(player.pos.y.toFixed(2)),
        z: Number(player.pos.z.toFixed(2)),
      },
      yaw: Number(player.yaw.toFixed(3)),
      pitch: Number(player.pitch.toFixed(3)),
      roll: Number(player.roll.toFixed(3)),
      splineS: Number(player.splineS.toFixed(1)),
      fireTier: player.fireTier,
      nitroMode: player.nitroMode,
      drifting: player.drifting,
    });
  }

  /**
   * Smoothly interpolate the playback PB ghost at `raceTimeMs`.
   */
  public samplePlayback(raceTimeMs: number): GhostFrame | null {
    const frames = this.playback;
    const len = frames.length;
    if (len === 0) return null;
    if (len === 1 || raceTimeMs <= frames[0]!.timeMs) {
      const f = frames[0]!;
      return { ...f, pos: { ...f.pos } };
    }
    const last = frames[len - 1]!;
    if (raceTimeMs > last.timeMs) return null;
    if (raceTimeMs === last.timeMs) {
      return { ...last, pos: { ...last.pos } };
    }

    // Advance monotonic cursor smoothly
    if (this.playbackCursor >= len - 1 || frames[this.playbackCursor]!.timeMs > raceTimeMs) {
      this.playbackCursor = 0;
    }
    while (this.playbackCursor < len - 2 && frames[this.playbackCursor + 1]!.timeMs <= raceTimeMs) {
      this.playbackCursor += 1;
    }

    const a = frames[this.playbackCursor]!;
    const b = frames[this.playbackCursor + 1]!;
    const span = Math.max(1, b.timeMs - a.timeMs);
    const t = Math.min(1, Math.max(0, (raceTimeMs - a.timeMs) / span));

    return {
      timeMs: raceTimeMs,
      pos: {
        x: lerp(a.pos.x, b.pos.x, t),
        y: lerp(a.pos.y, b.pos.y, t),
        z: lerp(a.pos.z, b.pos.z, t),
      },
      yaw: lerpAngle(a.yaw, b.yaw, t),
      pitch: lerp(a.pitch, b.pitch, t),
      roll: lerp(a.roll, b.roll, t),
      splineS: t < 0.5 ? a.splineS : b.splineS,
      fireTier: t < 0.5 ? a.fireTier : b.fireTier,
      nitroMode: t < 0.5 ? a.nitroMode : b.nitroMode,
      drifting: t < 0.5 ? a.drifting : b.drifting,
    };
  }

  public getRecordedFrames(): GhostFrame[] {
    return this.recorded.slice();
  }
}
