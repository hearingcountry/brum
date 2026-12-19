import {
  CIRCUITS,
  DAILY_MISSIONS,
  VEHICLES,
  VEHICLES_BY_ID,
  getCircuit,
  type CircuitId,
  type CityId,
  type VehicleId,
  type WeatherId,
} from '@brum/shared';
import type { QualityPreset, RaceRuntimeState } from '../contracts';
import {
  formatRaceTime,
  medalLabel,
  type ProgressionStore,
  type RecordedRaceOutcome,
  type UserSettings,
} from '../storage/ProgressionStore';

export interface TouchInputState {
  steerLeft: boolean;
  steerRight: boolean;
  hopHeld: boolean;
  nitroHeld: boolean;
}

export interface MenuCallbacks {
  onStartRace: (circuitId: CircuitId, vehicleId: VehicleId, weatherId: WeatherId) => void;
  onResumeRace: () => void;
  onRestartRace: () => void;
  onReturnToTitle: () => void;
  onSettingsChanged: (settings: UserSettings) => void;
  onPlayUiSfx: (kind: 'paper-popup' | 'drift-stage-3' | 'basuri-horn' | 'bump') => void;
  onTouchStateChange: (touch: TouchInputState) => void;
  onTouchAction: (action: 'hop' | 'nitro' | 'item' | 'horn' | 'pause') => void;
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

const WEATHER_OPTIONS: Array<{ id: WeatherId; label: string; icon: string; hint: string }> = [
  { id: 'dusk', label: 'Senja Dusk', icon: '🌇', hint: 'Cahaya sore emas & neon kota' },
  { id: 'rain', label: 'Hujan Deras', icon: '🌧️', hint: 'Aspal licin, CTR drift makin panjang!' },
  { id: 'heat42', label: 'Panas 42°C', icon: '🔥', hint: 'Grip lengket, awas mesin panas di luar terowongan!' },
];

const QUALITY_OPTIONS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto (60 FPS)' },
  { id: '1080p', label: '1080p' },
  { id: '720p', label: '720p' },
  { id: '540p', label: '540p' },
  { id: '360p', label: '360p' },
];

const LOADING_TIPS = [
  'Tahan SPACE + Belok untuk CTR Power-Slide, lalu tekan SHIFT saat bar menyala!',
  'Tekan SHIFT dua kali saat Nitro penuh untuk meledakkan SHOCKWAVE UNGU!',
  'Kumpulkan 10 ⭐ Token untuk mode GACOR — semua Item jadi versi super!',
  'Tabrak kursi Gultik, cone, dan kelapa Es Degan untuk isi Nitro tanpa melambat!',
  'Tekan SPACE dua kali untuk 360 Flat-Spin Takedown lawan di sebelahmu!',
  'Tekan H kapan saja untuk membunyikan Klakson Telolet Basuri!',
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

  private activeModal: ActiveModal = 'none';
  private garageTab: 'vehicles' | 'missions' | 'citywar' = 'vehicles';
  private lbCircuit: CircuitId = 'jakarta-scbd';
  private lastResults: { state: RaceRuntimeState; outcome: RecordedRaceOutcome } | null = null;
  private forceTouchOverlay = false;

  private touchState: TouchInputState = {
    steerLeft: false,
    steerRight: false,
    hopHeld: false,
    nitroHeld: false,
  };

  private parallaxHandler: ((e: PointerEvent) => void) | null = null;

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

  public showLoading(percent: number, customTip?: string): void {
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    const tip = customTip ?? LOADING_TIPS[Math.floor((pct / 20) % LOADING_TIPS.length)]!;
    this.loadingEl.style.display = 'flex';
    this.loadingEl.innerHTML = `
      <div class="paper-card loading-card">
        <h1 class="loading-logo">BRUM!</h1>
        <p class="loading-tip">${escapeHtml(tip)}</p>
        <div class="loading-bar-track">
          <div class="loading-bar-fill" style="width:${pct}%"></div>
        </div>
        <div class="loading-pct">MEMUAT SIRKUIT... ${pct}%</div>
      </div>
    `;
  }

  public hideLoading(): void {
    this.loadingEl.style.display = 'none';
  }

  public setRacingTouchActive(active: boolean): void {
    this.touchState = { steerLeft: false, steerRight: false, hopHeld: false, nitroHeld: false };
    this.cb.onTouchStateChange({ ...this.touchState });

    this.touchEl.classList.remove('touch-controls--visible', 'touch-controls--auto');
    if (active) {
      this.touchEl.classList.add(
        this.forceTouchOverlay ? 'touch-controls--visible' : 'touch-controls--auto',
      );
    }
  }

  public hideAllMenus(): void {
    this.detachParallax();
    this.activeModal = 'none';
    this.modalContainer.innerHTML = '';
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
    }, 2200);
  }

  public showTitle(): void {
    this.detachParallax();
    this.activeModal = 'title';
    const profile = this.store.getProfile();
    const rank = this.store.getRankInfo();
    const totalWar = Math.max(1, profile.cityWarScores.jakarta + profile.cityWarScores.surabaya);
    const jktPct = Math.round((profile.cityWarScores.jakarta / totalWar) * 100);
    const sbyPct = 100 - jktPct;

    // 14 animated falling Tabebuya petals
    let petalsHtml = '';
    for (let i = 0; i < 14; i++) {
      const left = (i * 7.4 + (i % 3) * 2.5) % 98;
      const dur = 7.5 + (i % 5) * 1.9;
      const delay = -(i * 1.15);
      const isGold = i % 3 === 0;
      petalsHtml += `<span class="petal ${isGold ? 'petal--gold' : ''}" style="left:${left}%;animation-duration:${dur}s;animation-delay:${delay}s;"></span>`;
    }

    const soundLabel = profile.settings.sfxOn || profile.settings.musicOn ? '🔊' : '🔇';

    this.modalContainer.innerHTML = `
      <div class="title-screen">
        <div class="title-bg" id="brum-title-bg"></div>
        <div class="title-vignette"></div>
        <div class="petals-layer">${petalsHtml}</div>
        <div class="title-layout">
          <div class="title-top-row">
            <div class="title-hero">
              <div class="title-wordmark-wrap">
                <h1 class="title-wordmark">BRUM!</h1>
              </div>
              <div>
                <span class="title-tagline">🏁 JAKARTA SCBD × SURABAYA TUNJUNGAN</span>
              </div>
              <p class="title-sub">
                Balap jalanan arcade pop-up diorama! CTR 3-Stage Drift, Shockwave Nitro, Klakson Basuri, &amp; Gas Melon 3kg!
              </p>
            </div>

            <div class="paper-card driver-passport">
              <div class="passport-row">
                <span class="passport-handle" data-action="edit-handle" title="Klik ubah nama">${escapeHtml(profile.handle)} ✏️</span>
                <span class="passport-coins">Rp ${profile.coins.toLocaleString('id-ID')}</span>
              </div>
              <div class="passport-rank-row">
                <span>${rank.current.badge} Lv.${rank.current.level} ${escapeHtml(rank.current.title)}</span>
                <span>${profile.xp} XP</span>
              </div>
              <div class="xp-bar-track">
                <div class="xp-bar-fill" style="width:${Math.round(rank.progress01 * 100)}%"></div>
              </div>
              <div class="passport-actions">
                <button class="brum-btn brum-btn--sm" data-action="honk" title="Tes Klakson Basuri">📯 BASURI</button>
                <button class="brum-btn brum-btn--sm" data-action="toggle-audio" title="Mute/Unmute">${soundLabel} AUDIO</button>
              </div>
            </div>
          </div>

          <div class="title-bottom-row">
            <div class="title-menu-stack">
              <button class="brum-btn brum-btn--primary brum-btn--lg" data-action="open-circuit">
                🔥 GASPOL! MULAI BALAP
              </button>
              <div class="title-secondary-grid">
                <button class="brum-btn brum-btn--gold" data-action="open-garage">🔧 GARASI &amp; MISI</button>
                <button class="brum-btn brum-btn--cyan" data-action="open-leaderboard">🏆 LEADERBOARD</button>
                <button class="brum-btn" data-action="open-roadmap">🌐 MULTIPLAYER</button>
              </div>
            </div>

            <div class="paper-card title-citywar-chip">
              <div class="citywar-mini-head">
                <span>🌆 JAKARTA ${jktPct}%</span>
                <span>PERANG KOTA</span>
                <span>${sbyPct}% SURABAYA 🦈</span>
              </div>
              <div class="citywar-bar">
                <div class="citywar-jkt" style="width:${jktPct}%"></div>
                <div class="citywar-sby" style="width:${sbyPct}%"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Subtle mouse parallax on Title Key Art
    const bgEl = this.modalContainer.querySelector('#brum-title-bg') as HTMLElement | null;
    if (bgEl) {
      this.parallaxHandler = (e: PointerEvent) => {
        const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * -18;
        const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * -12;
        bgEl.style.setProperty('--px', `${nx.toFixed(1)}px`);
        bgEl.style.setProperty('--py', `${ny.toFixed(1)}px`);
      };
      window.addEventListener('pointermove', this.parallaxHandler, { passive: true });
    }

    this.bindTitleEvents();
  }

  public showCircuitPicker(): void {
    this.detachParallax();
    this.activeModal = 'circuit';
    const profile = this.store.getProfile();
    const hasGhost = this.store.hasGhost(profile.selectedCircuit);

    const cardsHtml = CIRCUITS.map((c) => {
      const selected = c.id === profile.selectedCircuit;
      const bestMs = profile.bestTimesMs[c.id];
      const bestMedal = profile.bestMedals[c.id] ?? 'none';
      const landmarksHtml = c.sectors
        .map((s) => `<span class="landmark-pill">S${s.index + 1} ${escapeHtml(s.landmark)}</span>`)
        .join('');

      return `
        <div class="circuit-postcard ${selected ? 'circuit-postcard--active' : ''}" data-select-circuit="${c.id}">
          <div class="circuit-art-wrap">
            <img src="${c.cardImage}" alt="${escapeHtml(c.name)}" />
            <span class="circuit-city-tag">${c.city === 'Jakarta' ? '🌆 JAKARTA' : '🦈 SURABAYA'} · ${c.laps} LAP</span>
            <span class="circuit-medal-tag">PB: ${bestMs ? formatRaceTime(bestMs) : '--:--.--'} · ${medalLabel(bestMedal)}</span>
          </div>
          <div class="circuit-info">
            <h3 class="circuit-name">${escapeHtml(c.name)}</h3>
            <p class="circuit-tagline">${escapeHtml(c.tagline)}</p>
            <div class="medal-strip">
              <div class="medal-chip">🥉 PERUNGGU<span>${formatRaceTime(c.medalTimesMs.bronze)}</span></div>
              <div class="medal-chip">🥈 PERAK<span>${formatRaceTime(c.medalTimesMs.silver)}</span></div>
              <div class="medal-chip">🥇 EMAS<span>${formatRaceTime(c.medalTimesMs.gold)}</span></div>
              <div class="medal-chip" style="background:#fef08a;">⚡ GACOR<span>${formatRaceTime(c.medalTimesMs.gacor)}</span></div>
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
          ${w.icon} ${w.label}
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
        <div class="paper-card modal-shell">
          <div class="modal-header">
            <h2 class="modal-title">🗺️ PILIH SIRKUIT &amp; CUACA</h2>
            <button class="brum-btn brum-btn--sm" data-action="back-title">← MENU</button>
          </div>
          <div class="modal-body">
            <div class="circuit-grid">${cardsHtml}</div>

            <div class="picker-options-bar">
              <div class="option-group">
                <span class="option-label">Cuaca &amp; Fisika Lintasan</span>
                <div class="pill-row">${weatherHtml}</div>
              </div>
              <div class="option-group">
                <span class="option-label">Bayangan PB Ghost</span>
                <div class="pill-row">
                  <button class="choice-pill ${profile.settings.ghostOn ? 'choice-pill--active' : ''}" data-action="toggle-ghost">
                    👻 Ghost PB: ${profile.settings.ghostOn ? 'AKTIF' : 'MATI'} ${hasGhost ? '(Tersimpan)' : '(Belum ada)'}
                  </button>
                </div>
              </div>
            </div>

            <div style="margin-top:12px;">
              <span class="option-label">Kendaraan Cepat (${escapeHtml(selectedVeh.name)} · ${escapeHtml(selectedVeh.driverName)})</span>
              <div class="quick-vehicle-strip">${quickVehiclesHtml}</div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="brum-btn brum-btn--gold" data-action="open-garage">🔧 BUKA GARASI (Rp ${profile.coins.toLocaleString('id-ID')})</button>
            <button class="brum-btn brum-btn--primary brum-btn--lg" data-action="launch-race">🚀 GASPOL SEKARANG!</button>
          </div>
        </div>
      </div>
    `;

    this.modalContainer.querySelectorAll<HTMLElement>('[data-select-circuit]').forEach((el) => {
      el.addEventListener('click', () => {
        const cid = el.dataset.selectCircuit as CircuitId;
        this.store.setSelectedCircuit(cid);
        // Set default weather nicely when switching circuit
        this.store.setSelectedWeather(getCircuit(cid).defaultWeather);
        this.cb.onPlayUiSfx('paper-popup');
        this.showCircuitPicker();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-select-weather]').forEach((el) => {
      el.addEventListener('click', () => {
        this.store.setSelectedWeather(el.dataset.selectWeather as WeatherId);
        this.cb.onPlayUiSfx('paper-popup');
        this.showCircuitPicker();
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-quick-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        const vid = el.dataset.quickVehicle as VehicleId;
        if (this.store.isVehicleUnlocked(vid)) {
          this.store.setSelectedVehicle(vid);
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
      this.cb.onStartRace(p.selectedCircuit, p.selectedVehicle, p.selectedWeather);
    });
  }

  public showGarage(tab: 'vehicles' | 'missions' | 'citywar' = this.garageTab): void {
    this.detachParallax();
    this.activeModal = 'garage';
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
              btnHtml = `<button class="brum-btn brum-btn--emerald brum-btn--sm" disabled>✅ DIPILIH</button>`;
            } else if (unlocked) {
              btnHtml = `<button class="brum-btn brum-btn--cyan brum-btn--sm" data-pick-vehicle="${v.id}">PILIH KENDARAAN</button>`;
            } else {
              btnHtml = `<button class="brum-btn brum-btn--gold brum-btn--sm" data-unlock-vehicle="${v.id}" ${canAfford ? '' : 'disabled'}>🔓 BUKA · Rp ${v.unlockCostCoins.toLocaleString('id-ID')}</button>`;
            }

            return `
              <div class="vehicle-card ${selected ? 'vehicle-card--selected' : ''} ${!unlocked ? 'vehicle-card--locked' : ''}">
                <div class="vehicle-card-top">
                  <div class="driver-portrait driver-portrait--md" style="${portraitBgStyle(v.portraitIndex)}"></div>
                  <div>
                    <h4 class="vehicle-card-title">${escapeHtml(v.name)}</h4>
                    <div class="vehicle-card-driver">${escapeHtml(v.driverName)}</div>
                    <span class="vehicle-card-origin">${v.cityOrigin === 'jakarta' ? '🌆 Jakarta' : '🦈 Surabaya'}</span>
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
        <div style="margin-bottom:12px;font-weight:800;font-size:0.86rem;">
          Selesaikan Misi Harian saat balapan untuk panen Koin Rp &amp; XP! (${doneSet.size}/${DAILY_MISSIONS.length} Selesai)
        </div>
        <div class="missions-grid">
          ${DAILY_MISSIONS.map((m) => {
            const done = doneSet.has(m.id);
            const circuitBadge = m.circuitFilter
              ? `<span class="landmark-pill">${m.circuitFilter === 'jakarta-scbd' ? '🌆 Jakarta' : '🦈 Surabaya'}</span>`
              : '<span class="landmark-pill">🏁 Semua Sirkuit</span>';
            return `
              <div class="mission-card ${done ? 'mission-card--done' : ''}">
                <div class="mission-icon">${done ? '✅' : m.icon}</div>
                <div>
                  <h4 class="mission-title">${escapeHtml(m.title)}</h4>
                  <p class="mission-desc">${escapeHtml(m.description)}</p>
                  <div class="mission-rewards">
                    <span class="landmark-pill" style="background:#fef08a;">+Rp ${m.rewardCoins}</span>
                    <span class="landmark-pill" style="background:#bae6fd;">+${m.rewardXp} XP</span>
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
          <div class="paper-card" style="padding:16px;box-shadow:var(--shadow-hard-sm);">
            <div style="display:flex;justify-content:space-between;font-family:var(--font-display);font-size:1.18rem;margin-bottom:8px;">
              <span style="color:var(--chili);">🌆 TIM JAKARTA: ${profile.cityWarScores.jakarta.toLocaleString('id-ID')} PTS</span>
              <span style="color:var(--magenta);">TIM SURABAYA: ${profile.cityWarScores.surabaya.toLocaleString('id-ID')} PTS 🦈</span>
            </div>
            <div class="citywar-big-bar">
              <div class="citywar-jkt" style="width:${jktPct}%"></div>
              <div class="citywar-sby" style="width:${sbyPct}%"></div>
            </div>
            <p style="margin:10px 0 0;font-size:0.84rem;font-weight:700;color:var(--ink-soft);">
              Setiap kali finis balapan &amp; menyelesaikan Misi Harian, poin Perang Kota langsung ditambahkan ke kota jagoanmu!
            </p>
          </div>

          <div class="team-picker-grid">
            <div class="team-card ${profile.teamCity === 'jakarta' ? 'team-card--active' : ''}" data-pick-team="jakarta">
              <h3 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.4rem;">🌆 TIM JAKARTA SCBD</h3>
              <p style="margin:0;font-size:0.82rem;font-weight:700;">Anak Sudirman, Terobos Busway, Kopi Susu Gula Aren!</p>
              <div style="margin-top:10px;font-weight:800;">${profile.teamCity === 'jakarta' ? '✅ TIM AKTIFMU' : 'Klik Gabung Tim Jakarta'}</div>
            </div>
            <div class="team-card ${profile.teamCity === 'surabaya' ? 'team-card--active' : ''}" data-pick-team="surabaya">
              <h3 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.4rem;">🦈 TIM SURABAYA TUNJUNGAN</h3>
              <p style="margin:0;font-size:0.82rem;font-weight:700;">Wani Rek! Rawon Setan, Tabebuya, &amp; Bass Sound Horeg!</p>
              <div style="margin-top:10px;font-weight:800;">${profile.teamCity === 'surabaya' ? '✅ TIM AKTIFMU' : 'Klik Gabung Tim Surabaya'}</div>
            </div>
          </div>
        </div>
      `;
    }

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="paper-card modal-shell">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">🔧 GARASI &amp; GAMIFIKASI</h2>
              <div style="font-size:0.8rem;font-weight:800;margin-top:2px;">
                ${rank.current.badge} Lv.${rank.current.level} ${escapeHtml(rank.current.title)} · ${profile.xp} XP ${rank.next ? `(Kurang ${rank.xpToNext} XP ke ${escapeHtml(rank.next.title)})` : '(MAX RANK!)'}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <input class="handle-input" id="garage-handle-input" value="${escapeHtml(profile.handle)}" maxlength="18" aria-label="Nama Driver" />
              <span class="paper-pill" style="background:#fff6df;">💰 Rp ${profile.coins.toLocaleString('id-ID')}</span>
              <button class="brum-btn brum-btn--sm" data-action="back-title">← TUTUP</button>
            </div>
          </div>
          <div class="modal-body">
            <div class="hub-tabs">
              <button class="choice-pill ${tab === 'vehicles' ? 'choice-pill--active' : ''}" data-garage-tab="vehicles">🚗 GARASI (${profile.unlockedVehicles.length}/${VEHICLES.length})</button>
              <button class="choice-pill ${tab === 'missions' ? 'choice-pill--active' : ''}" data-garage-tab="missions">🎯 MISI HARIAN (${profile.completedMissions.length}/${DAILY_MISSIONS.length})</button>
              <button class="choice-pill ${tab === 'citywar' ? 'choice-pill--active' : ''}" data-garage-tab="citywar">⚔️ PERANG KOTA</button>
            </div>
            ${bodyHtml}
          </div>
          <div class="modal-footer">
            <span style="font-weight:800;font-size:0.84rem;">
              Dipilih: <strong>${escapeHtml(VEHICLES_BY_ID[profile.selectedVehicle].name)}</strong> · ${profile.wins} Menang / ${profile.racesCompleted} Balapan
            </span>
            <button class="brum-btn brum-btn--primary" data-action="go-circuit">🏁 LANJUT PILIH SIRKUIT</button>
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
        this.cb.onPlayUiSfx('paper-popup');
        this.showGarage('vehicles');
      });
    });

    this.modalContainer.querySelectorAll<HTMLElement>('[data-unlock-vehicle]').forEach((el) => {
      el.addEventListener('click', () => {
        const vid = el.dataset.unlockVehicle as VehicleId;
        const res = this.store.unlockVehicle(vid);
        if (res.ok) {
          this.cb.onPlayUiSfx('drift-stage-3');
          this.showToast(`🎉 ${VEHICLES_BY_ID[vid].name} resmi dibuka & dipilih!`);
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
        this.showToast(`Sekarang membela Tim ${city === 'jakarta' ? 'Jakarta SCBD' : 'Surabaya Tunjungan'}!`);
        this.showGarage('citywar');
      });
    });

    this.bindAction('back-title', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showTitle();
    });
    this.bindAction('go-circuit', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showCircuitPicker();
    });
  }

  public showLeaderboard(circuitId: CircuitId = this.lbCircuit): void {
    this.detachParallax();
    this.activeModal = 'leaderboard';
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
            <td>${escapeHtml(entry.handle)} ${entry.isPlayer ? '⭐' : ''}</td>
            <td>${escapeHtml(veh?.shortName ?? entry.vehicleId)}</td>
            <td style="font-family:var(--font-display);font-size:1.02rem;">${formatRaceTime(entry.lapMs)}</td>
            <td><span class="landmark-pill" style="background:${entry.medal === 'gacor' ? '#fef08a' : '#fff6df'};">${medalLabel(entry.medal)}</span></td>
          </tr>
        `;
      })
      .join('');

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="paper-card modal-shell modal-shell--narrow">
          <div class="modal-header modal-header--cyan">
            <h2 class="modal-title">🏆 PAPAN PERINGKAT LOKAL</h2>
            <button class="brum-btn brum-btn--sm" data-action="back-title">← TUTUP</button>
          </div>
          <div class="modal-body">
            <div class="hub-tabs">
              <button class="choice-pill ${circuitId === 'jakarta-scbd' ? 'choice-pill--active' : ''}" data-lb-circuit="jakarta-scbd">🌆 Jakarta SCBD</button>
              <button class="choice-pill ${circuitId === 'surabaya-tunjungan' ? 'choice-pill--active' : ''}" data-lb-circuit="surabaya-tunjungan">🦈 Surabaya Tunjungan</button>
            </div>
            <div class="medal-strip" style="margin-bottom:14px;">
              <div class="medal-chip">🥉 PERUNGGU<span>${formatRaceTime(circuit.medalTimesMs.bronze)}</span></div>
              <div class="medal-chip">🥈 PERAK<span>${formatRaceTime(circuit.medalTimesMs.silver)}</span></div>
              <div class="medal-chip">🥇 EMAS<span>${formatRaceTime(circuit.medalTimesMs.gold)}</span></div>
              <div class="medal-chip" style="background:#fef08a;">⚡ GACOR<span>${formatRaceTime(circuit.medalTimesMs.gacor)}</span></div>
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
            <span style="font-size:0.8rem;font-weight:700;">PB Ghost tersimpan otomatis saat kamu cetak rekor baru!</span>
            <button class="brum-btn brum-btn--primary brum-btn--sm" data-action="race-this">🏁 KEJAR REKOR INI!</button>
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
    this.bindAction('race-this', () => {
      this.store.setSelectedCircuit(circuitId);
      this.cb.onPlayUiSfx('paper-popup');
      this.showCircuitPicker();
    });
  }

  public showMultiplayerRoadmap(): void {
    this.detachParallax();
    this.activeModal = 'roadmap';

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="paper-card modal-shell modal-shell--narrow">
          <div class="modal-header modal-header--chili">
            <h2 class="modal-title">🌐 ROADMAP MULTIPLAYER (FASE 2)</h2>
            <button class="brum-btn brum-btn--sm" data-action="back-title">← TUTUP</button>
          </div>
          <div class="modal-body">
            <p style="margin:0 0 14px;font-weight:700;font-size:0.9rem;line-height:1.45;">
              Backend Cloudflare Workers + Durable Objects + D1 + R2 untuk <strong>Brum Online</strong> sudah siap pondasinya di <code>apps/worker</code> dan berbagi 100% fisika spline &amp; protokol biner 32-byte dari <code>@brum/shared</code>!
            </p>
            <div class="roadmap-grid">
              <div class="roadmap-card">
                <h4>🏎️ 8-Player Custom Room</h4>
                <p>Buat kode room 6-huruf bareng teman via <code>RaceRoomDO</code> dengan WebSocket Hibernation (nol biaya saat lobby idle!).</p>
              </div>
              <div class="roadmap-card">
                <h4>⚡ 20 Hz Binary Sync</h4>
                <p>Paket biner super-ringan 32-byte per kendaraan + validasi delta spline anti-cheat server-side tanpa WASM berat.</p>
              </div>
              <div class="roadmap-card">
                <h4>🌏 SEA Matchmaker Shards</h4>
                <p>Antrean regional <code>MatchmakerDO</code> per sirkuit (Jakarta &amp; Surabaya) untuk ping rendah se-Nusantara.</p>
              </div>
              <div class="roadmap-card">
                <h4>☁️ D1 Global &amp; R2 Ghost</h4>
                <p>Leaderboard global berbasis Cloudflare D1 SQLite + unduh &amp; lawan hantu PB juara dunia langsung dari R2 Storage!</p>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <span style="font-size:0.8rem;font-weight:800;">Saat ini: Mode Solo 8-Pembalap + PB Ghost Lokal 100% Aktif!</span>
            <button class="brum-btn brum-btn--gold brum-btn--sm" data-action="back-title">SIAP, BALAP DULU!</button>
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
    this.detachParallax();
    this.activeModal = 'pause';
    const settings = this.store.getProfile().settings;

    const qualityBtns = QUALITY_OPTIONS.map(
      (q) =>
        `<button class="choice-pill ${settings.quality === q.id ? 'choice-pill--active' : ''}" data-set-quality="${q.id}">${q.label}</button>`,
    ).join('');

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="paper-card modal-shell">
          <div class="modal-header">
            <h2 class="modal-title">⏸️ JEDA BALAPAN</h2>
            <button class="brum-btn brum-btn--emerald brum-btn--sm" data-action="resume">▶ LANJUT [ESC]</button>
          </div>
          <div class="modal-body">
            <div class="pause-grid">
              <div>
                <div class="option-label" style="margin-bottom:8px;">Kontrol Arcade Brum</div>
                <div class="controls-list">
                  <div class="control-row"><span>Gas / Rem / Setir</span><span class="kbd">W A S D / Panah</span></div>
                  <div class="control-row"><span>Hop · Tahan = CTR Drift · Udara = Flip</span><span class="kbd">SPACE</span></div>
                  <div class="control-row"><span>360° Flat-Spin Takedown</span><span class="kbd">2× SPACE</span></div>
                  <div class="control-row"><span>Drift Boost · Nitro · 2× = Shockwave</span><span class="kbd">SHIFT</span></div>
                  <div class="control-row"><span>Pakai Item (S+E = Lempar Belakang)</span><span class="kbd">E / ENTER</span></div>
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
                  <span>🚀 Auto-Gas (Cocok santai / mobile)</span>
                  <button class="choice-pill ${settings.autoAccel ? 'choice-pill--active' : ''}" data-toggle-setting="autoAccel">${settings.autoAccel ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>🎵 Musik Arcade Groove</span>
                  <button class="choice-pill ${settings.musicOn ? 'choice-pill--active' : ''}" data-toggle-setting="musicOn">${settings.musicOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>🔊 Efek Suara &amp; Mesin</span>
                  <button class="choice-pill ${settings.sfxOn ? 'choice-pill--active' : ''}" data-toggle-setting="sfxOn">${settings.sfxOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>👻 Tampilkan PB Ghost</span>
                  <button class="choice-pill ${settings.ghostOn ? 'choice-pill--active' : ''}" data-toggle-setting="ghostOn">${settings.ghostOn ? 'ON' : 'OFF'}</button>
                </div>
                <div class="toggle-row">
                  <span>📱 Tombol Layar Sentuh</span>
                  <button class="choice-pill ${this.forceTouchOverlay ? 'choice-pill--active' : ''}" data-action="toggle-touch">${this.forceTouchOverlay ? 'TAMPIL' : 'AUTO'}</button>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="brum-btn brum-btn--dark brum-btn--sm" data-action="to-menu">🏠 MENU UTAMA</button>
            <div style="display:flex;gap:10px;">
              <button class="brum-btn brum-btn--gold" data-action="restart">🔄 ULANGI BALAPAN</button>
              <button class="brum-btn brum-btn--primary" data-action="resume">▶ GASPOL LAGI</button>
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
        const key = el.dataset.toggleSetting as 'autoAccel' | 'musicOn' | 'sfxOn' | 'ghostOn';
        const cur = this.store.getProfile().settings[key];
        const updated = this.store.updateSettings({ [key]: !cur });
        this.cb.onSettingsChanged(updated);
        this.cb.onPlayUiSfx('paper-popup');
        this.showPause();
      });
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
    this.detachParallax();
    this.activeModal = 'results';
    this.lastResults = { state, outcome };

    const player = state.racers[state.playerIndex] ?? state.racers[0]!;
    const rewards = outcome.rewards;
    const starsStr = '⭐'.repeat(rewards.stars) + '☆'.repeat(5 - rewards.stars);
    const bestLapMs =
      player.lapTimesMs.length > 0 ? Math.min(...player.lapTimesMs) : player.finishTimeMs;

    const breakdownHtml = rewards.breakdown
      .map(
        (b) => `
          <div class="breakdown-row">
            <span>${escapeHtml(b.label)}</span>
            <span>
              ${b.coins > 0 ? `<strong style="color:#d97706;">+Rp ${b.coins}</strong>` : ''}
              ${b.xp > 0 ? `<strong style="color:#0284c7;margin-left:8px;">+${b.xp} XP</strong>` : ''}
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
            <span><strong>#${r.rank}</strong> ${escapeHtml(r.isPlayer ? this.store.getProfile().handle : r.name)} <small>(${escapeHtml(v?.shortName ?? r.vehicleId)})</small></span>
            <span>${r.finished ? formatRaceTime(r.finishTimeMs) : `${Math.round(r.maxSpeedKmh)} km/h`}</span>
          </div>
        `;
      })
      .join('');

    const rankUpHtml = rewards.rankUp
      ? `<div class="rankup-banner">🎉 NAIK PANGKAT! ${rewards.rankUp.from.badge} ${escapeHtml(rewards.rankUp.from.title)} → ${rewards.rankUp.to.badge} ${escapeHtml(rewards.rankUp.to.title)}!!</div>`
      : '';

    this.modalContainer.innerHTML = `
      <div class="modal-backdrop">
        <div class="paper-card modal-shell">
          <div class="modal-header modal-header--chili">
            <h2 class="modal-title">🏆 HASIL BALAPAN — ${escapeHtml(state.circuit.name)}</h2>
            <span class="paper-pill">💰 Total Rp ${this.store.getProfile().coins.toLocaleString('id-ID')}</span>
          </div>
          <div class="modal-body">
            ${rankUpHtml}

            <div class="podium-hero">
              <div>
                <div class="podium-rank">${player.rank === 1 ? 'JUARA #1!!' : `POSISI #${player.rank} / ${state.racers.length}`}</div>
                <div style="margin-top:6px;display:flex;gap:7px;flex-wrap:wrap;">
                  <span class="paper-pill" style="background:#fff6df;">🏅 Medali: ${medalLabel(rewards.medal)}</span>
                  ${outcome.isNewPb ? '<span class="paper-pill" style="background:#bbf7d0;">🔥 REKOR BARU (PB)!</span>' : ''}
                  ${outcome.ghostSaved ? '<span class="paper-pill" style="background:#bae6fd;">👻 PB Ghost Tersimpan</span>' : ''}
                  <span class="paper-pill" style="background:#fde68a;">⚔️ +${rewards.cityWarPoints.points} Poin Tim ${outcome.teamCityCredited === 'jakarta' ? 'Jakarta' : 'Surabaya'}</span>
                </div>
              </div>
              <div style="text-align:right;">
                <div class="podium-stars" title="Rating Ojol">${starsStr}</div>
                <div style="font-size:0.78rem;font-weight:800;">RATING OJOL ${rewards.stars}.0 / 5.0</div>
              </div>
            </div>

            <div class="podium-stats-strip">
              <div class="podium-stat-box"><small>Total Waktu</small><strong>${formatRaceTime(player.finishTimeMs)}</strong></div>
              <div class="podium-stat-box"><small>Lap Terbaik</small><strong>${formatRaceTime(bestLapMs)}</strong></div>
              <div class="podium-stat-box"><small>Top Speed</small><strong>${Math.round(player.maxSpeedKmh)} km/h</strong></div>
              <div class="podium-stat-box"><small>Props Hancur</small><strong>${player.propsSmashed}</strong></div>
              <div class="podium-stat-box"><small>Takedowns</small><strong>${player.takedowns}</strong></div>
              <div class="podium-stat-box"><small>Rank Board</small><strong>#${outcome.leaderboardRank}</strong></div>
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
              <button class="brum-btn brum-btn--dark brum-btn--sm" data-action="to-menu">🏠 MENU</button>
              <button class="brum-btn brum-btn--gold brum-btn--sm" data-action="open-garage">🔧 GARASI</button>
              <button class="brum-btn brum-btn--cyan brum-btn--sm" data-action="change-circuit">🗺️ GANTI SIRKUIT</button>
            </div>
            <button class="brum-btn brum-btn--primary brum-btn--lg" data-action="race-again">🔄 BALAP LAGI!</button>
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
    this.detachParallax();
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
  }

  private bindTitleEvents(): void {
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
    this.bindAction('open-roadmap', () => {
      this.cb.onPlayUiSfx('paper-popup');
      this.showMultiplayerRoadmap();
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

  private detachParallax(): void {
    if (this.parallaxHandler) {
      window.removeEventListener('pointermove', this.parallaxHandler);
      this.parallaxHandler = null;
    }
  }

  private buildTouchControls(): void {
    this.touchEl.innerHTML = `
      <div class="touch-left-pad">
        <button class="touch-btn touch-btn--steer" data-touch="left" aria-label="Belok Kiri">◀</button>
        <button class="touch-btn touch-btn--steer" data-touch="right" aria-label="Belok Kanan">▶</button>
      </div>
      <div class="touch-right-pad">
        <button class="touch-btn touch-btn--item" data-touch="item" aria-label="Item">🎁<small style="font-size:0.65rem;">ITEM</small></button>
        <button class="touch-btn" data-touch="horn" aria-label="Klakson Basuri">📯<small style="font-size:0.65rem;">HORN</small></button>
        <button class="touch-btn touch-btn--drift" data-touch="drift" aria-label="Hop / Drift">🔥<small style="font-size:0.65rem;">DRIFT</small></button>
        <button class="touch-btn touch-btn--nitro" data-touch="nitro" aria-label="Nitro / Boost">⚡<small style="font-size:0.65rem;">NITRO</small></button>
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
    };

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
