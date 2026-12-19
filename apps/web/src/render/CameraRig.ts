import * as THREE from 'three';
import type { CameraMode, RaceRuntimeState } from '../contracts';

const CAMERA_CYCLE: readonly CameraMode[] = ['chase', 'far', 'bumper', 'cinematic'];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export interface CameraUpdateOutput {
  speedBlur: number;
  tiltShift: number;
}

/**
 * Dynamic Arcade Camera Rig for Brum:
 * - 4 Modes: chase, far, bumper, cinematic (C / V hotkeys)
 * - Pop-Up Diorama sweeping macro orbit during 3-2-1 countdown & finish podium
 * - Spring-damped chase anchor with CTR drift lateral sway
 * - Dynamic FOV punch (58° -> 78°+ on Blue Fire / Shockwave)
 * - Asphalt dramatic airtime elevation & barrel-roll chase framing
 * - Crisp multi-frequency screen shake on takedowns, explosions, and bumps
 */
export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private lastNonCinematicMode: CameraMode = 'chase';

  private initialized = false;
  private smoothedYaw = 0;
  private smoothedLateralShift = 0;
  private smoothedAirLift = 0;
  private smoothedFov = 60;
  private smoothedRoll = 0;
  private smoothedSpeedBlur = 0;
  private smoothedTiltShift = 0;
  private shakeDecay = 0;

  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly playerPos = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public cycleMode(): CameraMode {
    const idx = CAMERA_CYCLE.indexOf(this.mode);
    const next = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length]!;
    this.mode = next;
    if (next !== 'cinematic') {
      this.lastNonCinematicMode = next;
    }
    return this.mode;
  }

  public toggleCinematic(): CameraMode {
    if (this.mode === 'cinematic') {
      this.mode = this.lastNonCinematicMode;
    } else {
      this.lastNonCinematicMode = this.mode;
      this.mode = 'cinematic';
    }
    return this.mode;
  }

  public reset(): void {
    this.initialized = false;
    this.smoothedLateralShift = 0;
    this.smoothedAirLift = 0;
    this.smoothedFov = 60;
    this.smoothedRoll = 0;
    this.smoothedSpeedBlur = 0;
    this.smoothedTiltShift = 0;
    this.shakeDecay = 0;
  }

  public update(
    state: RaceRuntimeState,
    dt: number,
    elapsedSec: number,
  ): CameraUpdateOutput {
    const player = state.racers[state.playerIndex] ?? state.racers[0];
    if (!player) {
      return { speedBlur: 0, tiltShift: 0 };
    }

    const safeDt = clamp(dt, 0.001, 0.05);
    this.playerPos.set(player.pos.x, player.pos.y, player.pos.z);

    if (!this.initialized) {
      this.smoothedYaw = player.yaw;
      this.forward.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      this.currentPos.copy(this.playerPos).addScaledVector(this.forward, -8.5);
      this.currentPos.y += 3.8;
      this.currentLook.copy(this.playerPos).addScaledVector(this.forward, 8);
      this.currentLook.y += 1.4;
      this.initialized = true;
    }

    // Track smoothed heading (gentle lag so drift tail kicks look juicy!)
    const yawFollowRate = this.mode === 'bumper' ? 18 : player.drifting ? 6.2 : 9.5;
    this.smoothedYaw +=
      shortestAngleDiff(this.smoothedYaw, player.yaw) * clamp(safeDt * yawFollowRate, 0, 1);

    this.forward.set(Math.sin(this.smoothedYaw), 0, Math.cos(this.smoothedYaw)).normalize();
    // Right vector matching spline.ts convention: cross(forward, worldUp)
    this.right.set(-this.forward.z, 0, this.forward.x).normalize();

    let targetFov = 60;
    let targetTiltShift = 0;
    let targetRoll = 0;

    // ------------------------------------------------------------------------
    // PHASE 1: POP-UP DIORAMA SWEEPING MACRO ORBIT DURING 3-2-1 COUNTDOWN
    // ------------------------------------------------------------------------
    if (state.phase === 'countdown') {
      const p = clamp(state.introProgress01, 0, 1);
      // Smooth ease-in-out swoop from elevated macro diorama angle right into rear chase!
      const swoop = p * p * (3 - 2 * p);
      const orbitAngle = lerp(Math.PI * 0.62, 0, swoop);
      const orbitDist = lerp(19.5, 8.2, swoop);
      const orbitHeight = lerp(11.5, 3.55, swoop);

      const camDirX = -Math.sin(this.smoothedYaw + orbitAngle);
      const camDirZ = -Math.cos(this.smoothedYaw + orbitAngle);

      this.desiredPos.set(
        this.playerPos.x + camDirX * orbitDist,
        this.playerPos.y + orbitHeight,
        this.playerPos.z + camDirZ * orbitDist,
      );
      this.desiredLook.set(
        this.playerPos.x + this.forward.x * lerp(2.0, 9.5, swoop),
        this.playerPos.y + lerp(1.5, 1.45, swoop),
        this.playerPos.z + this.forward.z * lerp(2.0, 9.5, swoop),
      );
      targetFov = lerp(48, 60, swoop);
      targetTiltShift = (1 - swoop) * 0.92;

      const blend = clamp(safeDt * 8.5, 0, 1);
      this.currentPos.lerp(this.desiredPos, blend);
      this.currentLook.lerp(this.desiredLook, blend);
    }
    // ------------------------------------------------------------------------
    // PHASE 2: CELEBRATORY FINISH PODIUM ORBIT
    // ------------------------------------------------------------------------
    else if (state.phase === 'finished') {
      const a = elapsedSec * 0.55;
      const dist = 9.4;
      const h = 3.6 + Math.sin(elapsedSec * 0.9) * 0.7;
      this.desiredPos.set(
        this.playerPos.x + Math.cos(a) * dist,
        this.playerPos.y + h,
        this.playerPos.z + Math.sin(a) * dist,
      );
      this.desiredLook.set(
        this.playerPos.x,
        this.playerPos.y + 1.35,
        this.playerPos.z,
      );
      targetFov = 54;
      targetTiltShift = 0.72;

      const blend = clamp(safeDt * 4.5, 0, 1);
      this.currentPos.lerp(this.desiredPos, blend);
      this.currentLook.lerp(this.desiredLook, blend);
    }
    // ------------------------------------------------------------------------
    // PHASE 3: ACTIVE RACING (4 CAMERA MODES + AIRTIME + CTR DRIFT SWAY)
    // ------------------------------------------------------------------------
    else {
      const speedRatio = clamp(Math.abs(player.speedMs) / 62, 0, 1.35);

      // Dynamic FOV punch: 58° -> 66° (Api Kuning/Sakti) -> 74° (Blue Fire) -> 80° (Shockwave!)
      targetFov = 58 + speedRatio * 9;
      if (player.nitroMode === 'shockwave') {
        targetFov = 80;
      } else if (player.fireTier === 3) {
        targetFov = 75;
      } else if (player.nitroMode === 'perfect') {
        targetFov = 72;
      } else if (player.fireTier === 2) {
        targetFov = 68;
      } else if (player.fireTier === 1 || player.nitroMode === 'yellow') {
        targetFov = 64;
      }

      // CTR drift lateral sway (slides outward slightly to reveal apex & glowing sparks)
      const targetLat = player.drifting ? -player.driftDir * 1.45 : 0;
      this.smoothedLateralShift = lerp(
        this.smoothedLateralShift,
        targetLat,
        clamp(safeDt * 6.0, 0, 1),
      );

      // Asphalt dramatic airtime & barrel-roll lift
      const bigAir = !player.grounded && player.airborneTimeMs > 150;
      const targetAirLift = bigAir ? 1.0 : 0.0;
      this.smoothedAirLift = lerp(
        this.smoothedAirLift,
        targetAirLift,
        clamp(safeDt * 4.5, 0, 1),
      );

      if (this.mode === 'bumper') {
        targetFov += 5;
        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, 1.35);
        this.desiredPos.y += 1.48;
        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, 26);
        this.desiredLook.y += 1.2 + Math.sin(player.pitch) * 6;
        targetRoll = -player.roll * 0.45;
        this.currentPos.lerp(this.desiredPos, clamp(safeDt * 26, 0, 1));
        this.currentLook.lerp(this.desiredLook, clamp(safeDt * 24, 0, 1));
      } else if (this.mode === 'cinematic') {
        // Sweeping Asphalt action angle that shifts sides along corners & zooms dramatically in mid-air!
        const sideSwing = Math.sin(elapsedSec * 0.55) * 4.2 + this.smoothedLateralShift * 1.6;
        const dist = 7.4 + this.smoothedAirLift * 3.8 + speedRatio * 1.1;
        const height = 2.4 + this.smoothedAirLift * 1.6 + Math.cos(elapsedSec * 0.7) * 0.5;
        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, -dist)
          .addScaledVector(this.right, sideSwing);
        this.desiredPos.y += height;
        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, 7.0);
        this.desiredLook.y += 1.25;
        targetRoll = clamp(sideSwing * -0.018, -0.09, 0.09);
        targetTiltShift = 0.25;
        this.currentPos.lerp(this.desiredPos, clamp(safeDt * 6.5, 0, 1));
        this.currentLook.lerp(this.desiredLook, clamp(safeDt * 11, 0, 1));
      } else {
        // Chase or Far chase
        const isFar = this.mode === 'far';
        const baseDist = isFar ? 10.8 : 7.6;
        const baseHeight = isFar ? 4.75 : 3.35;
        const boostPullback =
          player.nitroMode === 'shockwave'
            ? 1.55
            : player.fireTier === 3
              ? 1.05
              : player.nitroMode !== 'none'
                ? 0.65
                : 0;
        const airPullback = this.smoothedAirLift * 2.4;
        const airHeightOffset = this.smoothedAirLift * 0.85;

        const dist = baseDist + boostPullback + airPullback;
        const height = baseHeight + airHeightOffset;

        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, -dist)
          .addScaledVector(this.right, this.smoothedLateralShift);
        this.desiredPos.y += height;

        // Prevent dipping below road deck on sharp crests
        const minY = this.playerPos.y + 1.25;
        if (this.desiredPos.y < minY) this.desiredPos.y = minY;

        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, isFar ? 11.5 : 10.0)
          .addScaledVector(this.right, this.smoothedLateralShift * 0.35);
        this.desiredLook.y += 1.45 - this.smoothedAirLift * 0.35;

        // Subtle dynamic Dutch roll during high-G CTR drifts & road banking
        targetRoll =
          -player.roll * 0.25 +
          (player.drifting ? player.driftDir * 0.032 : 0) +
          (Math.abs(player.stuntRollAngle) > 0.2 ? Math.sin(player.stuntRollAngle) * 0.08 : 0);

        const posSpring = clamp(safeDt * (isFar ? 9.5 : 11.5), 0, 1);
        const lookSpring = clamp(safeDt * 15.0, 0, 1);
        this.currentPos.lerp(this.desiredPos, posSpring);
        this.currentLook.lerp(this.desiredLook, lookSpring);
      }
    }

    // ------------------------------------------------------------------------
    // SCREEN SHAKE + FOV + APPLY TO CAMERA
    // ------------------------------------------------------------------------
    const boostMicroShake =
      player.nitroMode === 'shockwave'
        ? 0.26
        : player.fireTier === 3
          ? 0.08
          : 0;
    this.shakeDecay = Math.max(
      this.shakeDecay - safeDt * 2.8,
      state.shakeIntensity,
      boostMicroShake,
    );

    const shakeMag = clamp(this.shakeDecay, 0, 1) * 0.42;
    const shakeX =
      (Math.sin(elapsedSec * 57.3) + Math.cos(elapsedSec * 91.7) * 0.5) * shakeMag;
    const shakeY =
      (Math.cos(elapsedSec * 63.1) + Math.sin(elapsedSec * 83.9) * 0.5) * shakeMag * 0.75;

    this.smoothedFov = lerp(this.smoothedFov, targetFov, clamp(safeDt * 7.5, 0, 1));
    if (Math.abs(this.camera.fov - this.smoothedFov) > 0.04) {
      this.camera.fov = this.smoothedFov;
      this.camera.updateProjectionMatrix();
    }

    this.smoothedRoll = lerp(this.smoothedRoll, targetRoll, clamp(safeDt * 8, 0, 1));

    this.camera.position.set(
      this.currentPos.x + this.right.x * shakeX,
      this.currentPos.y + shakeY,
      this.currentPos.z + this.right.z * shakeX,
    );
    this.camera.lookAt(
      this.currentLook.x + this.right.x * shakeX * 0.35,
      this.currentLook.y + shakeY * 0.35,
      this.currentLook.z + this.right.z * shakeX * 0.35,
    );
    if (Math.abs(this.smoothedRoll) > 0.001) {
      this.camera.rotateZ(this.smoothedRoll);
    }

    // Compute smooth Speed Blur & Tilt Shift signals for BrumPostShader
    const rawSpeedBlur =
      state.phase === 'racing'
        ? clamp((Math.abs(player.speedMs) - 36) / 34, 0, 0.72) +
          (player.nitroMode === 'shockwave'
            ? 0.45
            : player.fireTier === 3
              ? 0.28
              : player.nitroMode !== 'none'
                ? 0.16
                : 0)
        : 0;
    this.smoothedSpeedBlur = lerp(
      this.smoothedSpeedBlur,
      clamp(rawSpeedBlur, 0, 1),
      clamp(safeDt * 7, 0, 1),
    );
    this.smoothedTiltShift = lerp(
      this.smoothedTiltShift,
      targetTiltShift,
      clamp(safeDt * 6, 0, 1),
    );

    return {
      speedBlur: this.smoothedSpeedBlur,
      tiltShift: this.smoothedTiltShift,
    };
  }
}
