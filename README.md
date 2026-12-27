<div align="center">

<img src="apps/web/public/assets/art/title-keyart.jpg" alt="BRUM — Indonesian 3D Arcade Street Racing Key Art" width="100%" />

# 🛺 BRUM

[Mulai mengembangkan Brum](docs/PANDUAN-DEVELOPER.md) · [Aturan kerja](AGENTS.md) · [Roadmap aktif](ROADMAP.md) · [Progres](PROGRESS.md)

[Lintasan geografis aktif dan sumber data](scripts/geo/README.md) · © OpenStreetMap contributors. Deskripsi rute arcade lama di bawah adalah arsip desain.

Tujuh lintasan tersedia untuk balapan dua lap. Enam rute geografis mencakup Jakarta SCBD, Bundaran HI, Surabaya Tunjungan, Malang Kayutangan, Malang Veteran–Kampus UB dan Jogja Malioboro. Formula Fiktif masih memakai aturan Arcade.

**Balapan Jalanan 3D Browser Khas Indonesia — Jakarta · Surabaya · Malang · Yogyakarta**

*Perpaduan **Rumble Racing** (aerial stunts & chaos) × **Crash Team Racing (CTR)** (3-stage power-slide drift & Blue Fire) × **Asphalt** (3-tier Nitro, barrel rolls & 360 takedowns) dalam balutan gaya visual **Comic Pop-Up Diorama** 60 FPS di browser.*

[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](#tech-stack--arsitektur)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-000000?logo=threedotjs&logoColor=white)](#visual--audio-pipeline)
[![Rapier3D](https://img.shields.io/badge/Rapier3D-Hybrid%20WASM-F97316)](#hybrid-rapier-physics)
[![Cloudflare](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20DO%20%2B%20D1%20%2B%20R2-F38020?logo=cloudflare&logoColor=white)](#cloudflare-workers-durable-objects--database)

</div>

---

## Daftar Isi

1. [Gambaran Umum & Fitur Utama](#gambaran-umum--fitur-utama)
2. [Core Gameplay Loop (Rumble Racing × CTR × Asphalt)](#core-gameplay-loop-rumble-racing--ctr--asphalt)
3. [2 Sirkuit Ikonik Indonesia](#2-sirkuit-ikonik-indonesia)
4. [Roster 8 Kendaraan & Driver](#roster-8-kendaraan--driver)
5. [7 Item Battle & Sistem GACOR (10 Token)](#7-item-battle--sistem-gacor-10-token)
6. [Sistem Gamifikasi & Progresi](#sistem-gamifikasi--progresi)
7. [Kontrol Permainan](#kontrol-permainan)
8. [Visual & Audio Pipeline ("Comic Pop-Up Diorama")](#visual--audio-pipeline-comic-pop-up-diorama)
9. [Tech Stack, Monorepo & Arsitektur Teknis](#tech-stack-monorepo--arsitektur-teknis)
10. [Cloudflare Workers, Durable Objects & Rancangan Database](#cloudflare-workers-durable-objects--rancangan-database)
11. [Cara Menjalankan Secara Lokal](#cara-menjalankan-secara-lokal)
12. [Roadmap Pengembangan (Phase 2 & 3)](#roadmap-pengembangan-phase-2--3)
13. [Dokumentasi Lanjutan & Inspirasi](#dokumentasi-lanjutan--inspirasi)

---

## Gambaran Umum & Fitur Utama

**Brum** adalah game balapan arcade 3D *client-side* berbasis browser yang membawa kultur jalanan urban Indonesia—dari gedung pencakar langit SCBD, jalur TransJakarta, JPO Phinisi, dan Gultik Mahakam di **Jakarta**, hingga ruko Art Deco Tunjungan Romansa, badai bunga Tabebuya, Bambu Runcing, Jembatan Merah, dan Tugu Pahlawan di **Surabaya**.

* **Langsung Main di Browser (Zero-Install):** Bundel web inti hanya ~266 KB gzip (+ Rapier WASM *lazy-loaded* terpisah).
* **Hybrid Rapier 3D Physics (60 Hz Fixed Timestep):** Kendali super responsif tanpa spinout konyol, siap untuk lompatan flyover, barrel roll, dan hancuran properti jalanan tanpa memperlambat kendaraan.
* **2 Sirkuit 9-Sektor Berbasis Geografi Nyata:** Jakarta SCBD (~2.331 m) & Surabaya Tunjungan (~2.368 m) dengan 3 preset cuaca yang memengaruhi fisika (*Senja Dusk*, *Hujan Deras Jakarta*, *Panas Surabaya 42°C*).
* **8 Kendaraan Indonesia + 7 Rival AI + 7 Battle Item:** Lengkap dengan humor jalanan lokal, *rival trash-talk toasts*, dan parodi toko/spanduk (*INDO-NGARET + WARUNG MADURA 25 JAM + ALFA-NGEBUT*, *MIKSU*, *PROYEK GALIAN SELESAI BESOK*, *PECEL LELE MAS BRUM*).
* **100% Web Audio Procedural Synth:** Nol file MP3—suara mesin Bajaj 2-tak, Angkot, Truk Sound Horeg, Klakson Telolet Basuri 6-nada, `TOT-TOT WUK-WUK`, peluit `PRIIIT!` jukir, dan *reverb* otomatis saat melintas kolong flyover/terowongan.
* **Siap Multiplayer Battle (Cloudflare Durable Objects):** Paket `@brum/shared` 100% Pure TypeScript dengan protokol biner **32-byte/pemain/tick** dan scaffold lengkap `apps/worker` (Hono + D1 + R2 + SQLite `RaceRoomDO` & `MatchmakerDO`).

---

## Core Gameplay Loop (Rumble Racing × CTR × Asphalt)

| Pilar | Mekanik di **Brum** |
| :--- | :--- |
| **CTR Power-Slide & Fire Reserve** | Tap `Space` untuk **Hop** (lompati polisi tidur & pembatas Busway). Tahan `Space` + belok untuk **CTR Drift** tanpa spinout; tekan `Shift` pas *gauge* penuh (3 tahap: `GESEK ASPAL` → `BAN GOSONG` → **`MENYALA ABANGKUH!!`**) untuk mengisi **Reserve Timer**:<br>• **Api Kuning (Tier 1):** `112%` top speed<br>• **Api Sakti (Tier 2):** `125%` top speed (dari Tier-3 Drift / Turbo Pad)<br>• **Gaspol Biru / Blue Fire (Tier 3):** `140%` top speed (dari Super Pad / Shockwave / Stunt Combo) |
| **Rumble Racing Air Stunts** | Saat terbang dari ramp, tahan `Space` + `WASD` untuk melakukan **Frontflip / Backflip / Corkscrew** (`+20%` Nitro per trik). Lepas sebelum mendarat agar mobil auto-level dan memicu boost + Fire Reserve. |
| **Asphalt 3-Tier Nitro & Takedowns** | • **Nitro Kuning** (`Shift` 1×): pembakaran stabil di trek lurus.<br>• **Perfect Nitro Biru** (`Shift` 2× di zona cyan): menghilangkan drag tikungan & genangan.<br>• **SHOCKWAVE UNGU** (`Shift` 2× saat Nitro ≥ 95%): ledakan ungu kebal tabrak, menghantam rival sekitar, dan langsung menyalakan **Gaspol Biru**.<br>• **Barrel Roll Ramps:** ramp miring otomatis memutar kendaraan di udara (`+35%` Nitro/roll).<br>• **360 Flat-Spin** (`Space` 2×): putaran darat/udara untuk **Takedown** rival & `+20%` Nitro. |
| **Dynamic Weather Physics** | • **Dusk (Senja):** Grip seimbang, lampu RGB Semanggi, neon Blok M, & lampu antik Tunjungan menyala.<br>• **Hujan Deras (`rain`):** Grip lateral lebih licin → rantai CTR drift lebih panjang + partikel hujan.<br>• **Panas Surabaya 42°C (`heat42`):** Grip tinggi + bar overheat `ASPAL MENDIDIH` saat Nitro lama di ruang terbuka; dinginkan lewat terowongan atau tabrak gerobak **Es Degan** untuk bonus turbo! |

---

## 2 Sirkuit Ikonik Indonesia

### 1. Jakarta: SCBD – Sudirman – Bundaran HI – Blok M (`jakarta-scbd`)
<img src="apps/web/public/assets/art/card-jakarta.jpg" alt="Jakarta SCBD Circuit Postcard" width="760" />

* **Panjang Lintasan:** `2.331 m` · **2 Lap** (`~4.662 m`) · **Elevasi:** `-2.69 m` s.d. `+9.41 m` · **Min Radius Tikungan:** `40.25 m`
* **Target Medali (2 Lap):** Bronze `2:12` · Silver `1:58` · Gold `1:46` · **GACOR `1:36`**

| Sektor | Lokasi & Landmark Nyata | Set-Piece, Shortcut & Destructibles |
| :--- | :--- | :--- |
| **S1** | **SCBD Corporate Canyon** — Pacific Place, Equity Tower (atap miring), IDX Twin Towers, ASHTA | Start/Finish gantry, baliho tumbler SCBD, shortcut *ASHTA Terrace Cut*, bollard valet destructible. |
| **S2** | **Sudirman Northbound & JPO Phinisi** — Rusuk melengkung oranye JPO Phinisi, Palem Raja | Jalur **"Terobos Busway"** (bus TransJakarta melintas) + ramp lompat melintasi JPO Phinisi. |
| **S3** | **Bundaran HI Fountain Bowl** — Halte Bundaran HI Astra, Patung Selamat Datang, Kempinski, GI | Banked drift 240° + shortcut **Fountain Leap** melompati pancuran air mancur Patung Selamat Datang! |
| **S4** | **Sudirman Southbound Slalom** — Jalur Sepeda hijau, RPPJ hijau | Baliho **`PROYEK GALIAN: SELESAI BESOK`**, Trio Minimarket (`INDO-NGARET + WARUNG MADURA 25 JAM + ALFA-NGEBUT`), `MIKSU`. |
| **S5** | **Simpang Susun Semanggi RGB** — Flyover melayang `+9.3 m` bebas tabrakan dengan jalur bawah | Parapet LED RGBW berdenyut + twin mega-ramp **Barrel Roll** melintasi gap cloverleaf! |
| **S6** | **Senayan / GBK & Patung Pemuda** — fX Sudirman, siluet atap lingkaran GBK, "Pizza Man" | Polisi tidur Senayan (lompat pakai Hop!) + chicane cepat GBK. |
| **S7** | **MRT Sisingamangaraja & CSW Disc** — Portal terowongan MRT + viaduct + cakram RGB CSW | **Tunnel Echo Zone** (`-2.69 m`) + kereta **MRT Ratangga** melintas animasi di atas lintasan! |
| **S8** | **Blok M Neon Gauntlet** — M Bloc Space, Little Tokyo Melawai, **Gultik Mahakam** | Tabrak tumpukan **kursi plastik merah-biru Gultik** (+Nitro tanpa melambat!) + spanduk *Pecel Lele Mas Brum*. |
| **S9** | **Senopati / District 8 Final Dash** — Treasury Tower & bistro Senopati | Final mega-ramp valet straight ke garis finish SCBD. |

---

### 2. Surabaya: Tunjungan Romansa GP (`surabaya-tunjungan`)
<img src="apps/web/public/assets/art/card-surabaya.jpg" alt="Surabaya Tunjungan Circuit Postcard" width="760" />

* **Panjang Lintasan:** `2.368 m` · **2 Lap** (`~4.736 m`) · **Elevasi:** `-3.21 m` s.d. `+4.80 m` · **Min Radius Tikungan:** `43.79 m`
* **Target Medali (2 Lap):** Bronze `2:10` · Silver `1:56` · Gold `1:44` · **GACOR `1:34`**

| Sektor | Lokasi & Landmark Nyata | Set-Piece, Shortcut & Destructibles |
| :--- | :--- | :--- |
| **S1** | **Tunjungan Romansa Straight** — Gedung Siola (`MUSEUM SURABAYA`), Siola Skybridge, ruko Art Deco, **Hotel Majapahit** | Deretan ruko krem/terakota ber-krepyak hijau, lampu jalan hitam antik, bendera **Merah-Putih** berkibar di menara Majapahit. |
| **S2** | **Tunjungan Plaza & Rawon Setan** — Menara kaca biru TP 1–6 + skybridge | Sweeper CTR drift cepat + gerai **`RAWON SETAN LV. MAX`** & **`MIKSU`**. |
| **S3** | **Grahadi, Alun-Alun & Balai Pemuda** — Kolonade putih Grahadi, kubah Balai Pemuda, **Zangrandi** | **Terowongan Alun-Alun Surabaya** (`-3.2 m` skylight kaca + reverb echo + pendingin *Heat 42°C*!). |
| **S4** | **Bambu Runcing & Tabebuya Blvd** — 5 tombak hijau Bambu Runcing, Patung Sudirman | **Badai 260 kelopak Tabebuya pink & kuning** + ramp lompat di antara 5 tombak bambu! |
| **S5** | **Kalimas: Monkasel & Suro-Boyo** — Kapal selam **KRI Pasopati 410** & Patung Suro-Boyo | **Barrel-Roll Ramp** skatepark menembus semburan air dari mulut hiu Suro! |
| **S6** | **Jembatan Merah Crossing** — Kya-Kya Kembang Jepun, rangka baja merah (`+4.8 m`), Gedung Internatio | Jembatan rangka merah melintasi Sungai Kalimas dengan lampion bergoyang & bus **Suroboyo Bus**. |
| **S7** | **Tugu Pahlawan Heroic Sweep** — Monumen paku terbalik putih 41,15 m, Museum 10 Nopember, Kantor Gubernur | Mega-ramp melompati atap piramida Museum Sepuluh Nopember + baliho **`SALAM HOREG!`**. |
| **S8** | **Kranggan Street-Food Chicane** — Lontong Balap F1, Warkop Giras, Es Degan, Trio Minimarket | Hancurkan tumpukan **kelapa Es Degan** (isi Nitro + dinginkan mesin!) & slalom melewati Angkot Lyn ngetem. |
| **S9** | **Siola Corner & Final Dash** — Tikungan heritage Siola & RPPJ hijau | Late-braking hairpin menuju garis finish di bawah Siola Skybridge. |

---

## Roster 8 Kendaraan & Driver

<img src="apps/web/public/assets/art/drivers-sheet.jpg" alt="8 Driver Portraits Brum" width="720" />

| # | Kendaraan | Driver | Asal | Spd / Acc / Drf / Wgt | Harga Unlock | Signature Perk & Quirk Visual |
| :---: | :--- | :--- | :---: | :---: | :---: | :--- |
| 1 | **Bajaj BBG Turbo** | Bang Jali | Jakarta | 3 / 5 / 5 / 2 | **GRATIS** | *Selap-Selip Gang:* +15% charge drift & radius belok tertajam; roda tiga + pelat `B 2026 BRM`. |
| 2 | **Angkot Lyn Biru** | Cak Tono | Surabaya | 4 / 3 / 4 / 4 | **GRATIS** | *Ngetem Nitro:* +25% Nitro dari props & drafting; **pintu geser kebuka saat drift!** |
| 3 | **Ojol Gacor Sport** | Mas Dika | Jakarta | 4 / 5 / 4 / 2 | **GRATIS** | *Orderan Prioritas:* Start dengan 35% Nitro & Hop +10%; boks `GO-NGEBUT`. |
| 4 | **Matic Emak Sein Kiri** | Bu Rina | Surabaya | 3 / 4 / 5 / 3 | **GRATIS** | *Kebal Kutukan Sein:* Kebal Emak Curse & radius 360 +25%; **lampu sein selalu kebalik arah belok!** |
| 5 | **Pick-Up Tahu Bulat** | Mang Ujang | Jakarta | 4 / 4 / 3 / 4 | **Rp 400** | *Lima Ratusan Gacor:* +15% bonus koin `Rp` per race; wajan tahu bulat memantul + TOA atap. |
| 6 | **LCGC Stiker SCBD** | Kevin Senopati | Jakarta | 5 / 4 / 4 / 3 | **Rp 600** | *Kopi Susu Gula Aren:* +30% zona Perfect Nitro & +12% durasi Fire Reserve; stiker biru EV palsu. |
| 7 | **Pajeroner Strobo** | Bos Hendra | Jakarta | 5 / 3 / 3 / 5 | **Rp 900** | *Buka Jalan Strobo:* Durasi shield +30% & +60% Nitro saat Takedown; strobo merah-biru + `B 1 BOS`. |
| 8 | **Truk Sound Horeg** | Mas Brewog | Surabaya | 5 / 2 / 3 / 5 | **Rp 1.500** | *Getaran Bass Horeg:* Radius Shockwave & Basuri +35%; menara subwoofer neon 3m berdenyut! |

---

## 7 Item Battle & Sistem GACOR (10 Token)

Tabrak **Paket COD `"JANGAN DIBANTING"`** untuk mendapatkan item (probabilitas disesuaikan peringkat agar selalu seru). Kumpulkan **10 Token `⭐`** di lintasan untuk mengaktifkan **Tier GACOR** (+4% kecepatan dasar & semua item naik level!):

| Item | Fungsi Normal (`E` / `S+E`) | Upgrade 10-Token **GACOR** |
| :--- | :--- | :--- |
| 🟢 **Gas Melon 3kg** | Roket/lemparan tabung LPG hijau meledak (`BHOOM!`) dengan *homing lock reticle*. | **DUAR SUPER!** Radius ledakan 2× lipat + menyalakan Api Kuning. |
| 🟡 **Tembakan Tahu Bulat** | Bola tahu renyah memantul cepat mengejar rival di depan. | **TRIPLE DADAKAN!** Menembakkan 3 bola tahu homing sekaligus. |
| 📯 **Telolet Basuri** | Gelombang klakson nada Basuri mementalkan rival di radius 12m. | **SUPER HOREG!** Daya mental lebih kuat + isi ulang `+30%` Nitro. |
| ⚠️ **Kutukan Sein Emak** | Menyerang rival di depan — **setir terbalik** + distorsi layar psikedelik! | **SEIN MASSAL!** Mengenai SEMUA rival di depan sekaligus lebih lama. |
| 🦺 **Jukir Gaib** | Pasang jebakan jukir di belakang — muncul tiba-tiba **`PRIIIT! -Rp 2.000`**! | **GENG PARKIR!** Barisan 3 jukir melintang + mencuri 2 token lawan. |
| 🧋 **Kopi Gula Aren Nitro** | Langsung isi `+55%` Nitro + nyalakan **Api Sakti (Tier 2)**. | **EXTRA SHOT!** Nitro langsung `100%` + langsung **GASPOL BIRU**! |
| 🚨 **Perisai Strobo** | Aura `TOT-TOT WUK-WUK` menangkis serangan & rintangan 6,5 detik. | **PATWAL VIP!** Lebih lama & menyenggol rival langsung **Takedown**! |

---

## Sistem Gamifikasi & Progresi

Setiap balapan (menang atau kalah) memberi progres nyata di `ProgressionStore` (tersimpan di `localStorage`, siap sinkron ke D1 di Phase 2):

* **7 Jenjang XP Driver:** `🛵 Supir Magang` → `🚖 Driver Baru` → `⭐ Akun Gacor` → `🚌 Raja Busway` → `🔥 Jagoan Tunjungan` → `⚡ Dewa Drift` → `👑 Legenda Pantura`.
* **Rating Ojol (`⭐1`–`⭐5`) & Medali Waktu:** Bronze, Silver, Gold, hingga **GACOR!** per sirkuit.
* **Koin (`Rp`) & Garasi Unlockable:** Buka 4 kendaraan spesial (*Tahu Bulat*, *LCGC SCBD*, *Pajeroner Strobo*, *Truk Sound Horeg*) langsung dari koin hasil balap, stunt, takedown, dan misi.
* **8 Misi Harian Indonesia:** *MENYALA ABANGKUH!* (3× Tier-3 Drift), *LOMPATI BUNDARAN HI*, *HANCURKAN 15 PROPS*, *TEROBOS BUSWAY*, *BHOOM! HANTAM RIVAL*, *JUARA 1 DI TUNJUNGAN*, *360 TAKEDOWN*, dan *GASPOL BIRU 5 DETIK*.
* **Local PB Ghost & Leaderboard:** Rekaman hantu 10 Hz untuk adu cepat melawan rekor pribadi + leaderboard lokal yang sudah diisi rival NPC Indonesia.
* **City War Counter (Jakarta vs Surabaya):** Pilih tim kota untuk mengumpulkan *City War Points* sejak Phase 1.

---

## Kontrol Permainan

Mendukung **Keyboard**, **Gamepad**, dan **Mobile Touch Controls** (otomatis tampil di perangkat sentuh):

| Aksi | Keyboard | Catatan |
| :--- | :--- | :--- |
| Gas / Rem & Mundur | `W` / `S` atau `↑` / `↓` | Tombol GAS dan REM di HP. REM mengalahkan Auto-Gas. RESET mengembalikan kendaraan ke trek. |
| Belok / Stunt Udara | `A` / `D` atau `←` / `→` | Di udara: tahan `Space` + `WASD` untuk flip/roll |
| Hop / CTR Drift / 360 Spin | `Space` | Tap = Hop · Hold + Belok = Drift · **2× Tap** = 360 Spin |
| Drift Boost / 3-Tier Nitro | `Shift` | Saat Drift = CTR Boost · Normal = Nitro (**2× penuh = Shockwave**) |
| Pakai Item (`Paket COD`) | `E` (`S + E` ke belakang) | Drop Gas Melon / Jukir Gaib ke belakang dengan `S + E` |
| Klakson Telolet Basuri | `H` | Mainkan melodi Basuri 6-nada kapan saja |
| Ganti Kamera / Sinematik | `C` / `V` | `chase` / `far` / `bumper` (pandangan pengemudi) / `cinematic` |
| Reset ke Trek / Mute / Pause | `R` / `M` / `Esc` atau `P` | `R` langsung kembalikan kendaraan ke tengah jalan |

---

## Visual & Audio Pipeline ("Comic Pop-Up Diorama")

<div align="center">
<img src="apps/web/public/assets/art/billboards-sheet.jpg" alt="Jakarta & Street Parody Billboards" width="49%" />
<img src="apps/web/public/assets/art/billboards-surabaya.jpg" alt="Surabaya Parody Billboards" width="49%" />
</div>

* **Papercraft Cardstock (`xikhar/papercraft` inspired):** Material kertas matte 250–300 gsm (`roughness ~0.94`, `metalness: 0`), serat Perlin prosedural, *flatShading* + *cut-edges*, bayangan lembut berwarna dunia (ungu-indigo di Jakarta, terakota hangat di Surabaya), dan animasi **Pop-Up Diorama unfolding** selama countdown 3-2-1.
* **Selective Comic Ink Outlines (*Meter Down* inspired):** Outline tinta gelap (*inverted hull*) khusus pada aktor dinamis (kendaraan, rival, traffic, item, props) agar super kontras di 240 km/h tanpa membebani gedung jauh.
* **Custom 1-Pass GLSL Post-Shader & Auto Adaptive Resolution (*Ding Shader* inspired):** [BrumPostShader.ts](apps/web/src/render/shaders/BrumPostShader.ts) menyatukan *radial speed blur* (bermasker tengah), *purple Shockwave edge*, gelombang psikedelik *Emak Curse*, *Surabaya 42°C heat shimmer*, *macro tilt-shift* saat intro/podium, serta kualitas resolusi adaptif otomatis (`Auto / 1080p / 720p / 540p / 360p`).
* **Batched Instancing:** Ribuan objek lingkungan (pohon *slotted-cross*, Tabebuya, lampu jalan, filler skyline) di-batch ke `InstancedMesh` demi draw call minimal.

---

## Tech Stack, Monorepo & Arsitektur Teknis

```text
brum/
├── packages/
│   └── shared/                 # @brum/shared — 100% Pure TypeScript (ZERO Three.js / DOM / Rapier)
│       └── src/
│           ├── types.ts        # Model data sirkuit, kendaraan, item, sim state, snapshot
│           ├── spline.ts       # Centripetal 3D Catmull-Rom TrackSpline (N=1200 LUT)
│           ├── tracks/         # jakarta-scbd.ts & surabaya-tunjungan.ts
│           ├── vehicles.ts     # 8 kendaraan Indonesia & tuning arcade
│           ├── items.ts        # 7 item battle & RNG berbobot peringkat
│           ├── gamification.ts # XP Ranks, Daily Missions, Coins/Stars/Medals/City Wars
│           ├── protocol.ts     # Codec biner 32-byte DataView + pesan kontrol DO
│           └── anticheat.ts    # Validasi Time Trial & live spline-delta
├── apps/
│   ├── web/                    # @brum/web — Vite + Three.js + Rapier3D + Web Audio + Canvas HUD
│   │   ├── public/assets/art/  # 8 aset ilustrasi Nano Banana (.jpg)
│   │   └── src/
│   │       ├── contracts.ts    # Kontrak tipe lintas modul client
│   │       ├── engine/         # RapierWorld, VehicleController, AiRacer, Combat, Traffic, Ghost, RaceEngine
│   │       ├── render/         # paperMaterials, trackGeometry, buildJakartaSCBD, buildSurabayaTunjungan, vehicles, shaders, CameraRig, ParticleSystem, SceneRenderer
│   │       ├── audio/          # AudioEngine (Web Audio synth + Tunnel Zone Reverb)
│   │       ├── storage/        # ProgressionStore (localStorage + PB Ghosts)
│   │       ├── ui/             # HudCanvas (60 FPS 2D Canvas) & MenuUI (Paper-UI)
│   │       └── main.ts         # Game bootstrap & input controller
│   └── worker/                 # @brum/worker — Cloudflare Workers + Static Assets + Hono + D1 + R2 + DO
│       ├── cloudflare.config.ts
│       ├── migrations/0001_init.sql
│       └── src/
│           ├── do/             # RaceRoomDO (SQLite + WS Hibernation + 20Hz tick) & MatchmakerDO
│           └── routes/         # runs.ts, leaderboard.ts, rooms.ts
└── docs/
    ├── ARCHITECTURE.md
    ├── GAMIFICATION.md
    └── ROADMAP.md
```

### Hybrid Rapier Physics
* **Kenapa Hybrid (bukan default `DynamicRayCastVehicleController`)?** Controller raycast bawaan bergaya simulasi melawan CTR power-slide dan Barrel Roll. **Brum** memakai dynamic chassis Rapier + `CCD` + `TriMeshFlags.FIX_INTERNAL_EDGES` + *guardrail* halus tak terlihat, dipadukan dengan suspensi analitis 4-sudut, grip lateral arcade kustom, rig stunt udara, dan grup tabrakan puing non-blocking.
* **Kenapa Rapier hanya di Client (tidak di Durable Object)?** Cloudflare Workers/DO melarang dynamic `WebAssembly.instantiate(bytes)`. Maka client menjalankan Hybrid Rapier 60 Hz secara lokal, sementara **Durable Object** menjalankan **Pure TypeScript** (`@brum/shared`) pada 20 Hz untuk otoritas jam, anti-cheat spline, roll item, dan resolusi combat.

---

## Cloudflare Workers, Durable Objects & Rancangan Database

```text
Browser Clients (60 Hz Hybrid Rapier)
   │  ▲   20 Hz Binary WebSocket (32 B/car/tick ≈ 5.1 KB/s utk 8 pemain)
   ▼  │
Cloudflare Durable Object (RaceRoomDO — 1 Room = 1 SQLite DO)
   ├── WebSocket Hibernation saat di lobby (nol biaya idle)
   ├── Authoritative clock, item rolls & takedown broadcast
   └── Batch flush hasil akhir ke D1 saat balapan selesai

Browser Client ── HTTPS REST (Hono) ──▶ Cloudflare Worker
   ├── POST /api/runs/start & /finish  ──▶ Anti-cheat + Cloudflare D1
   ├── GET  /api/leaderboard/:circuit  ──▶ Indexed D1 + Edge Cache
   ├── GET  /api/ghost/:circuit/:id    ──▶ Cloudflare R2 (zero egress)
   └── GET  /ws/room/:code             ──▶ RaceRoomDO / MatchmakerDO
```

### Skema Database Cloudflare D1 (`apps/worker/migrations/0001_init.sql`)
* `drivers` — Profil pembalap (guest / X OAuth), `home_city`, koin `Rp`, XP, kendaraan aktif.
* `race_sessions` — Nonce sesi anti-cheat server-side (`/api/runs/start` → `/api/runs/finish`).
* `time_trial_runs` — Audit seluruh run Time Trial, split 9 sektor, `max_speed_kmh`, medali, & `ghost_r2_key`.
* `event_bests` — Peringkat berdasarkan total waktu per sirkuit, kendaraan, dan cuaca. Tabel lama `leaderboard_best` dipertahankan sebagai arsip.
  Terapkan [migrasi 0002](apps/worker/migrations/0002_event_bests.sql) sebelum memperbarui Worker. Migrasi juga memasang trigger klaim sesi di transaksi hasil. Kirim `lapTimesMs` berupa array milidetik bulat untuk seluruh lap saat finish. Nilai tunggal tidak lagi diterima. Respons `lapMs` berarti lap tercepat dan `totalMs` berarti durasi lomba. GET leaderboard menerima `vehicleId` dan `weatherId` dengan default `bajaj-turbo` dan `dusk`.
  Tes regresi lokal memakai `pnpm test` pada Node 24. Rekaman ghost lokal lama tanpa metadata tidak diputar. Waktu terbaik dan progres tetap disimpan.
* `mp_matches` & `mp_match_results` — Riwayat pertandingan multiplayer, placement, takedown, & MMR delta.
* `driver_unlocks` — Inventaris garasi (kendaraan, livery, klakson).
* `city_war_totals` — Skor kumulatif musiman **Jakarta vs Surabaya**.

---

## Cara Menjalankan Secara Lokal

### Prasyarat
* **Node.js** `24` (teruji di Node `v24.11.1`) & **pnpm** `12` (versi dipatok di `packageManager`)
* Opsional (untuk menguji backend Worker/DO/D1): **Cloudflare CLI (`cf`)**

### 1. Instalasi & Jalankan Game (Client)
```bash
pnpm install
pnpm dev
```
Buka **`http://localhost:5173`** di browser untuk langsung bermain!

### 2. Typecheck & Production Build
```bash
# Cek TypeScript strict di seluruh workspace (@brum/shared, @brum/web, @brum/worker)
pnpm typecheck

# Build production bundle (apps/web/dist)
pnpm build
```

### 3. Menjalankan Backend Cloudflare Worker & Durable Objects (Tahap 2)
```bash
pnpm build
pnpm dev:worker
```
*(Gunakan `cf` CLI untuk menerapkan migrasi `apps/worker/migrations/0001_init.sql` ke D1 lokal maupun produksi.)*

---

## Arsip ide pengembangan

Lihat [roadmap aktif](ROADMAP.md) untuk tugas saat ini. Daftar berikut berasal dari [arsip desain](docs/ROADMAP.md).
* **Mode Battle Arena Khusus ala CTR:** Peta arena non-linear (*Lapangan Monas Arena* & *Alun-Alun Balai Pemuda Bowl*) dengan mode *Last Bajaj Standing*, *Rebut Gas Melon*, dan *Horeg King of the Hill*.
* **Sistem Custom Room Code Mabar:** Kode room 6 karakter (`GAS-SCBD`) + URL undangan 1-klik dengan *WebSocket Hibernation*, pengaturan cuaca/lap/kekacauan item oleh host, dan bot backfill.
* **Clan / City Wars (Jakarta vs Surabaya):** Perang wilayah mingguan dengan papan skor global, tag squad (`[SCBD]`, `[SBY]`, `[BLOKM]`, `[BONEK]`), dan reward kosmetik.
* **Produksi Cloudflare + X OAuth + Ghost #1 Global:** Login X (OAuth 2.0 PKCE) untuk klaim peringkat global & adu cepat lawan rekaman Ghost #1 dari Cloudflare R2.
* **Ekspansi Sirkuit Nusantara:** Bandung (*Braga – Asia Afrika – Pasupati*), Yogyakarta (*Malioboro – Tugu*), & Bali (*Canggu – GWK – Tol Bali Mandara*).

---

## Dokumentasi Lanjutan & Inspirasi

* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Bedah mendalam spline, Hybrid Rapier, binary protocol 32-byte, & anti-cheat.
* [docs/GAMIFICATION.md](docs/GAMIFICATION.md) — Rumus koin `Rp`, XP rank, medali, dan misi harian.
* [docs/ROADMAP.md](docs/ROADMAP.md) — Arsip desain awal.

**Inspirasi & Referensi Teknis:** *Meter Down · Bengaluru* (`@dhaiwat`), *Yueling Overland* (`@Super_Nius` / Lickkk), *Ding Shader* (`gokayfem/ding-shader`), *Papercraft Skill* (`xikhar/papercraft`), *Papercraft Malin Kundang* (`paisalrvldoo/papercraft-malin-kundang`), *Rapier Physics* (`dimforge/rapier`), *Material Maker* (`RodZill4/material-maker`), dan *Nano Banana* untuk ilustrasi key art & baliho.
