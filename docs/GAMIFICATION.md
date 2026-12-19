# BRUM — Gamification & Progression Design

All progression rules, reward formulas, ranks, vehicle unlocks, and daily missions live in pure TypeScript inside [`packages/shared/src/gamification.ts`](../packages/shared/src/gamification.ts), [`vehicles.ts`](../packages/shared/src/vehicles.ts), and [`items.ts`](../packages/shared/src/items.ts) so the client UI and Cloudflare Worker backend agree 100%.

---

## 1. Core Session Loop

```
[Select Circuit & Weather] -> [Pick Vehicle in Garage] -> [2-Lap Arcade Race]
        ^                                                         |
        |                                                         v
[Unlock Vehicles / Climb Ranks] <--- [Podium: Rp Coins + XP + Stars + Medals + Missions + City Wars]
```

Every race — win or lose — feeds multiple overlapping reward meters so players always feel forward momentum within 1–3 races (~2 to 5 minutes).

---

## 2. Currencies & Ratings

| System | Symbol / Scale | How Earned | Purpose |
|---|---|---|---|
| **Coins (`Rp`)** | `Rp` | Finish rank (70–220), Medal bonus (35–170), Action bonuses (Props/Takedowns/Tier-3 Drifts/Blue Fire/Tokens), Daily Missions (160–240), Tahu Bulat +15% perk | Unlock locked vehicles in the Garage |
| **Driver XP** | `XP` | Finish rank (50–160), Medals (30–140), Style actions, Daily Missions (110–180) | Climb the 7 Indonesian Driver Ranks |
| **Star Rating** | `1 ★` – `5 ★` | Combined podium standing, medal tier, and stunt/drift flair | Visual mastery badge per race |
| **Time Medals** | `Bronze`, `Silver`, `Gold`, `GACOR!` | Beat circuit `medalTimesMs` thresholds (`Jakarta`: 2:12 / 1:58 / 1:46 / 1:36; `Surabaya`: 2:10 / 1:56 / 1:44 / 1:34) | Mastery bragging rights + bonus `Rp` & `XP` |
| **City War Points** | `Jakarta` vs `Surabaya` | Awarded every race to the vehicle's `cityOrigin` (30–100 base + medal + mission bonuses) | Powers the City Wars Jakarta vs Surabaya community tug-of-war |

---

## 3. Driver XP Ranks (`PLAYER_RANKS`)

| Level | Rank Title | Badge | Min XP |
|---:|---|:---:|---:|
| 1 | **Supir Magang** | 🛵 | 0 |
| 2 | **Driver Baru** | 🚖 | 250 |
| 3 | **Akun Gacor** | ⭐ | 700 |
| 4 | **Raja Busway** | 🚌 | 1,500 |
| 5 | **Jagoan Tunjungan** | 🔥 | 2,800 |
| 6 | **Dewa Drift** | ⚡ | 4,600 |
| 7 | **Legenda Pantura** | 👑 | 7,000 |

---

## 4. Garage Roster & Unlock Pacing (`VEHICLES`)

Four iconic vehicles are unlocked immediately so players can experiment with drift, speed, and weight archetypes from minute zero. The remaining four are priced to unlock rapidly over 1–5 races:

| # | Vehicle | Driver | Origin | Stats (Spd/Acc/Drf/Wgt) | Unlock Cost | Signature Perk |
|---:|---|---|---|---:|---:|---|
| 0 | **Bajaj BBG Turbo** | Bang Jali | Jakarta | 3 / 5 / 5 / 2 | **FREE** | *Selap-Selip Gang*: +15% drift bar charge & sharpest turn rate |
| 1 | **Angkot Lyn Biru** | Cak Tono | Surabaya | 4 / 3 / 4 / 4 | **FREE** | *Ngetem Nitro*: +25% Nitro from destructible props & drafting |
| 2 | **Ojol Gacor Sport** | Mas Dika | Jakarta | 4 / 5 / 4 / 2 | **FREE** | *Orderan Prioritas*: Starts with 35% Nitro & +10% Hop height |
| 3 | **Matic Emak Sein Kiri** | Bu Rina | Surabaya | 3 / 4 / 5 / 3 | **FREE** | *Kebal Kutukan Sein*: Immune to Emak Curse & +25% 360 Spin radius |
| 4 | **Pick-Up Tahu Bulat** | Mang Ujang | Jakarta | 4 / 4 / 3 / 4 | **Rp 400** | *Lima Ratusan Gacor*: +15% total Coin payout per race |
| 5 | **LCGC Stiker SCBD** | Kevin Senopati | Jakarta | 5 / 4 / 4 / 3 | **Rp 600** | *Kopi Susu Gula Aren*: +30% Perfect Nitro window & +12% Fire Reserve retention |
| 6 | **Pajeroner Strobo** | Bos Hendra | Jakarta | 5 / 3 / 3 / 5 | **Rp 900** | *Buka Jalan Strobo*: +30% Strobo Shield duration & +60% Nitro on ram takedown |
| 7 | **Truk Sound Horeg** | Mas Brewog | Surabaya | 5 / 2 / 3 / 5 | **Rp 1,500** | *Getaran Bass Horeg*: +35% Shockwave & Basuri shock radius, unshakeable mass |

---

## 5. In-Race Micro-Gamification Loops

### A. 10-Token CTR `GACOR` Upgrade Loop
- Tracks feature lines and aerial stunt arcs of `⭐` tokens (max 10 held).
- Reaching **10 Tokens** activates **STATUS GACOR**:
  - Passive **+4% base top speed** bonus.
  - Every one of the **7 Battle Items** upgrades to its supercharged **GACOR** variant (e.g., *Tahu Bulat Shot* → Triple Homing Spread; *Kopi Nitro* → Instant 100% Nitro + **Gaspol Biru / Blue Fire**; *Jukir Gaib* → 3-wide parking gang stealing 2 tokens!).
- Taking an unshielded item hit or Takedown drops 2–3 tokens, creating constant risk-reward tension.

### B. 3-Tier CTR Fire Reserve + Asphalt 3-Tier Nitro
- **Drift Timing (`Space` + `Shift`)**: Chain up to 3 Mini-Turbos per drift to build Fire Reserve:
  - Tier 1 **Api Kuning** (`112%`) → Tier 2 **Api Sakti** (`125%`) → Tier 3 **Gaspol Biru / Blue Fire** (`140%`).
- **Stunts & Destructibles → Nitro**:
  - Barrel-roll ramps, Rumble air tricks, 360 flat-spins, and smashing roadside *Gultik stools / Es Degan / planters / cones* fill Nitro with zero slowdown.
  - Spend Nitro as **Single Tap (Yellow)**, **Timed 2nd Tap (Perfect Blue)**, or **Double-Tap at 100% (Shockwave Ungu)** — which smashes rivals and sparks a Blue Fire chain window!

---

## 6. Daily Missions (`DAILY_MISSIONS`)

Eight themed Indonesian missions award substantial `Rp` and `XP` bonuses and encourage exploring every landmark and mechanic:

1. **MENYALA ABANGKUH!** — 3× Tier-3 CTR Drift Boost in 1 race (`Rp 180` · `120 XP`)
2. **LOMPATI BUNDARAN HI** — Launch over Bundaran HI fountain in Jakarta SCBD (`Rp 200` · `140 XP`)
3. **HANCURKAN 15 PROPS** — Smash 15 street props (`Rp 160` · `110 XP`)
4. **TEROBOS BUSWAY** — Drive in the Sudirman BRT Busway lane for 4+ seconds (`Rp 170` · `120 XP`)
5. **BHOOM! HANTAM RIVAL** — Score 2× Takedowns or item hits (`Rp 190` · `130 XP`)
6. **JUARA 1 DI TUNJUNGAN** — Finish 1st on Surabaya: Tunjungan Romansa GP (`Rp 240` · `180 XP`)
7. **360 TAKEDOWN** — Land a 360 Takedown or 3× aerial Stunt Combo (`Rp 210` · `150 XP`)
8. **GASPOL BIRU 5 DETIK** — Hold Blue Fire for 5+ cumulative seconds (`Rp 220` · `160 XP`)
