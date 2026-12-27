# Monaco Opus · catatan untuk Brum

27 Desember 2026 · [Demo AI Academy](https://gptaiacademy.com/experiments/monaco-grand-prix-opus/) · [Implementasi asli Opus](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco/opus-5.6-max-ultracode) · [Astra](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco/gpt-6.3-astra-persistent)

## Keputusan yang disarankan

Dahulukan keterbacaan jalan dan kendali saat menyalip. Untuk HP, pertahankan gas otomatis Brum dan uji setir analog relatif sebagai opsi. Untuk Formula, uji kamera dan titik pengereman pada dua lurusan [studi 5,31 km](roadmap/P3.md) sebelum menambah detail tribun. Astra tetap acuan kepadatan kota, Opus acuan posisi mata, informasi di kokpit dan garis pandang. Pertahankan karakter kota Indonesia, aset asli Brum dan atribusi OSM.

## Pengamatan demo live

Pengujian pertama memakai browser desktop 1280×800. Situs memeriksa perangkat seluler dan keberadaan `navigator.gpu`. Di jalur seluler, halaman menyediakan gambar dan pesan khusus desktop. Ini menjelaskan mengapa kontrol sentuh yang ada di repositori belum tentu bisa dicoba dari tautan ini.

Browser menyediakan API WebGPU tetapi tidak mendapat adapter. Three.js r188 mencoba WebGL2. Pembukaan standar dan [percobaan kualitas rendah tanpa audio](https://gptaiacademy.com/experiments/monaco-grand-prix-opus/?race&tier=0&nosound) sama-sama berhenti pada 86% saat menyiapkan shader. Galat `Cannot read properties of undefined (reading '0')` berasal dari jalur `parseFunction`. Percobaan kedua mengonfirmasi bayangan, pantulan dan motion blur nonaktif. Tampilan HUD yang sudah terbentuk di DOM belum membuktikan bahwa frame 3D tampil.

Percobaan ketiga memakai Chromium headless 800×450 dengan SwiftShader, kualitas rendah, audio mati dan skala piksel 0,6. Adapter WebGPU terdeteksi tetapi halaman tidak memberi sinyal siap dalam 190 detik. Belum ada frame balap terverifikasi. Ulangi pada GPU perangkat keras sebelum menyimpulkan kualitas visual atau performa Opus.

Pada percobaan standar, Resource Timing mencatat sekitar 301 MB dari 250 entri saat gagal, berdasarkan jumlah `encodedBodySize` tanpa header. Ini hanya bagian yang tercatat, bukan ukuran instalasi ataupun pemakaian VRAM. Contoh beban besar adalah set balkon 26,2 MB, satu berkas kota 17,7 MB dan model kokpit 11,2 MB. Untuk Brum, muat jalan, mobil dan penanda belok lebih dahulu. Hindari membuat aset pembuka sebagai syarat masuk balapan.

### Pengukuran simulasi dari halaman

Modul simulasi WebAssembly sudah aktif sebelum kegagalan grafis. Saya mengujinya melalui objek permainan yang diekspos [titik masuk Opus](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/main.ts). Tidak ada aset yang disalin ke Brum.

- Metadata trek game menunjukkan lap 3.287,72 m, 3.288 sampel, 19 penanda tikungan, batas sektor pada 1.277 dan 2.372 m, serta terowongan dari 1.467 hingga 1.822 m. Rentang koordinat vertikal sekitar 41,87 m. Sumber yang disebut metadata adalah kontributor OpenStreetMap, IGN LiDAR HD dan BD ORTHO. Angka ini khusus model simulasi.
- Untuk setiap mode gunakan snapshot retry yang sama, maju 126 langkah 1/60 detik sebelum memberi kontrol, lalu tahan gas penuh tanpa rem, setir atau boost selama 600 langkah. Simulasi melaporkan 10.000 sublangkah dalam 10 detik per mode. Posisi awal P4 sekitar 60 m sebelum garis. Pengujian memakai simulasi langsung tanpa mengacak ulang pengemudi saat transisi kamera. Ini uji respons bantuan, bukan waktu balap pemain.

| Bantuan | Kecepatan detik ke-4 | Detik ke-10 | Posisi detik ke-10 | Jarak sepanjang trek dari garis |
|---|---:|---:|---:|---:|
| Penuh | 103 km/jam | 233 km/jam | P4 | 461 m |
| Rem | 75 km/jam | 148 km/jam | P5 | 337 m |
| Mati | 38 km/jam | 0 km/jam | P20 | 197 m |

Pada mode mati, status kendaraan sudah nonaktif di detik keempat. Jangan menafsirkan tiga hasil ini sebagai peringkat kesulitan bagi manusia karena setir sengaja dibiarkan netral.

Satu uji tambahan dengan bantuan penuh dari garis ke garis menghasilkan **79,40 detik, P4**. Rentang kecepatan sekitar 48–271 km/jam. Pada penanda Fairmont Hairpin kecepatannya 53 km/jam, di Tunnel 230 km/jam dan Nouvelle Chicane 94 km/jam. Di Sainte Devote, rem pertama kali melewati 20% sekitar meter ke-70, sekitar 111 m sebelum penanda. Di Nouvelle Chicane jaraknya sekitar 128 m. Artinya, papan pengereman Brum perlu diuji menurut kecepatan masuk dan radius belokan, bukan ditempel pada jarak seragam berdasarkan panjang trek.

## Temuan kode asli

Kode GitHub menjelaskan mekanisme. Versi bundle situs belum dicocokkan byte demi byte dengan sumber. Angka di bawah milik Opus dan perlu diuji lagi untuk Brum.

### Cara mengulangi uji simulasi

1. Buka halaman kualitas rendah di atas. Catat nama bundle, status adapter, tingkat kualitas dan jumlah entri Resource Timing. Sesi ini menggunakan `index-BshIxI6E.js`. Jika modul berubah, periksa kembali definisi kolom di sumber.
2. Setelah modul simulasi siap dan loop gambar berhenti, gunakan objek lokal `window.__MGP__` dan `ctx.sim`. Pilih nilai bantuan 2, 1, 0 secara bergantian. Pulihkan `retry` setiap kali agar kondisi awal sama. Jangan menjalankan langkah manual bersamaan dengan loop game.
3. Setelah pemanasan 2,1 detik, aktifkan kendali dan berikan input setir 0, gas 1, rem 0, boost mati, analog mati per langkah. Catat kecepatan, jarak spline, posisi dan status kendaraan. Konversi m/s ke km/jam dengan faktor 3,6. Kembalikan pengaturan awal setelah uji.
4. Untuk lap penuh, mulai penghitung ketika jarak spline pertama kali kembali mendekati nol. Catat sampel pertama setelah tiap penanda dan berhenti ketika melewati garis lagi sesudah penanda ke-19. Resolusi pengamatan 1/60 detik. Pembacaan di penanda tidak selalu sama dengan kecepatan minimum tikungan.

### Kamera dan kendali

- [Opening](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/cinematics/Opening.ts) membedakan detik ke-18 saat kamera mulai turun dan detik ke-24 saat kendali berpindah. [README](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco/opus-5.6-max-ultracode#play) menjelaskan target podium dari posisi keempat dan pintasan `?race`. Untuk Brum, cukup satu tampilan landmark lalu arahkan pandangan ke belokan pertama. Sediakan lewati dan langsung mulai saat mengulang.
- [CameraRig](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/cinematics/CameraRig.ts) menyediakan kokpit, onboard, chase, low pursuit dan hidung mobil saat berkendara. FOV kokpit berubah dari 58° hingga 65°. Di atas 8 m/s, kamera kejar memadukan arah kecepatan horizontal dengan 35% arah bodi, meredam gerakan, lalu membatasi posisi kamera terhadap tepi dan permukaan jalan. [Kamera Brum](../apps/web/src/render/CameraRig.ts) sudah meredam yaw. Uji perpaduan arah ini saat motor menyamping di tikungan sempit agar kamera tidak mengarah ke dinding.
- [Touch](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/ui/Touch.ts) menjadikan lokasi sentuhan awal jempol kiri sebagai titik netral. Radius 11% lebar layar, maksimum 96 piksel, zona mati 3% dan kurva pangkat 1,35 memberi ruang untuk koreksi kecil. Jempol kanan bisa bergeser dari gas ke rem tanpa diangkat. Posisi vertikal mengatur kuat pedal. [Input](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/core/Input.ts) juga menangani gestur melihat sekitar. Brum bisa memakai area kiri relatif sambil mempertahankan tombol digital sebagai pilihan aksesibilitas.
- Opus membedakan bantuan penuh, rem saja dan manual. Pada bantuan penuh pemain masih memilih sisi untuk menyalip. Gas otomatis Brum belum mengendalikan setir atau rem. Jika bantuan mengubah hasil balap, pisahkan kategori waktu dan ghost sejak awal.

### Beban render dan efek

- [Governor](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/game/Governor.ts) mengabaikan pemanasan awal, tab tersembunyi dan jeda lebih dari 250 ms. Dua jendela masing-masing 45 frame dengan rata-rata di atas 17,8 ms memicu penurunan kualitas. Ia mengurangi frekuensi pekerjaan tambahan sebelum mengurangi piksel. Jika semua penurunan hanya memperbaiki waktu frame kurang dari 6%, kualitas dikembalikan dan adaptasi ditunda 120 detik. Ini relevan untuk HP dengan batas 30 FPS. [Brum](../apps/web/src/render/SceneRenderer.ts) masih bisa turun sampai 360p saat balap di perangkat seperti itu.
- [Game](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/game/Game.ts) menjadwalkan spion dan pantulan secara berselang. [Lapisan visibilitas](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/render/seen.ts) memisahkan tampilan utama dan kamera tambahan. [Trackside](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/trackside/index.ts) meninjau ulang detail setelah kamera berpindah 3 m. Detail dekat aktif dalam 34 m dari batas sel, kursi 30 m, baut 6 m saat pelan. Ini melengkapi octree Brum. Pertahankan siluet pagar dan chevron jarak jauh, kurangi detail kecil sebelum menurunkan resolusi jalan.
- [Post](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/render/Post.ts) memakai rekonstruksi temporal dan blur berdasarkan kecepatan piksel. [Brum](../apps/web/src/render/shaders/BrumPostShader.ts) memakai blur radial. Pertahankan pendekatan ringan di HP dan periksa keterbacaan papan jarak saat nitro sebelum mencoba efek lebih berat.

### Fisika, jejak dan replay

- [API simulasi C++](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/sim/src/api.cpp) mengakumulasi waktu dan melangkah per 1 ms. [Antarmuka WASM](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/sim/Sim.ts) mengekspos beban vertikal, gaya longitudinal dan lateral, slip, penguncian, keausan serta langkah suspensi tiap roda. Brum memakai langkah simulasi 60 Hz. Uji sublangkah lokal hanya bila masalah kontak terbukti. Menjalankan seluruh simulasi 1.000 Hz di HP belum punya dasar pengukuran.
- [Efek Opus](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/fx/index.ts) mengatur pekat jejak berdasarkan slip, beban dan penguncian roda. Asap perlu beban yang cukup, frekuensinya turun di kejauhan, dan partikel transparan diurutkan dari jauh ke dekat. [Efek Brum](../apps/web/src/render/RoadEffects.ts) saat ini mengambil keputusan dari status drift atau rem kuat dan kontak kendaraan. Saat motor menukik, roda belakang yang tampak terangkat masih bisa membekas. Gunakan [latSlipMs](../apps/web/src/engine/VehicleController.ts) sebagai sinyal awal, pisahkan perkiraan kontak depan dan belakang, lalu validasi di aspal kering dan hujan. Slip lateral saja tidak mendeteksi roda terkunci saat mengerem lurus.
- [Replay](https://github.com/diegocp01/experiments_and_benchmarks/blob/main/monaco/opus-5.6-max-ultracode/src/game/Replay.ts) mencatat input dan jumlah langkah, ditambah snapshot simulasi agar pemutaran bisa melompat waktu. Ghost PB Brum tetap cocok untuk perbandingan waktu. Untuk mengulang insiden banyak kendaraan, uji dahulu apakah seed, input, urutan tabrakan dan versi simulasi menghasilkan posisi akhir yang sama.

## Urutan uji untuk Brum

| Urutan | Eksperimen | Kriteria pemeriksaan |
|---|---|---|
| 1 | Bandingkan adaptasi saat ini dengan pengurangan efek sekunder lebih dahulu. | Putar ulang lintasan dan cuaca yang sama lima menit per konfigurasi pada HP yang sama. Catat p95 waktu frame, resolusi internal, perpindahan tingkat kualitas dan keterbacaan marka. Ulangi dengan batas 30 FPS. |
| 2 | Uji setir relatif dengan gas otomatis melawan tombol kiri dan kanan. | Mulai dari titik yang sama di Veteran dan Kayutangan. Catat benturan, jumlah koreksi, waktu lap, keberhasilan menyalip, pelepasan jari dan pembatalan sentuhan. Pastikan jeda tidak meninggalkan input aktif. |
| 3 | Uji kamera kejar berbasis arah laju dan efek ban saat pengereman. | Ambil potret, lanskap dan 1280×720 sebelum, saat dan sesudah tikungan. Periksa pagar menembus kamera, jejak saat roda terangkat, kepulan menutup rambu dan keterbacaan titik keluar. |
| 4 | Uji dua zona pengereman di studi Formula. | Rekam kecepatan masuk, titik rem, kecepatan minimum, titik gas kembali dan ruang dua mobil berdampingan. Ulangi dengan bantuan mati, rem dan penuh tanpa mencampur rekor. |

Semua eksperimen di tabel masih usulan. Uji visual P1 tetap terbuka sampai ada pengamatan tiga kamera di kondisi sebanding untuk kedua acuan.
