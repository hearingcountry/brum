# Arsip desain Brum

Gunakan [roadmap aktif](../ROADMAP.md) untuk memilih tugas. Isi di bawah merekam rencana awal dan dapat berbeda dari implementasi saat ini.

> **Brum** is a 3D browser arcade racing game set in iconic Indonesian city circuits (**Jakarta SCBD–Sudirman–HI–Blok M** and **Surabaya Tunjungan Romansa GP**), fusing **Rumble Racing** stunts, **Crash Team Racing (CTR)** 3-stage drift & Blue Fire chains, and **Asphalt** 3-tier Nitro & 360 takedowns inside a tactile **Comic Pop-Up Diorama** art style.

---

## Phase 1 — Playable Core & Single-Player Loop (MVP)

- [x] **Pure-TS Shared Core (`@brum/shared`)**:
  - Centripetal 3D `TrackSpline` with uniform arc-length lookup (`N = 1200`), fast local-window projection, banking, elevation, and tunnel zones.
  - **2 Complete 9-Sector Circuits**:
    - `jakarta-scbd` (~2,331 m, Semanggi +9.4 m RGB flyover, JPO Phinisi, Bundaran HI fountain leap, MRT Sisingamangaraja echo tunnel, Blok M / Gultik Mahakam).
    - `surabaya-tunjungan` (~2,368 m, Gedung Siola, Hotel Majapahit, subterranean Alun-Alun tunnel, Bambu Runcing + Tabebuya petals, Suro-Boyo barrel roll, +4.8 m Jembatan Merah, Tugu Pahlawan, Kranggan street-food chicane).
  - **8 Indonesian Vehicles** (4 free starters + 4 coin-unlockables) with bespoke perks & arcade physics tuning.
  - **7 Battle Items** with 10-token CTR `GACOR` juiced-up upgrades and position-weighted rolls.
  - **Gamification & Anti-Cheat**: 7 XP ranks, 8 Indonesian Daily Missions, Coin (`Rp`) / Star / Medal calculator, 32-byte binary DO tick encoder, and run sanity validator.
- [x] **3D Browser Client (`@brum/web`)**:
  - Three.js Comic Pop-Up Diorama renderer + dynamic weather (`Dusk`, `Hujan Deras`, `Panas 42°C`).
  - Hybrid Rapier 3D arcade vehicle physics + AI rivals + Web Audio procedural engine, Basuri horn, and tunnel echo acoustics.
  - Local garage unlock flow, Daily Missions, Time Trial Ghost recording, and Podium rewards.
- [x] **Edge API Scaffold (`@brum/worker`)**:
  - Cloudflare Worker API routes & Durable Object room shell ready for deployment.

---

## Phase 2 — Multiplayer, Social & Competitive Backlog (Planned)

### 1. Mode Battle Arena Khusus ala CTR (Dedicated Battle Arena Mode)
- Dedicated non-linear **Indonesian Arena Maps** inspired by CTR Battle Mode:
  - **Lapangan Monas Arena (Jakarta)**: Open plaza ring around Monas monument with 4 elevated quadrant ramps, central Gas Melon spawn pad, and destructible street-vendor barricades.
  - **Alun-Alun & Balai Pemuda Bowl (Surabaya)**: Multi-level sunken skatepark + upper colonial courtyard connected by steep launch kickers.
- **Game Modes**:
  - *Last Bajaj Standing* (3-Balloon / 3-Helmet elimination with item chaos & 360 Takedowns).
  - *Rebut Gas Melon* (Capture & hold the Golden LPG 3kg canister while rivals hunt you with Tahu Bulat & Telolet Basuri).
  - *Horeg King of the Hill* (Hold the Bass Zone for score multipliers).
- Powered by the same 32-byte binary packet & `CombatEventMsg` pipeline in `@brum/shared/protocol`.

### 2. Sistem Custom Room Code buat Mabar Teman (Private Friend Lobbies)
- Instant 6-character shareable room codes (e.g., `BRUM-88` or `GAS-SCBD`) plus 1-click invite URL (`brum.id/room/GAS-88`).
- **Cloudflare Durable Objects + WebSocket Hibernation**:
  - Zero idle cost while friends chat/pick vehicles in the lobby.
  - Host controls: Circuit (`Jakarta` / `Surabaya` / `Random`), Weather (`Dusk` / `Hujan` / `Panas 42°C`), Laps (`1–3`), Item Chaos (`Normal` / `Full Gacor` / `Pure Racing`), and AI bot backfill toggle.
  - Instant rematch voting & spectator follow-cam for late joiners.

### 3. Sistem Clan / Komunitas Kota: City Wars (Jakarta vs Surabaya)
- Persistent seasonal faction war (**Tim Jakarta `#FF5C2B`** vs **Tim Surabaya `#F774A8`**) — already wired into `computeRaceRewards()` via `cityWarPoints`!
- Players pledge allegiance to a City Clan (or earn points automatically via their vehicle's `cityOrigin` / chosen club):
  - Weekly territorial tug-of-war bar displayed live on the Home Screen & Podium.
  - Community milestones unlock city-themed cosmetics (e.g., *Livery TransJakarta Heritage*, *Tabebuya Sakura Trail*, *Klakson Basuri V5*).
  - Clan leaderboards & squad tags (`[SCBD]`, `[SBY]`, `[BLOKM]`, `[BONEK]`).
  - Future expansion factions: **Bandung (Braga – Gedung Sate)** & **Bali (Canggu – GWK)**.

### 4. Cloudflare Workers + D1 + R2 + Durable Objects Production Deployment
- **Cloudflare Workers**: Global edge API (`/api/runs/finish`, `/api/leaderboard/:circuit`, `/api/profile`, `/api/city-wars`).
- **Cloudflare D1 (SQLite at the Edge)**:
  - Stores verified Time Trial runs (gated by `validateTimeTrialRun` in `@brum/shared/anticheat`), player profiles, unlocked garage inventory, daily mission state, and City Wars tallies.
- **Cloudflare R2 (Object Storage)**:
  - Stores compact binary **Ghost #1** replays (`GhostFrame[]` compressed with gzip/delta-encoding, ~15–25 KB per 2-lap run) served via CDN with zero egress fees.
- **Cloudflare Durable Objects**:
  - 1 Room = 1 DO instance running pure-TS `@brum/shared` (`TrackSpline`, `validateSplineDelta`, `rollItemForRank`, 20 Hz `encodeRoomTickBatch` at ~5.1 KB/s per 8-car lobby).

### 5. X (Twitter) OAuth Leaderboard & Viral Clip Sharing
- Optional 1-click **Sign in with X** (`OAuth 2.0 PKCE` on Cloudflare Workers) to stamp verified `@handle` and avatar onto global Jakarta & Surabaya leaderboards.
- Auto-generated **Comic Podium Share Card** (Canvas export showing circuit, rank, medal, `GASPOL BIRU` max speed, and rival callout) ready for 1-click posting to X / TikTok.
- Cinematic Stunt Replay & Free Camera (`V`) for short viral vertical clips.

### 6. Ghost #1 Global Sync & Rival Time-Attack
- Automatically fetches the current **World Record #1 Ghost** (plus your Personal Best and Next-Medal Ghost) from **Cloudflare R2** on circuit load.
- Renders translucent cel-shaded holographic rival with live split delta (`-0.42s` / `+0.18s`) across all 9 sectors.
- Beat the Ghost to upload your verified replay and claim the live #1 crown!

---

## Phase 3 — Content Expansion & Polish

- **New Circuits**: *Bandung: Braga – Asia Afrika – Pasupati GP*, *Yogyakarta: Malioboro – Tugu – Parangtritis*, *Bali: Kuta – GWK – Tol Bali Mandara*.
- **Mobile Touch & Full Gamepad Support**: Dual-thumb arcade touch controls + Web Gamepad vibration feedback.
- **Audio & Localization**: Additional Basuri melodies, regional radio DJ callouts (*Betawi* & *Suroboyoan*), and offline PWA support.
