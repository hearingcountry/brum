# Progres Brum

## Posisi terakhir · 31 Desember 2026

| Bagian | Kondisi |
|---|---|
| Permainan | Sembilan trek (tujuh asli + dua trek gabungan P4 ≥ 4 km). Formula Fiktif, `malang-vet-kyt`, dan `jakarta-scbd-hi` dipilih lewat pemilih **Mode** dan memakai aturan Formula. Trek lain hanya Arcade. |
| Prioritas | **P4 + Paket C · Trek gabungan Jakarta & Malang (≥ 4 km, Formula + Arcade) & Perbaikan Bangunan (Node selesai, browser belum diuji)**: `malang-vet-kyt` (9.127,5 m, 0 *close approach*, 7 lurusan ≥ 300 m) dan `jakarta-scbd-hi` (7.121,6 m, 0 *close approach*, 8 lurusan ≥ 300 m hingga 1.149 m) diekspor dari data OSM asli, mempertahankan keempat rute pendek & seluruh rekor lama, serta mendukung mode Formula + Arcade. Bangunan kota di `buildGeographicCity.ts` diperbarui dengan variasi tinggi skyline (memecah blok datar 7 m / 12 m), atap miring/limasan genteng Indonesia untuk bangunan rendah-menengah, penthouse atap untuk menara, dan pembersihan `frontage()` agar papan toko tidak menempel di landmark/gedung tinggi/mode Formula. **Paket B & Paket A** lulus seluruh verifikasi Node (240 Hz Formula, ~312 km/jam, 8 gigi nyata, PBR aspal, IBL HDR, 4× MSAA, dinding Armco menerus ≥98%, kokpit OLED F1). **Seluruh 12 jejak Arcade asli identik byte per byte.** |
| Masalah terbuka | Uji browser dan HP untuk Paket A, B, C & P4 (tampilan bangunan di SCBD–HI dan Veteran–Kayutangan, rasa berkendara Formula 240 Hz, kamera, kokpit OLED, FPS) belum dilakukan. |
| Peta | [P4](docs/roadmap/P4.md) mencakup dua studi rute. Jalur penghubung belum diverifikasi. |
| Infrastruktur | Rekor lokal. ID D1 masih contoh. Klasemen produksi belum diverifikasi. |

### Langkah pertama bagi pengembang berikutnya

1. Ikuti [panduan setup dan serah terima](docs/PANDUAN-DEVELOPER.md). Jalankan `pnpm roadmap`.
2. Baca [audit mode](docs/AUDIT-MODE-BALAP.md) dan buka [P3](docs/roadmap/P3.md). Jalankan `node scripts/geo/audit-race.cjs`.
3. Tinjau Paket A + P3-02, P3-03, P3-06, P3-07 dan P3-09 di browser (Formula di `formula-fiktif` + transisi Arcade → Formula → Arcade dengan keyboard dan sentuh): rasa akselerasi 8 gigi hingga ~300 km/jam, pengereman dengan *friction circle*, kontak dinding tanpa *wall glue*, kamera kejar/kokpit, dan papan rem 45 m. Lanjutkan ke Paket B (grafik setara Monaco Astra) atau Paket C (bangunan/DEM) sesuai prioritas.

## Riwayat pekerjaan

### 31 Desember 2026 · Perbaikan Bouncing Kendaraan, Jalan Besar Ijen (Idjen Boulevard) & Atlas Fasad 1K · Selesai di Node

- Tujuan dan batas pekerjaan — Menghilangkan *bouncing* visual/kamera di jalan datar (`buildVehicleMesh.ts` `idleBob` & `landingSquash` sensitif + `CameraRig.ts` `roadMicroVibY`), membangun landmark **Jalan Besar Ijen / Idjen Boulevard & Simpang Balapan** pada `malang-vet-kyt` (median taman hijau-merah marun, kerb cat hijau-putih, barisan palem raja tinggi, vila kolonial putih beratap genteng terakota, serta tugu & papan `IDJEN BOULEVARD`), menambahkan air mancur Bundaran HI pada `jakarta-scbd-hi`, serta meningkatkan resolusi & detail atlas fasad gedung (`createSkyscraperFacadeTexture` & `createColonialFacadeTexture` ke 1024×1024 dengan pilaster, bingkai terbenam, dan tirai venetian).
- Perubahan dan berkas utama — `apps/web/src/render/vehicles/buildVehicleMesh.ts`, `apps/web/src/render/CameraRig.ts`, `apps/web/src/render/tracks/landmarks/ijen.ts` (baru), `apps/web/src/render/tracks/buildGeographicCity.ts`, `apps/web/src/render/materials/paperMaterials.ts`.

### 31 Desember 2026 · P4 + Paket C · Trek gabungan Jakarta & Malang (Formula) + Perbaikan Bangunan · Selesai di Node

- Tujuan dan batas pekerjaan — Menggabungkan koridor **SCBD–Bundaran HI** (`jakarta-scbd-hi`, 7.121,6 m) dan **Veteran–Kayutangan** (`malang-vet-kyt`, 9.127,5 m) dari data OSM asli (© OpenStreetMap contributors, ODbL 1.0) dengan panjang ≥ 4 km, membuka **mode Formula** pada keduanya sambil mempertahankan keempat rute pendek dan rekor lama, serta memperbaiki visual bangunan di `buildGeographicCity.ts` berdasarkan referensi Street View Bundaran HI & Kayutangan. Uji browser/HP belum dilakukan.
- Perubahan dan berkas utama — `scripts/geo/export_combined.py` (baru): ekspor gabungan `vetkyt` (origin `112.623, -7.966`, 3.664 bangunan) dan `jkthi` (origin `106.816, -6.210`, jalur terarah dua arah Sudirman + SCBD + Bundaran HI, pemisahan jalur ≥ 18,3 m, 453 bangunan). Data turunan: `packages/shared/src/tracks/{vetkyt,jkthi}-line.ts` dan `apps/web/src/render/tracks/{vetkyt,jkthi}-city.ts`. `packages/shared/src/types.ts`, `districts.ts`, `geographic.ts`, `index.ts`: pendaftaran `malang-vet-kyt` dan `jakarta-scbd-hi` (spline 2.400 sampel untuk trek > 6 km). `packages/shared/src/raceMode.ts`: buka Formula untuk `malang-vet-kyt` dan `jakarta-scbd-hi`; `circuitForMode` otomatis memasang `wallFaceInset: 0.8` di mode Formula. `apps/web/src/ui/MenuUI.ts` & `trackside.ts`: label menu dan gaya tepi trek. `apps/web/src/render/tracks/buildGeographicCity.ts`: variasi tinggi skyline untuk blok fallback 7 m / 12 m, atap miring/limasan pada bangunan rendah-menengah, penthouse atap pada menara, serta pembersihan `frontage()` di landmark/menara/mode Formula. `tests/regression.cjs`: tes P4 rute gabungan + 2 lap Formula dengan 7 lawan.
- Pemeriksaan dan lingkungan — `pnpm typecheck`, `pnpm build`, `pnpm test` (64/64 lulus), dan `git diff --check` di Node v24.11.1 Windows.

### 31 Desember 2026 · Paket B · Upgrade grafik PBR, IBL, dinding Armco menerus & kokpit Formula · Selesai di Node

- Tujuan dan batas pekerjaan — Mendekatkan kualitas visual WebGL2 Brum ke acuan Monaco Astra/Opus tanpa menambah aset eksternal besar: pencahayaan kontras + langit berawan + PMREM HDR, *texel-snapped shadows*, 4× MSAA post-processing, aspal PBR (tangent-space normal map + detail metrik), kerb merah-putih FIA, dinding Armco + *catch fence* Formula menerus tanpa celah warung, dan kokpit Formula dengan setir F1 OLED live serta roda depan yang berbelok. Fisika Arcade/Formula tidak diubah. Uji browser/HP belum dilakukan.
- Perubahan dan berkas utama — `apps/web/src/render/shaders/BrumPostShader.ts`: aktifkan WebGL2 4× MSAA pada FBO (`samples`) dan *highlight bloom lift*. `apps/web/src/render/SceneRenderer.ts`: `FogExp2`, langit FBM berawan, PMREM HDR (`sunDisc` puncak tinggi + siluet kota + pita awan), *texel-snapped directional shadows* di bidang pandang matahari, serta teruskan telemetri `player` ke `cockpit.update`. `apps/web/src/render/materials/paperMaterials.ts`: tambah `getAsphaltNormalTexture()` dan `getGritNoiseTexture()` (terdaftar di `isSharedTexture`). `apps/web/src/render/tracks/trackGeometry.ts`: atribut metrik `roadMetric`, normal map aspal + shader patina/karet/kekasaran, marka FIA bersih & kerb merah-putih Formula. `apps/web/src/render/tracks/trackside.ts`: dinding Formula (`wallFaceInset !== undefined`) menerus 100% dengan rel Armco ganda + *catch fence* menerus tanpa celah warung (Arcade tidak berubah). `apps/web/src/render/vehicles/buildCockpit.ts`: kokpit F1 karbon, spion aero, *double-wishbone*, roda slick depan yang ikut setir, dan setir F1 dengan layar OLED live (15-LED RPM, gigi 1–8, km/jam). `tests/regression.cjs`: dua tes baru untuk tekstur PBR/kokpit dan tutupan dinding Formula ≥98%.
- Pemeriksaan dan lingkungan — `pnpm typecheck`, `pnpm build`, `pnpm test` (61/61 lulus), dan `git diff --check` di Node v24.11.1 Windows.
- Belum diuji — Tampilan langsung di browser desktop & HP (keterbacaan kokpit OLED, bayangan anti-*shimmer*, tampilan aspal kering/hujan, dan FPS).

### 31 Desember 2026 · Paket A · Perombakan fisika dinamis Formula · Selesai di Node

- Tujuan dan batas pekerjaan — Mengganti model *kinematic yaw* + batas 155 km/jam + *wall glue* `0,96^60` pada mode Formula dengan simulasi dinamika kendaraan planar 240 Hz berbasis ban & aerodinamika (`formulaPhysics.ts`), menyelaraskan AI Formula, kamera rasa kecepatan, HUD 8 gigi/399 km/jam, serta kalibrasi ulang papan rem P3-09. **Arcade tidak diubah sama sekali** (seluruh 12 hash SHA-256 jejak Arcade tetap identik byte per byte). Uji browser/HP belum dilakukan.
- Perubahan dan berkas utama — `packages/shared/src/formulaPhysics.ts` (baru): `FORMULA_DYNAMICS`, `formulaTyreCurve`, `formulaEnginePowerFrac`, `formulaMaxSteerRad`, `formulaCornerSpeedLimitMs`, dan `stepFormulaDynamics` (4 sublangkah 240 Hz, *slip angle* Pacejka, *friction circle* gabungan rem+belok, transfer beban longitudinal, downforce dari `formulaGrip.ts`, 8 gigi sekuensial, *drag* aerodinamika `CdA = 1,15 m²`). Diekspor dari `packages/shared/src/index.ts`. `apps/web/src/engine/VehicleController.ts`: cabang Formula memakai `stepFormulaDynamics` dan kontak dinding Coulomb + *scrape* 4,5 m/s² + klem ulang pasca-rotasi yaw. `apps/web/src/engine/AiRacer.ts`: AI Formula memindai kelengkungan 240 m ke depan dengan `formulaCornerSpeedLimitMs` & `formulaGripLimitMs2` yang sama dengan pemain. `apps/web/src/render/CameraRig.ts`: kamera kejar rendah Formula, *velocity-heading blend* 35 %, dan rentang FOV/blur 0–306 km/jam. `apps/web/src/ui/HudCanvas.ts`: batas gigi HUD 6 → 8 dan speedometer 299 → 399 km/jam. `packages/shared/src/formulaBrakeBoards.ts`: kalibrasi ulang ke 45 m dan 45 m. `tests/regression.cjs`: tiga tes baru untuk akselerasi 8 gigi ~300 km/jam, batas G lateral + *friction circle*, dan gesekan dinding tanpa *wall glue*.
- Hasil sebelum → sesudah (Formula Fiktif, Node) —
  - Kecepatan puncak lurus: 155,2 km/jam (5 gigi kosmetik) → **312,7 km/jam** (8 gigi nyata; 0–100 km/jam **2,55 dtk**, 0–200 km/jam **5,03 dtk**, 0–300 km/jam **13,15 dtk**).
  - Akselerasi lateral puncak di 200 km/jam: 5,64 G kinematik (mengabaikan ban) → **3,09 G** (sesuai batas grip+downforce teoretis **3,16 G**).
  - Jarak berhenti penuh (pemain = AI identik): 60 km/jam **7,357 m**, 120 km/jam **26,693 m**, 200 km/jam **61,093 m**.
  - Papan rem P3-09 (dari 200 km/jam ke target 12 m/s²): 35 m & 40 m → **45 m** (margin 14,9 m) & **45 m** (margin 12,0 m).
  - Balapan 2 lap 8 mobil AI Formula: ~273 dtk → **239,2 dtk** (lap 2 **116,0 dtk**, puncak **311,7 km/jam**).
  - Kontak dinding Formula: gesekan serong 3° pada 30 m/s mempertahankan >18 m/s (tidak menempel di 2,4 m/s), penetrasi puncak tetap ≤ 5 cm.
- Pemeriksaan dan lingkungan — `pnpm typecheck`, `pnpm build`, `node scripts/geo/audit-race.cjs`, `pnpm test` (59/59 lulus termasuk 12 hash SHA-256 Arcade), dan `git diff --check` lulus di Node v24.11.1 Windows.
- Belum diuji — Uji browser dan HP (rasa kemudi keyboard/sentuh pada 250–310 km/jam, kamera kejar & kokpit, audio perpindahan 8 gigi, dan keterbacaan papan rem 45 m).

### 27 Desember 2026 · Rilis web · Selesai

[Brum di Cloudflare](https://brum-web.dicky-suryananda.workers.dev) dirilis dari commit `b30b776` (P3-01 sampai P3-09 sudah di-merge) ke Worker statis `brum-web` versi `d051ac56-a358-4a39-9ba9-85d3c97d0952`. HTML dan JS merespons 200. SHA-256 JS di server cocok dengan build lokal. Backend, D1, dan R2 tidak berubah. Uji browser dan HP untuk P3-02, P3-06, P3-07, dan P3-09 belum dilakukan. Formula dapat dipilih dari menu, tetapi run Formula ditolak Worker karena belum ada dukungan mode di server. Enam sirkuit Arcade masih punya bug proyeksi di tikungan ketat (P3-10 terhambat).

### 27 Desember 2026 · P3-09 · Rambu rem Formula dari telemetri · Siap ditinjau

- Tujuan dan batas pekerjaan — Papan jarak rem di dua lurusan Formula Fiktif, hanya pada mode Formula, dengan jarak dari telemetri headless. Arcade, grip, mobil, menu, rekor, HUD dan P3-10 tidak diubah. Uji kokpit, kamera kejar dan HUD di browser belum dilakukan, jadi P3-09 belum dicentang.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-09-brake-boards` dari `56c93d9` (main). Sebelum perubahan tidak ada papan di Formula Fiktif: pemicu 100/50 m mencari titik arah ≤ 0,83, sedangkan terkecil di sirkuit ini 0,8793 (0 kejadian pada pemindaian tiap 8 m). Reproduksi: `scripts/geo/formula-brake-boards.cjs` dan pemeriksaan titik arah di Node.
- Perubahan dan berkas utama — `packages/shared/src/formulaBrakeBoards.ts` (baru): konstanta `BRAKE_BOARD` (12 m/s², margin 10 m, pembulatan 5 m), `FORMULA_BRAKE_BOARDS` (tikungan 1200 dan 3952 dengan jarak 35 dan 40 m), `minRadiusAheadM`, `brakeTargetSpeedMs` dan `formulaBrakeBoards(circuitId, mode, spline)`. Diekspor dari `index.ts`. `scripts/geo/formula-brake-boards.cjs` (baru): kalibrasi headless. `scripts/geo/formula-stop.cjs`: `placeRacer` menerima `s` opsional (default sama). `buildGeographicCity.ts`: parameter `mode`, papan Formula di luar dinding (9,6 m, tinggi 1,45 m) dengan gaya papan Arcade. `SceneRenderer.ts` dan `main.ts`: `loadCircuit` menerima `state.mode`. `tests/regression.cjs`: tiga tes P3-09. `docs/AUDIT-MODE-BALAP.md`: tabel dan perbandingan P1.
- Hasil sebelum → sesudah — Papan di formula-fiktif: 0 → 2 (s 1165 dan 3912). Jarak rem penuh (m), dengan target masuk dan papan:

  | Tikungan | Target (km/jam) | Dari 60 | Dari 120 | Dari 200 | Papan (m) | Margin dari 200 (m) |
  |---|---:|---:|---:|---:|---:|---:|
  | 1200 | 131,1 | 0 | 0 | 24,0 | 35 | 11,0 |
  | 3952 | 123,9 | 0 | 0 | 26,3 | 40 | 13,7 |

  Dasar margin: jarak rem dari 200 km/jam + 10 m, dibulatkan naik ke 5 m. Dari 155 km/jam (puncak Formula) rem hanya 8,5 m dan 10,8 m. Dasar 200 km/jam dipakai karena spesifikasi; hasil 155 km/jam belum dipakai.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 56`, `ℹ pass 56`, `ℹ fail 0` (53 dari P3-08 dan 3 P3-09 baru). `npm run typecheck`: exit 0. `npm run build`: exit 0. `node scripts/geo/audit-race.cjs`: SHA-256 keluaran `22ac26da…`, sama dengan P3-08. Jejak Arcade `arcade-trace.cjs` (JSON): SHA-256 `04e5fec1…a71f`, sama dengan P3-08. `git diff --check`: bersih. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** (1) papan dari kokpit, kamera kejar dan pengemudi di kedua lurusan; (2) HUD putaran mesin, gigi, posisi dan selisih sektor, yang tidak diubah di P3-09; (3) keterbacaan papan saat nitro dan hujan; (4) perbandingan dengan Astra: P1 belum mencatat data rambu, jadi belum diuji. **Risiko:** (a) target 12 m/s² adalah asumsi studi P3. Dengan model grip P3-08 tikungan ini bisa dimasuki di atas 155 km/jam, sehingga papan belum tentu perlu; (b) dasar 200 km/jam di atas puncak membuat papan 1 sampai 2 kali lebih jauh dari rem dari 155 km/jam; (c) renderer tidak tahu sirkuit tanpa `mode`, jadi pemanggilnya perlu meneruskan `state.mode`; ketiga pemanggil sudah diperbarui; (d) pengendali membatasi kecepatan di atas puncak, dan rem penuh tampak memakai hambatan kecepatan rendah, sehingga jarak tidak sepenuhnya rem murni.
- Langkah berikutnya — Uji browser papan P3-09 di Formula (kokpit, kamera kejar, dua lurusan, dinding kiri dan kanan) dan HUD. Putuskan dasar target (12 m/s² atau model P3-08) dan dasar kecepatan (200 atau 155 km/jam). Setelah itu jalankan `node scripts/geo/formula-brake-boards.cjs` dan perbarui konstanta bila perlu. P3-10 belum dimulai.

### 27 Desember 2026 · P3-08 · Grip, gaya tekan dan rem Formula untuk pemain serta AI · Selesai di Node

- Tujuan dan batas pekerjaan — Satu model ban, gaya tekan dan rem untuk pemain dan AI di Formula. Arcade tidak berubah (jejak identik byte per byte). Mobil, menu, rekor dan dinding (target P3-03) tidak diubah. Uji browser belum dilakukan.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-08-shared-grip` dari `1bd61d3` (main). Sebelum perubahan, rem AI Formula 0,35 (aturan selisih setir di `AiRacer.ts`), sedangkan pemain 1,0. Rem tidak dibatasi grip. Probe `scripts/geo/formula-stop.cjs` dijalankan di salinan `main` (`git archive`): AI berhenti jauh lebih lama dari pemain pada setiap kecepatan awal (tabel di bawah).
- Perubahan dan berkas utama — `packages/shared/src/formulaGrip.ts` (baru): `FORMULA_GRIP` (gravitasi 9,81; rapat udara 1,225; CL·A 3,0 m²; gesekan puncak 1,8, semua estimasi), `formulaDownforceN` (sebanding v²), `formulaGripLimitMs2` (µ·(g + gaya tekan/massa)) dan `formulaGripLoad` (rasio terhadap diam). Diekspor dari `index.ts`. `VehicleController.ts`: konteks memuat `mode`. Di Formula, rem dibatasi `formulaGripLimitMs2` dan koefisien grip samping dikali `formulaGripLoad`. Arcade memakai faktor 1. `AiRacer.ts`: AI Formula mengirim perintah rem 1,0, Arcade tetap 0,35. `RaceEngine.ts`: meneruskan `mode`. `scripts/geo/formula-stop.cjs` (baru): probe rem dan belok headless. `tests/regression.cjs`: empat tes P3-08. `P3.md` dan `ROADMAP.md`: P3-08 dicentang lewat `npm run roadmap:sync`.
- Hasil sebelum → sesudah — Jarak berhenti (m), pemain / AI, dua pengulangan identik per sisi:

  | Kecepatan awal | Pemain sebelum → sesudah | AI sebelum → sesudah |
  |---|---|---|
  | 60 km/h | 3,553 → 6,058 | 8,613 → 6,058 |
  | 120 km/h | 14,004 → 21,738 | 32,295 → 21,738 |
  | 200 km/h | 36,619 → 48,952 | 78,348 → 48,952 |

  Lintasan belok (offset samping, m, di 10 / 20 / 30 m; setir +0,04 selama 2 s, pemain sama dengan AI karena input setir dipakai bersama): 60 km/h 0,180 / 0,930 / 1,521; 120 km/h 0,046 / 0,263 / 0,690; 200 km/h 0,005 / 0,054 / 0,168 (sebelum: 0,175 / 0,921 / 1,511; 0,039 / 0,245 / 0,660; 0,002 / 0,044 / 0,151). Kontak dinding P3-07 Formula tanpa nitro: setir +1 puncak 0,040906 m (sebelum 0,038873 m), setir −1 simpangan terjauh −4,521 m (sebelum −4,515 m). Keduanya di bawah target 5 cm. Jejak Arcade dan audit identik seperti di bawah.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 53`, `ℹ pass 53`, `ℹ fail 0` (49 lama dan 4 baru). `npm run typecheck`: exit 0. `npm run build`: exit 0. `node scripts/geo/audit-race.cjs`: keluaran identik dengan sebelum perubahan (SHA-256 `22ac26da…d260`). Jejak Arcade `arcade-trace.cjs` 900 langkah, 6 trek × 2 kendaraan, 3 AI: SHA-256 `04e5fec1…a71f`, `cmp` identik dengan jejak sebelum perubahan. Tes Arcade menyimpan 12 hash per trek dan kendaraan dari jejak sebelum perubahan. Node v24 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** rasa berkendara Formula dengan grip dan rem baru, dan visual. Nilai CL·A, gesekan puncak dan massa adalah estimasi, belum dibandingkan dengan data. Gesekan gabungan (lingkaran gesekan) belum dimodelkan. Traksi tidak dibatasi grip. Rem perangkat keras 33,6 m/s² tidak pernah terpakai karena batas grip lebih rendah pada setiap kecepatan. 200 km/h berada di atas batas kecepatan Formula saat ini (43,1 m/s ≈ 155 km/h), jadi hanya kecepatan awal yang diuji, bukan kecepatan jelajah. AI hanya mengerem saat selisih setir > 66° dan kecepatan > 24 m/s (86 km/h). Aturan itu tidak diubah. Pada uji belok, setir AI diganti dengan setir yang sama untuk pemain, jadi lintasan AI tidak menguji pilihan jalur AI.
- Langkah berikutnya — Uji browser P3-07 dan P3-08 di Formula (rem dari 120 dan 200 km/h, tikungan, dinding). Tinjau estimasi CL·A dan gesekan puncak terhadap data sebelum rilis. P3-09 belum dimulai.

### 27 Desember 2026 · P3-07 · Mobil roda terbuka Formula · Siap ditinjau

- Tujuan dan batas pekerjaan — Satu mobil roda terbuka, `formula-openwheel`, hanya untuk Formula. Arcade tidak melihatnya dan tidak berubah. Kontak dinding diuji ulang tanpa nitro dengan mobil baru. Grip ban dan aero (P3-08) dan menu (P3-06) tidak diubah. Uji visual di browser belum dilakukan, sehingga P3-07 belum dicentang.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-07-openwheel-car` dari `66b2742` (main). Sebelum perubahan tidak ada mobil Formula. Balapan Formula memakai mobil yang dipilih pemain. Jejak Arcade sebelum perubahan (`arcade-trace.cjs`, 900 langkah, 6 trek × 2 kendaraan, 3 AI) menghasilkan SHA-256 `04e5fec1…a71f`. `node scripts/geo/audit-race.cjs` menghasilkan `22ac26da…d260`.
- Dimensi dan massa — **Estimasi, bukan dari berkas model** (tidak ada model di repo). Lebar 2,00 m termasuk ban, panjang 5,60 m, tinggi 0,95 m, sumbu roda 3,60 m, lacak depan 1,60 m dan belakang 1,50 m. Ban depan Ø 0,67 m dan lebar 0,365 m, ban belakang Ø 0,72 m dan lebar 0,47 m. Massa 768 kg adalah batas minimum F1 2026 menurut ingatan, belum diperiksa daring. Kotak tabrakan memakai seluruh amplop (±1,00 m × ±2,80 m). Rumus lama 0,45 × ukuran memberi 0,90 m, sehingga ban keluar hingga 8,5 cm dari kotak. `colliderHalf` baru hanya untuk mobil ini.
- Perubahan dan berkas utama — `packages/shared/src/vehicles.ts`: `FORMULA_VEHICLE`, `FORMULA_WHEELS`, `FORMULA_BODY`. Daftar `VEHICLES` tidak berubah. `raceMode.ts`: `vehicleForMode`. Formula selalu memakai mobil ini, Arcade melempar galat. `RaceEngine.ts`: semua racer Formula memakai mobil ini. ID AI diberi nomor slot, dan nama pembalap diambil dari daftar Arcade. `main.ts`: memanggil `vehicleForMode`, sehingga ghost, audio dan rekor membaca mobil yang dipakai. `spline.ts`, `RapierWorld.ts`, `VehicleController.ts`: parameter `colliderHalf` opsional. `CameraRig.ts`: kamera kokpit memakai `cockpitEye` bila ada. `buildVehicleMesh.ts` dan `buildCockpit.ts`: model dan kokpit baru. `AiRacer.ts` dan `AudioEngine.ts`: entri profil. `scripts/geo/wall-contact.cjs`: parameter `vehicleId` dan `mode`. Rumus metrik tidak berubah. `tests/regression.cjs`: lima tes baru.
- Satu tes lama diubah — P3-05 "playthrough" memuat ghost Formula dengan `bajaj-turbo`. Sekarang balapan Formula memakai mobil Formula, sehingga ghost-nya tersimpan untuk mobil itu. Argumen diganti `formula.player.vehicleId`. Asersi tetap memeriksa ghost untuk mobil yang dipakai balapan.
- Hasil sebelum → sesudah — Arcade: jejak SHA-256 `04e5fec1…a71f` sama sebelum dan sesudah, file identik (`cmp`). Audit identik. Kontak dinding, mobil Formula, aturan Formula, solo, 720 langkah, tanpa nitro, dua pengulangan per sisi (identik bit demi bit):

| Setir | Nitro | Frame kontak >1 cm (run 1 / run 2) | Penetrasi maks (m) (run 1 / run 2) | Simpangan terjauh (m) |
|---|---|---:|---:|---:|
| −1 | mati | 0 / 0 | 0 / 0 | −4,515 / −4,515 |
| +1 | mati | 6 / 6 | 0,038873 / 0,038873 | 9,910 / 9,910 |

  Target P3-03 (≤ 5 cm) terpenuhi dengan 3,9 cm pada +1. Setir −1 tidak menyentuh dinding dalam 9,3 s, dengan pusat mobil sekitar 8 cm dari batas penjepit. Jadi sisi kiri belum diuji dengan kontak. Catatan: skrip P3-01 sampai P3-03 tidak meneruskan mode, sehingga berjalan dengan aturan Arcade di `formula-fiktif`. Default itu tidak berubah, jadi angka lama tetap sama.
- Kokpit dan roda (angka Node) — Mata kamera di (0 m, 0,62 m) pada sumbu mobil. Titik itu di antara batang halo (z −0,20 sampai 0,42 m), di atas dasar tub (0,55 m) dan di bawah puncak halo (0,80 m). Garis pandang ke titik bidik 28 m dan 1,10 m naik 0,98°. Setiap bagian depan berada di bawah garis itu: tub 0,091 m, hidung 0,368 m, sayap depan 0,546 m, sirip samping 0,295 m. Batang depan halo 23,2° di atas horizon, di dalam bingkai 60°. Ujung hidung 6,5° di bawah horizon. Tiang halo memotong tinggi mata di belakang mata, sehingga horizon tidak tertutup. Ban depan dan belakang sampai 0,985 m dari sumbu, dan semua sudut ban masuk kolider membulat (jari-jari 0,16 m). Tes memeriksa juga yaw −180° sampai 180°. Sudut sayap depan keluar 1,1 cm dari sudut kolider membulat dan belum diperbaiki.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 48`, `ℹ pass 48`, `ℹ fail 0` (43 lama, 5 baru). `npm run typecheck`: exit 0 untuk shared, web dan worker. `npm run build`: lulus. `git diff --check` bersih. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** (1) bentuk roda dan bodi, skala serta warna; (2) kokpit dalam kamera bumper, termasuk halo dan setir; (3) dinding dari kamera kejar dan pengemudi; (4) kontak sisi kiri, karena mobil −1 tidak menyentuh dinding; (5) tabrakan antar mobil Formula yang sama; (6) HP. **Risiko lain:** satu mobil untuk semua racer, sehingga pilihan garasi tidak berlaku di Formula. Ghost dan rekor Formula tersimpan untuk mobil Formula. Kecepatan tertinggi (155 km/h) dan grip masih placeholder dari stats, dan P3-08 mengubahnya. `VEHICLES_BY_ID` kini memuat mobil Formula. Worker kini menolak `formula-openwheel` di semua jalur Arcade (`isArcadeVehicleId`: sesi, selesai balapan, room, matchmaking, dan DO), sehingga balapan Arcade tidak bisa menyimpan mobil ini. Worker belum menerima balapan Formula, jadi hasil Formula belum tersimpan di server. Portret memakai wajah pertama. Preferensi lajur AI Formula sama (0 m).
- Langkah berikutnya — Uji browser di atas. Setelah lulus, centang P3-07 dan jalankan `pnpm roadmap:sync`. P3-08 belum dimulai.

### 27 Desember 2026 · P3-06 · Menu mode dan kontrol Formula · Siap ditinjau

- Tujuan dan batas pekerjaan — Menu memilih Arcade atau Formula. Pilihan diteruskan ke pratinjau, mulai, ulang, jeda, lanjut, ghost dan rekor. Tombol dan elemen HUD yang tidak berlaku di Formula disembunyikan. Input yang masih ditahan atau tertunda dibersihkan saat mode berganti dan saat balapan dimulai. Fisika Formula (P3-07), rekor (P3-05), worker dan multiplayer tidak diubah. Uji browser dan sentuh belum dilakukan, sehingga P3-06 belum dicentang.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-06-mode-menu` dari `130e6de` (main). Sebelum perubahan, menu tidak punya pemilih mode, `main.ts` memuat ghost dan rekor sebagai Arcade, dan Formula hanya bisa dimulai lewat kode. Jejak Arcade sebelum perubahan dibuat dengan `arcade-trace.cjs` (scratchpad sesi).
- Keputusan tampilan — **Pemilih Mode hanya muncul di trek yang mengizinkan Formula** (`modesForCircuit`). Trek lain tidak menampilkan pemilih dan selalu Arcade. Tombol dan baris kontrol diturunkan dari `visibleControls(mode)`, yang membaca tabel `MODE_RULES` yang sama dengan filter input, sehingga tidak ada daftar terpisah di UI. Di Formula, tombol NITRO dan ITEM disembunyikan di layar sentuh. Baris di popover Kontrol dan jeda serta hint di HUD mengikuti aturan yang sama. Tombol DRIFT tetap tampil sebagai tahan-untuk-drift karena drift diizinkan Formula. Tap hop tetap ditolak filter, jadi tombol itu tidak mengirim hop. Ini mengikuti tabel, bukan keputusan UI baru. Di HUD, slot item dan bar nitro tidak digambar saat mode menolaknya. HUD Arcade tidak berubah.
- Perubahan dan berkas utama — `packages/shared/src/raceMode.ts`: `modesForCircuit`, `availableMode` dan `visibleControls`. `RaceEngine.ts`: `clearPlayerInput`, dipanggil juga di `beginCountdownFromPreview`. `ProgressionStore.hasGhost` menerima lingkup. `MenuUI.ts`: pilihan mode (hanya untuk sesi, tidak disimpan ke profil; kembali ke Arcade saat trek tidak mengizinkan Formula), pemilih di layar judul dan di pemilih sirkuit, `applyRaceControls`, PB dan ghost per mode. `main.ts`: mode diteruskan ke `syncPreview`, `startRace` dan ulang; `clearInputState` saat mode berganti dan saat mulai; ghost dimuat dengan `{ mode }`; renderer dimuat ulang saat mode berganti. `HudCanvas.ts`: blok bar nitro dipindah ke `drawNitroBar` tanpa perubahan isi dan dilewati saat nitro ditolak; slot item dilewati saat item ditolak; hint memakai `controlHintsFor`. `brum.css`: dua aturan untuk tombol tersembunyi. `tests/regression.cjs`: 4 tes baru.
- Hasil sebelum → sesudah — Arcade: jejak 900 langkah, 6 trek × 2 kendaraan, 3 AI (`arcade-trace.cjs`): SHA-256 sebelum dan sesudah sama, `04e5fec1…a71f`, file identik byte per byte (`cmp`). `node scripts/geo/audit-race.cjs` sebelum dan sesudah identik (SHA-256 `22ac26da…d260`). Kunci Arcade tetap seperti P3-05 (`jakarta-scbd`). Formula di `formula-fiktif` memakai kunci `formula-fiktif|formula|2lap|geo-v2`.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 43`, `ℹ pass 43`, `ℹ fail 0` (39 lama, 4 baru). `npm run typecheck` lulus untuk shared, web dan worker. `npm run build` lulus. Mutasi: menghapus reset input di `beginCountdownFromPreview` membuat tes input gagal, dengan kecepatan 21,1 m/s terbawa dari race sebelumnya. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** (1) pemilih Mode di layar judul dan pemilih sirkuit, serta urutan Arcade → Formula → Arcade dengan keyboard; (2) urutan yang sama dengan sentuhan; (3) potret dan lanskap di HP: tata letak judul dengan grup Mode baru, celah tombol kompak setelah NITRO dan ITEM disembunyikan, dan tombol DRIFT; (4) HUD Formula tanpa slot item, bar nitro dan hint yang dihapus; (5) trek dimuat ulang saat mode berganti di trek yang sama; (6) tombol fisik yang masih ditahan saat mode berganti aktif lagi setelah autorepeat keyboard. **Risiko lain:** papan skor lokal (Ranking) masih menampilkan rekor Arcade. Worker, D1 dan multiplayer belum membawa mode (sesuai batas tugas). Mode tidak disimpan ke profil, jadi reload kembali ke Arcade.
- Langkah berikutnya — Uji browser di atas pada keyboard dan sentuh, potret serta lanskap. Setelah lulus, centang P3-06 di P3 dan jalankan `pnpm roadmap:sync`. Setelah itu P3-07 dapat dimulai.

### 27 Desember 2026 · P3-05 · Rekor dan ghost per mode · Selesai

- Tujuan dan batas pekerjaan — Rekor terbaik, medali, papan lokal dan ghost dipisah menurut mode, trek, geometri dan jumlah lap. Ghost hanya diputar bila kendaraan dan cuaca sama. Arcade tidak berubah: kunci lama tetap, tidak ada data yang dipindah atau dihapus. Koin, XP, misi dan statistik balapan tetap satu untuk semua mode. Formula, menu (P3-06), worker dan multiplayer tidak diubah.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-05-mode-records` dari `66a2038` (main). Sebelum perubahan, kunci rekor adalah ID trek dan ghost `brum-ghost-geo-v2-<trek>`. Skrip `arcade-records.cjs` (di scratchpad sesi, bukan di repo) menjalankan balapan Arcade tetap (bajaj, senja, 3 AI, driver AI) lalu menyimpan lewat `ProgressionStore`: tahap 1 jakarta-scbd (finis 88,733 s, PB baru); tahap 2 surabaya-tunjungan dengan profil tahap 1 dimuat (153,150 s); tahap 3 jakarta-scbd dengan profil tahap 2 dimuat (ghost lama terbaca, 826 frame, tidak ada PB baru).
- Perubahan dan berkas utama — `apps/web/src/storage/ProgressionStore.ts`: fungsi `recordKey(circuitId, { mode, laps, geometry })` dan tipe `RecordScope`. Arcade dengan jumlah lap default dan geo-v2 memakai ID trek polos. Lainnya memakai `trek|mode|Nlap|geometri`. `recordRaceResult` menerima `mode` dan `laps`. `saveGhost` dan `loadGhost` menerima `scope` opsional (default Arcade). Kunci `bestTimesMs`, `bestMedals` dan `localLeaderboard` kini bertipe string. Pemuatan profil menyimpan semua kunci yang tersimpan; sebelumnya kunci yang tidak dikenal dibuang. Ghost hanya dikembalikan bila kendaraan, cuaca, mode dan lap cocok; selain itu tidak ada ghost dan tidak ada rival bertanda. `apps/web/src/main.ts` meneruskan `state.mode` dan `state.totalLaps` ke `recordRaceResult`. `tests/regression.cjs` mendapat 4 tes baru. `docs/roadmap/P3.md` mencentang P3-05. `ROADMAP.md` disinkronkan.
- Hasil sebelum → sesudah — Kunci: Arcade `jakarta-scbd` → `jakarta-scbd` (tidak berubah). Formula `formula-fiktif` (belum ada) → `formula-fiktif|formula|2lap|geo-v2`, ghost `brum-ghost-geo-v2-formula-fiktif|formula|2lap|geo-v2`. Jejak Arcade tiga tahap, SHA-256 seluruh penyimpanan (diurutkan): tahap 1 `2a418603…d479` (45.880 B), tahap 2 `12315c2c…0efc` (125.347 B), tahap 3 `89150445…8fd428` (125.347 B). Sesudah perubahan, ketiga berkas identik byte per byte (`cmp`). `node scripts/geo/audit-race.cjs` identik dengan sebelum (`cmp`).
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 39`, `ℹ pass 39`, `ℹ fail 0` (35 lama, 4 baru). Tes baru mencakup kunci lama, profil dan ghost lama, finis Arcade dan Formula di `formula-fiktif` lalu muat ulang, dan kecocokan kendaraan, cuaca, mode dan lap. Uji mutasi: menghapus mode, lap atau geometri dari kunci membuat 2 tes gagal; membuat semua kunci Formula sama dengan Arcade membuat 4 tes gagal. `npm run typecheck` dan `npm run build` lulus. `git diff --check` bersih. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** localStorage dengan data nyata (tes memakai Map tiruan), menu, dan HP. `main.ts` masih memuat ghost sebagai Arcade karena mode belum dilewatkan dari menu. Formula belum bisa dipilih dari UI, jadi ini tidak mengubah balapan nyata. P3-06 harus meneruskan mode ke `startRace` dan `loadGhost`. **Satu ghost per kunci:** PB baru dari kendaraan lain mengganti ghost lama, dan ghost kendaraan lama tidak lagi tampil. **Konflik data lama:** tidak ditemukan, karena kunci Formula belum pernah dipakai. Kunci worker (`eventCircuit`) dan papan skor D1 belum memisahkan mode. Jejak Arcade hanya mencakup tiga balapan di dua trek.
- Langkah berikutnya — P3-06: hubungkan menu ke mode, teruskan mode ke `startRace` dan `loadGhost` di `main.ts`, lalu uji Arcade → Formula → Arcade di browser dengan profil asli.

### 27 Desember 2026 · P3-04 · Mode balapan Arcade dan Formula · Selesai

- Tujuan dan batas pekerjaan — Kontrak balapan memakai mode `arcade` atau `formula`. Sesi tanpa mode masuk Arcade. Formula hanya aktif di `formula-fiktif`. Aturan penolakan ada di satu tempat dan dipakai untuk input langsung, AI, rute trek dan lalu lintas. Tidak ada tombol menu (P3-06). Rekor, ghost, fisika Formula dan worker/multiplayer tidak diubah.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-04-race-mode` dari `4f1a3fd`. Sebelum perubahan, kontrak tidak punya mode, sehingga tidak ada cara meminta Formula. Dari kode, trek selain Jakarta (termasuk Formula Fiktif) memasang bus dan angkot NPC. Tes baru memeriksa ini secara langsung. Jejak sebelum perubahan dibuat dengan skrip yang sama dengan sesudahnya.
- Perubahan dan berkas utama — `packages/shared/src/raceMode.ts` (baru): tipe `RaceMode`, tabel `MODE_RULES`, `isActionAllowed`, `resolveRaceMode`, `circuitForMode` dan `filterInputForMode`. `contracts.ts` menambah `RaceStartOptions.mode?` dan `RaceRuntimeState.mode`. `RaceEngine.ts` memvalidasi di `startRace` dan `setupPreview`, memakai tampilan trek sesuai mode, dan menyaring input setiap racer sebelum item dipakai. `TrafficAndProps.ts` (`reset` menerima mode) tidak memasang NPC saat lalu lintas ditolak. `AiRacer.ts` menerima mode dan memeriksa nitro, spin serta item sebelum cooldown berjalan. `tests/regression.cjs` mendapat lima tes. `docs/roadmap/P3.md` dan `ROADMAP.md` disinkronkan.
- Penolakan di Formula — **Input langsung dan AI** lewat `filterInputForMode`: hop, drift boost, nitro, spin360, item dan item mundur. Nitro juga kehilangan `nitroHeld`, dan hop di udara kehilangan `hopHeld`. **Rute trek** lewat `circuitForMode`: ramp, boost pad dan kotak item dibuang dari tampilan trek, sehingga fisika, AI dan HUD tidak melihatnya. **Lalu lintas** lewat `reset` dan `circuitForMode`: NPC dan rintangan jalan (polisi tidur, angkot ngetem, pak ogah) tidak dibuat. Penolakan tidak meninggalkan keadaan: nitro tetap 80 dan tidak terkuras, item tetap dipegang, tidak ada proyektil atau jebakan, dan spin tidak mulai.
- Drift di Formula — **Diizinkan.** Hop tahan (`hopHeld`) di tanah memulai dan menahan drift. Lompatan (`hopJustPressed`) dan hop tahan di udara (trik udara) ditolak. `filterInputForMode` menerima status `grounded` untuk ini. Boost drift dan lepas-tombol (`ctx.driftBoostAllowed` di `VehicleController`) tetap ditolak, sehingga drift tidak memberi reserve atau nitro. Tes baru: drift tiga tingkat tercapai di Formula tanpa reserve atau nitro, Arcade tetap memberi reserve saat lepas, dan AI Formula bisa drift.
- Hasil sebelum → sesudah — Jejak Arcade 900 langkah, 6 sirkuit × 2 kendaraan, 3 AI, input seeded (`arcade-trace.cjs`, skrip di scratchpad; tidak memberi input spin, item, drift boost atau hop tahan). SHA-256 sebelum dan sesudah sama, `04e5fec1…a71f`, dan file identik byte per byte. `node scripts/geo/audit-race.cjs` identik dengan sebelum (tabel kontak dan penetrasi tidak berubah). Catatan: angka `6e2abb23…23ce` pada entri awal tidak dapat direproduksi dan sudah dihapus dari catatan ini.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 35`, `ℹ pass 35`, `ℹ fail 0` (29 lama, 6 baru). Untuk perubahan drift, jejak Arcade sebelum dan sesudah sama, SHA-256 `04e5fec1a324278c61385a670c1bd65ff8bd05aa5b48d0e76c3724e2dc21a71f`. Varian dengan hop tahan (`arcade-trace-hold.cjs`, salinan skrip dengan `hopHeld` berdenyut) juga sama, `70727dfd606bca0bbb467cedc2f5b29e379af285b65165dd67d5001382514262`. `audit-race.cjs` identik. `npm run typecheck` lulus untuk shared, web dan worker. `npm run build` lulus. `git diff --check` bersih. Uji mutasi: tanpa filter input, tes input langsung dan tes AI gagal (AI menghasilkan 3754 tick sedang drift). Tanpa gerbang lalu lintas, tes input langsung gagal. Pengujian di Windows, hanya di Node.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser:** menu, kamera, HP dan sentuhan. Formula belum bisa dipilih dari UI, jadi tidak ada jalur balapan Formula di browser. **Drift Formula memakai model drift arcade**, bukan model grip ban seperti di audit. **Tabrakan dapat menerbangkan AI Formula:** takedown SLAM (relatif ≥10,5 m/s, jarak ≤2,4 m, massa lebih berat) memberi vy 7,5. Aturan ini sama di Arcade dan tidak ada di daftar penolakan, jadi tidak diubah. Props tidak dihitung sebagai lalu lintas. Nitro dari props, slipstream dan rambu masih bertambah di Formula, tetapi aktivasinya ditolak. CTR start boost saat hitung mundur tidak diatur karena tidak ada di daftar. Worker (`race_sessions`, matchmaking, RaceRoomDO) belum membawa mode, sehingga sesi multiplayer tetap tanpa mode. Tokens tidak diubah (Formula tidak punya token).
- Langkah berikutnya — P3-05: pisahkan rekor dan ghost per mode. Sebelum P3-06, putuskan apakah takedown SLAM boleh di Formula, lalu uji drift dan Formula di browser setelah menu tersedia.

### 27 Desember 2026 · P3-03 · Batas pengendali sesuai sasis · Selesai

- Tujuan dan batas pekerjaan — Batas pusat kendaraan di Formula Fiktif kini memperhitungkan lebar, panjang dan yaw sasis, sehingga sasis tidak lagi menembus dinding. Collider Rapier dan batas pengendali memakai satu definisi kotak sasis. Arcade tidak berubah. Uji kamera, rasa berkendara dan HP belum dikerjakan. P3-04 belum dimulai.
- Revisi awal dan cara reproduksi — Commit `13351eb` (P3-02), cabang `feat/p3-03-chassis-clamp`. `node scripts/geo/audit-race.cjs` dari akar repo: Rapier aktif, LCGC solo, senja, gas penuh, 720 langkah pada 60 Hz. Sebelum perubahan, penetrasi audit sama dengan dukungan sasis dikurangi 0,15 m: sudut 24° memberi 1,44 − 0,15 = 1,29 m, sudut 64° memberi 1,91 − 0,15 = 1,76 m. LCGC berukuran 1,88 × 3,95 m, jadi setengah lebar 0,846 m, setengah panjang 1,778 m, radius 0,16 m.
- Penyebab yang dikonfirmasi — Pengendali membatasi **pusat** kendaraan pada muka dikurangi 0,15 m tanpa suku sasis. Saat mobil berputar, sisi panjang kotak menjangkau dinding dan melewati batas itu. Penetrasi naik mengikuti dukungan pada yaw relatif terhadap jalan. Dalam balapan solo, posisi Rapier ditimpa dari pengendali setiap langkah dan hasil Rapier hanya dibaca untuk kecepatan saat ada lawan dalam 4,5 m, jadi dinding Rapier tidak menahan mobil. Penahan sebenarnya adalah pengendali.
- Yang disingkirkan — (1) Bentuk collider: setengah ukuran dan radius Rapier cocok dengan rumus ke 3·10⁻⁸ m pada seluruh putaran yaw, dan dinding tetap di 8,80 m. (2) Radius membulat: sudah termasuk dalam dukungan 0,16 m, bukan sebab. (3) Nitro: tetap hanya 0,03 m (P3-02). (4) Kemudi nol: mobil menyimpang ke kiri karena lurus pertama menikung sekitar 6,5° dalam 120 m. Itu menyebabkan sentuhan sekitar 3,5 s, tetapi penetrasi besar terjadi karena yaw saat menempel, bukan karena simpangan itu sendiri.
- Perubahan dan berkas utama — `packages/shared/src/spline.ts` menambah `chassisBox` (setengah ukuran dan radius), `chassisLateralSupport(size, angle)`, dan `centreLimitInset(circuit, lateralSupport)`. Formula memakai muka dikurangi dukungan. Arcade tetap 0,65 m dan mengabaikan argumen. Konstanta `CENTRE_CLEARANCE_M` dihapus. `VehicleController` memakai batas itu dengan yaw saat klem. `RapierWorld` membangun collider dari `chassisBox` yang sama, nilainya tidak berubah. `scripts/geo/wall-contact.cjs` memanggil `chassisLateralSupport` lewat `wallOverlap`. Rumusnya identik secara aljabar, jadi metrik tidak berubah. `tests/regression.cjs` mendapat lima tes baru. **Satu assertion lama diubah:** `centreLimitInset(formula)` dulu harus 0,65 (muka 0,8 dikurangi 0,15 placeholder yang disebut P3-02 akan diganti P3-03). Sekarang diuji sebagai muka dikurangi dukungan (`centreLimitInset(formula, 0,5) = 0,3`). Nilai Arcade tidak berubah.
- Hasil sebelum → sesudah — Dua pengulangan tiap sisi, angka mentah. Pengulangan 1 dan 2 identik di kedua pihak (`diff` kosong). Angka sebelum sama dengan entri P3-02 di bawah.

| Setir | Nitro | Frame kontak >1 cm (run 1 / run 2) | Penetrasi maks (m) (run 1 / run 2) | Simpangan terjauh (m) |
|---|---|---:|---:|---:|
| −1 | mati | 354 / 354 → 0 / 0 | 1,300278 / 1,300278 → 0 / 0 | −5,450051 → −4,708759 |
| −1 | hidup | 364 / 364 → 0 / 0 | 1,266821 / 1,266821 → 0 / 0 | −5,450051 → −4,720116 |
| +1 | mati | 152 / 152 → 0 / 0 | 1,764331 / 1,764331 → 5,6·10⁻⁸ / 5,6·10⁻⁸ | 9,506399 → 8,658400 |
| +1 | hidup | 169 / 169 → 0 / 0 | 1,766575 / 1,766575 → 0,000284 / 0,000284 | 7,619302 → 7,433078 |

  Frame kontak sekarang nol karena klem mencegah penetrasi di atas 1 cm, bukan karena tidak ada sentuhan. Frame yang menempel (penetrasi di sekitar nol) tetap ada. Simpangan berubah karena pusat mobil ditahan lebih dalam saat yaw besar. Kecepatan (m/s) pada 6 s / 8 s / 9,3 s, sebelum → sesudah, satu jalur uji dengan gas penuh: −1 mati 2,4 / 2,4 / 2,4 → 2,4 / 2,4 / 2,4; −1 hidup 2,4 / 2,4 / 2,4 → sama; +1 mati 23,4 / 12,0 / 1,5 → 22,3 / 11,0 / 19,6; +1 hidup 22,2 / 12,0 / 1,6 → 21,4 / 11,0 / 19,6. Mobil +1 yang sebelumnya tertahan di dinding pada 9,3 s kini melaju lagi. Tes regresi tanpa gas tidak menunjukkan kenaikan kecepatan.
- Arcade tidak berubah — Jejak pengendali enam sirkuit Arcade × dua kendaraan (LCGC dan bajaj), 900 langkah, tiga AI, dengan input tetap dan `Math.random` diganti generator bersemai karena item memakai acaknya. Berkas JSON sebelum dan sesudah **identik byte per byte** (SHA-256 awal `04e5fec1…`). Penangkapan collider Rapier dan bagian visual pembatas untuk enam sirkuit Arcade juga identik byte per byte.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 29`, `ℹ pass 29`, `ℹ fail 0` (24 lama, 5 baru). `npm run typecheck` lulus untuk shared, web dan worker. `npm run build` lulus. Mutasi: mengembalikan batas lama membuat empat tes P3-01 gagal dengan penetrasi 1,30 m, tes gesekan sejajar gagal 0,76 m, tes lawan gagal 0,78 m, dan tes reset gagal. Tes collider tetap lulus karena tidak bergantung pada pengendali. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji di browser: rasa berkendara saat menempel dinding, kamera kejar dan pengemudi, serta HP.** Angka penetrasi adalah estimasi geometri, bukan kedalaman kontak solver. Karena klem sekarang memakai rumus yang sama, pengukuran audit kurang independen dari kode; bukti independennya adalah tes collider Rapier. Saat yaw besar, batas pusat lebih dalam, sehingga pemangkasan kecepatan oleh kontak dinding bisa lebih sering. Ini belum diukur terpisah. Mobil −1 yang menempel kiri tetap melambat ke sekitar 2,4 m/s, sama seperti sebelum perubahan. Itu urusan P3-08. Celah panel belum diputuskan (P3-02).
- Langkah berikutnya — Uji di browser: mobil menempel dinding kiri dan kanan dengan dan tanpa lawan, kecepatan terhadap lintasan lama, serta kamera kejar dan pengemudi (P3-02 dan P3-03). P3-04 dimulai setelah itu.

### 27 Desember 2026 · P3-02 · Muka dalam dinding dari sampel yang sama · Siap ditinjau

- Tujuan dan batas pekerjaan — Satu definisi muka dalam dinding Formula Fiktif untuk Rapier, panel pembatas dan batas pengendali. Arcade tidak berubah. Kontak dinding (P3-03) dan uji kamera di browser tidak dikerjakan.
- Revisi awal dan cara reproduksi — Cabang `feat/p3-02-wall-face` dari `9659500`. Sebelum perubahan: Rapier 8,80 m (halfWidth + 0,8), batas pengendali 8,65 m (halfWidth + 0,65), panel 9,38 m (konstanta). Celah 0,58 m antara panel dan dinding fisik. Pembanding: `node scripts/geo/audit-race.cjs` dan penangkapan geometri semua trek (koleksi Rapier dan panel) dari `HEAD` serta pohon kerja.
- Perubahan dan berkas utama — `packages/shared/src/spline.ts` menambah `guardrailInset`, `centreLimitInset`, `guardrailSegments` dan `GUARDRAIL_STEP_M`. `types.ts` dan `formula-fiktif.ts` menambah `wallFaceInset: 0.8`; trek lain tidak memakainya dan tetap memakai nilai lama. `RapierWorld.buildTrack` membangun dinding Formula dengan titik tiap 4 m (1.328 per sisi, sebelumnya 480). `trackside.ts` (`barrierLateral`) meletakkan panel dengan muka dalam pada muka dinding. `VehicleController` memakai `centreLimitInset`. `scripts/geo/wall-contact.cjs` membaca muka yang sama. `tests/regression.cjs` mendapat satu tes untuk Formula dan nilai Arcade.
- Hasil sebelum → sesudah — Audit empat kasus tidak berubah sampai angka mentah (frame kontak, penetrasi, simpangan, frame nitro):

| Setir | Nitro | Frame kontak | Penetrasi maks (m) | Simpangan terjauh (m) |
|---|---|---:|---:|---:|
| −1 | mati | 354 → 354 | 1,300278 → 1,300278 | −5,45 → −5,45 |
| −1 | hidup | 364 → 364 | 1,266821 → 1,266821 | −5,45 → −5,45 |
| +1 | mati | 152 → 152 | 1,764331 → 1,764331 | 9,51 → 9,51 |
| +1 | hidup | 169 → 169 | 1,766575 → 1,766575 | 7,62 → 7,62 |

  Penyebabnya: penetrasi dan simpangan ditentukan oleh batas pengendali 8,65 m, yang tidak berubah. Sisi dinding fisik di 8,80 m juga tidak berubah. Dinding yang lebih rapat tidak mengubah lintasan pada empat kasus ini, jadi angka 1,3 sampai 1,77 m tetap dan belum menjadi bukti perbaikan. Penyebab tetap ada untuk P3-03.

  Geometri Formula (dari skrip Node, bukan dari browser):

| Ukuran | Sebelum | Sesudah |
|---|---|---|
| Titik dinding fisik per sisi | 480 (≈11 m) | 1.328 (4 m, sama dengan panel) |
| Selisih titik tengah tali terhadap muka 8,80 m, terburuk (tikungan ≈ 61,6 m) | −262 mm (s ≈ 2.506 m) | −74 mm (s ≈ 2.509 m) |
| Rata-rata selisih tali | 47 mm | 6,5 mm |
| Pusat panel dari garis tengah | 9,31–9,44 m | 8,86–8,99 m (muka dalam 8,80 m) |
| Jumlah panel kiri / kanan | 1.060 / 1.086 | 1.060 / 1.086 (posisi sama; satu panel bergeser 1 m karena pembulatan) |
| Tutupan panel per sisi | 80,7 % / 80,9 % | 80,7 % / 80,9 % |

  Arcade: penangkapan Rapier (kolider trimesh 960 titik dan 14 titik, roundCuboid) dan bagian visual (`Kit.box`, atribut posisi) untuk enam trek identik byte per byte. Penangkapan sebelum perubahan diulang dan hasilnya sama, lalu dibandingkan dengan hasil sesudah perubahan.

- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 24`, `ℹ pass 24`, `ℹ fail 0` (23 lama dan 1 baru). Tes baru gagal bila dinding Rapier kembali ke 480 titik atau panel kembali ke 9,38 m (diuji dengan dua mutasi). `npm run typecheck` dan `npm run build` lulus. `git diff --check` bersih. Node v24.11.1 di Windows.
- Belum diuji, risiko atau hambatan — **Belum diuji: kamera kejar dan pengemudi tanpa celah** (perlu browser). Tutupan panel 81 % per sisi tidak berubah dan belum diputuskan apakah celah boleh tetap. Celah itu berasal dari aturan tata letak (setiap 16 panel dua dilewati; warung di sisi; zona start/finish). Sekitar 95 dari 115 celah kanan dan 94 dari 112 celah kiri berukuran 8 m. Celah finis sekitar 8 m tiap sisi. Ini tidak dikoreksi. Sasis masih menembus dinding (penetrasi 1,3–1,8 m) karena batas pengendali 8,65 m belum dikoreksi (P3-03). Chord 4 m masih menyimpang hingga 74 mm di tikungan terketat. Belum diuji di HP dan FPS.
- Langkah berikutnya — Uji kamera kejar dan pengemudi di browser untuk Formula Fiktif, lalu centang P3-02 jika tidak ada celah yang mengganggu. Setelah itu P3-03 mengganti batas pengendali 8,65 m dengan jarak sasis dan arah. Keputusan celah panel perlu diambil sebelum P3-03.

### 27 Desember 2026 · P3-01 · Pengukuran kontak dinding · Selesai

- Tujuan dan batas pekerjaan — Memisahkan pengukuran kontak dinding dari audit peta dan mencatat empat kasus Formula Fiktif (setir −1 dan +1, nitro mati dan hidup) dalam dua pengulangan. Gameplay tidak diubah. Kontak dinding belum diperbaiki (P3-03).
- Revisi awal dan cara reproduksi — Commit `a0e11fc`. `node scripts/geo/audit-race.cjs` dari akar repo dengan Rapier aktif, LCGC solo, senja, gas penuh, 720 langkah pada 60 Hz (162 langkah hitung mundur, 2,70 s, lalu 558 langkah balapan, 9,30 s). Nitro ditekan pada 2,000 s balap selama 0,3 s. Setir mulai pada 4,000 s balap. Hasilnya sama dengan [audit awal](docs/AUDIT-MODE-BALAP.md).
- Perubahan dan berkas utama — `scripts/geo/wall-contact.cjs` (baru: pengukuran per kasus dan `checkWallContact`). `scripts/geo/audit-race.cjs` kini hanya memuat audit peta dan memanggil helper. `tests/regression.cjs` mendapat satu tes untuk penolakan dan pemeriksaan sisi. `docs/roadmap/P3.md` mencentang P3-01. `ROADMAP.md` disinkronkan.
- Hasil sebelum → sesudah — Angka tidak berubah. Skrip lama dan baru sama-sama memberi frame kontak 354, 364, 152, 169 dan penetrasi maksimum 1,30, 1,27, 1,76, 1,77 m. Tabel dua pengulangan:

| Setir | Nitro | Tekan nitro (s balap) | Aktif nitro (s balap) | Frame kontak run 1 / run 2 | Penetrasi maks run 1 / run 2 (m) | Simpangan terjauh dari start (m) |
|---|---|---:|---:|---:|---:|---:|
| −1 | mati | — | — | 354 / 354 | 1,30 / 1,30 | −5,45 |
| −1 | hidup | 2,000 | 2,017 | 364 / 364 | 1,27 / 1,27 | −5,45 |
| +1 | mati | — | — | 152 / 152 | 1,76 / 1,76 | +9,51 |
| +1 | hidup | 2,000 | 2,017 | 169 / 169 | 1,77 / 1,77 | +7,62 |

  Semua kasus mulai di lateral −3,20 m. Kedua pengulangan menghasilkan keluaran yang identik (`diff` kosong). Rapier aktif di keempat kasus. Penetrasi adalah estimasi geometri kotak sasis terhadap dinding Rapier, bukan kedalaman kontak dari solver.
- Selisih antarkasus — Tanpa setir, mobil bergeser ke kiri sekitar 5 m dalam 3 s, dari lateral −3,2 m ke sekitar −8,2 m. Dinding kiri tersentuh sekitar 3,5 s, sebelum setir bekerja. Setir −1 menahan mobil di dinding kiri dengan yaw 17–24°, dan puncak 1,30 m terjadi pada 4,37 s saat yaw 24°. Setir +1 memutar roda ke dinding, lalu mobil berputar (yaw sampai sekitar −253° pada tahap awal). Puncak 1,76 m terjadi pada 6,37 s saat yaw 64° di dinding kiri, bukan kanan. Mobil sempat mencapai sisi kanan (lateral +6,2 m, sekitar 5,5 s) saat berputar. Penetrasi estimasi tumbuh mengikuti |sin yaw| relatif terhadap arah jalan, jadi selisih −1 dan +1 mencerminkan sudut mobil saat menempel di dinding. Nitro aktif 17 ms setelah ditekan dan mengubah puncak paling banyak 0,03 m. Nitro bukan penyebab kontak di sini. Penyebab pergeseran ke kiri saat setir nol belum diselidiki.
- Pemeriksaan dan lingkungan — `npm test`: `ℹ tests 23`, `ℹ pass 23`, `ℹ fail 0` (22 tes lama dan 1 baru). `npm run typecheck` lulus untuk shared, web dan worker. `npm run build` lulus. Node v24.11.1 di Windows, pemeriksaan dijalankan di Node saja.
- Belum diuji, risiko atau hambatan — Browser dan HP belum diuji, termasuk kamera, kontrol sentuh dan FPS. Pengukuran hanya untuk Formula Fiktif, LCGC, senja, dan satu posisi grid. Tes baru menguji logika penolakan dengan data sintetis, bukan fisika. Dua pengulangan dijalankan pada satu mesin.
- Langkah berikutnya — P3-02. Gunakan tabel di atas sebagai dasar pembanding untuk P3-03.

### 27 Desember 2026 · Dokumentasi pengembang · Selesai

Panduan kerja, urutan tugas Formula dan studi rute gabungan tersedia di [roadmap aktif](ROADMAP.md). Pemeriksaan lokal pada Node 24.11.1 dan pnpm 12.31.0 menghasilkan 22/22 tes lulus, typecheck dan build lulus. Tidak ada perubahan gameplay, pengujian browser atau HP baru, maupun deployment pada tahap ini.

### 27 Desember 2026 · Rilis web terakhir yang tercatat

[Brum di Cloudflare](https://brum-web.dicky-suryananda.workers.dev) dirilis dari commit `7a8ae05` ke Worker statis `brum-web` versi `89466cc5-333a-4da6-828b-d0941d0c2953`. Saat rilis, HTML, JS dan CSS merespons 200 dan SHA-256 JS cocok dengan build lokal. Backend dan D1 tidak berubah.

## Catatan sebelumnya

Catatan berikut merekam kondisi pada waktu masing-masing pengujian. Gunakan tabel teratas untuk menentukan tugas berikutnya.

## 27 Desember 2026 · audit mode balap

[Audit Arcade dan Formula](docs/AUDIT-MODE-BALAP.md) mereproduksi penetrasi bodi di kedua sisi Formula Fiktif dengan Rapier aktif. Skrip `node scripts/geo/audit-race.cjs` juga mengukur celah antarlintasan dan memeriksa pemicu rambu. Tes regresi 22/22, typecheck dan build lulus. Temuan serta usulan dua trek gabungan masuk [P3](docs/roadmap/P3.md). Gameplay, peta dan rekor belum diubah.

## 27 Desember 2026 · lintasan Formula fiktif

Lintasan `formula-fiktif` (Formula Fiktif, 5,31 km, dua lap) memakai geometri studi Formula dan tidak memakai data OSM. Lintasan ini masuk daftar sirkuit dengan rekor `geo-v2/formula-fiktif` sendiri. Lurusan 1,23 km dan 1,08 km, radius tikungan terkecil 72,78 m. Tes baru memeriksa titik rem dari tuning bajaj (jarak 6 sampai 11 m, karena rem bajaj sekitar 34 m/s²), jalur salip, dan pemisahan rekor. Simulasi AI menyelesaikan dua lap dalam 273 s, sehingga batas waktu tes balapan dinaikkan dari 240 s ke 400 s. Tidak ada aset khusus: langit dan kartu masih memakai Surabaya. Tidak dijalankan di browser dan tidak diukur FPS. Lihat [P3](docs/roadmap/P3.md).

## 27 Desember 2026 · implementasi riset Opus

Kualitas otomatis kini memeriksa hasilnya: penurunan dibatalkan bila FPS naik kurang dari 6%, lalu tier ditahan 120 detik. Jeda, tab tersembunyi dan pemanasan shader tiga detik tidak lagi menurunkan resolusi. Logika ini ada di `TierGovernor` (resolution.ts) dan diuji. Kontrol HP punya opsi **setir analog**: jari yang mendarat di zona kiri menjadi titik netral, dan geseran dari sana mengatur belokan (kurva di `relativeSteer`, diuji). Setting ini mati secara default. Jejak dan asap ban tidak dibuat saat roda belakang terangkat oleh pengereman motor. Tes, typecheck dan enam lap AI lulus. Pengukuran FPS di HP fisik, perbandingan setir analog dengan tombol, serta arah kamera saat drift belum diuji.

## 27 Desember 2026 · riset Monaco Opus

[Catatan demo, pengukuran simulasi dan sumber Opus](docs/RISET-MONACO-OPUS.md) mencakup kontrol sentuh, kamera, kualitas adaptif, kontak roda dan dua zona pengereman. Simulasi halaman menyelesaikan satu lap dengan bantuan penuh dalam 79,40 detik di P4. Hasil ini berasal dari input terkontrol tanpa render, sehingga perbandingan visual tiga kamera tetap terbuka. Usulan uji berikutnya ada di [P1](docs/roadmap/P1.md) dan [P3](docs/roadmap/P3.md). Tidak ada perubahan gameplay dalam tahap riset.

## 27 Desember 2026 · audit HP dan fisika

Pratinjau menu yang dibatasi 30 FPS ikut memicu penurunan resolusi otomatis sampai 360p. Adaptasi kini hanya berjalan saat balapan. Batas piksel memperhitungkan sisi pendek dan luas layar. Mode ringkas menampilkan lima tombol tetap dan ITEM saat tersedia. Pengaturan lengkap dan reset ada di jeda.

Octree menyaring kotak item, token dan rintangan berdasarkan frustum serta jarak 180 m sebelum animasi. Grid 16 m menyaring tabrakan dengan rintangan statis sambil mempertahankan urutan pemeriksaan. Jejak ban mengikuti posisi roda belakang pemain. Asap memakai integrasi kerapatan bola pada billboard, kertas memakai gravitasi dan hambatan udara. Ada batas 192 segmen jejak, 48 kepulan dan 12 kertas. Blur radial diperingan. Motor menukik saat direm dan boks ojol memakai pegas teredam secara visual. Model kontak ban dan rekor tetap sama.

Typecheck, build dan 15 tes lulus, termasuk dua lap AI di enam sirkuit. Lihat [P1](docs/roadmap/P1.md) untuk uji browser dan [P3](docs/roadmap/P3.md) untuk audit enam lintasan dan studi Formula 5,31 km.

## 27 Desember 2026 · tiga lintasan baru

Malang Kayutangan (2,39 km), Jalan Veteran–kampus UB (3,30 km) dan Jogja Malioboro (3,22 km) ditambahkan dari data OSM, masing-masing dengan landmark, palet, kartu dan papan peringkat lokal. Kota Malang dan Yogyakarta tidak masuk tim City Wars; kendaraan dan item mengikuti set Surabaya.

Poles visual: SIOLA dan Hotel Majapahit bersiluet sendiri, bagian belakang kendaraan dan pengendara dibangun ulang, barisan penonton dan tribun di sisi lintasan, pantulan lampu di aspal saat hujan, warna ruko lebih beragam. Pohon dan tiang yang berdiri di tengah jalan (Bundaran UB, tikungan tajam) dihilangkan. Papan toko kini instanced (tekstur Malioboro turun dari 246 ke 81) dan geometri dipecah per petak agar bisa di-cull; segitiga per frame turun sekitar 20–60%. Rintangan dan token di atas 180 m disembunyikan, sehingga draw call turun dari 630–810 menjadi 460–540 pada titik yang diukur.

Kamera bumper kini menjadi pandangan pengemudi: stang untuk ojol, matic dan bajaj, dasbor serta setir untuk mobil. Kebocoran geometry saat ganti sirkuit (bertambah sekitar 550 per putaran enam sirkuit, sudah ada sebelumnya) diperbaiki. Medali Malioboro dikalibrasi agar setara dengan sirkuit lain. Tes, typecheck dan build lulus, dan keenam sirkuit diselesaikan AI di browser lokal sampai layar hasil.

Monaco Astra dijalankan lokal (dibundel dari sumbernya tanpa menjalankan skrip repo, jaringan luar diblokir) dan difoto di tiga titik dari tiga kamera, lalu dibandingkan dengan kamera pengemudi, kejar dan sinematik Brum pada cuaca siang. Dari situ pilar kokpit mobil dan bajaj dirampingkan dan digeser ke tepi agar arah tikungan terlihat, dan cakrawala Malang serta Jogja mendapat siluet gunung (Arjuno, Semeru, Kawi, Tengger; Merapi, Merbabu, Menoreh) dengan posisi dan tinggi perkiraan. Papan toko Malioboro memakai nama fiktif; nama OSM tetap dipakai sebagai kunci pencocokan bangunan tetapi tidak tampil di layar. Kotak item di HP potret dan spion kokpit mobil digeser agar tidak bertumpuk. Rute API mulai, selesai dan papan peringkat untuk tiga lintasan baru diperiksa di Node dengan tiruan D1 (bukan runtime Cloudflare); lap mustahil ditolak. Hasil per versi ada di [P1](docs/roadmap/P1.md). Waktu frame pada HP fisik belum diukur.

## 27 Desember 2026

Acuan visual Monaco ditetapkan langsung ke [Astra dan Opus di GitHub](docs/roadmap/P1.md). Bundaran HI kini memiliki air mancur, patung dan Hotel Indonesia Kempinski. Kamera mengarah ke belokan dan penempatan ramp serta boost mengikuti kelurusan jalan. Detail kendaraan dan skyline masih di bawah kedua acuan. Tujuh tes, typecheck dan build lulus. Uji browser lokal dengan AI dipercepat finis kedua dari delapan di HI dalam 84,250 detik (44,883 + 39,367). Layar hasil mengonfirmasi PB dan ghost.

## 26 Desember 2026

Fokus saat ini adalah tampilan geografis dan stabilitas balapan solo di web. Lihat [roadmap](ROADMAP.md), [audit](docs/AUDIT-BRUM-MALANG.md) dan [metode pemetaan](scripts/geo/README.md). Dokumen lama di docs/ROADMAP.md menjelaskan versi arcade sebelum migrasi.

## Verifikasi

Jalankan pnpm roadmap, pnpm test, pnpm typecheck dan pnpm build. Periksa startup, mulai, rem, reset dan hasil balap. Pisahkan hasil pengujian mesin dari pengujian di perangkat.

## Infrastruktur

Web memakai apps/web/dist. Konfigurasi backend masih memuat ID D1 contoh. Jangan menganggap klasemen lokal tersinkron ke server.

## Hasil sesi

Enam tes regresi, typecheck dan build lolos. Dua lap browser dengan input AI dipercepat dan tujuh rival menghasilkan SCBD 83,350 detik serta Tunjungan 152,083 detik. Keduanya finis posisi kedua dan menyimpan ghost. Ini bukan pengukuran FPS perangkat fisik. Detail fasad dan pepohonan sudah diperbarui. Perbandingan visual dengan Monaco masih terbuka.

## Rilis web solo 26 Desember

[Brum di Cloudflare](https://brum-web.dicky-suryananda.workers.dev) memakai commit `91e2428` dan Worker statis `brum-web` versi `9faef392-5075-4344-a08e-93033a19d78f`. Halaman, JS, Rapier dan gambar langit merespons HTTP 200. Grid start SCBD tampil di browser produksi. Dua lap penuh diuji secara lokal. Tidak ada migrasi D1 produksi atau deployment backend pada rilis ini.

## Rilis web solo 27 Desember

[Brum](https://brum-web.dicky-suryananda.workers.dev) memakai c58774f pada brum-web versi 56253cb4-99ab-443b-b31f-7dbb723093e2. HTML dan JS merespons 200 setelah propagasi. SHA256 JS sama dengan build lokal. Backend tidak dirilis.

## Revisi arsitektur HI · 27 Desember

Sayap Hotel Indonesia mengikuti warna dan proporsi foto Kempinski. Mandarin Oriental, Grand Hyatt dan Wisma Nusantara mendapat volume khusus dengan dimensi perkiraan. Kamera kejar diperiksa di Sudirman. AI browser lokal finis 7/8 dalam 102,433 detik dan menyimpan ghost. Tujuh tes, typecheck dan build lulus. Perbandingan tiga kamera dan pengukuran HP masih terbuka.

## Detail jalan · 27 Desember

Kanopi bertekstur, pagar, etalase, drainase, cahaya dan panel kendaraan diperbarui. AI browser lokal HI finis 4/8 dengan 49,100 + 43,800 detik dan ghost tersimpan. Tujuh tes, typecheck dan build lulus. Detail kendaraan dan bangunan masih di bawah acuan NYELIP! dan Monaco.

## Etalase dan verifikasi Tunjungan · 27 Desember

Satu atlas memuat rak toko, lobi, pintu gulung dan kedai kopi untuk fasad di sepanjang lintasan. Kamera kejar diperiksa di SIOLA. AI di browser lokal finis 6/8 dalam 161,350 detik (80,900 + 80,450) dan menyimpan ghost. Tujuh tes, typecheck serta build lulus. P1 kini 7/12 setelah rincian target visual diperluas. Prioritas berikutnya adalah bentuk SIOLA dan Hotel Majapahit.
