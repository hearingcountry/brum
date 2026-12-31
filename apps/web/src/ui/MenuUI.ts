import {
  CIRCUITS,
  DAILY_MISSIONS,
  VEHICLES,
  VEHICLES_BY_ID,
  availableMode,
  getCircuit,
  isActionAllowed,
  modesForCircuit,
  visibleControls,
  type CircuitId,
  type CityId,
  type RaceMode,
  type RaceModeAction,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import type { QualityPreset, RaceRuntimeState } from '../contracts';
import {
  formatRaceTime,
  medalLabel,
  recordKey,
  type ProgressionStore,
  type RecordedRaceOutcome,
  type UserSettings,
} from '../storage/ProgressionStore';
import { relativeSteer } from './relativeSteer';

export interface TouchInputState {
  steerLeft: boolean;
  steerRight: boolean;
  hopHeld: boolean;
  gas: boolean;
  brake: boolean;
  nitroHeld: boolean;
  /** Relative analog steer from the steer zone, -1..1 (positive is right). */
  steerAnalog: number;
}

export interface MenuCallbacks {
  onStartRace: (circuitId: CircuitId, vehicleId: VehicleId, weatherId: WeatherId, mode: RaceMode) => void;
  onPreviewChanged: (circuitId: CircuitId, vehicleId: VehicleId, weatherId: WeatherId, mode: RaceMode) => void;
  onResumeRace: () => void;
  onRestartRace: () => void;
  onReturnToTitle: () => void;
  onSettingsChanged: (settings: UserSettings) => void;
  onPlayUiSfx: (kind: 'paper-popup' | 'drift-stage-3' | 'basuri-horn' | 'bump') => void;
  onTouchStateChange: (touch: TouchInputState) => void;
  onTouchAction: (action: 'hop' | 'nitro' | 'item' | 'horn' | 'reset' | 'pause') => void;
}

type ActiveModal =
  | 'none'
  | 'title'
  | 'circuit'
  | 'garage'
  | 'leaderboard'
  | 'roadmap'
  | 'pause'
  | 'results';

const WEATHER_OPTIONS: Array<{ id: WeatherId; label: string; shortLabel: string; hint: string }> = [
  { id: 'dusk', label: 'Senja', shortLabel: 'Senja', hint: 'Cahaya sore emas & lampu kota' },
  { id: 'heat42', label: 'Panas 42°C', shortLabel: 'Panas 42°C', hint: 'Aspal lengket, awas mesin panas di luar terowongan' },
  { id: 'rain', label: 'Hujan', shortLabel: 'Hujan', hint: 'Aspal basah licin, drift lebih panjang' },
];

const CIRCUIT_LOCATION_SUBTITLES: Record<CircuitId, string> = {
  'jakarta-hi': 'Jakarta · Bundaran HI',
  'jakarta-scbd': 'Jakarta · SCBD 1:1',
  'jakarta-scbd-hi': 'Jakarta · SCBD – Bundaran HI (7,1 km)',
  'surabaya-tunjungan': 'Surabaya · Tunjungan 1:1',
  'malang-kayutangan': 'Malang · Kayutangan 1:1',
  'malang-veteran': 'Malang · Veteran & Kampus UB 1:1',
  'malang-vet-kyt': 'Malang · Veteran – Kayutangan (9,1 km)',
  'jogja-malioboro': 'Yogyakarta · Malioboro 1:1',
  'formula-fiktif': 'Fiktif · Lintasan Formula',
};

const CIRCUIT_SHORT_LABELS: Record<CircuitId, string> = {
  'jakarta-hi': 'Bundaran HI',
  'jakarta-scbd': 'Jakarta SCBD',
  'jakarta-scbd-hi': 'SCBD–HI',
  'surabaya-tunjungan': 'Surabaya Tunjungan',
  'malang-kayutangan': 'Kayutangan',
  'malang-veteran': 'Veteran UB',
  'malang-vet-kyt': 'Veteran–Kayutangan',
  'jogja-malioboro': 'Malioboro',
  'formula-fiktif': 'Formula Fiktif',
};

const MODE_LABELS: Record<RaceMode, string> = { arcade: 'Arcade', formula: 'Formula' };

/** Display names only. Which actions a mode refuses comes from visibleControls, never from this list. */
const REFUSED_LABELS: Record<RaceModeAction, string> = {
  hop: 'hop', drift: 'drift', spin360: '360°', driftBoost: 'drift boost', nitro: 'nitro',
  item: 'item', ramp: 'rambu', boostPad: 'boost pad', traffic: 'lalu lintas',
};

function modeSummary(mode: RaceMode): string {
  const refused = (Object.keys(REFUSED_LABELS) as RaceModeAction[])
    .filter((action) => !isActionAllowed(mode, action))
    .map((action) => REFUSED_LABELS[action]);
  return refused.length === 0 ? 'Semua aturan Arcade' : `Tanpa ${refused.join(', ')}`;
}

const QUALITY_OPTIONS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto (60 FPS)' },
  { id: '1080p', label: '1080p' },
  { id: '720p', label: '720p' },
  { id: '540p', label: '540p' },
  { id: '360p', label: '360p' },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function portraitBgStyle(portraitIndex: number): string {
  const idx = Math.max(0, Math.min(7, Math.floor(portraitIndex)));
  const col = idx % 4;
  const row = Math.floor(idx / 4);
  const posX = (col / 3) * 100;
  const posY = row * 100;
  return `background-position: ${posX.toFixed(4)}% ${posY}%;`;
}

function renderStatPips(val: number, colorClass: string): string {
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="stat-pip ${i <= val ? colorClass : ''}"></span>`;
  }
  return html;
}

export class MenuUI {
  private readonly root: HTMLElement;
  private readonly store: ProgressionStore;
  private readonly cb: MenuCallbacks;

  private modalContainer: HTMLDivElement;
  private loadingEl: HTMLDivElement;
  private touchEl: HTMLDivElement;
  private toastEl: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private loadingFadeTimer: number | null = null;
  private menuExitTimer: number | null = null;

  private activeModal: ActiveModal = 'none';
  private controlsOpen = false;
  private garageTab: 'vehicles' | 'missions' | 'citywar' = 'vehicles';
  private lbCircuit: CircuitId = 'jakarta-scbd';
  private lastResults: { state: RaceRuntimeState; outcome: RecordedRaceOutcome } | null = null;
  private forceTouchOverlay = false;
  private raceMode: RaceMode = 'arcade';

  private touchState: TouchInputState = {
    steerAnalog: 0,
    steerLeft: false,
    steerRight: false,
    hopHeld: false,
    gas: false, brake: false,
    nitroHeld: false,
  };

  constructor(root: HTMLElement, store: ProgressionStore, callbacks: MenuCallbacks) {
    this.root = root;
    this.store = store;
    this.cb = callbacks;

    this.modalContainer = document.createElement('div');
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'loading-overlay';
    this.loadingEl.style.display = 'none';

    this.touchEl = document.createElement('div');
    this.touchEl.className = 'touch-controls';
    this.buildTouchControls();

    this.root.appendChild(this.touchEl);
    this.root.appendChild(this.modalContainer);
    this.root.appendChild(this.loadingEl);
  }

  public getActiveModal(): ActiveModal {
    return this.activeModal;
  }

  /** The mode the menu would launch on the selected circuit. Leaving a Formula circuit resets the choice to Arcade. */
  public getRaceMode(): RaceMode {
    return this.resolveMode(this.store.getProfile().selectedCircuit);
  }

  private resolveMode(circuitId: CircuitId): RaceMode {
    this.raceMode = availableMode(this.raceMode, circuitId);
    return this.raceMode;
  }

  private previewChanged(circuitId: CircuitId, vehicleId: VehicleId, weatherId: WeatherId): void {
    this.cb.onPreviewChanged(circuitId, vehicleId, weatherId, this.resolveMode(circuitId));
  }

  private launchRace(circuitId: CircuitId, vehicleId: VehicleId, weatherId: WeatherId): void {
    this.cb.onStartRace(circuitId, vehicleId, weatherId, this.resolveMode(circuitId));
  }

  /** Shows only the touch buttons the mode allows, and drops held touch input from before the change. */
  public applyRaceControls(mode: RaceMode): void {
    const shown = visibleControls(mode);
    this.touchEl.classList.toggle('touch-controls--no-item', !shown.item);
    this.touchEl.classList.toggle('touch-controls--no-nitro', !shown.nitro);
    this.clearTouchHolds();
  }

  private clearTouchHolds(): void {
    this.touchEl.querySelectorAll('.touch-btn--active').forEach(btn => btn.classList.remove('touch-btn--active'));
    this.touchState = { gas: false, brake: false, steerLeft: false, steerRight: false, hopHeld: false, nitroHeld: false, steerAnalog: 0 };
    this.cb.onTouchStateChange({ ...this.touchState });
  }

  private setRaceMode(mode: RaceMode): void {
    this.raceMode = mode;
    this.applyRaceControls(mode);
    const p = this.store.getProfile();
    this.previewChanged(p.selectedCircuit, p.selectedVehicle, p.selectedWeather);
    this.cb.onPlayUiSfx('paper-popup');
  }

  /** Mode pills, shown only on circuits that offer more than Arcade. Other circuits show no picker at all. */
  private modePillsHtml(circuitId: CircuitId, className: string, attr: string): string {
    const modes = modesForCircuit(circuitId);
    if (modes.length < 2) return '';
    const current = this.resolveMode(circuitId);
    return modes
      .map((m) => `<button class="${className} ${m === current ? `${className}--active` : ''}" ${attr}="${m}" title="${escapeHtml(modeSummary(m))}">${MODE_LABELS[m]}</button>`)
      .join('');
  }

  public showLoading(percent: number, customTip?: string): void {
    if (this.loadingFadeTimer !== null) {
      window.clearTimeout(this.loadingFadeTimer);
      this.loadingFadeTimer = null;
    }
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    const tip = customTip ?? 'Menyiapkan jalanan kota...';
    this.loadingEl.classList.remove('loading-overlay--fading');
    this.loadingEl.style.display = 'flex';
    this.loadingEl.innerHTML = `
      <div class="glass-panel loading-card">
        <h1 class="loading-logo">BRUM</h1>
        <p class="loading-tip">${escapeHtml(tip)}</p>
        <div class="loading-bar-track">
          <div class="loading-bar-fill" style="width:${pct}%"></div>
        </div>
        <div class="loading-pct">${pct}%</div>
      </div>
    `;
  }

  public hideLoading(): void {
    if (this.loadingEl.style.display === 'none') return;
    if (this.loadingFadeTimer !== null) {
      window.clearTimeout(this.loadingFadeTimer);
    }
    this.loadingEl.classList.add('loading-overlay--fading');
    this.loadingFadeTimer = window.setTimeout(() => {
      this.loadingEl.style.display = 'none';
      this.loadingEl.classList.remove('loading-overlay--fading');
      this.loadingFadeTimer = null;
    }, 240);
  }

  private readonly coarsePointer = window.matchMedia('(pointer: coarse)');

  public get touchEnabled(): boolean {
    return this.forceTouchOverlay || this.coarsePointer.matches;
  }

  public get compactDriving(): boolean {
    return this.store.getProfile().settings.compactTouch && this.touchEnabled;
  }

  public setItemAvailable(available: boolean): void {
    this.touchEl.classList.toggle('has-item', available);
  }

  public setRacingTouchActive(active: boolean): void {
    this.clearTouchHolds();

    this.touchEl.classList.remove('touch-controls--visible', 'touch-controls--auto');
    this.touchEl.classList.toggle('compact', this.store.getProfile().settings.compactTouch);
    this.touchEl.classList.toggle('analog', this.store.getProfile().settings.analogSteer);
    if (active) {
      this.touchEl.classList.add(
        this.forceTouchOverlay ? 'touch-controls--visible' : 'touch-controls--auto',
      );
    }
  }

  public hideAllMenus(fadeOut = false): void {
    if (this.menuExitTimer !== null) {
      window.clearTimeout(this.menuExitTimer);
      this.menuExitTimer = null;
    }
    this.activeModal = 'none';
    this.controlsOpen = false;

    const titleEl = this.modalContainer.querySelector('.title-screen');
    if (fadeOut && titleEl) {
      titleEl.classList.add('title-screen--exiting');
      this.menuExitTimer = window.setTimeout(() => {
        if (this.activeModal === 'none') {
          this.modalContainer.innerHTML = '';
        }
        this.menuExitTimer = null;
      }, 240);
    } else {
      this.modalContainer.innerHTML = '';
    }
  }

  public refreshTitleIfActive(): void {
    if (this.activeModal === 'title') {
      this.showTitle();
    }
  }

  public showToast(message: string): void {
    if (!this.toastEl) {
      this.toastEl = document.createElement('div');
      this.toastEl.className = 'ui-toast';
      this.root.appendChild(this.toastEl);
    }
    this.toastEl.textContent = message;
    this.toastEl.style.display = 'block';
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.toastEl) this.toastEl.style.display = 'none';
    }, 2100);
  }

  public showTitle(): void {
    if (this.menuExitTimer !== null) {
      window.clearTimeout(this.menuExitTimer);
      this.menuExitTimer = null;
    }
    this.activeModal = 'title';
    const profile = this.store.getProfile();
    const rank = this.store.getRankInfo();
    const selectedVeh = VEHICLES_BY_ID[profile.selectedVehicle];
    const mode = this.resolveMode(profile.selectedCircuit);
    const locationText = CIRCUIT_LOCATION_SUBTITLES[profile.selectedCircuit];
    const bestMs = profile.bestTimesMs[recordKey(profile.selectedCircuit, { mode })];
    const soundOn = profile.settings.sfxOn || profile.settings.musicOn;
    const modeBtns = this.modePillsHtml(profile.selectedCircuit, 'seg-btn', 'data-live-mode');

    const circuitBtns = CIRCUITS.map((c) => {
      const active = c.id === profile.selectedCircuit;
      return `
        <button class="seg-btn ${active ? 'seg-btn--active' : ''}" data-live-circuit="${c.id}">
          ${CIRCUIT_SHORT_LABELS[c.id]}
        </button>
      `;
    }).join('');

    const weatherBtns = WEATHER_OPTIONS.map((w) => {
      const active = profile.selectedWeather === w.id;
      return `
        <button
          class="weather-pill ${active ? 'weather-pill--active' : ''}"
          data-live-weather="${w.id}"
          title="${escapeHtml(w.hint)}"
        >
          ${w.shortLabel}
        </button>
      `;
    }).join('');

    const shown = visibleControls(mode);
    const controlsPopoverHtml = this.controlsOpen
      ? `
        <div class="glass-panel controls-popover">
          <div class="controls-popover-head">
            <span>Kontrol Balapan</span>
            <button class="switcher-link" data-action="toggle-controls">Tutup</button>
          </div>
          <div class="controls-popover-grid">
            <div class="controls-popover-row"><span>Gas / Rem / Belok</span><span class="kbd">W S A D / ↑↓←→</span></div>
            <div class="controls-popover-row"><span>${shown.hop ? 'Drift / Hop (2× = 360°)' : 'Drift (tahan)'}</span><span class="kbd">SPACE</span></div>
            ${shown.nitro ? '<div class="controls-popover-row"><span>Boost / Nitro (2× = Shockwave)</span><span class="kbd">SHIFT</span></div>' : ''}
            ${shown.item ? '<div class="controls-popover-row"><span>Pakai Item (S+E Belakang)</span><span class="kbd">E</span></div>' : ''}
            <div class="controls-popover-row"><span>Klakson Basuri / Kamera</span><span class="kbd">H · C · V</span></div>
          </div>
          <div class="controls-popover-foot">
            <button class="btn btn--ghost btn--sm" data-action="honk">📯 Tes Basuri</button>
            <button class="btn btn--ghost btn--sm" data-action="open-circuit">Detail Sirkuit</button>
          </div>
        </div>
      `
      : '';

    this.modalContainer.innerHTML = `
      <div class="title-screen">
        <div class="title-edge-vignette"></div>
        <div class="title-layout">
          <div class="title-top-bar">
            <div class="title-brand">
              <div class="title-wordmark-row">
                <h1 class="title-wordmark">BRU<span>M</span></h1>
                <span class="title-accent-slash" aria-hidden="true"></span>
              </div>
              <div class="title-location-pill">
                <span class="live-dot" aria-hidden="true"></span>
                <span>${escapeHtml(locationText)}</span>
                ${bestMs ? `<span class="title-pb-tag">PB ${formatRaceTime(bestMs)}</span>` : ''}
              </div>
            </div>

            <div class="title-utility-wrap">
              <div class="title-utility-bar">
                <button class="driver-chip" data-action="edit-handle" title="Profil & Nama Driver">
                  <span>${escapeHtml(profile.handle)}</span>
                  <span class="driver-chip-lvl">Lv.${rank.current.level}</span>
                  <span class="driver-chip-coins">Rp ${profile.coins.toLocaleString('id-ID')}</span>
                </button>
                <span class="utility-divider" aria-hidden="true"></span>
                <button class="utility-btn" data-action="open-garage">Garasi</button>
                <button class="utility-btn" data-action="open-leaderboard">Ranking</button>
                <button class="utility-btn ${this.controlsOpen ? 'utility-btn--active' : ''}" data-action="toggle-controls">Kontrol</button>
                <button
                  class="utility-btn utility-btn--icon"
                  data-action="toggle-audio"
                  title="${soundOn ? 'Matikan Audio (M)' : 'Aktifkan Audio (M)'}"
                  aria-label="Toggle Audio"
                >${soundOn ? '🔊' : '🔇'}</button>
              </div>
              ${controlsPopoverHtml}
            </div>
          </div>

          <div class="title-bottom-dock">
            <div class="switcher-dock">
              <div class="switcher-group">
                <span class="switcher-label">Kota / Sirkuit</span>
                <div class="segmented-control">${circuitBtns}</div>
              </div>

              ${modeBtns ? `<div class="switcher-group">
                <span class="switcher-label">Mode</span>
                <div class="segmented-control">${modeBtns}</div>
              </div>` : ''}

              <div class="switcher-group">
                <span class="switcher-label">Cuaca</span>
                <div class="weather-pills">${weatherBtns}</div>
              </div>

              <div class="switcher-group">
                <div class="switcher-label-row">
                  <span class="switcher-label">Kendaraan (${profile.unlockedVehicles.length}/${VEHICLES.length})</span>
                  <button class="switcher-link" data-action="open-garage">Semua →</button>
                </div>
                <div class="vehicle-carousel">
                  <button class="carousel-arrow" data-cycle-vehicle="-1" aria-label="Kendaraan sebelumnya">◀</button>
                  <div class="carousel-info">
                    <span class="driver-portrait driver-portrait--xs" style="${portraitBgStyle(selectedVeh.portraitIndex)}"></span>
                    <div class="carousel-text">
                      <span class="carousel-name">${escapeHtml(selectedVeh.name)}</span>
                      <span class="carousel-driver">${escapeHtml(selectedVeh.driverName)}</span>
                    </div>
                  </div>
                  <button class="carousel-arrow" data-cycle-vehicle="1" aria-label="Kendaraan berikutnya">▶</button>
                </div>
              </div>
            </div>

            <div class="start-cta-wrap">
              <button class="start-cta-btn" data-action="start-race">
                <span class="start-cta-play">▶</span>
                <span>MULAI BALAP</span>
              </button>
              <span class="start-cta-kbd">ENTER / SPACE</span>
            </div>
          </div>
        </div>
      </div>
    `;

    this.bindTitleEvents();
  }

  public showCircuitPicker(): void {
    this.activeModal = 'circuit';
    this.controlsOpen = false;
    const profile = this.store.getProfile();
    const mode = this.resolveMode(profile.selectedCircuit);
    const hasGhost = this.store.hasGhost(profile.selectedCircuit, { mode });
    const modePillsHtml = this.modePillsHtml(profile.selectedCircuit, 'choice-pill', 'data-select-mode');

    const cardsHtml = CIRCUITS.map((c) => {
      const selected = c.id === profile.selectedCircuit;
      // Only the selected circuit can carry a mode; other cards show the Arcade record they would launch with.
      const cardKey = recordKey(c.id, { mode: selected ? mode : 'arcade' });
      const bestMs = profile.bestTimesMs[cardKey];
      const bestMedal = profile.bestMedals[cardKey] ?? 'none';
      const landmarksHtml = c.sectors
        .map((s) => `<span class="tag-chip">S${s.index + 1} ${escapeHtml(s.landmark)}</span>`)
        .join('');

      return `
        <div class="circuit-postcard ${selected ? 'circuit-postcard--active' : ''}" data-select-circuit="${c.id}">
          <div class="circuit-art-wrap">
            <img src="${c.cardImage}" alt="${escapeHtml(c.name)}" />
            <span class="circuit-city-tag">${c.city.toUpperCase()} · ${Math.round(c.lengthMeters)} M · ${c.laps} LAP</span>
            <span class="circuit-medal-tag">PB ${bestMs ? formatRaceTime(bestMs) : '--:--.--'} · ${medalLabel(bestMedal)}</span>
          </div>
          <div class="circuit-info">
            <h3 class="circuit-name">${escapeHtml(c.name)}</h3>
            <p class="circuit-tagline">${escapeHtml(c.tagline)}</p>
            <div class="medal-strip">
              <div class="medal-chip">PERUNGGU<span>${formatRaceTime(c.medalTimesMs.bronze)}</span></div>
              <div class="medal-chip">PERAK<span>${formatRaceTime(c.medalTimesMs.silver)}</span></div>
              <div class="medal-chip">EMAS<span>${formatRaceTime(c.medalTimesMs.gold)}</span></div>
              <div class="medal-chip medal-chip--gacor">GACOR<span>${formatRaceTime(c.medalTimesMs.gacor)}</span></div>
            </div>
            <div class="landmark-pills">${landmarksHtml}</div>
          </div>
        </div>
      `;
    }).join('');

    const weatherHtml = WEATHER_OPTIONS.map((w) => {
      const active = profile.selectedWeather === w.id;
      return `
        <button class="choice-pill ${active ? 'choice-pill--active' : ''}" data-select-weather="${w.id}" title="${escapeHtml(w.hint)}">
          ${w.label}
        </button>
      `;
    }).join('');

    const quickVehiclesHtml = VEHICLES.map((v) => {
      const unlocked = this.store.isVehicleUnlocked(v.id);
      const active = profile.selectedVehicle === v.id;
      return `
        <button
          class="mini-vehicle-chip ${active ? 'mini-vehicle-chip--active' : ''} ${!unlocked ? 'mini-vehicle-chip--locked' : ''}"
          data-quick-vehicle="${v.id}"
          title="${unlocked ? escapeHtml(v.name) : `Buka di Garasi (Rp ${v.unlockCostCoins})`}"
        >
          <span class="driver-portrait driver-portrait--sm" style="${portraitBgStyle(v.portraitIndex)}"></span>
          <span>${escapeHtml(v.shortName)}${unlocked ? '' : ' 🔒'}</span>
        </button>
      `;
    }).join('');

    const selectedVeh = VEHICLES_BY_ID[profile.selectedVehicle];

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">Pilih Sirkuit &amp; Cuaca</h2>
              <div class="modal-subtitle">Pilihan langsung aktif di latar 3D</div>
            </div>
            <button class="btn btn--ghost btn--sm" data-action="back-title">← Kembali</button>
          </div>
          <div class="modal-body">
            <div class="circuit-grid">${cardsHtml}</div>

            <div class="picker-options-bar">
              ${modePillsHtml ? `<div class="option-group">
                <span class="option-label">Mode · ${escapeHtml(modeSummary(mode))}</span>
                <div class="pill-row">${modePillsHtml}</div>
              </div>` : ''}
              <div class="option-group">
                <span class="option-label">Cuaca &amp; Fisika Lintasan</span>
                <div class="pill-row">${weatherHtml}</div>
              </div>
              <div class="option-group">
                <span class="option-label">Bayangan PB Ghost</span>
                <div class="pill-row">
                  <button class="choice-pill ${profile.settings.ghostOn ? 'choice-pill--active' : ''}" data-action="toggle-ghost">
                    Ghost PB: ${profile.settings.ghostOn ? 'AKTIF' : 'MATI'} ${hasGhost ? '(Tersimpan)' : '(Belum ada)'}
                  </button>
                </div>
              </div>
            </div>

            <div style="margin-top:14px;">
              <span class="option-label">Kendaraan (${escapeHtml(selectedVeh.name)} · ${escapeHtml(selectedVeh.driverName)})</span>
              <div class="quick-vehicle-strip">${quickVehiclesHtml}</div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn--gold btn--sm" data-action="open-garage">Garasi (Rp ${profile.coins.toLocaleString('id-ID')})</button>
            <button class="btn btn--primary btn--lg" data-action="launch-race">▶ MULAI BALAP</button>
          </div>
        </div>
      </div>
    `;

    this.modalContainer.querySelectorAll<HTMLElement>('[data-select-circuit]').forEach((el) => {
      el.addEventListener('click', () => {
        const cid = el.dataset.selectCircuit as CircuitId;
        this.store.setSelectedCircuit(cid);
        const p = this.store.getProfile();
        this.previewChanged(cid, p.selectedVehicle, p.selectedWeather);
        this.cb.onPlayUiSfx('paper-popup');
        this.showCircuitPicker();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-select-weather]').forEach((el) => {
      el.addEventListener('click', () => {
        const wid = el.dataset.selectWeather as WeatherId;
        this.store.setSelectedWeather(wid);
        const p = this.store.getProfile();
        this.previewChanged(p.selectedCircuit, p.selectedVehicle, wid);
        this.cb.onPlayUiSfx('paper-popup');
        this.showCircuitPicker();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-select-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        this.setRaceMode(el.dataset.selectMode as RaceMode);
        this.showCircuitPicker();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-quick-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        const vid = el.dataset.quickVehicle as VehicleId;
        if (this.store.isVehicleUnlocked(vid)) {
          this.store.setSelectedVehicle(vid);
          const p = this.store.getProfile();
          this.previewChanged(p.selectedCircuit, vid, p.selectedWeather);
          this.cb.onPlayUiSfx('paper-popup');
          this.showCircuitPicker();
        } else {
          this.cb.onPlayUiSfx('bump');
          this.showGarage('vehicles');
        }
      });
    });

    this.bindAction('toggle-ghost', () => {
      const updated = this.store.updateSettings({ ghostOn: !this.store.getProfile().settings.ghostOn });
      this.cb.onSettingsChanged(updated);
      this.cb.onPlayUiSfx('paper-popup');
      this.showCircuitPicker();
    });

    this.bindAction('open-garage', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showGarage('vehicles');
    });

    this.bindAction('back-title', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });

    this.bindAction('launch-race', () => {
      const p = this.store.getProfile();
      this.cb.onPlayUiSfx('drift-stage-3');
      this.launchRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather);
    });
  }

  public showGarage(tab: 'vehicles' | 'missions' | 'citywar' = this.garageTab): void {
    this.activeModal = 'garage';
    this.controlsOpen = false;
    this.garageTab = tab;

    const profile = this.store.getProfile();
    const rank = this.store.getRankInfo();

    let bodyHtml = '';

    if (tab === 'vehicles') {
      bodyHtml = `
        <div class="garage-grid">
          ${VEHICLES.map((v) => {
            const unlocked = this.store.isVehicleUnlocked(v.id);
            const selected = profile.selectedVehicle === v.id;
            const canAfford = profile.coins >= v.unlockCostCoins;
            let btnHtml = '';
            if (selected) {
              btnHtml = `<button class="btn btn--emerald btn--sm" disabled>✓ Dipilih</button>`;
            } else if (unlocked) {
              btnHtml = `<button class="btn btn--cyan btn--sm" data-pick-vehicle="${v.id}">Pilih Kendaraan</button>`;
            } else {
              btnHtml = `<button class="btn btn--gold btn--sm" data-unlock-vehicle="${v.id}" ${canAfford ? '' : 'disabled'}>Buka · Rp ${v.unlockCostCoins.toLocaleString('id-ID')}</button>`;
            }

            return `
              <div class="vehicle-card ${selected ? 'vehicle-card--selected' : ''} ${!unlocked ? 'vehicle-card--locked' : ''}">
                <div class="vehicle-card-top">
                  <div class="driver-portrait driver-portrait--md" style="${portraitBgStyle(v.portraitIndex)}"></div>
                  <div>
                    <h4 class="vehicle-card-title">${escapeHtml(v.name)}</h4>
                    <div class="vehicle-card-driver">${escapeHtml(v.driverName)}</div>
                    <span class="vehicle-card-origin">${v.cityOrigin === 'jakarta' ? 'Jakarta' : 'Surabaya'}</span>
                  </div>
                </div>
                <div class="vehicle-quote">“${escapeHtml(v.bumperQuote)}”</div>
                <div class="vehicle-perk"><strong>${escapeHtml(v.perkName)}:</strong> ${escapeHtml(v.perkDesc)}</div>
                <div class="stat-bars">
                  <div class="stat-row"><span>SPEED</span><div class="stat-pips">${renderStatPips(v.stats.speed, 'stat-pip--speed')}</div></div>
                  <div class="stat-row"><span>ACCEL</span><div class="stat-pips">${renderStatPips(v.stats.accel, 'stat-pip--on')}</div></div>
                  <div class="stat-row"><span>DRIFT</span><div class="stat-pips">${renderStatPips(v.stats.drift, 'stat-pip--drift')}</div></div>
                  <div class="stat-row"><span>WEIGHT</span><div class="stat-pips">${renderStatPips(v.stats.weight, 'stat-pip--weight')}</div></div>
                </div>
                ${btnHtml}
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (tab === 'missions') {
      const doneSet = new Set(profile.completedMissions);
      bodyHtml = `
        <div style="margin-bottom:12px;font-weight:700;font-size:0.82rem;color:var(--text-secondary);">
          Selesaikan Misi Harian saat balapan untuk panen Koin Rp &amp; XP (${doneSet.size}/${DAILY_MISSIONS.length} selesai)
        </div>
        <div class="missions-grid">
          ${DAILY_MISSIONS.map((m) => {
            const done = doneSet.has(m.id);
            const circuitBadge = m.circuitFilter
              ? `<span class="tag-chip">${m.circuitFilter === 'jakarta-scbd' ? 'Jakarta' : 'Surabaya'}</span>`
              : '<span class="tag-chip">Semua Sirkuit</span>';
            return `
              <div class="mission-card ${done ? 'mission-card--done' : ''}">
                <div class="mission-icon">${done ? '✓' : m.icon}</div>
                <div>
                  <h4 class="mission-title">${escapeHtml(m.title)}</h4>
                  <p class="mission-desc">${escapeHtml(m.description)}</p>
                  <div class="mission-rewards">
                    <span class="tag-chip tag-chip--gold">+Rp ${m.rewardCoins}</span>
                    <span class="tag-chip tag-chip--cyan">+${m.rewardXp} XP</span>
                    ${circuitBadge}
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      const total = Math.max(1, profile.cityWarScores.jakarta + profile.cityWarScores.surabaya);
      const jktPct = Math.round((profile.cityWarScores.jakarta / total) * 100);
      const sbyPct = 100 - jktPct;
      bodyHtml = `
        <div class="citywar-panel">
          <div class="citywar-summary-card">
            <div class="citywar-scores">
              <span style="color:var(--gold-bright);">TIM JAKARTA · ${profile.cityWarScores.jakarta.toLocaleString('id-ID')} PTS (${jktPct}%)</span>
              <span style="color:var(--cyan);">(${sbyPct}%) ${profile.cityWarScores.surabaya.toLocaleString('id-ID')} PTS · TIM SURABAYA</span>
            </div>
            <div class="citywar-big-bar">
              <div class="citywar-jkt" style="width:${jktPct}%"></div>
              <div class="citywar-sby" style="width:${sbyPct}%"></div>
            </div>
            <p style="margin:10px 0 0;font-size:0.8rem;color:var(--text-secondary);">
              Setiap finis balapan &amp; misi harian otomatis menambah poin Perang Kota untuk tim pilihanmu.
            </p>
          </div>

          <div class="team-picker-grid">
            <div class="team-card ${profile.teamCity === 'jakarta' ? 'team-card--active' : ''}" data-pick-team="jakarta">
              <h3 style="margin:0 0 6px;font-size:1.05rem;">TIM JAKARTA SCBD</h3>
              <p style="margin:0;font-size:0.78rem;color:var(--text-secondary);">Northway, Pacific Place, &amp; Kopi Susu Gula Aren.</p>
              <div style="margin-top:10px;font-size:0.78rem;font-weight:800;color:var(--gold-bright);">${profile.teamCity === 'jakarta' ? '✓ Tim Aktif' : 'Gabung Tim Jakarta'}</div>
            </div>
            <div class="team-card ${profile.teamCity === 'surabaya' ? 'team-card--active' : ''}" data-pick-team="surabaya">
              <h3 style="margin:0 0 6px;font-size:1.05rem;">TIM SURABAYA TUNJUNGAN</h3>
              <p style="margin:0;font-size:0.78rem;color:var(--text-secondary);">Wani Rek! Rawon Setan, Tabebuya, &amp; Bass Sound Horeg.</p>
              <div style="margin-top:10px;font-size:0.78rem;font-weight:800;color:var(--cyan);">${profile.teamCity === 'surabaya' ? '✓ Tim Aktif' : 'Gabung Tim Surabaya'}</div>
            </div>
          </div>
        </div>
      `;
    }

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">Garasi &amp; Misi</h2>
              <div class="modal-subtitle">
                ${rank.current.badge} Lv.${rank.current.level} ${escapeHtml(rank.current.title)} · ${profile.xp} XP ${rank.next ? `(Kurang ${rank.xpToNext} XP ke ${escapeHtml(rank.next.title)})` : '(Max Rank)'}
              </div>
            </div>
            <div class="modal-header-right">
              <input class="handle-input" id="garage-handle-input" value="${escapeHtml(profile.handle)}" maxlength="18" aria-label="Nama Driver" />
              <span class="glass-pill glass-pill--gold">Rp ${profile.coins.toLocaleString('id-ID')}</span>
              <button class="btn btn--ghost btn--sm" data-action="back-title">✕ Tutup</button>
            </div>
          </div>
          <div class="modal-body">
            <div class="hub-tabs">
              <button class="choice-pill ${tab === 'vehicles' ? 'choice-pill--active' : ''}" data-garage-tab="vehicles">Kendaraan (${profile.unlockedVehicles.length}/${VEHICLES.length})</button>
              <button class="choice-pill ${tab === 'missions' ? 'choice-pill--active' : ''}" data-garage-tab="missions">Misi Harian (${profile.completedMissions.length}/${DAILY_MISSIONS.length})</button>
              <button class="choice-pill ${tab === 'citywar' ? 'choice-pill--active' : ''}" data-garage-tab="citywar">Perang Kota</button>
            </div>
            ${bodyHtml}
          </div>
          <div class="modal-footer">
            <span style="font-size:0.8rem;color:var(--text-secondary);">
              Aktif: <strong style="color:var(--text-primary);">${escapeHtml(VEHICLES_BY_ID[profile.selectedVehicle].name)}</strong> · ${profile.wins} Menang / ${profile.racesCompleted} Balapan
            </span>
            <div style="display:flex;gap:8px;">
              <button class="btn btn--ghost btn--sm" data-action="open-roadmap">Roadmap Online</button>
              <button class="btn btn--primary" data-action="launch-race">▶ MULAI BALAP</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const handleInput = this.modalContainer.querySelector('#garage-handle-input') as HTMLInputElement | null;
    if (handleInput) {
      handleInput.addEventListener('change', () => {
        const updated = this.store.setHandle(handleInput.value);
        handleInput.value = updated;
        this.showToast(`Nama driver disimpan: ${updated}`);
      });
    }

    this.modalContainer.querySelectorAll<HTMLElement>('[data-garage-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.cb.onPlayUiSfx('paper-popup');
        this.showGarage(el.dataset.garageTab as 'vehicles' | 'missions' | 'citywar');
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-pick-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        const vid = el.dataset.pickVehicle as VehicleId;
        this.store.setSelectedVehicle(vid);
        const p = this.store.getProfile();
        this.previewChanged(p.selectedCircuit, vid, p.selectedWeather);
        this.cb.onPlayUiSfx('paper-popup');
        this.showGarage('vehicles');
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-unlock-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        const vid = el.dataset.unlockVehicle as VehicleId;
        const res = this.store.unlockVehicle(vid);
        if (res.ok) {
          const p = this.store.getProfile();
          this.previewChanged(p.selectedCircuit, vid, p.selectedWeather);
          this.cb.onPlayUiSfx('drift-stage-3');
          this.showToast(`${VEHICLES_BY_ID[vid].name} resmi dibuka & dipilih!`);
          this.showGarage('vehicles');
        } else {
          this.cb.onPlayUiSfx('bump');
          this.showToast(res.reason ?? 'Koin belum cukup!');
        }
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-pick-team]').forEach((el) => {
      el.addEventListener('click', () => {
        const city = el.dataset.pickTeam as CityId;
        this.store.setTeamCity(city);
        this.cb.onPlayUiSfx('paper-popup');
        this.showToast(`Membela Tim ${city === 'jakarta' ? 'Jakarta SCBD' : 'Surabaya Tunjungan'}`);
        this.showGarage('citywar');
      });
    });

    this.bindAction('back-title', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });
    this.bindAction('open-roadmap', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showMultiplayerRoadmap();
    });
    this.bindAction('launch-race', () => {
      const p = this.store.getProfile();
      this.cb.onPlayUiSfx('drift-stage-3');
      this.launchRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather);
    });
  }

  public showLeaderboard(circuitId: CircuitId = this.lbCircuit): void {
    this.activeModal = 'leaderboard';
    this.controlsOpen = false;
    this.lbCircuit = circuitId;

    const profile = this.store.getProfile();
    const circuit = getCircuit(circuitId);
    const rows = profile.localLeaderboard[circuitId] ?? [];

    const rowsHtml = rows
      .map((entry, idx) => {
        const veh = VEHICLES_BY_ID[entry.vehicleId];
        return `
          <tr class="lb-row ${entry.isPlayer ? 'lb-row--player' : ''}">
            <td>#${idx + 1}</td>
            <td>${escapeHtml(entry.handle)} ${entry.isPlayer ? '★' : ''}</td>
            <td style="color:var(--text-secondary);">${escapeHtml(veh?.shortName ?? entry.vehicleId)}</td>
            <td style="font-family:var(--font-mono);font-weight:800;">${formatRaceTime(entry.lapMs)}</td>
            <td><span class="tag-chip ${entry.medal === 'gacor' ? 'tag-chip--gold' : ''}">${medalLabel(entry.medal)}</span></td>
          </tr>
        `;
      })
      .join('');

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell modal-shell--narrow">
          <div class="modal-header modal-header--cyan">
            <div>
              <h2 class="modal-title">Papan Peringkat Lokal</h2>
              <div class="modal-subtitle">Rekor lokal · Lintasan geografis</div>
            </div>
            <button class="btn btn--ghost btn--sm" data-action="back-title">✕ Tutup</button>
          </div>
          <div class="modal-body">
            <div class="hub-tabs">
              ${CIRCUITS.map(c => `<button class="choice-pill ${circuitId === c.id ? 'choice-pill--active' : ''}" data-lb-circuit="${c.id}">${CIRCUIT_SHORT_LABELS[c.id]}</button>`).join('')}
            </div>
            <div class="medal-strip" style="margin-bottom:14px;">
              <div class="medal-chip">PERUNGGU<span>${formatRaceTime(circuit.medalTimesMs.bronze)}</span></div>
              <div class="medal-chip">PERAK<span>${formatRaceTime(circuit.medalTimesMs.silver)}</span></div>
              <div class="medal-chip">EMAS<span>${formatRaceTime(circuit.medalTimesMs.gold)}</span></div>
              <div class="medal-chip medal-chip--gacor">GACOR<span>${formatRaceTime(circuit.medalTimesMs.gacor)}</span></div>
            </div>
            <table class="lb-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Driver</th>
                  <th>Kendaraan</th>
                  <th>Waktu (2 Lap)</th>
                  <th>Medali</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          <div class="modal-footer">
            <button class="btn btn--ghost btn--sm" data-action="open-roadmap">Roadmap Online</button>
            <button class="btn btn--primary btn--sm" data-action="race-this">▶ BALAP DI SIRKUIT INI</button>
          </div>
        </div>
      </div>
    `;

    this.modalContainer.querySelectorAll<HTMLElement>('[data-lb-circuit]').forEach((el) => {
      el.addEventListener('click', () => {
        this.cb.onPlayUiSfx('paper-popup');
        this.showLeaderboard(el.dataset.lbCircuit as CircuitId);
      });
    });

    this.bindAction('back-title', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });
    this.bindAction('open-roadmap', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showMultiplayerRoadmap();
    });
    this.bindAction('race-this', () => {
      this.store.setSelectedCircuit(circuitId);
      const p = this.store.getProfile();
      this.cb.onPlayUiSfx('drift-stage-3');
      this.launchRace(circuitId, p.selectedVehicle, p.selectedWeather);
    });
  }

  public showMultiplayerRoadmap(): void {
    this.activeModal = 'roadmap';
    this.controlsOpen = false;

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell modal-shell--narrow">
          <div class="modal-header modal-header--coral">
            <div>
              <h2 class="modal-title">Brum Online · Roadmap Fase 2</h2>
              <div class="modal-subtitle">Cloudflare Workers + Durable Objects + D1 + R2</div>
            </div>
            <button class="btn btn--ghost btn--sm" data-action="back-title">✕ Tutup</button>
          </div>
          <div class="modal-body">
            <p style="margin:0 0 14px;font-size:0.84rem;line-height:1.5;color:var(--text-secondary);">
              Pondasi backend multiplayer di <code>apps/worker</code> berbagi fisika spline &amp; protokol biner 32-byte dari <code>@brum/shared</code>.
            </p>
            <div class="roadmap-grid">
              <div class="roadmap-card">
                <h4>8-Player Custom Room</h4>
                <p>Kode room 6-huruf via <code>RaceRoomDO</code> dengan WebSocket Hibernation tanpa biaya saat lobby idle.</p>
              </div>
              <div class="roadmap-card">
                <h4>20 Hz Binary Sync</h4>
                <p>Paket biner 32-byte per kendaraan dengan validasi delta spline anti-cheat server-side.</p>
              </div>
              <div class="roadmap-card">
                <h4>SEA Matchmaker Shards</h4>
                <p>Antrean regional <code>MatchmakerDO</code> per sirkuit Jakarta &amp; Surabaya untuk latensi rendah.</p>
              </div>
              <div class="roadmap-card">
                <h4>D1 Global &amp; R2 Ghost</h4>
                <p>Peringkat global berbasis D1 SQLite plus unduh bayangan PB pembalap dunia dari R2.</p>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <span style="font-size:0.78rem;color:var(--text-secondary);">Mode Solo 8-Pembalap + PB Ghost Lokal aktif penuh.</span>
            <button class="btn btn--gold btn--sm" data-action="back-title">Kembali ke Menu</button>
          </div>
        </div>
      </div>
    `;

    this.bindAction('back-title', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });
  }

  public showPause(): void {
    this.activeModal = 'pause';
    this.controlsOpen = false;
    const settings = this.store.getProfile().settings;
    const shown = visibleControls(this.raceMode);

    const qualityBtns = QUALITY_OPTIONS.map(
      (q) =>
        `<button class="choice-pill ${settings.quality === q.id ? 'choice-pill--active' : ''}" data-set-quality="${q.id}">${q.label}</button>`,
    ).join('');

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">Jeda Balapan</h2>
              <div class="modal-subtitle">Tekan ESC untuk langsung lanjut</div>
            </div>
            <button class="btn btn--emerald btn--sm" data-action="resume">▶ Lanjut [ESC]</button>
          </div>
          <div class="modal-body">
            <div class="pause-grid">
              <div>
                <div class="option-label" style="margin-bottom:8px;">Kontrol Balapan</div>
                <div class="controls-list">
                  <div class="control-row"><span>Gas / Rem / Setir</span><span class="kbd">W A S D / Panah</span></div>
                  <div class="control-row"><span>${shown.hop ? 'Hop · Tahan = Drift · Udara = Flip' : 'Tahan = Drift'}</span><span class="kbd">SPACE</span></div>
                  ${shown.spin360 ? '<div class="control-row"><span>360° Flat-Spin Takedown</span><span class="kbd">2× SPACE</span></div>' : ''}
                  ${shown.nitro ? '<div class="control-row"><span>Drift Boost · Nitro · 2× = Shockwave</span><span class="kbd">SHIFT</span></div>' : ''}
                  ${shown.item ? '<div class="control-row"><span>Pakai Item (S+E = Lempar Belakang)</span><span class="kbd">E / ENTER</span></div>' : ''}
                  <div class="control-row"><span>Klakson Telolet Basuri</span><span class="kbd">H</span></div>
                  <div class="control-row"><span>Kamera / Cinematic / Reset / Mute</span><span class="kbd">C · V · R · M</span></div>
                </div>
              </div>

              <div class="settings-stack">
                <div>
                  <div class="option-label" style="margin-bottom:6px;">Kualitas Grafis Adaptif</div>
                  <div class="pill-row">${qualityBtns}</div>
                </div>

                <div class="toggle-row">
                  <span>Kontrol HP · Ringkas pakai gas otomatis</span>
                  <button class="choice-pill" data-toggle-setting="compactTouch">${settings.compactTouch ? 'RINGKAS' : 'LENGKAP'}</button>
                </div>
                <div class="toggle-row">
                  <span>Setir analog · geser jempol kiri ke kiri atau kanan</span>
                  <button class="choice-pill ${settings.analogSteer ? 'choice-pill--active' : ''}" data-toggle-setting="analogSteer">${settings.analogSteer ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>Auto-Gas (manual / keyboard)</span>
                  <button class="choice-pill ${settings.autoAccel ? 'choice-pill--active' : ''}" data-toggle-setting="autoAccel">${settings.autoAccel ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>Musik Balapan</span>
                  <button class="choice-pill ${settings.musicOn ? 'choice-pill--active' : ''}" data-toggle-setting="musicOn">${settings.musicOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>Efek Suara &amp; Mesin</span>
                  <button class="choice-pill ${settings.sfxOn ? 'choice-pill--active' : ''}" data-toggle-setting="sfxOn">${settings.sfxOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>Bayangan PB Ghost</span>
                  <button class="choice-pill ${settings.ghostOn ? 'choice-pill--active' : ''}" data-toggle-setting="ghostOn">${settings.ghostOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>Kembali ke lintasan</span>
                  <button class="choice-pill" data-action="recover">RESET</button>
                </div>
                <div class="toggle-row">
                  <span>Tombol Layar Sentuh</span>
                  <button class="choice-pill ${this.forceTouchOverlay ? 'choice-pill--active' : ''}" data-action="toggle-touch">${this.forceTouchOverlay ? 'TAMPIL' : 'AUTO'}</button>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn--ghost btn--sm" data-action="to-menu">← Menu Utama</button>
            <div style="display:flex;gap:10px;">
              <button class="btn btn--gold" data-action="restart">↻ Ulangi</button>
              <button class="btn btn--primary" data-action="resume">▶ Lanjut Balap</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalContainer.querySelectorAll<HTMLElement>('[data-set-quality]').forEach((el) => {
      el.addEventListener('click', () => {
        const updated = this.store.updateSettings({
          quality: el.dataset.setQuality as QualityPreset,
        });
        this.cb.onSettingsChanged(updated);
        this.cb.onPlayUiSfx('paper-popup');
        this.showPause();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-toggle-setting]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.dataset.toggleSetting as 'compactTouch' | 'analogSteer' | 'musicOn' | 'sfxOn' | 'ghostOn';
        const cur = this.store.getProfile().settings[key];
        const updated = this.store.updateSettings({ [key]: !cur });
        this.cb.onSettingsChanged(updated);
        this.cb.onPlayUiSfx('paper-popup');
        this.showPause();
      });
    });

    this.bindAction('recover', () => {
      this.cb.onResumeRace();
      this.cb.onTouchAction('reset');
    });
    this.bindAction('toggle-touch', () => {
      this.forceTouchOverlay = !this.forceTouchOverlay;
      this.cb.onPlayUiSfx('paper-popup');
      this.showPause();
    });

    this.bindAction('resume', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onResumeRace();
    });
    this.bindAction('restart', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onRestartRace();
    });
    this.bindAction('to-menu', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onReturnToTitle();
    });
  }

  public showResults(state: RaceRuntimeState, outcome: RecordedRaceOutcome): void {
    this.activeModal = 'results';
    this.controlsOpen = false;
    this.lastResults = { state, outcome };

    const player = state.racers[state.playerIndex] ?? state.racers[0]!;
    const rewards = outcome.rewards;
    const starsStr = '★'.repeat(rewards.stars) + '☆'.repeat(5 - rewards.stars);
    const bestLapMs =
      player.lapTimesMs.length > 0 ? Math.min(...player.lapTimesMs) : player.finishTimeMs;

    const breakdownHtml = rewards.breakdown
      .map(
        (b) => `
          <div class="breakdown-row">
            <span>${escapeHtml(b.label)}</span>
            <span>
              ${b.coins > 0 ? `<strong style="color:var(--gold-bright);">+Rp ${b.coins}</strong>` : ''}
              ${b.xp > 0 ? `<strong style="color:var(--cyan);margin-left:8px;">+${b.xp} XP</strong>` : ''}
            </span>
          </div>
        `,
      )
      .join('');

    const sortedRacers = [...state.racers].sort((a, b) => a.rank - b.rank);
    const standingsHtml = sortedRacers
      .map((r) => {
        const v = VEHICLES_BY_ID[r.vehicleId];
        return `
          <div class="standing-row ${r.isPlayer ? 'standing-row--player' : ''}">
            <span><strong style="color:var(--gold);margin-right:6px;">#${r.rank}</strong> ${escapeHtml(r.isPlayer ? this.store.getProfile().handle : r.name)} <small style="color:var(--text-muted);">(${escapeHtml(v?.shortName ?? r.vehicleId)})</small></span>
            <span style="font-family:var(--font-mono);">${r.finished ? formatRaceTime(r.finishTimeMs) : `${Math.round(r.maxSpeedKmh)} km/h`}</span>
          </div>
        `;
      })
      .join('');

    const rankUpHtml = rewards.rankUp
      ? `<div class="rankup-banner">NAIK PANGKAT · ${rewards.rankUp.from.badge} ${escapeHtml(rewards.rankUp.from.title)} → ${rewards.rankUp.to.badge} ${escapeHtml(rewards.rankUp.to.title)}</div>`
      : '';

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-shell">
          <div class="modal-header modal-header--coral">
            <div>
              <h2 class="modal-title">Hasil Balapan · ${escapeHtml(state.circuit.name)}</h2>
              <div class="modal-subtitle">${escapeHtml(CIRCUIT_LOCATION_SUBTITLES[state.circuit.id])}</div>
            </div>
            <span class="glass-pill glass-pill--gold">Rp ${this.store.getProfile().coins.toLocaleString('id-ID')}</span>
          </div>
          <div class="modal-body">
            ${rankUpHtml}

            <div class="podium-hero">
              <div>
                <div class="podium-rank">${player.rank === 1 ? 'JUARA #1' : `POSISI #${player.rank} / ${state.racers.length}`}</div>
                <div class="podium-badges">
                  <span class="glass-pill glass-pill--gold">Medali: ${medalLabel(rewards.medal)}</span>
                  ${outcome.isNewPb ? '<span class="glass-pill glass-pill--emerald">REKOR BARU (PB)</span>' : ''}
                  ${outcome.ghostSaved ? '<span class="glass-pill glass-pill--cyan">PB Ghost Tersimpan</span>' : ''}
                  <span class="glass-pill">+${rewards.cityWarPoints.points} Poin Tim ${outcome.teamCityCredited === 'jakarta' ? 'Jakarta' : 'Surabaya'}</span>
                </div>
              </div>
              <div style="text-align:right;">
                <div class="podium-stars" style="color:var(--gold);" title="Rating Balap">${starsStr}</div>
                <div style="font-size:0.74rem;font-weight:700;color:var(--text-secondary);">RATING ${rewards.stars}.0 / 5.0</div>
              </div>
            </div>

            <div class="podium-stats-strip">
              <div class="podium-stat-box"><small>Total Waktu</small><strong>${formatRaceTime(player.finishTimeMs)}</strong></div>
              <div class="podium-stat-box"><small>Lap Terbaik</small><strong>${formatRaceTime(bestLapMs)}</strong></div>
              <div class="podium-stat-box"><small>Top Speed</small><strong>${Math.round(player.maxSpeedKmh)} km/h</strong></div>
              <div class="podium-stat-box"><small>Props Hancur</small><strong>${player.propsSmashed}</strong></div>
              <div class="podium-stat-box"><small>Takedowns</small><strong>${player.takedowns}</strong></div>
              <div class="podium-stat-box"><small>Peringkat PB Lokal</small><strong>${outcome.leaderboardRank > 15 ? 'Di luar 15 besar' : '#' + outcome.leaderboardRank}</strong></div>
            </div>

            <div class="podium-columns">
              <div>
                <div class="option-label" style="margin-bottom:7px;">Rincian Hadiah (+Rp ${rewards.coins} · +${rewards.xp} XP)</div>
                <div class="breakdown-list">${breakdownHtml}</div>
              </div>
              <div>
                <div class="option-label" style="margin-bottom:7px;">Klasemen Balapan</div>
                <div class="standings-mini">${standingsHtml}</div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn--ghost btn--sm" data-action="to-menu">← Menu</button>
              <button class="btn btn--gold btn--sm" data-action="open-garage">Garasi</button>
              <button class="btn btn--cyan btn--sm" data-action="change-circuit">Ganti Sirkuit</button>
            </div>
            <button class="btn btn--primary btn--lg" data-action="race-again">↻ BALAP LAGI</button>
          </div>
        </div>
      </div>
    `;

    this.bindAction('race-again', () => {
      this.cb.onPlayUiSfx('drift-stage-3');
      this.cb.onRestartRace();
    });
    this.bindAction('change-circuit', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onReturnToTitle();
      this.showCircuitPicker();
    });
    this.bindAction('open-garage', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onReturnToTitle();
      this.showGarage('vehicles');
    });
    this.bindAction('to-menu', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.cb.onReturnToTitle();
    });
  }

  public getLastResults(): { state: RaceRuntimeState; outcome: RecordedRaceOutcome } | null {
    return this.lastResults;
  }

  public dispose(): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    if (this.loadingFadeTimer !== null) window.clearTimeout(this.loadingFadeTimer);
    if (this.menuExitTimer !== null) window.clearTimeout(this.menuExitTimer);
  }

  private bindTitleEvents(): void {
    // 1-Click Instant Start
    this.bindAction('start-race', () => {
      const p = this.store.getProfile();
      this.cb.onPlayUiSfx('drift-stage-3');
      this.launchRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather);
    });

    // Live Circuit Switcher
    this.modalContainer.querySelectorAll<HTMLElement>('[data-live-circuit]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        const cid = el.dataset.liveCircuit as CircuitId;
        const p = this.store.getProfile();
        if (p.selectedCircuit === cid) return;
        this.store.setSelectedCircuit(cid);
        const updated = this.store.getProfile();
        this.cb.onPlayUiSfx('paper-popup');
        this.previewChanged(cid, updated.selectedVehicle, updated.selectedWeather);
        this.showTitle();
      });
    });

    // Live Mode Switcher (only rendered on circuits that offer Formula)
    this.modalContainer.querySelectorAll<HTMLElement>('[data-live-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        const mode = el.dataset.liveMode as RaceMode;
        if (this.raceMode === mode) return;
        this.setRaceMode(mode);
        this.showTitle();
      });
    });

    // Live Weather Switcher
    this.modalContainer.querySelectorAll<HTMLElement>('[data-live-weather]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        const wid = el.dataset.liveWeather as WeatherId;
        const p = this.store.getProfile();
        if (p.selectedWeather === wid) return;
        this.store.setSelectedWeather(wid);
        const updated = this.store.getProfile();
        this.cb.onPlayUiSfx('paper-popup');
        this.previewChanged(updated.selectedCircuit, updated.selectedVehicle, wid);
        this.showTitle();
      });
    });

    // Live Vehicle Carousel (cycles unlocked vehicles live on the 3D road!)
    this.modalContainer.querySelectorAll<HTMLElement>('[data-cycle-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        const delta = Number(el.dataset.cycleVehicle) || 1;
        const p = this.store.getProfile();
        const unlockedOrder = VEHICLES.filter((v) => this.store.isVehicleUnlocked(v.id)).map((v) => v.id);
        if (unlockedOrder.length <= 1) {
          this.showToast('Buka lebih banyak kendaraan di Garasi!');
          return;
        }
        const curIdx = Math.max(0, unlockedOrder.indexOf(p.selectedVehicle));
        const nextIdx = (curIdx + delta + unlockedOrder.length) % unlockedOrder.length;
        const nextVehicle = unlockedOrder[nextIdx]!;
        this.store.setSelectedVehicle(nextVehicle);
        this.cb.onPlayUiSfx('paper-popup');
        this.previewChanged(p.selectedCircuit, nextVehicle, p.selectedWeather);
        this.showTitle();
      });
    });

    this.bindAction('open-circuit', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showCircuitPicker();
    });
    this.bindAction('open-garage', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showGarage('vehicles');
    });
    this.bindAction('open-leaderboard', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showLeaderboard(this.store.getProfile().selectedCircuit);
    });
    this.bindAction('toggle-controls', () => {
      this.controlsOpen = !this.controlsOpen;
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });
    this.bindAction('honk', () => {
      this.cb.onPlayUiSfx('basuri-horn');
    });
    this.bindAction('toggle-audio', () => {
      const s = this.store.getProfile().settings;
      const next = !(s.sfxOn || s.musicOn);
      const updated = this.store.updateSettings({ sfxOn: next, musicOn: next });
      this.cb.onSettingsChanged(updated);
      this.showTitle();
    });
    this.bindAction('edit-handle', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showGarage('vehicles');
      const input = this.modalContainer.querySelector('#garage-handle-input') as HTMLInputElement | null;
      input?.focus();
    });
  }

  private bindAction(action: string, handler: () => void): void {
    const els = this.modalContainer.querySelectorAll<HTMLElement>(`[data-action="${action}"]`);
    els.forEach((el) => el.addEventListener('click', handler));
  }

  private buildTouchControls(): void {
    this.touchEl.innerHTML = `
      <button class="touch-btn touch-reset" data-touch="reset">RESET</button>
      <div class="touch-left-pad">
        <button class="touch-btn touch-btn--steer" data-touch="left" aria-label="Belok Kiri">◀</button>
        <button class="touch-btn touch-btn--steer" data-touch="right" aria-label="Belok Kanan">▶</button>
      </div>
      <div class="touch-steer-zone" aria-label="Setir analog: geser kiri atau kanan"></div>
      <div class="touch-right-pad">
        <button class="touch-btn" data-touch="brake">REM</button>
        <button class="touch-btn" data-touch="gas">GAS</button>
        <button class="touch-btn touch-btn--item" data-touch="item" aria-label="Item"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 8h18v12H3z M12 8v12 M2 12h20 M12 8Q2 7 6 3Q10 1 12 8Q14 1 18 3Q22 7 12 8"/></svg><small style="font-size:0.6rem;opacity:0.85;">ITEM</small></button>
        <button class="touch-btn" data-touch="horn" aria-label="Klakson Basuri">📯<small style="font-size:0.6rem;opacity:0.85;">HORN</small></button>
        <button class="touch-btn touch-btn--drift" data-touch="drift" aria-label="Hop / Drift"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 18Q16 17 11 12T17 4 M10 21Q22 18 17 12T22 6"/></svg><small style="font-size:0.6rem;opacity:0.85;">DRIFT</small></button>
        <button class="touch-btn touch-btn--nitro" data-touch="nitro" aria-label="Nitro / Boost"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M14 2 4 14h7l-1 8 10-13h-7z"/></svg><small style="font-size:0.6rem;opacity:0.85;">NITRO</small></button>
      </div>
    `;

    const bindHold = (
      selector: string,
      onDown: () => void,
      onUp: () => void,
    ): void => {
      const btn = this.touchEl.querySelector(selector) as HTMLElement | null;
      if (!btn) return;
      const down = (e: PointerEvent) => {
        e.preventDefault();
        btn.classList.add('touch-btn--active');
        btn.setPointerCapture?.(e.pointerId);
        onDown();
      };
      const up = (e: PointerEvent) => {
        e.preventDefault();
        btn.classList.remove('touch-btn--active');
        onUp();
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
    };

    for (const pedal of ['gas', 'brake'] as const) {
      const setHeld = (held: boolean) => {
        this.touchState[pedal] = held;
        this.cb.onTouchStateChange({ ...this.touchState });
      };
      bindHold(`[data-touch="${pedal}"]`, () => setHeld(true), () => setHeld(false));
    }
    bindHold('[data-touch="reset"]', () => this.cb.onTouchAction('reset'), () => {});
    bindHold(
      '[data-touch="left"]',
      () => {
        this.touchState.steerLeft = true;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
      () => {
        this.touchState.steerLeft = false;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
    );

    bindHold(
      '[data-touch="right"]',
      () => {
        this.touchState.steerRight = true;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
      () => {
        this.touchState.steerRight = false;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
    );

    // Relative analog steer: the landing point is neutral, the drag from it sets the steer.
    const zone = this.touchEl.querySelector<HTMLElement>('.touch-steer-zone');
    let anchor: number | null = null;
    const steerTo = (value: number) => {
      this.touchState.steerAnalog = value;
      this.cb.onTouchStateChange({ ...this.touchState });
    };
    const releaseSteer = () => {
      anchor = null;
      steerTo(0);
    };
    zone?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      anchor = e.clientX;
      zone.setPointerCapture?.(e.pointerId);
    });
    zone?.addEventListener('pointermove', (e) => {
      if (anchor !== null) steerTo(relativeSteer(e.clientX - anchor, window.innerWidth));
    });
    zone?.addEventListener('pointerup', releaseSteer);
    zone?.addEventListener('pointercancel', releaseSteer);
    zone?.addEventListener('lostpointercapture', releaseSteer);

    bindHold(
      '[data-touch="drift"]',
      () => {
        this.touchState.hopHeld = true;
        this.cb.onTouchStateChange({ ...this.touchState });
        this.cb.onTouchAction('hop');
      },
      () => {
        this.touchState.hopHeld = false;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
    );

    bindHold(
      '[data-touch="nitro"]',
      () => {
        this.touchState.nitroHeld = true;
        this.cb.onTouchStateChange({ ...this.touchState });
        this.cb.onTouchAction('nitro');
      },
      () => {
        this.touchState.nitroHeld = false;
        this.cb.onTouchStateChange({ ...this.touchState });
      },
    );

    bindHold(
      '[data-touch="item"]',
      () => this.cb.onTouchAction('item'),
      () => {},
    );

    bindHold(
      '[data-touch="horn"]',
      () => this.cb.onTouchAction('horn'),
      () => {},
    );
  }
}
