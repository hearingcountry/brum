import * as THREE from 'three';
import { getVehicle } from '@brum/shared';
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
  private lastPhase: RaceRuntimeState['phase'] | null = null;
  private smoothedYaw = 0;
  private smoothedLateralShift = 0;
  private smoothedAirLift = 0;
  private smoothedFov = 56;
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
    this.lastPhase = null;
    this.smoothedLateralShift = 0;
    this.smoothedAirLift = 0;
    this.smoothedFov = 56;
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

    // Snap cleanly on Restart / Return-to-Title teleports instead of flying across the city
    if (this.initialized && this.currentPos.distanceToSquared(this.playerPos) > 45 * 45) {
      this.initialized = false;
    }

    if (!this.initialized) {
      this.smoothedYaw = player.yaw;
      this.forward.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      this.right.set(-this.forward.z, 0, this.forward.x).normalize();
      if (state.phase === 'preview') {
        const a0 = elapsedSec * 0.22 + 0.55;
        this.currentPos.set(
          this.playerPos.x - Math.sin(this.smoothedYaw + a0) * 5.6,
          this.playerPos.y + 1.85,
          this.playerPos.z - Math.cos(this.smoothedYaw + a0) * 5.6,
        );
        this.currentLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, 1.35)
          .addScaledVector(this.right, 0.3);
        this.currentLook.y += 1.25;
        this.smoothedFov = 48;
      } else {
        this.currentPos.copy(this.playerPos).addScaledVector(this.forward, -5.55);
        this.currentPos.y += 2.35;
        this.currentLook.copy(this.playerPos).addScaledVector(this.forward, 12.5);
        this.currentLook.y += 1.15;
        this.smoothedFov = 56;
      }
      this.initialized = true;
    }

    const isFormula = state.mode === 'formula';
    // Track smoothed heading (gentle lag so drift tail kicks look juicy; Formula blends velocity heading like Opus!)
    const yawFollowRate = this.mode === 'bumper' ? 18 : player.drifting ? 6.8 : 10.5;
    let targetCamYaw = player.yaw;
    if (isFormula && this.mode !== 'bumper' && player.speedMs > 8) {
      const velYaw = Math.atan2(player.vel.x, player.vel.z);
      targetCamYaw = player.yaw + shortestAngleDiff(player.yaw, velYaw) * 0.35;
    }
    this.smoothedYaw +=
      shortestAngleDiff(this.smoothedYaw, targetCamYaw) * clamp(safeDt * yawFollowRate, 0, 1);

    this.forward.set(Math.sin(this.smoothedYaw), 0, Math.cos(this.smoothedYaw)).normalize();
    // Right vector matching spline.ts convention: cross(forward, worldUp)
    this.right.set(-this.forward.z, 0, this.forward.x).normalize();

    let targetFov = 56;
    let targetTiltShift = 0;
    let targetRoll = 0;
    let roadMicroVibY = 0;

    // ------------------------------------------------------------------------
    // PHASE 0: LIVE 3D SHOWROOM PREVIEW (Sunlit street-level orbit behind title!)
    // ------------------------------------------------------------------------
    if (state.phase === 'preview') {
      const orbitAngle = elapsedSec * 0.22 + 0.55;
      const dist = 5.6;
      const height = 1.85 + Math.sin(elapsedSec * 0.35) * 0.08;

      // Opens on rear-3/4 angle showcasing BOTH the gleaming vehicle AND iconic SCBD / Tunjungan skyline ahead!
      const camAngle = this.smoothedYaw + orbitAngle;
      this.desiredPos.set(
        this.playerPos.x - Math.sin(camAngle) * dist,
        this.playerPos.y + height,
        this.playerPos.z - Math.cos(camAngle) * dist,
      );
      this.desiredLook
        .copy(this.playerPos)
        .addScaledVector(this.forward, 1.35)
        .addScaledVector(this.right, 0.3);
      this.desiredLook.y += 1.25;

      targetFov = 48;
      targetTiltShift = 0;

      const blend = this.lastPhase !== 'preview' ? 1.0 : clamp(safeDt * 4.5, 0, 1);
      this.currentPos.lerp(this.desiredPos, blend);
      this.currentLook.lerp(this.desiredLook, blend);
    }
    // ------------------------------------------------------------------------
    // PHASE 1: GROUNDED STREET-LEVEL COUNTDOWN SWOOP INTO LOW CHASE
    // ------------------------------------------------------------------------
    else if (state.phase === 'countdown') {
      const p = clamp(state.introProgress01, 0, 1);
      // Smooth Meter Down / Asphalt street-level swoop from front-3/4 start grid to rear chase!
      const swoop = p * p * (3 - 2 * p);
      const orbitAngle = lerp(Math.PI * 0.44, 0, swoop);
      const orbitDist = lerp(5.2, 5.55, swoop);
      const orbitHeight = lerp(1.75, 2.35, swoop);

      const camDirX = -Math.sin(this.smoothedYaw + orbitAngle);
      const camDirZ = -Math.cos(this.smoothedYaw + orbitAngle);

      this.desiredPos.set(
        this.playerPos.x + camDirX * orbitDist,
        this.playerPos.y + orbitHeight,
        this.playerPos.z + camDirZ * orbitDist,
      );
      this.desiredLook.set(
        this.playerPos.x + this.forward.x * lerp(2.2, 12.5, swoop),
        this.playerPos.y + lerp(1.05, 1.15, swoop),
        this.playerPos.z + this.forward.z * lerp(2.2, 12.5, swoop),
      );
      targetFov = lerp(50, 56, swoop);
      targetTiltShift = 0;

      const blend = clamp(safeDt * 8.0, 0, 1);
      this.currentPos.lerp(this.desiredPos, blend);
      this.currentLook.lerp(this.desiredLook, blend);
    }
    // ------------------------------------------------------------------------
    // PHASE 2: CRISP FINISH PODIUM ORBIT
    // ------------------------------------------------------------------------
    else if (state.phase === 'finished') {
      const a = elapsedSec * 0.5;
      const dist = 6.8;
      const h = 2.2 + Math.sin(elapsedSec * 0.8) * 0.3;
      this.desiredPos.set(
        this.playerPos.x + Math.cos(a) * dist,
        this.playerPos.y + h,
        this.playerPos.z + Math.sin(a) * dist,
      );
      this.desiredLook.set(
        this.playerPos.x,
        this.playerPos.y + 1.15,
        this.playerPos.z,
      );
      targetFov = 50;
      targetTiltShift = 0.15;

      const blend = clamp(safeDt * 4.5, 0, 1);
      this.currentPos.lerp(this.desiredPos, blend);
      this.currentLook.lerp(this.desiredLook, blend);
    }
    // ------------------------------------------------------------------------
    // PHASE 3: ACTIVE RACING (INTIMATE METER DOWN x ASPHALT LOW CHASE)
    // ------------------------------------------------------------------------
    else {
      const absSpeed = Math.abs(player.speedMs);
      const speedRatio = clamp(absSpeed / (isFormula ? 85 : 52), 0, 1.0);

      // Clean, natural dynamic FOV: Arcade 56°..64° (+boost); Formula 58°..72° across 0..306 km/h!
      targetFov = isFormula ? 58 + speedRatio * 14 : 56 + speedRatio * 8;
      if (player.nitroMode === 'shockwave') {
        targetFov = 72;
      } else if (player.fireTier === 3) {
        targetFov = 71;
      } else if (player.nitroMode === 'perfect') {
        targetFov = 68;
      } else if (player.fireTier === 2) {
        targetFov = 67;
      } else if (player.fireTier === 1 || player.nitroMode === 'yellow') {
        targetFov = 65;
      }

      // Subtle tactile asphalt suspension micro-vibration at speed when grounded
      if (player.grounded && absSpeed > 6) {
        const vibAmp = clamp((absSpeed - 6) / (isFormula ? 80 : 50), 0, 1) * (isFormula ? 0.022 : 0.018);
        roadMicroVibY =
          (Math.sin(elapsedSec * 39.0) * 0.6 + Math.cos(elapsedSec * 67.0) * 0.4) * vibAmp;
      }

      // CTR drift lateral sway (slides gently outward to show apex & drift angle)
      const targetLat = player.drifting ? -player.driftDir * (isFormula ? 0.55 : 1.05) : 0;
      this.smoothedLateralShift = lerp(
        this.smoothedLateralShift,
        targetLat,
        clamp(safeDt * 6.5, 0, 1),
      );

      // Dramatic airtime & barrel-roll lift
      const bigAir = !player.grounded && player.airborneTimeMs > 150;
      const targetAirLift = bigAir ? 1.0 : 0.0;
      this.smoothedAirLift = lerp(
        this.smoothedAirLift,
        targetAirLift,
        clamp(safeDt * 4.5, 0, 1),
      );

      // Aim into the next bend without snapping to a parallel carriageway.
      const ahead = state.spline.sample(player.splineS + clamp(player.speedMs * .58, 10, isFormula ? 46 : 32));
      const turn = player.wrongWay ? 0 : clamp(
        ahead.tangent.x * this.right.x + ahead.tangent.z * this.right.z, -.65, .65);
      if (this.mode === 'bumper') {
        targetFov = isFormula ? 58 + speedRatio * 8 : targetFov + 4;
        // Arcade keeps 1.4 m ahead and 1.25 m up. A car with cockpitEye sets its own eye, inside its body.
        const eye = getVehicle(player.vehicleId).cockpitEye ?? { forwardM: 1.4, heightM: 1.25 };
        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, eye.forwardM);
        this.desiredPos.y += eye.heightM;
        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, 28)
          .addScaledVector(this.right, turn * 10);
        this.desiredLook.y += 1.1 + Math.sin(player.pitch) * 6;
        targetRoll = -player.roll * 0.4;
        this.currentPos.lerp(this.desiredPos, clamp(safeDt * 26, 0, 1));
        this.currentLook.lerp(this.desiredLook, clamp(safeDt * 24, 0, 1));
      } else if (this.mode === 'cinematic') {
        // Low dramatic action tracking angle
        const sideSwing = Math.sin(elapsedSec * 0.5) * 3.2 + this.smoothedLateralShift * 1.4;
        const dist = 6.2 + this.smoothedAirLift * 3.0 + speedRatio * 0.8;
        const height = 2.0 + this.smoothedAirLift * 1.3 + Math.cos(elapsedSec * 0.65) * 0.35;
        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, -dist)
          .addScaledVector(this.right, sideSwing);
        this.desiredPos.y += height;
        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, 8.5);
        this.desiredLook.y += 1.15;
        targetRoll = clamp(sideSwing * -0.015, -0.07, 0.07);
        targetTiltShift = 0;
        this.currentPos.lerp(this.desiredPos, clamp(safeDt * 7.0, 0, 1));
        this.currentLook.lerp(this.desiredLook, clamp(safeDt * 12, 0, 1));
      } else {
        // Intimate low Chase or Far chase (Formula sits lower & closer for real 1:1 sense of speed)
        const isFar = this.mode === 'far';
        const baseDist = isFormula ? (isFar ? 6.8 : 4.55) : (isFar ? 8.2 : 5.55);
        const baseHeight = isFormula ? (isFar ? 2.55 : 1.62) : (isFar ? 3.85 : 2.68);
        const boostPullback =
          player.nitroMode === 'shockwave'
            ? 1.05
            : player.fireTier === 3
              ? 0.72
              : player.nitroMode !== 'none'
                ? 0.45
                : isFormula
                  ? (player.throttle ?? 0) * 0.25 * speedRatio - (player.brake ?? 0) * 0.35 * speedRatio
                  : 0;
        const airPullback = this.smoothedAirLift * 1.85;
        const airHeightOffset = this.smoothedAirLift * 0.65;

        const dist = baseDist + boostPullback + airPullback;
        const height = baseHeight + airHeightOffset;

        this.desiredPos
          .copy(this.playerPos)
          .addScaledVector(this.forward, -dist)
          .addScaledVector(this.right, this.smoothedLateralShift);
        this.desiredPos.y += height;

        // Prevent dipping below road deck on sharp crests
        const minY = this.playerPos.y + (isFormula ? 0.95 : 1.15);
        if (this.desiredPos.y < minY) this.desiredPos.y = minY;

        this.desiredLook
          .copy(this.playerPos)
          .addScaledVector(this.forward, isFar ? 13.5 : isFormula ? 16.0 : 12.5)
          .addScaledVector(this.right, this.smoothedLateralShift * 0.3 + turn * (isFormula ? 6.0 : 4.5));
        this.desiredLook.y += (isFormula ? 0.85 : isFar ? 1.3 : 1.15) - this.smoothedAirLift * 0.25;

        // Subtle dynamic Dutch roll during high-G CTR drifts & road banking
        targetRoll =
          -player.roll * 0.22 +
          (player.drifting ? player.driftDir * (isFormula ? 0.015 : 0.026) : 0) +
          (Math.abs(player.stuntRollAngle) > 0.2 ? Math.sin(player.stuntRollAngle) * 0.065 : 0);

        const posSpring = clamp(safeDt * (isFar ? 10.5 : isFormula ? 16.0 : 13.0), 0, 1);
        const lookSpring = clamp(safeDt * (isFormula ? 18.0 : 16.5), 0, 1);
        this.currentPos.lerp(this.desiredPos, posSpring);
        this.currentLook.lerp(this.desiredLook, lookSpring);
      }
    }

    this.lastPhase = state.phase;

    // ------------------------------------------------------------------------
    // SCREEN SHAKE + FOV + APPLY TO CAMERA
    // ------------------------------------------------------------------------
    const boostMicroShake =
      player.nitroMode === 'shockwave'
        ? 0.22
        : player.fireTier === 3
          ? 0.06
          : 0;
    this.shakeDecay = Math.max(
      this.shakeDecay - safeDt * 3.0,
      state.shakeIntensity,
      boostMicroShake,
    );

    const shakeMag = clamp(this.shakeDecay, 0, 1) * 0.36;
    const shakeX =
      (Math.sin(elapsedSec * 57.3) + Math.cos(elapsedSec * 91.7) * 0.5) * shakeMag;
    const shakeY =
      (Math.cos(elapsedSec * 63.1) + Math.sin(elapsedSec * 83.9) * 0.5) * shakeMag * 0.72 +
      roadMicroVibY;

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

    // Compute clean peripheral radial Speed Blur (Arcade > 38 m/s; Formula > 56 m/s ~200 km/h)
    const blurStart = isFormula ? 56 : 38;
    const rawSpeedBlur =
      state.phase === 'racing'
        ? clamp((Math.abs(player.speedMs) - blurStart) / 110, 0, 0.16) +
          (player.nitroMode === 'shockwave'
            ? 0.38
            : player.fireTier === 3
              ? 0.22
              : player.nitroMode !== 'none'
                ? 0.12
                : 0)
        : 0;
    this.smoothedSpeedBlur = lerp(
      this.smoothedSpeedBlur,
      clamp(rawSpeedBlur, 0, 0.24),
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
