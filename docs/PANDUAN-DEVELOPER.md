# Panduan pengembang Brum

Baca [aturan kerja](../AGENTS.md) dan [progres](../PROGRESS.md). Gunakan [roadmap aktif](../ROADMAP.md) untuk memilih tugas. Dokumen audit menjelaskan kondisi saat pengujian. Checklist tiap paket menentukan apa yang masih perlu dikerjakan.

## 1. Menjalankan proyek

Gunakan Node.js 24 dan pnpm 12.31.0 sesuai versi yang diuji dan `packageManager`. Jalankan perintah dari akar repositori.

```sh
node --version
pnpm --version
git status --short
pnpm install --frozen-lockfile
pnpm roadmap
pnpm dev
```

Buka alamat yang dicetak Vite, biasanya http://localhost:5173. Coba mulai balapan, gas, rem, jeda dan reset. Hentikan server dengan Ctrl+C. Untuk balap solo, backend dan akun Cloudflare tidak diperlukan. Jika instalasi gagal, simpan pesan galat pertama dan periksa versi alat sebelum mengubah lockfile.

## 2. Menemukan kode

| Pertanyaan | Baca lebih dahulu |
|---|---|
| Bagaimana pilihan pemain masuk ke balapan? | [MenuUI](../apps/web/src/ui/MenuUI.ts), [kontrak web](../apps/web/src/contracts.ts), [RaceEngine](../apps/web/src/engine/RaceEngine.ts) |
| Siapa yang mengubah posisi dan kecepatan? | [VehicleController](../apps/web/src/engine/VehicleController.ts), [RapierWorld](../apps/web/src/engine/RapierWorld.ts), [AI](../apps/web/src/engine/AiRacer.ts) |
| Di mana jalan, panel dan rambu dibuat? | [Spline](../packages/shared/src/spline.ts), [trackside](../apps/web/src/render/tracks/trackside.ts), [kota](../apps/web/src/render/tracks/buildGeographicCity.ts) |
| Apa yang disimpan setelah finis? | [ProgressionStore](../apps/web/src/storage/ProgressionStore.ts), [GhostSystem](../apps/web/src/engine/GhostSystem.ts), [identitas trek](../packages/shared/src/tracks/index.ts) |
| Bagaimana menyimulasikan balapan? | [Tes regresi](../tests/regression.cjs), [skrip audit](../scripts/geo/audit-race.cjs) |

## 3. Mengerjakan satu tugas

1. Pilih ID dari paket terkait. Catat ID, tujuan, prasyarat dan bagian yang sengaja tidak diubah di progres. Untuk tugas lama tanpa ID, tulis nama paket dan potongan judul.
2. Reproduksi masalah pada revisi awal. Simpan lintasan, kendaraan, cuaca, jumlah lawan, input dan hasil. Tulis tes yang gagal untuk alasan yang benar. Jika bug hanya terlihat di layar, simpan langkah dan gambar sebelum perubahan.
3. Perbaiki satu perilaku. Pisahkan pemformatan massal, pembaruan dependensi dan perubahan lain dari tugas. Jangan melonggarkan batas tes untuk menutupi regresi.
4. Ulangi kasus awal pada kondisi sama dan periksa satu skenario yang seharusnya tetap bekerja. Bandingkan hasil sebelum dan sesudah.
5. Jalankan pemeriksaan di bawah. Jika ada kegagalan, catat perintah, galat pertama dan langkah terakhir yang berhasil. Jangan centang bagian yang belum terbukti.

## 4. Pemeriksaan sebelum serah terima

| Perintah | Yang diperiksa |
|---|---|
| `pnpm test` | Simulasi, aturan dan penyimpanan. Periksa jumlah gagal dan tes yang dilewati. |
| `pnpm typecheck` | Tipe shared, web dan worker |
| `pnpm build` | Build produksi web di `apps/web/dist` |
| `git diff --check` dan `git status --short` | Kesalahan spasi, berkas baru dan perubahan di luar tugas |

Untuk perubahan gameplay, uji di browser dari menu hingga finis, lalu ulangi balapan. Cek jeda, rem, reset dan rekor. Untuk UI, periksa keyboard serta sentuhan potret dan lanskap. Untuk visual, catat kamera, cuaca, lokasi dan ukuran layar sesuai [P1](roadmap/P1.md). Pisahkan hasil Node, browser dan HP fisik. Tulis **belum diuji** bila perangkat tidak tersedia.

## 5. Memperbarui status

| Status di progres | Kapan dipakai |
|---|---|
| Siap | Prasyarat terpenuhi dan belum dimulai |
| Dikerjakan | Ada pekerjaan aktif dan langkah terakhir tercatat |
| Terhambat | Ada kendala spesifik. Catat bukti dan apa yang dibutuhkan untuk melanjutkan. |
| Siap ditinjau | Perubahan dan bukti tersedia untuk diperiksa |
| Selesai | Semua kriteria tugas terpenuhi dan pemeriksaan relevan lulus |

Hanya **Selesai** memakai `[x]` di paket. Perubahan checklist atau judul paket diikuti `pnpm roadmap:sync` dan `pnpm roadmap`. Perbarui ringkasan di [PROGRESS.md](../PROGRESS.md), tambahkan entri terbaru di atas riwayat dan pertahankan bukti sebelumnya. Salin format ini untuk catatan dan deskripsi PR.

```md
### YYYY-MM-DD · ID tugas · judul · status

- Tujuan dan batas pekerjaan —
- Revisi awal dan cara reproduksi —
- Perubahan dan berkas utama —
- Hasil sebelum → sesudah beserta satuan —
- Pemeriksaan dan lingkungan —
- Belum diuji, risiko atau hambatan —
- Langkah berikutnya —
```

Rilis dicatat terpisah dengan commit, target, versi, URL, hasil verifikasi dan layanan yang tidak berubah. Jangan memasukkan token atau isi berkas rahasia ke bukti.
