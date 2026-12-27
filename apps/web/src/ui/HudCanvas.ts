import {
  FIRE_TIER_LABELS,
  ITEMS_BY_ID,
  VEHICLES_BY_ID,
  isActionAllowed,
  type CircuitId,
  type RaceMode,
  type RaceModeAction,
  type TrackSpline,
  type Vec3,
  type VehicleSimState,
} from '@brum/shared';
import type { CameraMode, QualityPreset, RaceRuntimeState } from '../contracts';
import { formatRaceTime } from '../storage/ProgressionStore';

export interface HudRenderContext {
  touch: boolean;
  compactTouch: boolean;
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

// Sleek Motorsport Telemetry Palette
const GLASS_BG = 'rgba(10, 14, 24, 0.72)';
const GLASS_SOFT = 'rgba(10, 14, 24, 0.46)';
const BORDER_LIGHT = 'rgba(255, 255, 255, 0.14)';
const BORDER_DIM = 'rgba(255, 255, 255, 0.08)';
const TEXT_WHITE = '#F8FAFC';
const TEXT_MUTED = 'rgba(203, 213, 225, 0.72)';
const TEXT_SUBTLE = 'rgba(203, 213, 225, 0.48)';
const GOLD = '#F5B82E';
const GOLD_BRIGHT = '#FFD363';
const CORAL = '#F04E2A';
const CYAN = '#22D3EE';
const MAGENTA = '#E879F9';
const PURPLE = '#A855F7';
const EMERALD = '#22C55E';

const FONT_SANS = '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_MONO = 'ui-monospace, "SFMono-Regular", "Cascadia Code", Consolas, monospace';

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: '[C] CHASE',
  far: '[C] FAR',
  bumper: '[C] BUMPER',
  cinematic: '[V] CINEMA',
};

/** `action` hides a hint when the race mode refuses that action. */
const CONTROL_HINTS: Array<{ key: string; label: string; action?: RaceModeAction }> = [
  { key: 'W/↑', label: 'Gas' },
  { key: 'S/↓', label: 'Rem' },
  { key: 'A/D', label: 'Belok' },
  { key: 'SPACE', label: 'Drift / Hop', action: 'hop' },
  { key: 'SHIFT', label: 'Nitro', action: 'nitro' },
  { key: 'E', label: 'Item', action: 'item' },
  { key: 'C', label: 'Kamera' },
];

/** Formula keeps SPACE as a drift hold; its tap-hop is refused, so the label says Drift. */
function controlHintsFor(mode: RaceMode): Array<{ key: string; label: string }> {
  return CONTROL_HINTS.filter((hint) => !hint.action || isActionAllowed(mode, hint.action))
    .map((hint) => (hint.action === 'hop' && !isActionAllowed(mode, 'hop') ? { ...hint, label: 'Drift' } : hint));
}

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
  private smoothedRpm01 = 0.14;
  private goBannerTimer = 0;
  private prevPhase: RaceRuntimeState['phase'] | null = null;
  private lastCountdownSec = 0;
  private countdownPopAge = 0;
  private pauseHitRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('HudCanvas: unable to initialize 2D context.');
    }
    this.ctx = ctx;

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
    this.lastCountdownSec = 0;
    this.countdownPopAge = 0;
    this.pauseHitRect = { x: 0, y: 0, w: 0, h: 0 };
  }

  public hitTestPause(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const r = this.pauseHitRect;
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  private touch = false;

  public render(state: RaceRuntimeState, dt: number, meta: HudRenderContext): void {
    this.elapsedSec += dt;

    if (this.prevPhase === 'countdown' && state.phase === 'racing') {
      this.goBannerTimer = 1.15;
    }
    this.prevPhase = state.phase;
    if (this.goBannerTimer > 0) {
      this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);
    }

    const player = state.racers[state.playerIndex] ?? state.racers[0];
    if (!player) return;

    const rawKmh = Math.abs(player.speedMs) * 3.6;
    this.smoothedSpeedKmh += (rawKmh - this.smoothedSpeedKmh) * Math.min(1, dt * 15);

    const targetRpm = this.resolveRpm01(player, state.phase);
    this.smoothedRpm01 += (targetRpm - this.smoothedRpm01) * Math.min(1, dt * 14);

    if (state.phase === 'countdown') {
      const sec = clamp(Math.ceil(state.countdownMs / 900), 1, 3);
      if (sec !== this.lastCountdownSec) {
        this.lastCountdownSec = sec;
        this.countdownPopAge = 0;
      } else {
        this.countdownPopAge += dt;
      }
    } else {
      this.lastCountdownSec = 0;
    }

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const w = this.width;
    const h = this.height;
    this.touch = meta.touch;
    const compact = w < 760 || meta.touch;
    // Match the two pad sizes in brum.css. Keep the dial clear of Nitro in landscape.
    const smallPad = w <= 420 || h <= 440;
    const rows = meta.compactTouch ? 2 : 3;
    const padHeight = meta.touch ? rows * (smallPad ? 56 : 74) + 18 : 0;

    // 1. 3D-Projected Homing Lock-On Reticle
    if (state.homingTargetId && state.phase === 'racing') {
      const target = state.racers.find((r) => r.id === state.homingTargetId);
      if (target) {
        const proj = meta.projectToScreen(
          { x: target.pos.x, y: target.pos.y + 1.4, z: target.pos.z },
          w,
          h,
        );
        if (proj.visible) {
          this.drawHomingReticle(ctx, proj.x, proj.y, clamp(proj.scale, 0.75, 1.35));
        }
      }
    }

    // 2. Subtle Status Overlays (Emak Curse / Jukir Gaib)
    if (player.emakCurseTimerMs > 0) {
      this.drawEmakCurseOverlay(ctx, w, h, player.emakCurseTimerMs);
    }
    if (player.jukirTimerMs > 0) {
      this.drawJukirOverlay(ctx, w, player.jukirTimerMs);
    }

    // 3. Top-Left: Minimalist Position + Lap + Sector + Token Chip
    this.drawTopLeft(ctx, state, player, compact);

    // 4. Top-Center: Compact Translucent Held Item Card (no item slot where the mode refuses items)
    if (isActionAllowed(state.mode, 'item')) this.drawTopCenter(ctx, player, w, compact);

    // 5. Top-Right: Tabular Race Clock + Pause Button + Low-Contrast Perf
    this.drawTopRight(ctx, state, player, meta, w, compact);

    // 6. Bottom-Left: Clean Transparent Minimap
    this.drawMinimap(ctx, state, player, h - (meta.touch && !meta.compactTouch ? 72 : 0), compact);

    // 7. Bottom-Center: Sleek Nitro Bar, Drift Charge, Fire Tier & Heat
    this.drawBottomCenter(ctx, state, player, w, meta.touch && w < 540 ? h - padHeight : h, compact);

    // 8. Bottom-Right: Realistic Circular Tachometer + Gear + Speedometer
    this.drawTachometer(ctx, player, meta.cameraMode, w, h - Math.max(0, padHeight - 104), compact);

    // 9. First-Time Control Hint Strip (countdown + first 6s of race, fades 4.5s..6.0s)
    if (!compact && (state.phase === 'countdown' || (state.phase === 'racing' && state.raceTimeMs < 6000))) {
      const alpha =
        state.phase === 'countdown'
          ? 0.96
          : state.raceTimeMs < 4500
            ? 0.96
            : clamp(1 - (state.raceTimeMs - 4500) / 1500, 0, 1);
      if (alpha > 0.01) {
        this.drawControlHintStrip(ctx, w, h, alpha, controlHintsFor(state.mode));
      }
    }

    // 10. Sleek Rival Overtake Toasts
    this.drawRivalToasts(ctx, state, w, compact);

    // 11. Tasteful Non-Intrusive Callouts (y = 18%, max 2, smooth fade)
    this.drawCallouts(ctx, state, w, h);

    // 12. Wrong Way Warning
    if (player.wrongWay && state.phase === 'racing') {
      this.drawWrongWay(ctx, w, h);
    }

    // 13. Motorsport Start Lights (3-2-1-GASPOL!) & Finish Ribbon
    if (state.phase === 'countdown') {
      this.drawCountdownLights(ctx, state, player, w, h);
    } else if (state.phase === 'finished') {
      this.drawFinishBanner(ctx, player, w, h);
    } else if (state.phase === 'racing' && state.raceTimeMs < 1150 && this.goBannerTimer > 0) {
      this.drawGoLights(ctx, state.circuit.id, w, h, this.goBannerTimer / 1.15);
    }
  }

  private resolveRpm01(player: VehicleSimState, phase: RaceRuntimeState['phase']): number {
    if (typeof player.rpm01 === 'number' && Number.isFinite(player.rpm01)) {
      return clamp(player.rpm01, 0.08, 1);
    }
    if (phase === 'countdown') {
      const rev = (player.throttle ?? 0) > 0.35 ? 0.62 + Math.sin(this.elapsedSec * 28) * 0.06 : 0.16;
      return rev;
    }
    const kmh = Math.abs(player.speedMs) * 3.6;
    const gearSpan = 46;
    const inGear = (kmh % gearSpan) / gearSpan;
    const base = clamp(0.18 + inGear * 0.68 + (kmh / 240) * 0.22, 0.12, 0.98);
    return player.nitroMode !== 'none' ? clamp(base + 0.14, 0, 1) : base;
  }

  private resolveGearLabel(player: VehicleSimState, phase: RaceRuntimeState['phase']): string {
    if (typeof player.gear === 'number' && Number.isFinite(player.gear)) {
      if (player.gear < 0) return 'R';
      if (player.gear === 0) return 'N';
      return `${Math.min(6, Math.round(player.gear))}`;
    }
    if (phase === 'countdown') return 'N';
    if (player.speedMs < -1.2) return 'R';
    const kmh = Math.abs(player.speedMs) * 3.6;
    if (kmh < 4) return '1';
    if (kmh < 52) return '1';
    if (kmh < 96) return '2';
    if (kmh < 142) return '3';
    if (kmh < 188) return '4';
    return '5';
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

  private drawGlassPanel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fill = GLASS_BG,
    border = BORDER_LIGHT,
    lineWidth = 1,
  ): void {
    ctx.save();
    this.roundRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (lineWidth > 0) {
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = border;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawShadowText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
    shadowBlur = 8,
  ): void {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private drawTopLeft(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 20;
    const panelH = compact ? 50 : 58;
    const posW = compact ? 68 : 82;

    const sector =
      state.circuit.sectors[player.sectorIndex] ?? state.spline.getSectorAt(player.splineS);
    const sectorSub = `S${sector.index + 1} · ${sector.name}`;
    const displayLap = Math.min(state.totalLaps, Math.max(1, player.lap));
    const isFinalLap = displayLap === state.totalLaps && state.totalLaps > 1;
    const isGacor = player.tokens >= 10;

    ctx.font = `600 ${compact ? 10.5 : 11.5}px ${FONT_SANS}`;
    const secW = ctx.measureText(sectorSub).width;
    const rightColW = clamp(Math.max(secW + 24, compact ? 156 : 210), compact ? 156 : 196, compact ? 215 : 290);
    const panelW = posW + rightColW;

    this.drawGlassPanel(ctx, pad, pad, panelW, panelH, 12);

    // Position accent bar on left edge
    ctx.save();
    this.roundRectPath(ctx, pad, pad + 8, 3, panelH - 16, 2);
    ctx.fillStyle = player.rank === 1 ? GOLD : player.rank <= 3 ? '#E2E8F0' : CORAL;
    ctx.fill();
    ctx.restore();

    // Position Display (1 / 8)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 26 : 32}px ${FONT_SANS}`;
    ctx.fillStyle = player.rank === 1 ? GOLD : TEXT_WHITE;
    const rankStr = `${player.rank}`;
    const rankX = pad + (compact ? 13 : 16);
    const rankY = pad + panelH * 0.52;
    ctx.fillText(rankStr, rankX, rankY);

    const rankNumW = ctx.measureText(rankStr).width;
    ctx.font = `700 ${compact ? 12 : 14}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText(`/${state.racers.length}`, rankX + rankNumW + 2, rankY + 4);

    // Vertical divider
    ctx.fillStyle = BORDER_LIGHT;
    ctx.fillRect(pad + posW, pad + 10, 1, panelH - 20);

    // Right column top row: LAP 1/2 + Token chip
    const rx = pad + posW + 12;
    const topLineY = pad + (compact ? 16 : 19);

    ctx.font = `800 ${compact ? 12 : 13.5}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_WHITE;
    const lapText = `LAP ${displayLap}/${state.totalLaps}`;
    ctx.fillText(lapText, rx, topLineY);

    let cursorX = rx + ctx.measureText(lapText).width + 8;

    if (isFinalLap) {
      ctx.font = `800 9.5px ${FONT_SANS}`;
      const flW = 42;
      this.drawGlassPanel(ctx, cursorX, topLineY - 8, flW, 16, 5, 'rgba(240, 78, 42, 0.28)', 'rgba(240, 78, 42, 0.6)', 1);
      ctx.fillStyle = '#FCA5A5';
      ctx.textAlign = 'center';
      ctx.fillText('FINAL', cursorX + flW * 0.5, topLineY + 0.5);
      ctx.textAlign = 'left';
      cursorX += flW + 6;
    }

    // Compact Token Chip (⭐ 0/10)
    const tokLabel = isGacor ? `★ ${player.tokens}/10 GACOR` : `★ ${player.tokens}/10`;
    ctx.font = `800 ${compact ? 9.5 : 10.5}px ${FONT_SANS}`;
    const tokW = ctx.measureText(tokLabel).width + 12;
    const tokX = Math.min(cursorX, pad + panelW - tokW - 8);
    this.drawGlassPanel(
      ctx,
      tokX,
      topLineY - 9,
      tokW,
      18,
      6,
      isGacor ? 'rgba(245, 184, 46, 0.24)' : 'rgba(255, 255, 255, 0.07)',
      isGacor ? 'rgba(245, 184, 46, 0.7)' : BORDER_DIM,
      1,
    );
    ctx.fillStyle = isGacor ? GOLD_BRIGHT : GOLD;
    ctx.textAlign = 'center';
    ctx.fillText(tokLabel, tokX + tokW * 0.5, topLineY + 0.5);

    // Right column bottom row: clean Sector Subtitle
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, pad + panelH * 0.5, rightColW - 20, panelH * 0.5);
    ctx.clip();
    ctx.textAlign = 'left';
    ctx.font = `600 ${compact ? 10.5 : 11.5}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText(sectorSub, rx, pad + (compact ? 36 : 41));
    ctx.restore();
  }

  private drawTopCenter(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    w: number,
    compact: boolean,
  ): void {
    const cx = w * 0.5;
    // Portrait phones: the side panels meet in the middle, so the slot sits below them.
    const topY = w < 600 ? 74 : compact ? 12 : 18;
    const boxSize = compact ? 50 : 58;
    const ix = cx - boxSize * 0.5;
    const itemDef = player.heldItem ? ITEMS_BY_ID[player.heldItem] : null;
    const isGacor = player.tokens >= 10;

    if (!itemDef && this.touch) return;
    if (!itemDef) {
      // Quiet minimal slot outline when empty
      ctx.save();
      this.roundRectPath(ctx, ix, topY, boxSize, boxSize, 12);
      ctx.fillStyle = 'rgba(10, 14, 24, 0.34)';
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 9px ${FONT_SANS}`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillText('ITEM', cx, topY + boxSize * 0.5);
      ctx.restore();
      return;
    }

    ctx.save();
    if (isGacor) {
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 14 + Math.sin(this.elapsedSec * 7) * 4;
    }
    this.drawGlassPanel(
      ctx,
      ix,
      topY,
      boxSize,
      boxSize,
      12,
      'rgba(10, 14, 24, 0.82)',
      isGacor ? GOLD : 'rgba(255, 255, 255, 0.24)',
      isGacor ? 1.8 : 1,
    );
    ctx.restore();

    // Subtle colored aura inside slot
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, topY + boxSize * 0.42, boxSize * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = itemDef.color;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${compact ? 22 : 26}px sans-serif`;
    ctx.fillText(itemDef.icon, cx, topY + boxSize * 0.41);

    ctx.font = `800 ${compact ? 8.5 : 9.5}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_WHITE;
    ctx.fillText(itemDef.shortLabel.toUpperCase(), cx, topY + boxSize - 9);

    if (this.touch) return;
    // Compact [E] Keycap badge
    const badgeW = 19;
    const badgeH = 17;
    this.drawGlassPanel(
      ctx,
      ix + boxSize - badgeW + 5,
      topY - 5,
      badgeW,
      badgeH,
      5,
      GOLD,
      'rgba(10, 14, 24, 0.6)',
      1,
    );
    ctx.font = `900 10px ${FONT_MONO}`;
    ctx.fillStyle = '#0B0F19';
    ctx.fillText('E', ix + boxSize - badgeW * 0.5 + 5, topY + 4);
  }

  private drawTopRight(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    meta: HudRenderContext,
    w: number,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 20;
    const pillH = compact ? 40 : 44;
    const pauseSize = pillH;
    const clockW = compact ? 92 : 112;
    const totalW = clockW + pauseSize;
    const x = w - pad - totalW;
    const y = pad;

    this.drawGlassPanel(ctx, x, y, totalW, pillH, 12);

    // Tabular monospace race clock
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${compact ? 15 : 18}px ${FONT_MONO}`;
    ctx.fillStyle = TEXT_WHITE;
    ctx.fillText(formatRaceTime(player.finished ? player.finishTimeMs : state.raceTimeMs), x + clockW * 0.5, y + pillH * 0.52);

    // Divider before Pause button
    const pauseX = x + clockW;
    ctx.fillStyle = BORDER_LIGHT;
    ctx.fillRect(pauseX, y + 9, 1, pillH - 18);

    // Pause button hit rect (generous touch-friendly padding)
    this.pauseHitRect = {
      x: pauseX - 4,
      y: y - 4,
      w: pauseSize + 8,
      h: pillH + 8,
    };

    // Clean || pause icon bars
    const barW = 3.2;
    const barH = 13;
    const cx = pauseX + pauseSize * 0.5;
    const cy = y + pillH * 0.5;
    ctx.fillStyle = TEXT_MUTED;
    this.roundRectPath(ctx, cx - 5.2, cy - barH * 0.5, barW, barH, 1.5);
    ctx.fill();
    this.roundRectPath(ctx, cx + 2, cy - barH * 0.5, barW, barH, 1.5);
    ctx.fill();

    // Subtle low-contrast FPS & quality text beneath
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.font = `600 10px ${FONT_MONO}`;
    ctx.fillStyle = TEXT_SUBTLE;
    ctx.fillText(
      `${Math.round(meta.fps)} FPS · ${meta.quality.toUpperCase()}`,
      w - pad - 2,
      y + pillH + 6,
    );

    if (player.inTunnel) {
      const tunY = y + pillH + 22;
      const tunW = 104;
      const tunX = w - pad - tunW;
      this.drawGlassPanel(ctx, tunX, tunY, tunW, 20, 6, 'rgba(34, 211, 238, 0.16)', 'rgba(34, 211, 238, 0.45)', 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 9.5px ${FONT_SANS}`;
      ctx.fillStyle = '#67E8F9';
      ctx.fillText('TEROWONGAN', tunX + tunW * 0.5, tunY + 10.5);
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
    const size = compact ? 104 : 138;
    const pad = compact ? 12 : 20;
    const x = pad;
    const y = h - pad - size - (compact ? 96 : 0);

    // Ultra-clean transparent backdrop (no bulky frame)
    this.drawGlassPanel(ctx, x, y, size, size, 14, GLASS_SOFT, BORDER_DIM, 1);

    const innerPad = 16;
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
    ctx.lineWidth = compact ? 5.5 : 7;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.stroke();

    ctx.lineWidth = compact ? 2.6 : 3.4;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.stroke();

    // Trace the current sector on the same spline as the vehicles.
    const segment = state.circuit.sectors[player.sectorIndex];
    if (segment && !player.finished) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const { pos } = state.spline.sample(segment.sStart + (segment.sEnd - segment.sStart) * i / 24);
        const pt = toMap(pos.x, pos.z);
        if (i === 0) ctx.moveTo(pt.mx, pt.my);
        else ctx.lineTo(pt.mx, pt.my);
      }
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = compact ? 3 : 4;
      ctx.stroke();
    }

    // Start/Finish marker dot
    const sp = toMap(cache.startPoint.x, cache.startPoint.z);
    ctx.fillStyle = TEXT_WHITE;
    ctx.beginPath();
    ctx.arc(sp.mx, sp.my, 3, 0, Math.PI * 2);
    ctx.fill();

    // Ghost cyan dot
    if (state.ghostEnabled && state.ghostFrame) {
      const gp = toMap(state.ghostFrame.pos.x, state.ghostFrame.pos.z);
      ctx.fillStyle = CYAN;
      ctx.beginPath();
      ctx.arc(gp.mx, gp.my, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle rival dots
    for (const r of state.racers) {
      if (r.isPlayer) continue;
      const rp = toMap(r.pos.x, r.pos.z);
      const col = VEHICLES_BY_ID[r.vehicleId]?.colors.primary ?? '#94A3B8';
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(rp.mx, rp.my, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Glowing warm-gold player chevron
    const pp = toMap(player.pos.x, player.pos.z);
    ctx.fillStyle = 'rgba(245, 184, 46, 0.28)';
    ctx.beginPath();
    ctx.arc(pp.mx, pp.my, 7.5 + Math.sin(this.elapsedSec * 7) * 1.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(pp.mx, pp.my);
    ctx.rotate(Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw)) * -1 + Math.PI);
    ctx.fillStyle = GOLD;
    ctx.strokeStyle = '#0B0F19';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.8, 5.2);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-4.8, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** Sleek horizontal nitro bar with its label. Drawn only where the race mode allows nitro. */
  private drawNitroBar(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    barX: number,
    barY: number,
    barW: number,
    barH: number,
    compact: boolean,
  ): void {
    const nitroFrac = clamp(player.nitro / 100, 0, 1);
    const shockReady = player.nitro >= 95 || player.nitroMode === 'shockwave';
    const perfectActive = player.perfectWindowActive || player.nitroMode === 'perfect';

    // Label row above nitro bar
    ctx.textBaseline = 'bottom';
    ctx.font = `700 ${compact ? 9.5 : 10.5}px ${FONT_SANS}`;
    const leftLabel =
      player.nitroMode === 'shockwave'
        ? 'SHOCKWAVE AKTIF'
        : shockReady
          ? 'SHOCKWAVE SIAP · 2× SHIFT'
          : perfectActive
            ? 'PERFECT NITRO · [SHIFT]'
            : 'NITRO';
    ctx.textAlign = 'left';
    this.drawShadowText(
      ctx,
      this.touch ? leftLabel.replace('SHIFT', 'NITRO') : leftLabel,
      barX + 1,
      barY - 5,
      shockReady ? MAGENTA : perfectActive ? CYAN : TEXT_MUTED,
      6,
    );

    ctx.textAlign = 'right';
    ctx.font = `700 ${compact ? 9.5 : 10.5}px ${FONT_MONO}`;
    this.drawShadowText(ctx, `${Math.round(player.nitro)}%`, barX + barW - 1, barY - 5, TEXT_WHITE, 6);

    // Track capsule
    ctx.save();
    if (shockReady) {
      ctx.shadowColor = MAGENTA;
      ctx.shadowBlur = 14 + Math.sin(this.elapsedSec * 10) * 4;
    } else if (perfectActive) {
      ctx.shadowColor = CYAN;
      ctx.shadowBlur = 10;
    }
    this.drawGlassPanel(
      ctx,
      barX,
      barY,
      barW,
      barH,
      barH * 0.5,
      'rgba(10, 14, 24, 0.78)',
      shockReady ? 'rgba(232, 121, 249, 0.7)' : perfectActive ? 'rgba(34, 211, 238, 0.7)' : BORDER_LIGHT,
      1,
    );
    ctx.restore();

    // Fill bar
    const padIn = 2;
    const fillMaxW = barW - padIn * 2;
    const fillW = fillMaxW * nitroFrac;
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      if (player.nitroMode === 'shockwave' || shockReady) {
        grad.addColorStop(0, PURPLE);
        grad.addColorStop(0.6, MAGENTA);
        grad.addColorStop(1, '#F5D0FE');
      } else if (player.nitroMode === 'perfect') {
        grad.addColorStop(0, '#0EA5E9');
        grad.addColorStop(1, CYAN);
      } else {
        grad.addColorStop(0, GOLD);
        grad.addColorStop(0.7, '#F58C2A');
        grad.addColorStop(1, CORAL);
      }
      ctx.save();
      this.roundRectPath(ctx, barX + padIn, barY + padIn, fillW, barH - padIn * 2, (barH - padIn * 2) * 0.5);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    // Perfect Nitro cyan window marker
    if (player.perfectWindowActive && player.nitroMode === 'yellow') {
      const zoneX = barX + padIn + fillMaxW * 0.42;
      const zoneW = fillMaxW * 0.24;
      ctx.save();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.48)';
      ctx.fillRect(zoneX, barY + 1, zoneW, barH - 2);
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(zoneX, barY + 1, zoneW, barH - 2);
      ctx.restore();
    }

    // Subtle 3-tier tick marks
    ctx.fillStyle = 'rgba(10, 14, 24, 0.55)';
    for (const frac of [0.33, 0.66]) {
      ctx.fillRect(barX + padIn + fillMaxW * frac, barY + 2, 1.5, barH - 4);
    }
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
    const barW = compact ? Math.min(210, w - (this.touch ? 232 : 180)) : 284;
    const barH = compact ? 10 : 12;
    const barX = cx - barW * 0.5;
    // Leave clean room underneath for the slim First-Time Control Hint Strip
    const barY = h - (compact ? 26 : 52) - barH;

    // 1. Sleek Horizontal Nitro Bar (Formula refuses nitro, so the bar is not drawn)
    if (isActionAllowed(state.mode, 'nitro')) this.drawNitroBar(ctx, player, barX, barY, barW, barH, compact);

    let stackY = barY - 24;

    // 2. Engine Heat Bar (ONLY visible in heat42 when heatLevel > 0.25)
    if (state.weatherId === 'heat42' && player.heatLevel > 0.25) {
      const heatW = barW * 0.78;
      const heatH = 8;
      const heatX = cx - heatW * 0.5;
      const heatY = stackY - heatH;
      const heatFrac = clamp(player.heatLevel, 0, 1);
      const cooling = player.inTunnel;

      this.drawGlassPanel(ctx, heatX, heatY, heatW, heatH, 4, 'rgba(10, 14, 24, 0.72)', BORDER_DIM, 1);
      this.roundRectPath(ctx, heatX + 1.5, heatY + 1.5, (heatW - 3) * heatFrac, heatH - 3, 3);
      ctx.fillStyle = cooling ? CYAN : heatFrac > 0.75 ? '#EF4444' : '#F97316';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = `700 9.5px ${FONT_SANS}`;
      this.drawShadowText(
        ctx,
        cooling ? 'PENDINGINAN TEROWONGAN' : `PANAS MESIN ${Math.round(heatFrac * 100)}%`,
        cx,
        heatY - 3,
        cooling ? CYAN : '#FDBA74',
        5,
      );
      stackY = heatY - 20;
    }

    // 3. Active Fire Reserve Tier micro-badge
    if (player.fireTier > 0) {
      const label = FIRE_TIER_LABELS[player.fireTier];
      const tierCol = player.fireTier === 3 ? CYAN : player.fireTier === 2 ? '#FB923C' : GOLD;
      const pillW = compact ? 132 : 156;
      const pillH = 22;
      const pillX = cx - pillW * 0.5;
      const pillY = stackY - pillH;
      const resFrac = clamp(player.reserveTimerMs / 4500, 0, 1);

      this.drawGlassPanel(ctx, pillX, pillY, pillW, pillH, 8, GLASS_BG, tierCol, 1);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(pillX + 10, pillY + pillH - 4, pillW - 20, 2);
      ctx.fillStyle = tierCol;
      ctx.fillRect(pillX + 10, pillY + pillH - 4, (pillW - 20) * resFrac, 2);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 10.5px ${FONT_SANS}`;
      ctx.fillStyle = tierCol;
      ctx.fillText(label, cx, pillY + 9.5);
      stackY = pillY - 8;
    }

    // 4. Drift Charge Meter (ONLY visible while player.drifting!)
    if (player.drifting) {
      const driftW = compact ? 168 : 210;
      const driftH = 8;
      const driftX = cx - driftW * 0.5;
      const driftY = stackY - driftH;
      const gauge = clamp(player.driftGauge, 0, 1);

      const stageCol =
        player.driftStage >= 3
          ? CYAN
          : player.driftStage === 2
            ? '#FB923C'
            : GOLD;

      ctx.save();
      if (player.driftStage >= 1) {
        ctx.shadowColor = stageCol;
        ctx.shadowBlur = 12;
      }
      this.drawGlassPanel(ctx, driftX, driftY, driftW, driftH, 4, 'rgba(10, 14, 24, 0.78)', BORDER_LIGHT, 1);
      if (gauge > 0.01) {
        const g = ctx.createLinearGradient(driftX, driftY, driftX + driftW, driftY);
        g.addColorStop(0, GOLD);
        g.addColorStop(0.62, '#FB923C');
        g.addColorStop(1, CYAN);
        this.roundRectPath(ctx, driftX + 1.5, driftY + 1.5, (driftW - 3) * gauge, driftH - 3, 3);
        ctx.fillStyle = g;
        ctx.fill();
      }
      ctx.restore();

      // Stage tick marks (35%, 65%, 88%)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      for (const mark of [0.35, 0.65, 0.88]) {
        ctx.fillRect(driftX + 1.5 + (driftW - 3) * mark, driftY - 1, 1.5, driftH + 2);
      }

      const driftPrompt =
        player.driftStage >= 3
          ? 'DRIFT MAX · [SHIFT] BOOST!'
          : player.driftStage === 2
            ? 'DRIFT T2 · [SHIFT]'
            : player.driftStage === 1
              ? '[SHIFT] BOOST'
              : 'DRIFTING';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = `800 10.5px ${FONT_SANS}`;
      this.drawShadowText(ctx, this.touch ? driftPrompt.replace('[SHIFT]', 'NITRO') : driftPrompt, cx, driftY - 4, stageCol, 6);
      stackY = driftY - 22;
    }

    // 5. Airborne Stunt Combo pill
    if (!player.grounded && (player.airborneTimeMs > 240 || player.stuntCombo > 0)) {
      const stuntText =
        player.stuntCombo > 0
          ? `STUNT COMBO ×${player.stuntCombo}`
          : this.touch ? 'AIRTIME · DRIFT' : 'AIRTIME · [SPACE + WASD]';
      const stW = compact ? 156 : 186;
      const stH = 22;
      const stX = cx - stW * 0.5;
      const stY = stackY - stH;
      this.drawGlassPanel(ctx, stX, stY, stW, stH, 8, 'rgba(168, 85, 247, 0.28)', 'rgba(232, 121, 249, 0.65)', 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 10px ${FONT_SANS}`;
      ctx.fillStyle = '#F5D0FE';
      ctx.fillText(stuntText, cx, stY + stH * 0.5 + 0.5);
    }
  }

  private drawTachometer(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    cameraMode: CameraMode,
    w: number,
    h: number,
    compact: boolean,
  ): void {
    const pad = compact ? 12 : 22;
    const radius = compact ? 48 : 66;
    const cx = w - pad - radius;
    const cy = h - pad - radius - (compact ? 104 : 24);

    // Smoked-glass circular dial backing
    ctx.save();
    const bgGrad = ctx.createRadialGradient(cx, cy - radius * 0.2, radius * 0.15, cx, cy, radius);
    bgGrad.addColorStop(0, 'rgba(18, 24, 38, 0.8)');
    bgGrad.addColorStop(1, 'rgba(8, 12, 22, 0.78)');
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = BORDER_LIGHT;
    ctx.stroke();

    // RPM Arc (240° sweep: 150° -> 390°)
    const startA = Math.PI * 0.82;
    const endA = Math.PI * 2.18;
    const arcR = radius - (compact ? 8 : 10);
    const rpm = clamp(this.smoothedRpm01, 0.06, 1);

    // Subtle background track
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startA, endA);
    ctx.lineWidth = compact ? 5.5 : 7;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.stroke();

    // Redline zone hint at upper 15% of arc
    const redStart = startA + (endA - startA) * 0.84;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, redStart, endA);
    ctx.lineWidth = compact ? 5.5 : 7;
    ctx.strokeStyle = 'rgba(240, 78, 42, 0.28)';
    ctx.stroke();

    // Active RPM fill colored warm white -> amber -> redline!
    const activeEnd = startA + (endA - startA) * rpm;
    const rpmColor =
      rpm >= 0.85
        ? CORAL
        : rpm >= 0.66
          ? GOLD
          : '#F1F5F9';

    ctx.save();
    if (rpm >= 0.82) {
      ctx.shadowColor = CORAL;
      ctx.shadowBlur = 10;
    } else if (rpm >= 0.66) {
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 7;
    }
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startA, activeEnd);
    ctx.lineWidth = compact ? 5.5 : 7;
    ctx.lineCap = 'round';
    ctx.strokeStyle = rpmColor;
    ctx.stroke();
    ctx.restore();

    // Crisp radial tick marks
    const tickCount = 16;
    for (let i = 0; i <= tickCount; i++) {
      const f = i / tickCount;
      const ang = startA + (endA - startA) * f;
      const major = i % 4 === 0;
      const rIn = arcR - (major ? 10 : 7);
      const rOut = arcR - 3.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.strokeStyle = f >= 0.84 ? 'rgba(240, 78, 42, 0.85)' : major ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.2)';
      ctx.stroke();
    }

    // Center Gear Indicator (1..5)
    const gearStr = this.resolveGearLabel(player, this.prevPhase ?? 'racing');
    const gearBoxW = compact ? 22 : 26;
    const gearBoxH = compact ? 18 : 21;
    const gearY = cy - (compact ? 25 : 33);
    this.drawGlassPanel(
      ctx,
      cx - gearBoxW * 0.5,
      gearY,
      gearBoxW,
      gearBoxH,
      6,
      rpm >= 0.88 ? 'rgba(240, 78, 42, 0.28)' : 'rgba(245, 184, 46, 0.16)',
      rpm >= 0.88 ? 'rgba(240, 78, 42, 0.7)' : 'rgba(245, 184, 46, 0.52)',
      1,
    );
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${compact ? 11 : 13}px ${FONT_MONO}`;
    ctx.fillStyle = rpm >= 0.88 ? '#FCA5A5' : GOLD_BRIGHT;
    ctx.fillText(gearStr, cx, gearY + gearBoxH * 0.52);

    // Bold Digital Speedometer Readout
    const kmh = clamp(Math.round(this.smoothedSpeedKmh), 0, 299);
    const speedCol =
      player.nitroMode === 'shockwave'
        ? MAGENTA
        : player.fireTier === 3 || kmh >= 210
          ? CYAN
          : TEXT_WHITE;
    ctx.font = `900 ${compact ? 25 : 35}px ${FONT_SANS}`;
    ctx.fillStyle = speedCol;
    ctx.fillText(`${kmh}`, cx, cy + (compact ? 6 : 8));

    ctx.font = `700 ${compact ? 8.5 : 10}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText('KM/H', cx, cy + (compact ? 24 : 32));
    ctx.restore();

    // Subtle [C] CHASE pill underneath
    if (!compact) {
      const camText = CAMERA_LABELS[cameraMode];
      const camW = 92;
      const camH = 20;
      const camX = cx - camW * 0.5;
      const camY = cy + radius + 8;
      this.drawGlassPanel(ctx, camX, camY, camW, camH, 6, GLASS_SOFT, BORDER_DIM, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 9.5px ${FONT_MONO}`;
      ctx.fillStyle = TEXT_MUTED;
      ctx.fillText(camText, cx, camY + camH * 0.52);
    }
  }

  private drawControlHintStrip(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    alpha: number,
    hints: Array<{ key: string; label: string }>,
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Measure total strip width accurately
    const keyFont = `800 10px ${FONT_MONO}`;
    const lblFont = `600 10.5px ${FONT_SANS}`;
    const itemWidths: Array<{ keyW: number; lblW: number; total: number }> = [];
    let totalContentW = 0;

    for (let i = 0; i < hints.length; i++) {
      const item = hints[i]!;
      ctx.font = keyFont;
      const keyW = ctx.measureText(item.key).width + 10;
      ctx.font = lblFont;
      const lblW = ctx.measureText(item.label).width;
      const total = keyW + 5 + lblW;
      itemWidths.push({ keyW, lblW, total });
      totalContentW += total;
      if (i < hints.length - 1) totalContentW += 16;
    }

    const padX = 14;
    const stripW = Math.min(w - 32, totalContentW + padX * 2);
    const stripH = 28;
    const stripX = (w - stripW) * 0.5;
    const stripY = h - stripH - 12;

    this.drawGlassPanel(ctx, stripX, stripY, stripW, stripH, 9, 'rgba(10, 14, 24, 0.72)', BORDER_LIGHT, 1);

    ctx.beginPath();
    ctx.rect(stripX + 6, stripY, stripW - 12, stripH);
    ctx.clip();

    let curX = stripX + (stripW - totalContentW) * 0.5;
    const midY = stripY + stripH * 0.5;

    for (let i = 0; i < hints.length; i++) {
      const item = hints[i]!;
      const dim = itemWidths[i]!;

      // Keycap pill
      this.drawGlassPanel(
        ctx,
        curX,
        midY - 8.5,
        dim.keyW,
        17,
        4,
        'rgba(245, 184, 46, 0.16)',
        'rgba(245, 184, 46, 0.42)',
        1,
      );
      ctx.font = keyFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = GOLD_BRIGHT;
      ctx.fillText(item.key, curX + dim.keyW * 0.5, midY + 0.5);

      curX += dim.keyW + 5;

      // Label
      ctx.font = lblFont;
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT_MUTED;
      ctx.fillText(item.label, curX, midY + 0.5);

      curX += dim.lblW;

      if (i < hints.length - 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.textAlign = 'center';
        ctx.fillText('·', curX + 8, midY + 0.5);
        curX += 16;
      }
    }

    ctx.restore();
  }

  private drawHomingReticle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
  ): void {
    const r = 28 * scale;
    const pulse = 1 + Math.sin(this.elapsedSec * 14) * 0.08;

    ctx.save();
    ctx.translate(x, y);
    ctx.save();
    ctx.rotate(this.elapsedSec * 2.2);
    ctx.scale(pulse, pulse);

    ctx.strokeStyle = CORAL;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, a + 0.3, a + Math.PI * 0.5 - 0.3);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = EMERALD;
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const tagW = 104;
    this.drawGlassPanel(ctx, -tagW * 0.5, -r - 24, tagW, 19, 6, 'rgba(10, 14, 24, 0.82)', EMERALD, 1);
    ctx.font = `800 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#86EFAC';
    ctx.fillText('LOCK · GAS MELON', 0, -r - 14);
    ctx.restore();
  }

  private drawEmakCurseOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    remainingMs: number,
  ): void {
    const flash = 0.5 + 0.5 * Math.sin(this.elapsedSec * 12);

    ctx.save();
    // Subtle red edge warning vignette
    ctx.strokeStyle = `rgba(240, 78, 42, ${0.26 + flash * 0.24})`;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    const bannerW = Math.min(w - 36, 390);
    const bannerH = 34;
    const bx = (w - bannerW) * 0.5;
    const by = 86;
    this.drawGlassPanel(ctx, bx, by, bannerW, bannerH, 10, 'rgba(127, 29, 29, 0.84)', CORAL, 1.2);
    ctx.font = `800 ${w < 640 ? 11.5 : 13}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = GOLD_BRIGHT;
    ctx.fillText(
      `SEIN KIRI BELOK KANAN · SETIR TERBALIK (${(remainingMs / 1000).toFixed(1)}s)`,
      w * 0.5,
      by + bannerH * 0.5 + 0.5,
    );
    ctx.restore();
  }

  private drawJukirOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    remainingMs: number,
  ): void {
    const bannerW = Math.min(w - 36, 330);
    const bannerH = 32;
    const bx = (w - bannerW) * 0.5;
    const by = 126;

    ctx.save();
    this.drawGlassPanel(ctx, bx, by, bannerW, bannerH, 10, 'rgba(124, 45, 18, 0.84)', GOLD, 1.2);
    ctx.font = `800 ${w < 640 ? 11.5 : 13}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = TEXT_WHITE;
    ctx.fillText(
      `PRIIIT! JUKIR GAIB · -Rp 2.000 (${(remainingMs / 1000).toFixed(1)}s)`,
      w * 0.5,
      by + bannerH * 0.5 + 0.5,
    );
    ctx.restore();
  }

  private drawCallouts(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    w: number,
    h: number,
  ): void {
    const now = state.raceTimeMs;
    const active = state.callouts.filter((c) => {
      if (now < c.createdAtMs || now - c.createdAtMs >= c.durationMs) return false;
      // Avoid duplicating the start-lights GASPOL! banner with a redundant callout
      if (this.goBannerTimer > 0 && c.text.toUpperCase().startsWith('GASPOL')) return false;
      return true;
    });
    if (active.length === 0) return;

    // Max 2 crisp callouts anchored at y = 18% so center windshield stays wide open!
    const visible = active.slice(-2);
    for (let i = 0; i < visible.length; i++) {
      const c = visible[i]!;
      const age = clamp((now - c.createdAtMs) / Math.max(1, c.durationMs), 0, 1);
      const fadeIn = age < 0.12 ? age / 0.12 : 1;
      const fadeOut = age > 0.74 ? clamp((1 - age) / 0.26, 0, 1) : 1;
      const alpha = fadeIn * fadeOut;
      const floatY = h * 0.18 + i * 32 - age * 10;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${w < 640 ? 17 : 21}px ${FONT_SANS}`;
      this.drawShadowText(ctx, c.text.toUpperCase(), w * 0.5, floatY, c.color || GOLD_BRIGHT, 12);

      if (c.subtext) {
        ctx.font = `700 ${w < 640 ? 10 : 11.5}px ${FONT_SANS}`;
        this.drawShadowText(ctx, c.subtext.toUpperCase(), w * 0.5, floatY + 17, TEXT_MUTED, 8);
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
    const slideIn = age < 0.12 ? age / 0.12 : age > 0.84 ? (1 - age) / 0.16 : 1;
    const eased = 1 - Math.pow(1 - clamp(slideIn, 0, 1), 3);

    const cardW = compact ? 215 : 264;
    const cardH = compact ? 54 : 62;
    const pad = compact ? 12 : 20;
    const targetX = w - pad - cardW;
    const x = targetX + (1 - eased) * (cardW + 24);
    const y = compact ? 84 : 96;

    ctx.save();
    this.drawGlassPanel(ctx, x, y, cardW, cardH, 12, 'rgba(10, 14, 24, 0.8)', BORDER_LIGHT, 1);

    const avatarSize = cardH - 14;
    const ax = x + 8;
    const ay = y + 7;
    ctx.save();
    this.roundRectPath(ctx, ax, ay, avatarSize, avatarSize, 8);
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

    const textX = ax + avatarSize + 10;
    const textMaxW = cardW - avatarSize - 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `800 ${compact ? 10.5 : 11.5}px ${FONT_SANS}`;
    ctx.fillStyle = GOLD_BRIGHT;
    ctx.fillText(toast.driverName.toUpperCase(), textX, y + 9, textMaxW);

    ctx.font = `600 ${compact ? 10.5 : 11.5}px ${FONT_SANS}`;
    ctx.fillStyle = TEXT_MUTED;
    this.drawWrappedText(ctx, `“${toast.quote}”`, textX, y + 25, textMaxW, compact ? 13 : 14.5, 2);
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
    const flash = 0.55 + 0.45 * Math.sin(this.elapsedSec * 12);
    const bw = Math.min(w - 40, 270);
    const bh = 40;
    const bx = (w - bw) * 0.5;
    const by = h * 0.25;

    ctx.save();
    ctx.globalAlpha = flash;
    this.drawGlassPanel(ctx, bx, by, bw, bh, 10, 'rgba(153, 27, 27, 0.85)', CORAL, 1.5);
    ctx.font = `800 15px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = TEXT_WHITE;
    ctx.fillText('PUTAR BALIK · TEKAN [R]', w * 0.5, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  private drawStartLightGantry(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    litCount: number,
    mode: 'red' | 'amber' | 'green',
  ): void {
    const gantryW = 148;
    const gantryH = 44;
    this.drawGlassPanel(
      ctx,
      cx - gantryW * 0.5,
      cy - gantryH * 0.5,
      gantryW,
      gantryH,
      22,
      'rgba(8, 12, 22, 0.84)',
      BORDER_LIGHT,
      1,
    );

    const spacing = 42;
    for (let i = 0; i < 3; i++) {
      const lx = cx + (i - 1) * spacing;
      const isLit = i < litCount;
      const lensCol =
        mode === 'green'
          ? EMERALD
          : mode === 'amber'
            ? GOLD
            : i === 0
              ? '#EF4444'
              : i === 1
                ? '#F97316'
                : GOLD;

      ctx.save();
      if (isLit) {
        ctx.shadowColor = lensCol;
        ctx.shadowBlur = 18;
      }
      ctx.beginPath();
      ctx.arc(lx, cy, 11.5, 0, Math.PI * 2);
      ctx.fillStyle = isLit ? lensCol : 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isLit ? 'rgba(255, 255, 255, 0.65)' : 'rgba(255, 255, 255, 0.14)';
      ctx.stroke();

      if (isLit) {
        ctx.beginPath();
        ctx.arc(lx - 3, cy - 3, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawCountdownLights(
    ctx: CanvasRenderingContext2D,
    state: RaceRuntimeState,
    player: VehicleSimState,
    w: number,
    h: number,
  ): void {
    const sec = Math.ceil(state.countdownMs / 900);
    if (sec <= 0 || sec > 3) return;

    const cx = w * 0.5;
    const gantryY = h * 0.24;
    const litCount = sec === 3 ? 1 : sec === 2 ? 2 : 3;
    const mode: 'red' | 'amber' = sec === 1 ? 'amber' : 'red';

    this.drawStartLightGantry(ctx, cx, gantryY, litCount, mode);

    // Smooth scale-in numeral
    const pop = 1.24 - Math.min(1, this.countdownPopAge * 4.5) * 0.24;
    const numColor = sec === 3 ? '#F87171' : sec === 2 ? '#FB923C' : GOLD_BRIGHT;

    ctx.save();
    ctx.translate(cx, gantryY + 62);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${w < 640 ? 52 : 66}px ${FONT_SANS}`;
    this.drawShadowText(ctx, `${sec}`, 0, 0, numColor, 18);
    ctx.restore();

    // Launch boost hint pill
    const revving = (player.throttle ?? 0) > 0.35;
    const hintText = revving ? 'RPM SIAP · TAHAN GAS!' : 'Tahan [W] untuk Launch Boost';
    ctx.font = `700 11.5px ${FONT_SANS}`;
    const hintW = ctx.measureText(hintText).width + 24;
    const hintY = gantryY + 104;
    this.drawGlassPanel(
      ctx,
      cx - hintW * 0.5,
      hintY,
      hintW,
      24,
      12,
      revving ? 'rgba(34, 197, 94, 0.22)' : GLASS_BG,
      revving ? 'rgba(34, 197, 94, 0.58)' : BORDER_LIGHT,
      1,
    );
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = revving ? '#86EFAC' : TEXT_MUTED;
    ctx.fillText(hintText, cx, hintY + 12.5);
  }

  private drawGoLights(
    ctx: CanvasRenderingContext2D,
    circuitId: CircuitId,
    w: number,
    h: number,
    remaining01: number,
  ): void {
    const label = circuitId === 'surabaya-tunjungan' ? 'GASPOL REK!' : circuitId.startsWith('malang') ? 'GASPOL KER!'
      : circuitId === 'jogja-malioboro' ? 'GASPOL LUR!' : 'GASPOL!';
    const progress = 1 - remaining01;
    const scale = progress < 0.18 ? 0.82 + (progress / 0.18) * 0.24 : 1.06 - (progress - 0.18) * 0.08;
    const alpha = remaining01 < 0.3 ? clamp(remaining01 / 0.3, 0, 1) : 1;
    const cx = w * 0.5;
    const gantryY = h * 0.24;

    ctx.save();
    ctx.globalAlpha = alpha;
    this.drawStartLightGantry(ctx, cx, gantryY, 3, 'green');

    ctx.translate(cx, gantryY + 62);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 italic ${w < 640 ? 40 : 56}px ${FONT_SANS}`;
    this.drawShadowText(ctx, label, 0, 0, '#4ADE80', 22);
    ctx.restore();
  }

  private drawFinishBanner(
    ctx: CanvasRenderingContext2D,
    player: VehicleSimState,
    w: number,
    h: number,
  ): void {
    const cx = w * 0.5;
    const cy = h * 0.28;
    const bw = Math.min(w - 40, 340);
    const bh = 86;

    ctx.save();
    this.drawGlassPanel(ctx, cx - bw * 0.5, cy - bh * 0.5, bw, bh, 16, 'rgba(10, 14, 24, 0.84)', GOLD, 1.4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 italic ${w < 640 ? 30 : 38}px ${FONT_SANS}`;
    ctx.fillStyle = player.rank === 1 ? GOLD_BRIGHT : TEXT_WHITE;
    ctx.fillText(player.rank === 1 ? 'JUARA #1' : `FINIS #${player.rank}`, cx, cy - 11);

    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = CYAN;
    ctx.fillText(formatRaceTime(player.finishTimeMs), cx, cy + 22);
    ctx.restore();
  }
}
