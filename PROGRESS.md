# Progres Brum

## 26 Desember 2026

Fokus saat ini adalah tampilan geografis dan stabilitas balapan solo di web. Lihat [roadmap](ROADMAP.md), [audit](docs/AUDIT-BRUM-MALANG.md) dan [metode pemetaan](scripts/geo/README.md). Dokumen lama di docs/ROADMAP.md menjelaskan versi arcade sebelum migrasi.

## Verifikasi

Jalankan npm run roadmap, npm test, npm run typecheck dan npm run build. Periksa startup, mulai, rem, reset dan hasil balap. Pisahkan hasil pengujian mesin dari pengujian di perangkat.

## Infrastruktur

Web memakai apps/web/dist. Konfigurasi backend masih memuat ID D1 contoh. Jangan menganggap klasemen lokal tersinkron ke server.

## Hasil sesi

Enam tes regresi, typecheck dan build lolos. Dua lap browser dengan input AI dipercepat dan tujuh rival menghasilkan SCBD 83,350 detik serta Tunjungan 152,083 detik. Keduanya finis posisi kedua dan menyimpan ghost. Ini bukan pengukuran FPS perangkat fisik. Detail fasad dan pepohonan sudah diperbarui. Perbandingan visual dengan Monaco masih terbuka.

## Rilis web solo

[Brum di Cloudflare](https://brum-web.dicky-suryananda.workers.dev) memakai commit `91e2428` dan Worker statis `brum-web` versi `9faef392-5075-4344-a08e-93033a19d78f`. Halaman, JS, Rapier dan gambar langit merespons HTTP 200. Grid start SCBD tampil di browser produksi. Dua lap penuh diuji secara lokal. Tidak ada migrasi D1 produksi atau deployment backend pada rilis ini.
