# BRUM — apakah perlu ganti arah?

Laporan keputusan produk dan audit teknis · 26 Desember 2026  
Brum `416597a` · Formula Stats `c242375` · Malang, Jawa Timur

**Pertahankan balapan arcade. Jadikan pintu masuknya kasual. Uji satu sprint lokal yang bisa dimainkan ulang dalam semenit, lalu putuskan nasib mode penuh dari perilaku pemain.** Jangan mulai dengan membangun kota ketiga. Gunakan sepotong Tunjungan untuk menguji kendali dan satu adegan Malang untuk menguji daya tarik tempat. Pisahkan kedua eksperimen supaya hasilnya bisa dibaca.

Alasan terkuat ada di produk pesaing sendiri. [NYELIP!](https://insyntive.com/kopo/) sudah menawarkan Tunjungan, kendaraan absurd, mode bersama, dua kamera dan papan harian. [Hyperhoods](https://hyperhoods.com/id/malang) sudah mengiklankan Malang, bajaj, balapan mingguan dan ghost. Kalau besok NYELIP! merilis Malang, **apa yang masih membuat orang memilih Brum?** Jawaban yang layak diuji adalah adu keterampilan mengambil satu tikungan kota dengan kendaraan lokal, lalu mengirim tantangan yang persis sama ke teman. Orang harus bisa mengatakan di mana ia kehilangan setengah detik.

## 1 · Tiga pilihan dan konsekuensinya

| Arah | Hal yang membuat orang mencoba | Hal yang bisa membuat orang kembali | Beban dan keputusan |
|---|---|---|---|
| Simulasi macet kasual | Pengalaman harian langsung terbaca dalam video vertikal | Kombinasi celah, kejadian lucu, skor | Butuh perilaku lalu lintas dan detail jalan yang meyakinkan. Pemain akan langsung membandingkan dengan NYELIP! Ambil kemudahan memulai. Tunda konversi. |
| Brum penuh sekarang | Kendaraan Indonesia, drift, aksi udara dan saling serang | Menguasai kombinasi teknik dan menyalip AI | Terlalu banyak penyebab kalah untuk percobaan pertama. Pertahankan sebagai menu Balap Rame. |
| Formula di kota Indonesia | Fantasi GP di jalan yang dikenal dan kamera kokpit | Racing line, pengereman, waktu sektor | Ekspektasi geometri, kemudi dan performa tinggi. Uji sebagai satu event mobil formula fiktif di lintasan tertutup setelah kendali terbukti. |
| **Sprint Brum** | Satu adegan khas, satu kendaraan, satu target waktu | Selisih per sektor, duel teman, rekor pribadi | Memakai kembali banyak sistem. Risiko utamanya tantangan terasa dangkal setelah tiga kali. Uji itu lebih dulu. |

Keputusan ini mengasumsikan tim kecil, distribusi tautan lewat ponsel dan target awal pemain umum. Kalau tujuan utamanya portofolio grafis, urutannya berubah. Satu hot lap formula yang sangat rapi di Malang lebih kuat sebagai demonstrasi visual. Belum ada data biaya, perangkat audiens, retensi, atau pendapatan Brum untuk mengoptimalkan bisnis secara pasti.

## 2 · Bedah contoh yang dikirim

### Mengapa NYELIP! cepat dipahami

Di [TB Simatupang](https://insyntive.com/tbsimatupang/) tujuan Lebak Bulus–Pasar Rebo sudah terbaca sebelum mengerti mobil. [Kopo](https://insyntive.com/kopo/) memberi konteks dua arah sampai Soreang. FAQ resmi menyebut modal 12.000 poin yang terus berkurang, bonus saat lewat dekat, serta penalti tabrakan, trotoar dan lampu merah. Setiap detik pemain memutuskan menunggu atau mengambil celah. Kendaraan berat mengubah cara bermain, termasuk fungsi klakson ekskavator. Ada tombol ulang, bagikan, papan hari ini dan sepanjang masa. Keempat tautan kota tampil di menu resmi, termasuk [Surabaya](https://insyntive.com/surabaya/) dan [Medan](https://insyntive.com/medan/).

| Bukti dari lima gambar | Mengapa menarik | Penerapan asli untuk Brum |
|---|---|---|
| Ekskavator terjebak di Fatmawati, kecepatan nol | Situasi tetap lucu saat diam. Tulisan di kendaraan terbaca dari kamera pemain. | Buat bagian belakang angkot sebagai karakter. Papan tujuan berubah setelah rekor pecah. |
| Panorama Kopo dengan kabel, ruko, angkot dan gunung | Identitas jalan dibaca dari siluet jauh, ritme tengah dan benda dekat. | Uji pengenalan lokasi tanpa tulisan Malang. Tentukan sudut gunung dari foto lapangan, jangan tempel di semua arah. |
| Kokpit motor dekat truk | Spion dan tepi kendaraan membantu menaksir ruang. | Prioritaskan kamera kejar yang memperlihatkan tepi jalan dan pintu keluar tikungan. Kokpit belakangan. |
| Gang dan kucing | Kepadatan mendadak berubah dan menciptakan momen cerita. | Buat kontras boulevard lebar ke jalur sempit berpagar di arena fiktif. Hindari cabang bebas sebelum pencatatan sektor benar. |
| Kolong tol, mural dan penanda Miko Mall | Landmark memberi tahu sisa perjalanan tanpa membaca peta. | Gunakan perubahan permukaan, suara dan cahaya sebagai penanda titik pengereman. |

Tulisan hijau besar pada gambar promosi bisa jadi lapisan video. Jangan memperlakukannya sebagai HUD permanen. Papan iklan yang terlihat juga belum membuktikan sponsor berbayar. FAQ mencantumkan peluncuran pertama 23 Desember 2026. Pada tanggal audit, jendela observasinya hanya sekitar tiga hari. Liputan [Medcom](https://www.medcom.id/teknologi/game/8N0XnxMN-link-main-game-nyelip-ada-rute-baru) dan [percakapan pembuat](https://id.linkedin.com/posts/dhany-indraswara_adakah-yang-di-linkedin-ini-hari-ini-main-activity-7541510756463235072-Ed6j) memberi sinyal perhatian awal. Retensi 7 hari belum bisa disimpulkan. Tidak ada angka pemain unik terverifikasi yang dipakai di sini.

### Apa yang sudah kamu miliki lewat Formula Stats

Dua URL yang diberikan identik. Di [direktori induk](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco) ada kedua versi. Perbandingan berdasarkan dokumentasi, tanpa benchmark GPU.

- [Astra](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco/gpt-6.3-astra-persistent) menyerahkan kendali pada 23,3 detik dari posisi empat. Bantuan kemudi dan rem terpisah, kamera mengantisipasi tikungan, baterai memberi keputusan kapan menyerang. Untuk Brum, ambil kamera dan pilihan bantuan. Jadikan intro panjang opsional atau bahan video.
- [Opus](https://github.com/diegocp01/experiments_and_benchmarks/tree/main/monaco/opus-5.6-max-ultracode) memakai WebGPU, transisi 18 detik, dua lap untuk podium, bantuan mengikuti jalan dan mengerem. Pemain bisa langsung memilih garis menyalip. Ini eksperimen paling relevan untuk layar sentuh. Tawarkan dua garis yang sama-sama masuk akal, lalu ukur apakah pemain memahami perbedaannya.
- [Catatan Monaco lokal](../../formula-stats/docs/3d-guide/id/08-monaco.md) menjelaskan bahwa bentuk bangunan dan lereng berbasis data Astra menggantikan bangunan generik. Jadi Monaco Formula Stats dan Astra punya sumber yang berkaitan. Jangan menghitungnya sebagai dua pembuktian independen. Untuk Malang, ukur lebar relatif jalan, bentuk sudut blok, tinggi atap dan jarak antarpohon dari posisi kamera pemain.
- [Panduan Marina Bay](../../formula-stats/docs/3d-guide/id/09-marina-bay.md) membedakan langit gelap, lampu sederhana dan peta pencahayaan. Mulai saat sore. Tambahkan edisi malam hanya jika tepi lintasan dan lawan tetap terbaca pada setelan rendah. Gunakan proses kerja dan pisahkan sumber aset sesuai [catatan asal materi](../../formula-stats/NOTICE.md).

## 3 · Peta pesaing dan ruang yang masih layak diuji

| Produk atau preseden | Yang sudah dilayani | Implikasi |
|---|---|---|
| [Hyperhoods Malang](https://hyperhoods.com/id/malang) | Eksplorasi kota web, kendaraan, ghost dan kompetisi mingguan menurut halaman produk | Peta Malang dan ghost saja mudah disamai. Bandingkan kualitas satu ruas secara buta dengan warga. |
| [Angkot d Game](https://angkotgame.codexplore.id/) dan [BUSSID](https://play.google.com/store/apps/details?id=com.maleo.bussimulatorid) | Peran pengemudi lokal, kendaraan dan kehidupan jalanan | Hindari membangun ekonomi setoran, koleksi dan peta luas sebelum ada bukti permintaan. |
| [Konoha Nusantara GP](https://play.google.com/store/apps/details?id=com.konohanusantara.gp.racing) dan [Kada Kart](https://rioeka.itch.io/kada-kart) | Kart arcade Indonesia dan downhill yang berakar pada tradisi daerah | Humor lokal dan kart sudah ada. Jadikan bentuk kendaraan memengaruhi keputusan pemain. |
| [Hotlapped](https://hotlapped.com/) | Time trial web, ghost, editor dan lintasan harian | Tantangan harian sudah menjadi fitur kategori. Peluang Brum ada pada duel lokal yang langsung terbuka dari pesan teman. |
| [P1 Independence Day Sim Racing](https://www.gridoto.com/amp/224134093/jalan-raya-semanggi-dipakai-balap-mobil-ketua-mpr-ri-kasih-apresiasi) | Preseden sirkuit virtual SCBD Sudirman dalam acara sim racing | Jalan Indonesia sebagai GP sudah punya preseden. Uji audiens formula dengan klip dan demo, jangan berasumsi semua penonton ingin simulasi. |

**Celah dengan bukti paling masuk akal** adalah tantangan yang dikurasi per tikungan, memakai kendaraan khas, dengan aturan satu kondisi untuk satu grup dan hasil yang menjelaskan letak selisih. Dalam sampel ini belum ditemukan produk yang secara jelas memasarkan seluruh kombinasi tersebut untuk Malang. Fitur yang tidak disebut di halaman toko mungkin tetap ada. Pencarian web tidak mencakup semua pengalaman Roblox, mod privat, komunitas Discord, TikTok dan proyek kampus. Tidak ada dasar menyebutnya pasar kosong.

### Tiga ceruk untuk diuji berurutan

1. **Grup teman kampus, kos dan perantau.** Satu orang kirim “Aku kalah di Rajabali 0,32 detik. Coba ambil sisi luar.” Penerima membuka arena dan target yang sama tanpa akun. Ukur penerima yang benar-benar menyelesaikan duel. Ancaman terbesar adalah orang membagikan foto karena nostalgia lalu tidak bermain lagi.
2. **Pemain arcade yang suka menguasai kendaraan aneh.** Satu tikungan berubah ketika minggu berikutnya kendaraan berganti dari bajaj ke angkot panjang. Setiap kendaraan punya papan sendiri. Ukur pemain yang mencoba ulang tanpa hadiah. Kalau setiap kendaraan terasa sama, variasi bodi hanya menambah biaya produksi.
3. **Acara lokal dan komunitas otomotif.** Satu QR di acara, pertandingan satu menit, klasemen sesi dengan kendaraan seragam. Ukur jumlah sesi selesai per perangkat dan minat penyelenggara mengulang acara. Uji dengan perangkat panitia sebelum membangun panel sponsor. Jangan menjual hadiah berbasis skor publik sebelum integritas hasil siap.

## 4 · Audit Brum

**Yang terbukti lewat eksekusi.** `npm run typecheck` lolos untuk shared, web dan worker. `npm run build` berhasil untuk shared dan web. Build root tidak membundel worker. Delapan JPEG di folder art berjumlah 6.946.550 byte. Bundel JS utama 279,02 kB gzip dan Rapier 761,62 kB gzip, sekitar 1,04 MB bila keduanya diambil. Angka gzip ini keluaran build, bukan pengukuran transfer halaman. [Boot](../apps/web/src/main.ts#L117) menunggu preview yang menginisialisasi [mesin](../apps/web/src/engine/RaceEngine.ts#L100). Import dinamis belum menjamin pemain dapat berinteraksi sebelum fisika siap. Ukur dari ketuk tautan sampai kemudi merespons di perangkat nyata.

**Uji mesin tanpa tampilan.** Node 24.11.1, bundel sementara dalam memori, RaceEngine.startRace, bajaj-turbo, dusk, dua lap default, throttle 1, steer 0, input lain netral. Panggil setInput dan step(1/60) hingga selesai atau 18.000 langkah. Satu percobaan per kondisi. Panjang spline 2.331,09 m dan 2.367,98 m konsisten dengan definisi 2.331 m dan 2.368 m.

| Trek | Rival | Lap pertama tercatat | Hasil pada batas 300 detik input |
|---|---:|---:|---|
| Jakarta | 0 | 285,817 dtk | Belum finis |
| Jakarta | 7 | 282,333 dtk | Belum finis, posisi 8 |
| Surabaya | 0 | Belum satu lap | Belum finis |
| Surabaya | 7 | Belum satu lap | Belum finis, posisi 8 |

Ini kontrol pembanding untuk gas otomatis. Tidak membelok memang bisa membuat pemain gagal. Hasil ini tidak membuktikan mobil macet permanen atau pemain manusia pasti kesulitan. Uji berikutnya harus merekam berapa lama pemain tertahan di pagar dan apakah mereka bisa kembali tanpa restart. Waktu simulasi dapat berbeda dari durasi input akibat efek perlambatan.

### Urutan perbaikan

**P0 untuk uji ponsel — kendali.** [MenuUI 947 dan 1257](../apps/web/src/ui/MenuUI.ts#L947) menawarkan Auto-Gas ON/OFF. [main 456–498](../apps/web/src/main.ts#L456) tetap memberi gas penuh pada pointer kasar ketika rem tidak ditekan. Overlay memberi kiri, kanan, item, klakson, drift dan nitro. Rem dan reset tidak tersedia di tombol sentuh. Item ke belakang juga terkait rem atau tombol bawah. Dampaknya paling besar saat salah masuk tikungan. Pilih gas otomatis yang dijelaskan terbuka ditambah rem dan pemulihan, atau sediakan gas manual sungguhan ketika OFF. Uji pada HP tanpa gamepad, lalu laptop layar sentuh. Pastikan pemain bisa melambat, lepas dari pagar dan lanjut setelah pause tanpa arah terkunci.

**P0 sebelum duel — rekaman terpotong diam-diam.** [GhostSystem](../apps/web/src/engine/GhostSystem.ts#L3) membatasi 4.000 sampel. [ProgressionStore](../apps/web/src/storage/ProgressionStore.ts#L322) hanya menyimpan 2.400 pertama. Dalam uji localStorage tiruan, 3.001 frame sintetis berjarak 100 ms dari 0 sampai 300.000 ms menghasilkan saveGhost=true dan waktu terakhir **239.900 ms** di kedua trek. [Playback](../apps/web/src/engine/GhostSystem.ts#L98) menahan posisi terakhir. Rekaman nyata bisa mencapai batas pada waktu berbeda karena interval sampel. Simpan ujung awal dan akhir, kurangi kepadatan di tengah, lalu cek durasi terhadap waktu finis sebelum memasang label PB. Uji 2.399, 2.400, 2.401 dan lebih dari 4.000 frame serta media simpan penuh.

**P0 sebelum klasemen publik — definisi lomba harus sama.** Kedua lintasan mendefinisikan dua lap. [Validator](../packages/shared/src/anticheat.ts#L60) menentukan jarak dari panjang array bila input berupa daftar. [Worker](../apps/worker/src/routes/runs.ts#L361) memasukkan waktu total ke lap_ms dan [klasemen](../apps/worker/src/routes/runs.ts#L499) mengelompokkan per sirkuit dan pengemudi. Risiko hasil beda jarak atau aturan dibandingkan langsung. Tetapkan jumlah lap, versi lintasan, jenis lomba, cuaca, kelas kendaraan dan bantuan dari definisi event. Pisahkan waktu lap terbaik dari total. Tes penerimaan harus memastikan hanya hasil event identik bisa saling mengganti. Ini tinjauan konsistensi kode lokal. Tidak ada pengujian terhadap layanan produksi.

**P1 — ghost bisa menunjukkan kendaraan atau rekor yang salah.** [Penyimpanan](../apps/web/src/storage/ProgressionStore.ts#L427) memakai kunci sirkuit. [Renderer](../apps/web/src/render/SceneRenderer.ts#L775) membangun kendaraan ghost dari kendaraan pemain saat ini. Cetak rekor dengan bajaj, ganti ke angkot, dan cek identitas lawan. Di server, [COALESCE](../apps/worker/src/routes/runs.ts#L506) dapat mempertahankan ghost lama saat rekor baru tidak punya rekaman. Di lokal, kegagalan menyimpan ghost bisa meninggalkan versi lama. Ikat rekaman ke ID hasil, versi fisika, kendaraan dan kondisi. Bila tidak cocok, tampilkan target waktu saja.

**P1 — hasil bisa hilang di tengah proses simpan online.** [Worker 411–453](../apps/worker/src/routes/runs.ts#L411) mengubah sesi menjadi completed sebelum penyimpanan R2 opsional dan batch D1. Bila penyimpanan berikutnya gagal, status sesi dan hasil dapat berbeda. Pertahankan perlindungan terhadap hadiah ganda. Tambahkan status pemrosesan yang bisa dipulihkan serta ID hasil tetap per sesi. Simulasikan kegagalan penyimpanan lokal. Pengulangan harus menghasilkan tepat satu hasil dan satu hadiah.

**P1 — arti peringkat lokal kabur.** [Store 457–475](../apps/web/src/storage/ProgressionStore.ts#L457) berkomentar per nama dan kendaraan, tetapi pencarian hanya memakai nama pemain. Peringkat dihitung sesudah menyimpan waktu terbaik dan memangkas 15 entri. [Layar hasil](../apps/web/src/ui/MenuUI.ts#L1100) menulis Rank Board. Percobaan buruk bisa tetap menampilkan peringkat rekor lama. Tampilkan “Peringkat rekor pribadi” beserta selisih percobaan sekarang. Bedakan data contoh, lokal dan online. Tidak ditemukan koneksi fetch/WebSocket dari alur hasil web ke Worker. Jangan menganggap backend sudah menjadi pengalaman multiplayer yang teruji.

**P1 — menambah Malang menyentuh lebih dari peta.** [Tipe kota](../packages/shared/src/types.ts#L6), [daftar trek](../packages/shared/src/tracks/index.ts#L9), [pemilih renderer](../apps/web/src/render/SceneRenderer.ts#L412), [profil lokal](../apps/web/src/storage/ProgressionStore.ts#L518) dan [batas kota D1](../apps/worker/migrations/0001_init.sql#L11) mengandung asumsi dua kota. Buat prototipe terisolasi dahulu. Sebelum rilis, pisahkan lokasi event dari kota asal kendaraan, daftarkan pembangun lintasan per ID, dan uji migrasi profil dua kota tanpa kehilangan PB. [Controller](../apps/web/src/engine/VehicleController.ts#L1301) menghitung finis dari progres keliling spline. Sprint titik ke titik perlu gerbang mulai, urutan sektor dan garis akhir tersendiri. Jangan sekadar memotong geometri.

**P2 — performa dan regresi.** Menu tetap menjalankan [step dan render](../apps/web/src/main.ts#L349). Ukur daya dan suhu setelah lima menit, memori setelah sepuluh pergantian trek, serta waktu frame p95 selama start ramai dan hujan. Bandingkan setelan rendah dengan bayangan dan efek dikurangi satu per satu. Tidak ada skrip test di package root. Tambahkan tes penyimpanan ghost, hasil balapan, perubahan input, restart dan progres lap sebelum memperbesar konten. Klaim 60 FPS belum dibuktikan di HP.

## 5 · Desain percobaan Malang

**Nama kerja “Brum — Adu Tikung Kayutangan”.** Festival balap di lintasan tertutup fiktif. Ambil inspirasi dari koridor Basuki Rahmat dan simpang Rajabali ke arah Semeru. [Dishub lewat Pemkot](https://malangkota.go.id/2023/01/14/uji-coba-satu-arah-kawasan-kayutangan-dimulai-23-januari/) mendokumentasikan uji coba arus pada 2023. Gunakan untuk konteks geografi historis saja. Cocokkan bentuk dan arah terkini di lapangan. [Daftar trayek Dishub](https://dishub.malangkota.go.id/jalur-angkutan-kota-malang/) bisa memandu riset papan tujuan mikrolet. Hindari menempel kode trayek sembarangan.

- **0–5 detik.** Langsung di belakang satu angkot. Target waktu teman atau patokan lokal di atas. Ketuk untuk mulai. Tidak ada kewajiban memilih cuaca, nama, akun, garasi atau tingkat nitro.
- **5–20 detik.** Sektor pengantar cukup lebar. Kemudi membantu mengikuti jalan. Pemain memutuskan posisi masuk. Perlihatkan garis ghost tipis dan satu petunjuk rem.
- **20–40 detik.** Tikungan utama. Garis dalam lebih pendek tetapi memerlukan perlambatan. Garis luar memungkinkan momentum dan drift. Selisih muncul sesudah keluar. Jika satu jalur selalu unggul dengan semua kendaraan, ubah radius atau setelan bantuan.
- **40–60 detik.** Lurus pendek dan finis. Hasil contoh “Kalah 0,32 dtk. Kamu lebih cepat saat masuk, kehilangan 0,51 dtk saat keluar.” Hanya tampilkan diagnosis yang benar-benar terukur. Tombol utama Ulang, kedua Tantang Teman. Gerakan sekali ketuk untuk mencoba ulang.
- **Aturan.** Satu kendaraan, cuaca tetap, tanpa serangan acak, tanpa tujuh AI. Pakai ghost pribadi dulu. Setelah hasil bisa dipercaya, tautan membawa ID tantangan dan versi aturan. Kalau rekaman tidak cocok, kirim target waktu. Mode Balap Rame tetap ada terpisah.

Keunggulan tinggal di Malang adalah biaya observasi berulang yang rendah. Ambil referensi sambil berjalan dari tempat aman di tiga titik kamera. Catat tinggi kanopi relatif terhadap angkot, pola fasad sudut, jeda antarpohon, warna tepi jalan dan bayangan sore. Buat tiga gambar blok sederhana dan tes tanpa nama jalan pada warga. Bila lokasi tidak dikenali, perbaiki proporsi dahulu. Simpan Suhat untuk tema kampus dan Batu untuk eksperimen elevasi sesudah satu rute berhasil.

## 6 · Cara memutuskan dengan data kecil

**Tahap A — pisahkan daya tarik tema dan kenyamanan kontrol.** Buat tiga klip 10–12 detik dari sudut, kualitas dan lokasi yang sama, dengan cerita macet, sprint angkot dan formula. Acak urutan pada 18 orang, enam warga, enam perantau dan enam pemain balap di luar Malang. Minta mereka memilih satu yang ingin langsung dimainkan dan menjelaskan tujuannya. Jangan menyamakan pilihan video dengan retensi. Bila formula menang, buat satu mobil uji dengan kamera rendah di sektor yang sama.

**Tahap B — gunakan Tunjungan yang sudah ada.** Bandingkan start Brum sekarang dengan sprint terbantu pada 12 pemain baru, urutan dibalik untuk separuh peserta. Amati tanpa mengajari. Catat waktu ke input pertama, salah tekan, waktu melawan pagar, penyelesaian dan ulang tanpa disuruh. Pisahkan pengujian pengenalan Malang supaya efek kota baru tidak menutupi kendali buruk.

**Tahap C — uji tautan pada minimal 50 pemain unik dan beberapa grup berbeda.** Pisahkan teman pembuat dari penerima generasi kedua. Catat buka tautan → siap dikendalikan → mulai → sektor → finis → ulang → buat tautan → penerima lain mulai → penerima finis → kembali esok. Gunakan ID tantangan acak, hindari mengambil kontak. Klik tombol bagikan tidak cukup untuk menghitung duel berhasil.

| Ambang keputusan internal awal | Jika meleset |
|---|---|
| Sedikitnya 8 dari 12 pemain baru finis tanpa petunjuk dalam dua percobaan | Benahi kamera, rem dan pemulihan sebelum menambah lokasi |
| Sedikitnya 6 dari 12 memilih ulang tanpa diminta | Coba selisih per sektor dan restart lebih cepat. Jika tetap rendah, bandingkan mode ramai |
| Sedikitnya 10 dari 50 pemain awal mendatangkan satu penerima unik yang mulai bermain | Periksa pratinjau tautan, kecepatan muat dan relevansi tantangan. Jangan bangun liga dulu |
| Waktu frame p95 maksimal 33,3 ms di HP sasaran setelah lima menit, ulang ke kendali kurang dari dua detik | Kurangi efek dan pekerjaan saat restart. Catat perangkat, browser, suhu dan jaringan |
| Formula menarik lebih banyak percobaan kedua pada dua kelompok berbeda dengan performa sebanding | Naikkan jadi event berikutnya. Bandingkan juga waktu produksi per sektor |

Angka ini merupakan batas eksperimen yang diusulkan, bukan tolok ukur industri atau proyeksi pasar. Pada sampel kecil laporkan hitungan mentah. Untuk retensi D1 dan D7 tunggu kelompok pemain mencapai usia tersebut. Tunda keputusan ekspansi jika selisih hanya satu atau dua orang.

**Urutan investasi.** Perbaiki kendali dan rekaman → buktikan satu sektor Tunjungan bisa dinikmati → buat satu sudut Kayutangan yang dikenali → uji duel lewat tautan → baru pilih event formula atau Balap Rame. Selama tahap ini tunda peta se-Malang, multiplayer sinkron, ekonomi kosmetik dan hadiah uang. Jika orang suka tampilan tetapi tidak mengulang, kota kedua tidak akan menjawab penyebabnya.

### Batas laporan

Audit mencakup pembacaan sumber lokal, dokumentasi dua contoh GitHub, HTML publik dan FAQ resmi Insyntive, lima gambar dari pengguna, sumber pasar tertaut, build, pemeriksaan tipe dan uji logika lokal. Game pesaing tidak dimainkan langsung. Belum ada pengukuran FPS, uji sentuh fisik, uji layanan produksi, wawancara pemain atau data penjualan. Temuan kode yang belum direproduksi di UI adalah risiko yang perlu diuji. Tidak ada perubahan pada kode game.

