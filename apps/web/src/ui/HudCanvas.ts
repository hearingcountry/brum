import {
  FIRE_TIER_LABELS,
  ITEMS_BY_ID,
  VEHICLES_BY_ID,
  type CircuitId,
  type TrackSpline,
  type Vec3,
  type VehicleSimState,
} from '@brum/shared';
import type { CameraMode, QualityPreset, RaceRuntimeState } from '../contracts';
import { formatRaceTime } from '../storage/ProgressionStore';

export interface HudRenderContext {
  fps: number;
  quality: QualityPreset;
  cameraMode: CameraMode;
  projectToScreen: (
    pos: Vec3,
    width: number,
    height: number,
  ) => { x: number; y: number; visible: boolean; scale: number };
}

interface MinimapCache {
  circuitId: CircuitId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: Array<{ x: number; z: number }>;
  startPoint: { x: number; z: number };
  startTangent: { x: number; z: number };
}

const INK = '#08363c';
const CREAM = '#fff6df';
const CREAM_DARK = '#f5e6c3';
const GOLD = '#ffc632';
const CHILI = '#f2542d';
const CYAN = '#00e5ff';
const PURPLE = '#a855f7';
const EMERALD = '#16a34a';
const MAGENTA = '#ec4899';

const FONT_DISPLAY = '"Lilita One", "Impact", "Arial Black", sans-serif';
const FONT_BODY = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: '[C] CHASE',
  far: '[C] FAR',
  bumper: '[C] BUMPER',
  cinematic: '[V] CINEMATIC',
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class HudCanvas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  private driversSheet: HTMLImageElement | null = null;
  private driversSheetReady = false;

  private minimapCache: MinimapCache | null = null;
  private elapsedSec = 0;
  private smoothedSpeedKmh = 0;
  private goBannerTimer = 0;
  private prevPhase: RaceRuntimeState['phase'] | null = null;
  private pauseHitRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('HudCanvas: unable to initialize 2D context.');
    }
    this.ctx = ctx;

    // Preload 4x2 driver portrait sheet for crisp zero-DOM rival overtake toasts
    const img = new Image();
    img.src = '/assets/art/drivers-sheet.jpg';
    img.onload = () => {
      this.driversSheet = img;
      this.driversSheetReady = true;
    };
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, Math.floor(width));
    this.height = Math.max(240, Math.floor(height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  public clear(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.prevPhase = null;
    this.goBannerTimer = 0;
  }

  public hitTestPause(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const r = this.pauseHitRect;
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  public render(state: RaceRuntimeState, dt: number, meta: HudRenderContext): void {
    this.elapsedSec += dt;

    // Track countdown -> racing transition for the 1.2s GASPOL!! splash
    if (this.prevPhase === 'countdown' && state.phase === 'racing') {
      this.goBannerTimer = 1.25;
    }
    this.prevPhase = state.phase;
    if (this.goBannerTimer > 0) {
      this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);
    }

    const player = state.racers[state.playerIndex] ?? state.racers[0];
    if (!player) return;

    const rawKmh = Math.abs(player.speedMs) * 3.6;
    this.smoothedSpeedKmh += (rawKmh - this.smoothedSpeedKmh) * Math.min(1, dt * 14);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const w = this.width;
    const h = this.height;
    const compact = w < 760;

    // 1. 3D-Projected Lock-On Reticle (under HUD widgets)
    if (state.homingTargetId && state.phase === 'racing') {
      const target = state.racers.find((r) => r.id === state.homingTargetId);
      if (target) {
        const proj = meta.projectToScreen(
          { x: target.pos.x, y: target.pos.y + 1.4, z: target.pos.z },
          w,
          h,
        );
        if (proj.visible) {
          this.drawHomingReticle(ctx, proj.x, proj.y, clamp(proj.scale, 0.75, 1.4));
        }
      }
    }

    // 2. Screen-edge status FX (Emak Curse / Jukir Gaib)
    if (player.emakCurseTimerMs > 0) {
      this.drawEmakCurseOverlay(ctx, w, h, player.emakCurseTimerMs);
    }
    if (player.jukirTimerMs > 0) {
      this.drawJukirOverlay(ctx, w, h, player.jukirTimerMs);
    }

    // 3. Top-Left: Rank Badge + Sector Pill + Star Tokens
    this.drawTopLeft(ctx, state, player, compact);

    // 4. Top-Center: Pause Pill + Item Box
    this.drawTopCenter(ctx, player, w, compact);

    // 5. Top-Right: Lap + Clock + FPS/Quality + Tunnel indicator
    this.drawTopRight(ctx, state, player, meta, w, compact);

    // 6. Bottom-Left: Live Track Minimap
    this.drawMinimap(ctx, state, player, h, compact);

    // 7. Bottom-Center: Drift Arc + Fire Tier + Nitro Bar + Heat Gauge + Stunt Combo
    this.drawBottomCenter(ctx, state, player, w, h, compact);

    // 8. Bottom-Right: Retro Speedometer + Camera Mode Pill
    this.drawSpeedometer(ctx, player, meta.cameraMode, w, h, compact);

    // 9. Rival Overtake Toasts (sliding right cardstock cards with portraits)
    this.drawRivalToasts(ctx, state, w, compact);

    // 10. Comic Action Callouts (bouncing center-upper comic bursts)
    this.drawComicCallouts(ctx, state, w, h);

    // 11. Wrong Way Warning
    if (player.wrongWay && state.phase === 'racing') {
      this.drawWrongWay(ctx, w, h);
    }

    // 12. Countdown or GASPOL!! Splash / Finish Splash
    if (state.phase === 'countdown') {
      this.drawCountdown(ctx, state, w, h);
    } else if (this.goBannerTimer > 0) {
      this.drawGoSplash(ctx, state.circuit.id, w, h, this.goBannerTimer / 1.25);
    } else if (state.phase === 'finished') {
      this.drawFinishSplash(ctx, player, w, h);
    }
  }

  private drawCard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fill: string,
    stroke = INK,
    borderWidth = 3,
    shadowOffset = 4,
  ): void {
    ctx.save();
    if (shadowOffset > 0) {
      this.roundRectPath(ctx, x + shadowOffset, y + shadowOffset, w, h, radius);
      ctx.fillStyle = 'rgba(8, 54, 60, 0.48)';
      ctx.fill();
    }
    this.roundRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (borderWidth > 0) {
      ctx.lineWidth = borderWidth;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
    ctx.restore();
  }

  private roundRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  private drawOutlinedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    fill: string,
    stroke = INK,
    lineWidth = 5,
  ): void {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  private drawTopLeft(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 18;
    const rankW = compact ? 84 : 106;
    const rankH = compact ? 64 : 78;

    // Slight paper tilt for die-cut comic pop
    ctx.save();
    ctx.translate(pad + rankW * 0.5, pad + rankH * 0.5);
    ctx.rotate(-0.035);
    const badgeBg =
      player.rank === 1 ? GOLD : player.rank === 2 ? '#e2e8f0' : player.rank === 3 ? '#f59e0b' : CREAM;
    this.drawCard(ctx, -rankW * 0.5, -rankH * 0.5, rankW, rankH, 14, badgeBg, INK, 3.5, 5);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 36 : 46}px ${FONT_DISPLAY}`;
    this.drawOutlinedText(
      ctx,
      `${player.rank}`,
      -14,
      -1,
      player.rank === 1 ? '#ffffff' : CHILI,
      INK,
      5,
    );

    ctx.font = `800 ${compact ? 15 : 18}px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK;
    ctx.fillText(`/${state.racers.length}`, 22, 10);

    ctx.font = `800 ${compact ? 9 : 10}px ${FONT_BODY}`;
    ctx.fillStyle = INK;
    ctx.fillText('POSISI', 20, -14);
    ctx.restore();

    // Sector Name Pill
    const sector =
      state.circuit.sectors[player.sectorIndex] ?? state.spline.getSectorAt(player.splineS);
    const secX = pad + rankW + 10;
    const secY = pad + 4;
    const secLabel = `S${sector.index + 1} · ${sector.name.toUpperCase()}`;
    ctx.font = `800 ${compact ? 11 : 12.5}px ${FONT_BODY}`;
    const secTextW = ctx.measureText(secLabel).width;
    const secW = Math.min(compact ? 200 : 300, secTextW + 24);
    const secH = compact ? 26 : 30;
    this.drawCard(ctx, secX, secY, secW, secH, 9, CREAM, INK, 2.5, 3);
    ctx.save();
    ctx.beginPath();
    ctx.rect(secX + 8, secY, secW - 16, secH);
    ctx.clip();
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(secLabel, secX + 12, secY + secH * 0.5 + 0.5);
    ctx.restore();

    // ⭐ Token Counter (0..10, gold GACOR! at 10)
    const tokX = secX;
    const tokY = secY + secH + 8;
    const isGacor = player.tokens >= 10;
    const tokW = isGacor ? (compact ? 154 : 184) : compact ? 118 : 138;
    const tokH = compact ? 28 : 32;
    const pulse = isGacor ? 1 + Math.sin(this.elapsedSec * 9) * 0.045 : 1;

    ctx.save();
    ctx.translate(tokX + tokW * 0.5, tokY + tokH * 0.5);
    ctx.scale(pulse, pulse);
    this.drawCard(
      ctx,
      -tokW * 0.5,
      -tokH * 0.5,
      tokW,
      tokH,
      10,
      isGacor ? GOLD : CREAM,
      isGacor ? CHILI : INK,
      isGacor ? 3.2 : 2.5,
      3,
    );

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 14 : 16}px ${FONT_DISPLAY}`;
    const starText = `⭐ ${player.tokens}/10`;
    ctx.fillStyle = INK;
    ctx.fillText(starText, -tokW * 0.5 + 10, 1);

    if (isGacor) {
      ctx.textAlign = 'right';
      ctx.font = `900 ${compact ? 13 : 15}px ${FONT_DISPLAY}`;
      this.drawOutlinedText(ctx, 'GACOR!', tokW * 0.5 - 10, 1, '#ffffff', CHILI, 4);
    }
    ctx.restore();
  }

  private drawTopCenter(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    w: number,
    compact: boolean,
  ): void {
    const cx = w * 0.5;
    const topY = compact ? 10 : 14;
    const boxSize = compact ? 64 : 78;
    const isGacor = player.tokens >= 10;
    const itemDef = player.heldItem ? ITEMS_BY_ID[player.heldItem] : null;

    // Pause micro-pill just left of item box
    const pW = compact ? 52 : 68;
    const pH = compact ? 26 : 30;
    const pX = cx - boxSize * 0.5 - pW - 10;
    const pY = topY + (boxSize - pH) * 0.5;
    this.pauseHitRect = { x: pX, y: pY, w: pW, h: pH };
    this.drawCard(ctx, pX, pY, pW, pH, 9, CREAM, INK, 2.5, 3);
    ctx.font = `800 ${compact ? 10 : 11}px ${FONT_BODY}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(compact ? '⏸' : '⏸ ESC', pX + pW * 0.5, pY + pH * 0.5 + 0.5);

    // Item Slot Box
    const ix = cx - boxSize * 0.5;
    const iy = topY;

    ctx.save();
    if (isGacor && itemDef) {
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 14 + Math.sin(this.elapsedSec * 8) * 5;
    }
    this.drawCard(
      ctx,
      ix,
      iy,
      boxSize,
      boxSize,
      16,
      itemDef ? CREAM : 'rgba(255, 246, 223, 0.72)',
      isGacor ? GOLD : INK,
      isGacor ? 4 : 3.2,
      5,
    );
    ctx.restore();

    if (itemDef) {
      // Colored sunburst backing circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, iy + boxSize * 0.44, boxSize * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = itemDef.color;
      ctx.globalAlpha = 0.24;
      ctx.fill();
      ctx.restore();

      // Icon
      ctx.font = `${compact ? 26 : 32}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(itemDef.icon, cx, iy + boxSize * 0.42);

      // Short label pill
      ctx.font = `900 ${compact ? 9.5 : 10.5}px ${FONT_BODY}`;
      ctx.fillStyle = INK;
      ctx.fillText(itemDef.shortLabel, cx, iy + boxSize - 11);

      // Keycap [E] badge top-right of slot
      this.drawCard(ctx, ix + boxSize - 18, iy - 6, 24, 20, 6, GOLD, INK, 2, 2);
      ctx.font = `900 11px ${FONT_BODY}`;
      ctx.fillStyle = INK;
      ctx.fillText('E', ix + boxSize - 6, iy + 5);

      // GACOR gold crown badge top-left when 10 tokens
      if (isGacor) {
        this.drawCard(ctx, ix - 10, iy - 9, 54, 18, 6, CHILI, GOLD, 2, 2);
        ctx.font = `900 9.5px ${FONT_BODY}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText('GACOR!', ix + 17, iy + 0.5);
      }
    } else {
      ctx.font = `900 ${compact ? 22 : 28}px ${FONT_DISPLAY}`;
      ctx.fillStyle = 'rgba(8, 54, 60, 0.28)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', cx, iy + boxSize * 0.44);
      ctx.font = `700 9px ${FONT_BODY}`;
      ctx.fillStyle = 'rgba(8, 54, 60, 0.55)';
      ctx.fillText('PAKET COD', cx, iy + boxSize - 11);
    }
  }

  private drawTopRight(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    meta: HudRenderContext,
    w: number,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 18;
    const panelW = compact ? 142 : 178;
    const panelH = compact ? 62 : 74;
    const x = w - pad - panelW;
    const y = pad;

    this.drawCard(ctx, x, y, panelW, panelH, 14, CREAM, INK, 3.2, 5);

    const displayLap = Math.min(state.totalLaps, Math.max(1, player.lap));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 14 : 17}px ${FONT_DISPLAY}`;
    ctx.fillStyle = CHILI;
    ctx.fillText(`LAP ${displayLap}/${state.totalLaps}`, x + 13, y + (compact ? 19 : 22));

    // Final lap tag
    if (displayLap === state.totalLaps && state.totalLaps > 1) {
      ctx.textAlign = 'right';
      ctx.font = `900 9.5px ${FONT_BODY}`;
      ctx.fillStyle = EMERALD;
      ctx.fillText('FINAL!', x + panelW - 12, y + (compact ? 19 : 22));
    }

    // Race Clock
    ctx.textAlign = 'left';
    ctx.font = `900 ${compact ? 21 : 26}px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK;
    ctx.fillText(formatRaceTime(state.raceTimeMs), x + 13, y + (compact ? 45 : 52));

    // FPS & Quality micro-pill beneath
    const fpsY = y + panelH + 8;
    const fpsText = `${Math.round(meta.fps)} FPS · ${meta.quality.toUpperCase()}`;
    ctx.font = `800 10px ${FONT_BODY}`;
    const pillW = Math.max(104, ctx.measureText(fpsText).width + 18);
    const pillX = w - pad - pillW;
    this.drawCard(ctx, pillX, fpsY, pillW, 22, 7, 'rgba(8, 54, 60, 0.82)', CREAM, 1.5, 0);
    ctx.fillStyle = meta.fps >= 50 ? '#86efac' : GOLD;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fpsText, pillX + pillW * 0.5, fpsY + 11.5);

    // Tunnel acoustics micro-badge when inside Semanggi / MRT / Alun-Alun tunnel
    if (player.inTunnel) {
      const tunText = '🔊 GEMA TEROWONGAN';
      const tunW = 132;
      const tunX = w - pad - tunW;
      const tunY = fpsY + 28;
      this.drawCard(ctx, tunX, tunY, tunW, 22, 7, CYAN, INK, 2, 2);
      ctx.font = `800 9.5px ${FONT_BODY}`;
      ctx.fillStyle = INK;
      ctx.fillText(tunText, tunX + tunW * 0.5, tunY + 11.5);
    }
  }

  private ensureMinimapCache(spline: TrackSpline): MinimapCache {
    if (this.minimapCache && this.minimapCache.circuitId === spline.circuit.id) {
      return this.minimapCache;
    }
    const stride = Math.max(1, Math.floor(spline.sampleCount / 160));
    const points: Array<{ x: number; z: number }> = [];
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < spline.sampleCount; i += stride) {
      const p = spline.samples[i]!.pos;
      points.push({ x: p.x, z: p.z });
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    const s0 = spline.samples[0]!;
    this.minimapCache = {
      circuitId: spline.circuit.id,
      minX,
      maxX,
      minZ,
      maxZ,
      points,
      startPoint: { x: s0.pos.x, z: s0.pos.z },
      startTangent: { x: s0.tangent.x, z: s0.tangent.z },
    };
    return this.minimapCache;
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    h: number,
    compact: boolean,
  ): void {
    const cache = this.ensureMinimapCache(state.spline);
    const size = compact ? 116 : 156;
    const pad = compact ? 12 : 18;
    const x = pad;
    const y = h - pad - size - (compact ? 94 : 0); // leaves room for touch controls on mobile

    this.drawCard(ctx, x, y, size, size, 16, 'rgba(255, 246, 223, 0.9)', INK, 3, 5);

    const innerPad = 18;
    const spanX = Math.max(1, cache.maxX - cache.minX);
    const spanZ = Math.max(1, cache.maxZ - cache.minZ);
    const scale = (size - innerPad * 2) / Math.max(spanX, spanZ);
    const offsetX = x + (size - spanX * scale) * 0.5;
    const offsetY = y + (size - spanZ * scale) * 0.5;

    const toMap = (wx: number, wz: number): { mx: number; my: number } => ({
      mx: offsetX + (wx - cache.minX) * scale,
      my: offsetY + (wz - cache.minZ) * scale,
    });

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < cache.points.length; i++) {
      const pt = toMap(cache.points[i]!.x, cache.points[i]!.z);
      if (i === 0) ctx.moveTo(pt.mx, pt.my);
      else ctx.lineTo(pt.mx, pt.my);
    }
    ctx.closePath();

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = compact ? 8 : 10;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.lineWidth = compact ? 4.5 : 5.8;
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    // Start/Finish tick
    const sp = toMap(cache.startPoint.x, cache.startPoint.z);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sp.mx, sp.my, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ghost dot (cyan!)
    if (state.ghostEnabled && state.ghostFrame) {
      const gp = toMap(state.ghostFrame.pos.x, state.ghostFrame.pos.z);
      ctx.fillStyle = CYAN;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(gp.mx, gp.my, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Rival dots
    for (const r of state.racers) {
      if (r.isPlayer) continue;
      const rp = toMap(r.pos.x, r.pos.z);
      const col = VEHICLES_BY_ID[r.vehicleId]?.colors.primary ?? CHILI;
      ctx.fillStyle = col;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(rp.mx, rp.my, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player pulsing yellow chevron
    const pp = toMap(player.pos.x, player.pos.z);
    const pulseR = 6.5 + Math.sin(this.elapsedSec * 9) * 1.4;
    ctx.fillStyle = 'rgba(255, 198, 50, 0.42)';
    ctx.beginPath();
    ctx.arc(pp.mx, pp.my, pulseR + 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(pp.mx, pp.my);
    // yaw = atan2(dx, dz); map X = +x, map Y = +z
    ctx.rotate(Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw)) * -1 + Math.PI);
    ctx.fillStyle = GOLD;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawBottomCenter(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    w: number,
    h: number,
    compact: boolean,
  ): void {
    const cx = w * 0.5;
    const barW = compact ? Math.min(240, w - 160) : 330;
    const barH = compact ? 22 : 26;
    const barX = cx - barW * 0.5;
    const barY = h - (compact ? 28 : 38) - barH;

    // 1. Asphalt 3-Tier Nitro Bar
    const nitroFrac = clamp(player.nitro / 100, 0, 1);
    const shockReady = player.nitro >= 95 || player.nitroMode === 'shockwave';
    const perfectActive = player.perfectWindowActive || player.nitroMode === 'perfect';

    ctx.save();
    if (shockReady) {
      ctx.shadowColor = PURPLE;
      ctx.shadowBlur = 16 + Math.sin(this.elapsedSec * 12) * 6;
    } else if (perfectActive) {
      ctx.shadowColor = CYAN;
      ctx.shadowBlur = 12;
    }
    this.drawCard(
      ctx,
      barX,
      barY,
      barW,
      barH,
      12,
      '#15272b',
      shockReady ? '#e879f9' : perfectActive ? CYAN : INK,
      3.2,
      4,
    );
    ctx.restore();

    // Inner fill
    const innerPad = 4;
    const fillMaxW = barW - innerPad * 2;
    const fillW = fillMaxW * nitroFrac;
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      if (player.nitroMode === 'shockwave' || shockReady) {
        grad.addColorStop(0, '#c026d3');
        grad.addColorStop(0.5, PURPLE);
        grad.addColorStop(1, CYAN);
      } else if (player.nitroMode === 'perfect') {
        grad.addColorStop(0, '#0284c7');
        grad.addColorStop(1, CYAN);
      } else {
        grad.addColorStop(0, GOLD);
        grad.addColorStop(0.65, '#f97316');
        grad.addColorStop(1, CHILI);
      }
      ctx.save();
      this.roundRectPath(ctx, barX + innerPad, barY + innerPad, fillW, barH - innerPad * 2, 8);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    // Highlighted Cyan Perfect Nitro Zone band
    if (player.perfectWindowActive && player.nitroMode === 'yellow') {
      const zoneX = barX + innerPad + fillMaxW * 0.42;
      const zoneW = fillMaxW * 0.24;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 229, 255, 0.55)';
      ctx.fillRect(zoneX, barY + 2, zoneW, barH - 4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(zoneX, barY + 2, zoneW, barH - 4);
      ctx.restore();
    }

    // 3 segment divider ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 2;
    for (const frac of [0.33, 0.66]) {
      const tx = barX + innerPad + fillMaxW * frac;
      ctx.beginPath();
      ctx.moveTo(tx, barY + 4);
      ctx.lineTo(tx, barY + barH - 4);
      ctx.stroke();
    }

    // Nitro Label overlay
    ctx.font = `900 ${compact ? 11 : 12.5}px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const nitroLabel =
      player.nitroMode === 'shockwave'
        ? '⚡ SHOCKWAVE UNGU!! ⚡'
        : shockReady
          ? '⚡ SHOCKWAVE SIAP! (2× SHIFT)'
          : player.perfectWindowActive
            ? '💠 PERFECT NITRO! [SHIFT]'
            : `NITRO ${Math.round(player.nitro)}% · [SHIFT]`;
    this.drawOutlinedText(ctx, nitroLabel, cx, barY + barH * 0.5 + 0.5, '#ffffff', INK, 3.5);

    let stackY = barY - 12;

    // 2. Surabaya 42°C Heat Gauge when heat42 weather & heat > 0.05
    if (state.weatherId === 'heat42' && player.heatLevel > 0.05) {
      const heatW = barW * 0.72;
      const heatH = 16;
      const heatX = cx - heatW * 0.5;
      const heatY = stackY - heatH;
      const heatFrac = clamp(player.heatLevel, 0, 1);
      const cooling = player.inTunnel;

      this.drawCard(ctx, heatX, heatY, heatW, heatH, 8, '#2b1313', INK, 2.2, 2);
      this.roundRectPath(ctx, heatX + 3, heatY + 3, (heatW - 6) * heatFrac, heatH - 6, 5);
      ctx.fillStyle = cooling ? CYAN : heatFrac > 0.75 ? '#ef4444' : '#f97316';
      ctx.fill();

      ctx.font = `800 9.5px ${FONT_BODY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.drawOutlinedText(
        ctx,
        cooling ? '❄️ ADEM TEROWONGAN' : `🔥 ASPAL MENDIDIH 42°C (${Math.round(heatFrac * 100)}%)`,
        cx,
        heatY + heatH * 0.5 + 0.5,
        '#ffffff',
        INK,
        3,
      );
      stackY = heatY - 10;
    }

    // 3. Active Fire Tier Halo Pill (CTR Fire Reserve!)
    if (player.fireTier > 0) {
      const label = FIRE_TIER_LABELS[player.fireTier];
      const pillW = compact ? 156 : 196;
      const pillH = compact ? 26 : 30;
      const pillX = cx - pillW * 0.5;
      const pillY = stackY - pillH;
      const tierColor =
        player.fireTier === 3 ? CYAN : player.fireTier === 2 ? '#fb923c' : GOLD;

      ctx.save();
      ctx.shadowColor = tierColor;
      ctx.shadowBlur = player.fireTier === 3 ? 16 : 10;
      this.drawCard(ctx, pillX, pillY, pillW, pillH, 13, tierColor, INK, 2.8, 3);
      ctx.restore();

      // Tiny reserve meter strip at bottom of pill
      const resFrac = clamp(player.reserveTimerMs / 4500, 0, 1);
      ctx.fillStyle = 'rgba(8, 54, 60, 0.28)';
      ctx.fillRect(pillX + 12, pillY + pillH - 6, pillW - 24, 3.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pillX + 12, pillY + pillH - 6, (pillW - 24) * resFrac, 3.5);

      ctx.font = `900 ${compact ? 12 : 14}px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.drawOutlinedText(
        ctx,
        player.fireTier === 3 ? `⚡ ${label}!` : `🔥 ${label}`,
        cx,
        pillY + pillH * 0.44,
        '#ffffff',
        INK,
        3.5,
      );
      stackY = pillY - 10;
    }

    // 4. Stunt Combo / Airborne Trick Pill
    if (!player.grounded && (player.airborneTimeMs > 220 || player.stuntCombo > 0)) {
      const stuntText =
        player.stuntCombo > 0
          ? `🌀 STUNT COMBO ×${player.stuntCombo}!`
          : '✈️ AIRTIME! [SPACE + WASD] FLIP';
      const stW = compact ? 185 : 225;
      const stH = 26;
      const stX = cx - stW * 0.5;
      const stY = stackY - stH;
      this.drawCard(ctx, stX, stY, stW, stH, 10, MAGENTA, INK, 2.5, 3);
      ctx.font = `900 11.5px ${FONT_BODY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.drawOutlinedText(ctx, stuntText, cx, stY + stH * 0.5 + 0.5, '#ffffff', INK, 3);
      stackY = stY - 10;
    }

    // 5. CTR 3-Stage Drift Arc Gauge (appears dynamically when drifting!)
    if (player.drifting || player.driftGauge > 0.03) {
      const arcR = compact ? 54 : 72;
      const arcCx = cx;
      const arcCy = stackY + 14;
      const startA = Math.PI * 1.12;
      const endA = Math.PI * 1.88;
      const gauge = clamp(player.driftGauge, 0, 1);
      const fillA = startA + (endA - startA) * gauge;

      ctx.save();
      // Background arc
      ctx.beginPath();
      ctx.arc(arcCx, arcCy, arcR, startA, endA);
      ctx.lineWidth = compact ? 14 : 18;
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(arcCx, arcCy, arcR, startA, endA);
      ctx.lineWidth = compact ? 9 : 12;
      ctx.strokeStyle = 'rgba(255, 246, 223, 0.25)';
      ctx.stroke();

      // Colored stage arc fill
      if (gauge > 0.01) {
        const arcColor =
          player.driftStage >= 3
            ? '#ff2e63'
            : player.driftStage === 2
              ? '#fb923c'
              : player.driftStage === 1
                ? GOLD
                : '#fde047';
        ctx.beginPath();
        ctx.arc(arcCx, arcCy, arcR, startA, fillA);
        ctx.lineWidth = compact ? 9.5 : 12.5;
        ctx.strokeStyle = arcColor;
        ctx.stroke();
      }

      // Stage tick marks at 0.35, 0.65, 0.88
      for (const mark of [0.35, 0.65, 0.88]) {
        const ang = startA + (endA - startA) * mark;
        const x1 = arcCx + Math.cos(ang) * (arcR - 8);
        const y1 = arcCy + Math.sin(ang) * (arcR - 8);
        const x2 = arcCx + Math.cos(ang) * (arcR + 8);
        const y2 = arcCy + Math.sin(ang) * (arcR + 8);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }

      // Dynamic Boost prompt
      const prompt =
        player.driftStage >= 3
          ? '🔥 [SHIFT] MENYALA!!'
          : player.driftStage === 2
            ? '⚡ [SHIFT] BOOST T2!'
            : player.driftStage === 1
              ? '[SHIFT] BOOST!'
              : 'CTR DRIFT...';
      const flashScale = player.driftStage >= 1 ? 1 + Math.sin(this.elapsedSec * 18) * 0.08 : 1;
      ctx.translate(arcCx, arcCy - arcR - 14);
      ctx.scale(flashScale, flashScale);
      ctx.font = `900 ${compact ? 14 : 17}px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.drawOutlinedText(
        ctx,
        prompt,
        0,
        0,
        player.driftStage >= 3 ? GOLD : '#ffffff',
        INK,
        4.5,
      );
      ctx.restore();
    }
  }

  private drawSpeedometer(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    cameraMode: CameraMode,
    w: number,
    h: number,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 18;
    const radius = compact ? 52 : 68;
    const cx = w - pad - radius - 8;
    const cy = h - pad - radius * 0.72 - (compact ? 110 : 14);

    // Backing cardstock circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx + 4, cy + 4, radius + 5, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(8, 54, 60, 0.44)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius + 5, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Colored speed arc track (0..260 km/h)
    const startA = Math.PI * 0.92;
    const endA = Math.PI * 2.08;
    const kmh = clamp(this.smoothedSpeedKmh, 0, 275);
    const speedFrac = clamp(kmh / 260, 0, 1);

    ctx.beginPath();
    ctx.arc(cx, cy, radius - 8, startA, endA);
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.strokeStyle = CREAM_DARK;
    ctx.stroke();

    const activeColor =
      player.nitroMode === 'shockwave'
        ? PURPLE
        : player.fireTier === 3 || kmh >= 215
          ? CYAN
          : kmh >= 165
            ? CHILI
            : GOLD;

    ctx.beginPath();
    ctx.arc(cx, cy, radius - 8, startA, startA + (endA - startA) * speedFrac);
    ctx.lineWidth = 8.5;
    ctx.strokeStyle = activeColor;
    ctx.stroke();

    // Dial tick marks
    for (let i = 0; i <= 13; i++) {
      const f = i / 13;
      const ang = startA + (endA - startA) * f;
      const major = i % 2 === 0;
      const r0 = radius - (major ? 20 : 15);
      const r1 = radius - 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineWidth = major ? 2.4 : 1.3;
      ctx.strokeStyle = i >= 10 ? CHILI : INK;
      ctx.stroke();
    }

    // Animated speedometer needle
    const needleA = startA + (endA - startA) * speedFrac;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(needleA) * 8, cy - Math.sin(needleA) * 8);
    ctx.lineTo(cx + Math.cos(needleA) * (radius - 14), cy + Math.sin(needleA) * (radius - 14));
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = CHILI;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();

    // Digital readout pill
    const digW = compact ? 74 : 90;
    const digH = compact ? 30 : 34;
    this.drawCard(ctx, cx - digW * 0.5, cy + 12, digW, digH, 9, INK, GOLD, 2.2, 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 19 : 23}px ${FONT_DISPLAY}`;
    ctx.fillStyle = kmh >= 210 ? CYAN : GOLD;
    ctx.fillText(`${Math.round(kmh)}`, cx - 10, cy + 12 + digH * 0.5 + 1);
    ctx.font = `800 8.5px ${FONT_BODY}`;
    ctx.fillStyle = CREAM;
    ctx.fillText('KM/H', cx + 23, cy + 12 + digH * 0.5 + 2);
    ctx.restore();

    // Camera Mode Pill under speedometer
    if (!compact) {
      const camText = CAMERA_LABELS[cameraMode];
      const camW = 108;
      const camX = w - pad - camW;
      const camY = h - pad - 24;
      this.drawCard(ctx, camX, camY, camW, 22, 7, 'rgba(255, 246, 223, 0.88)', INK, 2, 2);
      ctx.font = `800 10px ${FONT_BODY}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(camText, camX + camW * 0.5, camY + 11.5);
    }
  }

  private drawHomingReticle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
  ): void {
    const r = 34 * scale;
    const pulse = 1 + Math.sin(this.elapsedSec * 16) * 0.1;

    ctx.save();
    ctx.translate(x, y);
    ctx.save();
    ctx.rotate(this.elapsedSec * 2.4);
    ctx.scale(pulse, pulse);

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, a + 0.25, a + Math.PI * 0.5 - 0.25);
      ctx.stroke();
    }
    ctx.restore();

    // Center crosshair dot
    ctx.fillStyle = '#22c55e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Label tag
    const tagW = 128;
    this.drawCard(ctx, -tagW * 0.5, -r - 28, tagW, 22, 6, '#22c55e', INK, 2.2, 2);
    ctx.font = `900 10.5px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.fillText('🎯 LOCK: GAS MELON!', 0, -r - 16.5);
    ctx.restore();
  }

  private drawEmakCurseOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    remainingMs: number,
  ): void {
    const flash = 0.5 + 0.5 * Math.sin(this.elapsedSec * 14);

    // Pulsing warning screen border
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${0.4 + flash * 0.35})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    // Dizzy spinning comic eyes on left and right edges
    for (const side of [-1, 1]) {
      const ex = side < 0 ? 58 : w - 58;
      const ey = h * 0.44;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Rotating dizzy spiral
      ctx.rotate(this.elapsedSec * 8 * side);
      ctx.strokeStyle = MAGENTA;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let t = 0; t < Math.PI * 4.5; t += 0.25) {
        const sr = t * 1.6;
        const sx = Math.cos(t) * sr;
        const sy = Math.sin(t) * sr;
        if (t === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Top-center chaotic curse banner
    const bannerW = Math.min(w - 36, 460);
    const bannerH = 44;
    const bx = w * 0.5 - bannerW * 0.5;
    const by = 104 + Math.sin(this.elapsedSec * 12) * 3;
    this.drawCard(ctx, bx, by, bannerW, bannerH, 12, '#ef4444', GOLD, 3.5, 5);
    ctx.font = `900 ${w < 640 ? 14 : 18}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.drawOutlinedText(
      ctx,
      `⚠️ SEIN KIRI... BELOK KANAN! SETIR TERBALIK (${(remainingMs / 1000).toFixed(1)}s)`,
      w * 0.5,
      by + bannerH * 0.5 + 1,
      GOLD,
      INK,
      4,
    );
    ctx.restore();
  }

  private drawJukirOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    remainingMs: number,
  ): void {
    const bannerW = Math.min(w - 36, 400);
    const bannerH = 44;
    const bx = w * 0.5 - bannerW * 0.5;
    const by = 156;

    ctx.save();
    this.drawCard(ctx, bx, by, bannerW, bannerH, 12, '#f97316', '#fde047', 3.5, 5);
    ctx.font = `900 ${w < 640 ? 14 : 17.5}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.drawOutlinedText(
      ctx,
      `🦺 PRIIIT! TERUS... KENA! -Rp 2.000 (${(remainingMs / 1000).toFixed(1)}s)`,
      w * 0.5,
      by + bannerH * 0.5 + 1,
      '#ffffff',
      INK,
      4,
    );
    ctx.restore();
  }

  private drawComicCallouts(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    w: number,
    h: number,
  ): void {
    const now = state.raceTimeMs;
    const active = state.callouts.filter(
      (c) => now >= c.createdAtMs && now - c.createdAtMs < c.durationMs,
    );
    if (active.length === 0) return;

    // Show up to 3 most recent callouts stacked cleanly
    const visible = active.slice(-3);
    for (let i = 0; i < visible.length; i++) {
      const c = visible[i]!;
      const age = (now - c.createdAtMs) / Math.max(1, c.durationMs);
      const popIn = age < 0.14 ? 0.55 + (age / 0.14) * 0.55 : age < 0.24 ? 1.1 - ((age - 0.14) / 0.1) * 0.1 : 1.0;
      const alpha = age > 0.78 ? clamp((1 - age) / 0.22, 0, 1) : 1;
      const floatY = h * 0.28 - i * 48 - age * 18;
      const tilt = i % 2 === 0 ? -0.045 : 0.04;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(w * 0.5, floatY);
      ctx.rotate(tilt);
      ctx.scale((c.scale ?? 1) * popIn, (c.scale ?? 1) * popIn);

      ctx.font = `900 ${w < 640 ? 24 : 34}px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.drawOutlinedText(ctx, c.text, 0, 0, c.color || GOLD, INK, 7);

      if (c.subtext) {
        ctx.font = `900 ${w < 640 ? 12 : 14}px ${FONT_BODY}`;
        this.drawOutlinedText(ctx, c.subtext, 0, 24, '#ffffff', INK, 4);
      }
      ctx.restore();
    }
  }

  private drawRivalToasts(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    w: number,
    compact: boolean,
  ): void {
    const now = state.raceTimeMs;
    const active = state.toasts.filter(
      (t) => now >= t.createdAtMs && now - t.createdAtMs < t.durationMs,
    );
    if (active.length === 0) return;

    const toast = active[active.length - 1]!;
    const age = (now - toast.createdAtMs) / Math.max(1, toast.durationMs);
    const slideIn = age < 0.12 ? age / 0.12 : age > 0.85 ? (1 - age) / 0.15 : 1;
    const eased = 1 - Math.pow(1 - clamp(slideIn, 0, 1), 3);

    const cardW = compact ? 228 : 292;
    const cardH = compact ? 64 : 74;
    const pad = compact ? 12 : 18;
    const targetX = w - pad - cardW;
    const x = targetX + (1 - eased) * (cardW + 30);
    const y = compact ? 126 : 138;

    ctx.save();
    this.drawCard(ctx, x, y, cardW, cardH, 14, CREAM, INK, 3, 5);

    // Cropped portrait from drivers-sheet.jpg (4x2 grid)
    const avatarSize = cardH - 14;
    const ax = x + 8;
    const ay = y + 7;
    ctx.save();
    this.roundRectPath(ctx, ax, ay, avatarSize, avatarSize, 10);
    ctx.clip();
    if (this.driversSheetReady && this.driversSheet) {
      const idx = clamp(Math.floor(toast.portraitIndex), 0, 7);
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const cellW = this.driversSheet.naturalWidth / 4;
      const cellH = this.driversSheet.naturalHeight / 2;
      ctx.drawImage(
        this.driversSheet,
        col * cellW,
        row * cellH,
        cellW,
        cellH,
        ax,
        ay,
        avatarSize,
        avatarSize,
      );
    } else {
      ctx.fillStyle = GOLD;
      ctx.fillRect(ax, ay, avatarSize, avatarSize);
    }
    ctx.restore();

    this.roundRectPath(ctx, ax, ay, avatarSize, avatarSize, 10);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Driver name & Indonesian trash-talk quote
    const textX = ax + avatarSize + 10;
    const textMaxW = cardW - avatarSize - 26;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `900 ${compact ? 12 : 13.5}px ${FONT_DISPLAY}`;
    ctx.fillStyle = CHILI;
    ctx.fillText(toast.driverName.toUpperCase(), textX, y + 10, textMaxW);

    ctx.font = `700 ${compact ? 11 : 12.5}px ${FONT_BODY}`;
    ctx.fillStyle = INK;
    this.drawWrappedText(ctx, `“${toast.quote}”`, textX, y + 29, textMaxW, compact ? 14 : 16, 2);
    ctx.restore();
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines: number,
  ): void {
    const words = text.split(' ');
    let line = '';
    let lineCount = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i]!;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y + lineCount * lineHeight, maxWidth);
        line = words[i]!;
        lineCount++;
        if (lineCount >= maxLines - 1) break;
      } else {
        line = test;
      }
    }
    if (line && lineCount < maxLines) {
      ctx.fillText(line, x, y + lineCount * lineHeight, maxWidth);
    }
  }

  private drawWrongWay(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const flash = Math.sin(this.elapsedSec * 14) > -0.25;
    if (!flash) return;

    const bw = Math.min(w - 40, 340);
    const bh = 54;
    const bx = w * 0.5 - bw * 0.5;
    const by = h * 0.34;
    this.drawCard(ctx, bx, by, bw, bh, 14, GOLD, CHILI, 4, 6);
    ctx.font = `900 22px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.drawOutlinedText(ctx, '⚠️ PUTAR BALIK BANG! [R]', w * 0.5, by + bh * 0.5 + 1, CHILI, INK, 4);
  }

  private drawCountdown(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    w: number,
    h: number,
  ): void {
    const sec = Math.ceil(state.countdownMs / 1000);
    if (sec <= 0 || sec > 3) return;

    const isSurabaya = state.circuit.id === 'surabaya-tunjungan';
    const sublines: Record<number, string> = isSurabaya
      ? { 3: 'SIAP REK!', 2: 'OJOK KENDOR!', 1: 'WANI?!' }
      : { 3: 'SIAPIN MENTAL!', 2: 'KOPLING INJEK!', 1: 'SEIN KIRI...' };

    const fracInSec = 1 - ((state.countdownMs % 1000) || 1000) / 1000;
    const scale = 1.45 - Math.min(1, fracInSec * 3.5) * 0.45;
    const numColor = sec === 3 ? GOLD : sec === 2 ? '#fb923c' : CHILI;

    ctx.save();
    ctx.translate(w * 0.5, h * 0.4);
    ctx.scale(scale, scale);

    this.drawComicStarburst(ctx, 0, -6, 92, 62, 12, CREAM, INK);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 94px ${FONT_DISPLAY}`;
    this.drawOutlinedText(ctx, `${sec}`, 0, -10, numColor, INK, 10);

    ctx.font = `900 28px ${FONT_DISPLAY}`;
    this.drawOutlinedText(ctx, sublines[sec] ?? '', 0, 74, '#ffffff', INK, 6);
    ctx.restore();
  }

  private drawGoSplash(
    ctx: CanvasRenderingContext2D,
    circuitId: CircuitId,
    w: number,
    h: number,
    remaining01: number,
  ): void {
    const label = circuitId === 'surabaya-tunjungan' ? 'GASPOL REK!!' : 'GASPOL!!';
    const progress = 1 - remaining01;
    const scale = progress < 0.2 ? 0.6 + (progress / 0.2) * 0.65 : 1.25 - (progress - 0.2) * 0.25;
    const alpha = remaining01 < 0.25 ? remaining01 / 0.25 : 1;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(w * 0.5, h * 0.38);
    ctx.rotate(-0.06);
    ctx.scale(scale, scale);

    this.drawComicStarburst(ctx, 0, 0, 150, 96, 14, GOLD, INK);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${w < 640 ? 48 : 74}px ${FONT_DISPLAY}`;
    this.drawOutlinedText(ctx, label, 0, 4, '#ffffff', INK, 10);
    ctx.restore();
  }

  private drawFinishSplash(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    w: number,
    h: number,
  ): void {
    const pulse = 1 + Math.sin(this.elapsedSec * 7) * 0.04;
    ctx.save();
    ctx.translate(w * 0.5, h * 0.36);
    ctx.rotate(-0.04);
    ctx.scale(pulse, pulse);

    this.drawComicStarburst(ctx, 0, 0, 165, 108, 16, GOLD, INK);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${w < 640 ? 44 : 66}px ${FONT_DISPLAY}`;
    this.drawOutlinedText(
      ctx,
      player.rank === 1 ? 'JUARA #1!!' : `FINIS #${player.rank}!`,
      0,
      -6,
      '#ffffff',
      INK,
      10,
    );
    ctx.font = `900 22px ${FONT_DISPLAY}`;
    this.drawOutlinedText(ctx, formatRaceTime(player.finishTimeMs), 0, 46, GOLD, INK, 5);
    ctx.restore();
  }

  private drawComicStarburst(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
    points: number,
    fill: string,
    stroke: string,
  ): void {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const ang = (i * Math.PI) / points + this.elapsedSec * 0.35;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}
