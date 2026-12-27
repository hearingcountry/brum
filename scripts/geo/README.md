# Peta geografis Brum

Data jalan, tapak bangunan, ruang hijau dan air © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), tersedia dengan lisensi [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Berkas data turunan *-city.ts dan *-line.ts di repositori ini dibagikan dengan ODbL 1.0. Google Maps hanya dipakai sebagai pembanding visual.

| Area | Batas ekstrak OSM (barat,selatan,timur,utara) | Panjang garis sumber | Lap game | Tapak |
|---|---|---:|---:|---:|
| Bundaran HI | 106.815,-6.203,106.829,-6.185 | 1.834,30 m | 1.828,31 m | 185 |
| SCBD | 106.801,-6.234,106.817,-6.219 | 1.895,03 m | 1.886,47 m | 285 |
| Tunjungan | 112.733,-7.267,112.747,-7.252 | 3.357,49 m | 3.339,90 m | 1.867 |
| Kayutangan | 112.622,-7.987,112.640,-7.966 | 2.403,78 m | 2.387 m | 1.311 |
| Veteran · UB | 112.603,-7.964,112.624,-7.944 | 3.316,63 m | 3.298 m | 620 |
| Malioboro | 110.359,-7.804,110.372,-7.780 | 3.230,62 m | 3.222 m | 2.957 |

Satu unit dunia sama dengan satu meter horizontal. File garis merekam origin [bujur, lintang], metresPerDegree [timur, utara], garis mentah dan sampel setiap sekitar empat meter. Balik proyeksi dengan lon = lon0 + x / east dan lat = lat0 - z / north. Penghalusan lokal mengurangi sudut tajam di simpang. Tes geometris membandingkan 1.200 sampel spline dengan segmen terdekat di garis OSM, tanpa mengukur kesalahan survei OSM terhadap jalan di lapangan.

Lintasan tertutup mengikuti jaringan jalan tanpa mempertimbangkan larangan arah lalu lintas umum. Bukan panduan navigasi. Lebar trek 15 m, permukaan datar, ramp, tumbuhan, tekstur fasad, furnitur dan rambu adalah interpretasi game. Tinggi memakai height, lalu building:levels dikali 3,6 m, lalu estimasi 7 atau 12 m berdasarkan luas. Untuk Kayutangan, Veteran dan Malioboro, nilai height di atas 48 m yang juga melebihi lima meter per lantai diabaikan karena jelas salah (misalnya 75 m untuk enam lantai). Ekspor mengambil poligon way sederhana, menyisihkan tapak dalam 7,5 m dari garis lintasan, bangunan sangat kecil dan bangunan rendah yang jauh. Relasi multipoligon serta elevasi medan belum diimpor.

## Regenerasi

Python dengan networkx dan shapely. Simpan ekstrak JSON dari endpoint https://api.openstreetmap.org/api/0.6/map.json?bbox= dengan batas di tabel sebagai hi.json, jkt.json, sby.json, kyt.json, vet.json dan mlb.json di direktori kerja. Endpoint menolak kotak Malioboro sekaligus: ambil dua potongan dengan batas lintang -7.792 lalu gabungkan elemennya (buang id ganda) menjadi mlb.json. Dari root proyek jalankan:

    python scripts/geo/export.py hi
    python scripts/geo/export.py jkt
    python scripts/geo/export.py sby
    python scripts/geo/export.py kyt
    python scripts/geo/export.py vet
    python scripts/geo/export.py mlb
    pnpm test

Data OSM dapat berubah. Periksa simpang, loop, jarak dan posisi sektor sebelum merilis versi baru. Bundaran HI mengikuti ruas Sudirman dan Thamrin dengan dua sambungan putar balik khusus balapan. Patung dan air mancur dimodelkan secara artistik. Rute Veteran memakai jalan dalam kampus Universitas Brawijaya yang di lapangan bersifat akses terbatas. Landmark di Kayutangan, Veteran, Malioboro dan Tunjungan (apps/web/src/render/tracks/landmarks) digambar dengan tangan: posisi mengikuti OSM, sedangkan tinggi, warna, tahun pada papan dan sebagian penempatan adalah perkiraan. Rekor geo-v2 memakai ruang penyimpanan terpisah dari versi arcade. Profil lama tetap disimpan dan progres nonwaktu diwarisi.
