# Progres Brum

## 27 Desember 2026

Acuan visual Monaco ditetapkan langsung ke [Astra dan Opus di GitHub](docs/roadmap/P1.md). Bundaran HI kini memiliki air mancur, patung dan Hotel Indonesia Kempinski. Kamera mengarah ke belokan dan penempatan ramp serta boost mengikuti kelurusan jalan. Detail kendaraan dan skyline masih di bawah kedua acuan. Tujuh tes, typecheck dan build lulus. Uji browser lokal dengan AI dipercepat finis kedua dari delapan di HI dalam 84,250 detik (44,883 + 39,367). Layar hasil mengonfirmasi PB dan ghost.

## 26 Desember 2026

Fokus saat ini adalah tampilan geografis dan stabilitas balapan solo di web. Lihat [roadmap](ROADMAP.md), [audit](docs/AUDIT-BRUM-MALANG.md) dan [metode pemetaan](scripts/geo/README.md). Dokumen lama di docs/ROADMAP.md menjelaskan versi arcade sebelum migrasi.

## Verifikasi

Jalankan npm run roadmap, npm test, npm run typecheck dan npm run build. Periksa startup, mulai, rem, reset dan hasil balap. Pisahkan hasil pengujian mesin dari pengujian di perangkat.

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
