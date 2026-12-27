# Panduan kerja Brum

## Sebelum mengubah kode

1. Baca [progres](PROGRESS.md), jalankan `git status --short` dan `pnpm roadmap`. Pertahankan perubahan orang lain.
2. Buka paket di [roadmap aktif](ROADMAP.md). Pilih satu tugas yang prasyaratnya terpenuhi. Ikuti [panduan pengembang](docs/PANDUAN-DEVELOPER.md) untuk setup, bukti dan serah terima.
3. Tulis cara memunculkan bug atau hasil fitur yang diharapkan. Periksa perilaku awal sebelum mengubahnya.

## Aturan implementasi

- Pertahankan Arcade saat menambah Formula. Pisahkan aturan mode dari ID sirkuit. Terapkan aturan pada simulasi, AI dan input, termasuk saat tombol disembunyikan.
- Gunakan satu definisi batas lintasan untuk visual dan fisika. Perhitungkan ukuran serta arah sasis. Uji kedua sisi dengan dan tanpa lawan.
- Ikuti [metode peta](scripts/geo/README.md). Pertahankan atribusi OSM dan empat rute pendek. Pisahkan rekor saat geometri atau aturan balap berubah. Jangan hapus profil atau ghost lama untuk mengatasi konflik.
- Gunakan kedua implementasi Monaco asli di GitHub, Astra dan Opus, sesuai [daftar referensi P1](docs/roadmap/P1.md). Formula Stats tidak digunakan untuk menilai kesetaraan visual.
- Pisahkan perubahan lokal dari rilis. Jalankan deploy atau migrasi produksi hanya dalam tugas yang mencakup tindakan tersebut.

## Sebelum menyerahkan

Jalankan `pnpm test`, `pnpm typecheck`, `pnpm build` dan pemeriksaan khusus tugas. Catat kegagalan dan bagian yang belum diuji. Centang tugas yang memenuhi kriteria di `docs/roadmap`, jalankan `pnpm roadmap:sync` saat status berubah dan perbarui [progres](PROGRESS.md). Periksa `git diff --check` dan daftar berkas sebelum menyerahkan.
