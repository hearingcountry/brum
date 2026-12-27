# Audit Arcade dan Formula · 27 Desember 2026

Versi yang diperiksa `13e09f2`. Jalankan `node scripts/geo/audit-race.cjs` dari akar repo. Pengukuran dilakukan di Node. Tampilan kamera, kontrol di HP dan FPS belum diuji ulang.

## Yang sudah berjalan

Semua 22 tes regresi lulus. Di tujuh sirkuit, AI mengemudikan bajaj dua lap bersama tujuh lawan. Waktu finis sama dengan jumlah waktu lap dan waktu frame terakhir ghost. Formula Fiktif memiliki dua lurusan lebih dari 1 km dan tidak menempatkan ramp, pad, token, kotak item atau hazard. Ini tempat yang baik untuk menguji aturan Formula sebelum mengubah rute kota.

## Prioritas pertama · kontak dinding

Uji LCGC solo, senja, Rapier aktif, 720 langkah 60 Hz termasuk hitung mundur. Gas penuh, setir penuh mulai detik keempat balapan. Pada percobaan dengan nitro, tombol ditekan pada detik kedua selama 0,3 detik. Ukur proyeksi kotak sasis bersudut membulat menurut yaw terhadap bidang lokal dinding Rapier. Nilai ini estimasi geometri, bukan kedalaman kontak yang dilaporkan solver atau ukuran mesh visual.

| Input setir | Penetrasi maksimum tanpa nitro | Dengan nitro |
|---|---:|---:|
| −1 | 1,30 m | 1,27 m |
| +1 | 1,76 m | 1,77 m |

- [VehicleController](../apps/web/src/engine/VehicleController.ts) membatasi pusat kendaraan pada 8,65 m dari garis tengah. [RapierWorld](../apps/web/src/engine/RapierWorld.ts) memasang dinding pada 8,80 m. Sisa 15 cm tidak cukup untuk setengah lebar mobil, apalagi saat berputar.
- [RaceEngine](../apps/web/src/engine/RaceEngine.ts) hanya mencampur perubahan kecepatan Rapier jika lawan berada dalam radius horizontal 4,5 m dan beda tinggi maksimal 2,4 m. Uji solo melewatkan koreksi ini. Perlu uji berpasangan untuk mengisolasi pengaruh lawan.
- [Trackside](../apps/web/src/render/tracks/trackside.ts) menempatkan pusat panel pada 9,38 m dan sengaja menyisakan celah untuk dekorasi kota. Dinding fisik tetap ada di celah.

Untuk Formula, bentuk dua dinding menerus dari sampel tepi yang sama sampai sambungan finis. Pakai muka dalam dinding untuk render dan kontak. Hitung ruang sasis sesuai orientasi, hilangkan komponen kecepatan yang menembus dinding, lalu uji gesekan sejajar dan tumbukan frontal secara terpisah. Hindari koreksi ganda dari solver dan pengendali. Usulan syarat lulus awal adalah penetrasi maksimal 5 cm di kedua sisi, tanpa lonjakan kecepatan, termasuk saat disalip, di tikungan dan setelah reset. Pertahankan panel dekoratif Arcade.

## Pilihan sebelum balapan

**Arcade** tetap menjadi pilihan awal dengan kendaraan kota, drift, nitro, item dan lintasan pendek. **Formula** dimulai di Formula Fiktif dengan mobil roda terbuka setara untuk semua peserta, gas, rem, setir, grip dan gaya tekan sesuai kecepatan. Hilangkan hop, spin, drift boost, nitro, item dan lalu lintas dari simulasi, input AI, kontrol sentuh serta HUD. Tampilkan selisih sektor, posisi dan waktu lap. Uji perpindahan mode dua arah agar aturan tidak tertinggal.

Saat ini Formula Fiktif adalah pilihan sirkuit. Nitro berhasil diaktifkan dalam kedua uji dengan tombol nitro. [Pemicu papan 100/50 m](../apps/web/src/render/tracks/buildGeographicCity.ts) mencari hasil kali titik arah jalan ≤ 0,83 sepanjang 36 m. Minimum di Formula Fiktif 0,8793 sehingga pemicu ini tidak pernah aktif. Tentukan zona pengereman dari kecepatan masuk dan target tikungan mobil baru. Tes titik rem bajaj belum memvalidasi rambu.

[ProgressionStore](../apps/web/src/storage/ProgressionStore.ts) membandingkan rekor berdasarkan ID sirkuit. Sebelum satu trek dipakai dua mode, pisahkan rekor, ghost dan klasemen berdasarkan mode, versi geometri, trek dan jumlah lap. Pertahankan data lama sebagai Arcade, termasuk Formula Fiktif lama. Cocokkan pula kendaraan dan cuaca untuk pemutaran ghost.

## Dua trek panjang tambahan

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. [Metode proyeksi dan batas akurasi](../scripts/geo/README.md). Setelah menyamakan origin, skrip membandingkan semua pasangan sampel berjarak sekitar empat meter. Jarak di bawah adalah garis lurus terdekat antarsampel. Panjang ruas penghubung dan lap baru masih perlu diukur di jaringan jalan.

| Prioritas | Kandidat | Jarak | Rancangan awal |
|---|---|---:|---|
| 1 | Malang Veteran–Kayutangan | 2,08 km | Pertahankan segmen kampus dan kawasan ruko. Cari dua jalur penghubung berbeda agar lap tertutup tanpa putar balik di jalan yang sama. |
| 2 | Jakarta SCBD–Bundaran HI | 3,08 km | Uji dua arah koridor Sudirman sebagai ruas terpisah. Periksa median, persimpangan bertingkat dan kemungkinan proyeksi mobil berpindah ke jalur balik. |

Ambil ekstrak OSM yang mencakup koridor kosong. Pilih bagian khas dari tiap loop, potong sambungan lama, lalu ekspor jalan, bangunan dan landmark dalam satu koordinat per kota. Uji lebar efektif dengan dua mobil, konflik antarruas, urutan sektor, reset, dua lap AI dan pemutaran ghost sebelum merilis ID baru. Simpan empat trek pendek untuk sesi cepat. Malang didahulukan karena jarak antarsampel lebih pendek, kelayakan jaringan jalannya belum diverifikasi.

## Catatan 27 Desember 2026 · P3-02

Untuk Formula Fiktif, panel pembatas kini berada di muka dalam dinding Rapier (8,80 m), bukan di 9,38 m. Dinding fisik dan panel memakai titik yang sama tiap 4 m. Batas pengendali tetap 8,65 m, jadi penetrasi di atas tidak berubah (1,30; 1,27; 1,76; 1,77 m). Arcade tidak berubah. Rincian dan batas uji ada di [progres](../PROGRESS.md).

## Catatan 27 Desember 2026 · P3-03

Batas pusat pengendali Formula kini memakai dukungan sasis pada yaw saat klem (`chassisLateralSupport` di `packages/shared`), sama dengan rumus pengukuran. Penetrasi di keempat kasus turun dari 1,27 sampai 1,77 m menjadi 0 sampai 0,0003 m. Tabel di atas tetap menunjukkan kondisi sebelum P3-03 (`13351eb`). Rincian dan angka mentah ada di [progres](../PROGRESS.md). Pengukuran adalah estimasi geometri dan belum diuji di browser.

## Catatan 27 Desember 2026 · P3-09

Rambu rem Formula dipasang di kedua lurusan Formula Fiktif, hanya pada mode Formula. Sebelumnya tidak ada rambu di sirkuit ini: pemicu 100/50 m tidak pernah aktif (titik arah terkecil 0,8793, ambang 0,83). Jarak dihitung di Node dengan `node scripts/geo/formula-brake-boards.cjs`: rem penuh, pemain, tanpa gas dan setir, mulai 150 m sebelum tikungan. Hasilnya ditulis ke `packages/shared/src/formulaBrakeBoards.ts`. Tes `P3-09` di `tests/regression.cjs` membandingkannya dengan skrip.

| Tikungan (s, m) | Lurus sebelumnya | Radius minimum (m) | Target masuk (km/jam) | Rem penuh dari 200 km/jam (m) | Papan (m) | Margin dari 200 km/jam (m) |
|---|---|---:|---:|---:|---:|---:|
| 1200 · Kelok Barat | Start-Finish (5281 → 1199) | 110,58 | 131,1 | 24,0 (sampai 130,1 km/jam) | 35 | 11,0 |
| 3952 · Kelok Selatan | Timur (2868 → 3952) | 98,73 | 123,9 | 26,3 (sampai 122,9 km/jam) | 40 | 13,7 |

- **Sumber jarak** — telemetri headless `formula-brake-boards.cjs` memakai `placeRacer` dan `startFormula` dari `formula-stop.cjs` (P3-08), sehingga model grip dan rem sama dengan pemain serta AI.
- **Sumber target** — `v = √(12 · R)`. Angka 12 m/s² adalah asumsi studi P3 (`formulaBrakeZones`), bukan hasil ukur. Radius dihitung dari tangen spline dalam 300 m setelah titik masuk, dengan metode yang sama dengan tes dan `computeMetrics`.
- **Aturan papan** — jarak rem dari 200 km/jam + margin 10 m, dibulatkan naik ke kelipatan 5 m. Margin sisa 11,0 m dan 13,7 m karena pembulatan.
- **Kecepatan 60 dan 120 km/jam** — kedua kecepatan ini sudah di bawah target, jadi jarak rem 0 m dan papan hanya menyisakan jarak penuh. Tes 120 km/jam hanya membuktikan target tercapai; tes 200 km/jam yang menguji rem.
- **Di atas batas kecepatan** — 200 km/jam berada di atas puncak Formula (43,1 m/s ≈ 155 km/jam). Sebagian jarak itu juga ditarik turun oleh pengendali yang membatasi kecepatan di atas puncak, sehingga papan lebih jauh dari rem murni. Dengan dasar 155 km/jam, rem hanya 8,5 m (tikungan 1200) dan 10,8 m (tikungan 3952). Papan 20 m dan 25 m akan memberi margin 11,5 m dan 14,2 m. Angka ini belum dipakai karena spesifikasi meminta 200 km/jam.
- **Penempatan** — papan berada di `spline.sample(s)` dengan `s = tikungan − jarak`, di luar dinding Formula (9,6 m dari tengah, dinding 8,8 m), tinggi 1,45 m, memakai gaya papan Arcade. Hanya dibuat ketika `mode === 'formula'`.

### Perbandingan dengan acuan P1

| Acuan | Data rambu | Hasil perbandingan |
|---|---|---|
| [Monaco Opus](RISET-MONACO-OPUS.md) (simulasi bantuan penuh) | Sainte Devote: rem melewati 20 % sekitar 111 m sebelum penanda. Nouvelle Chicane sekitar 128 m. Kecepatan lintasan 48–271 km/jam. | Tidak sebanding langsung: Monaco memakai tikungan lambat dan kecepatan tinggi, serta kendaraan yang berbeda. Opus menaruh titik rem menurut kecepatan masuk dan radius, bukan jarak seragam. Brum sudah memakai radius per tikungan, tetapi hanya satu angka per tikungan yang dihitung dari 200 km/jam. |
| Monaco Astra | [P1](roadmap/P1.md) hanya mencatat perbandingan visual (landmark, chevron, dinding). Tidak ada data jarak rambu. | **Belum diuji.** Perlu pengamatan tiga kamera di browser. |

### Belum diuji

- Rambu dari kokpit, kamera kejar dan kamera pengemudi di kedua lurusan, termasuk keterbacaan dan posisi di luar dinding. Belum diuji di browser.
- HUD: putaran mesin, gigi, posisi dan selisih sektor. Tidak diubah di P3-09 dan belum diuji di browser.
- Jarak rem di HP dan pada tingkat kualitas rendah: tidak berubah, tetapi belum diukur.
- Target 12 m/s² adalah asumsi. Dengan model grip P3-08, tikungan ini bisa dimasuki di atas 155 km/jam, sehingga papan belum tentu diperlukan. Keputusan dasar target perlu diambil sebelum rilis.
