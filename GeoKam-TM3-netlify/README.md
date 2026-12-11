# GeoKam TM-3: kamera geotag (PWA)

Aplikasi web progresif (PWA) yang meniru fungsi aplikasi kamera geotag untuk survei. Bisa dipasang di layar utama Android/iPhone dan tetap jalan offline.

## Fitur
- **Kamera GeoTag**: foto & video dengan watermark berisi waktu (WIB/WITA/WIT), koordinat WGS84 (desimal/DMS), TM-3° (zona, X, Y), UTM, elevasi, akurasi GPS, arah kompas, dan kode QR ke Google Maps. Mendukung potret/lanskap, garis bantu, senter, dan ganti kamera. GPS juga ditulis ke EXIF foto.
- **Koordinat**: posisi langsung dan konversi bolak-balik WGS84 ⇄ UTM ⇄ TM-3°, termasuk konvergensi grid dan faktor skala. Sudah diuji dengan PROJ/pyproj dan cocok sampai milimeter.
- **Utara sejati / magnetis**: pilih acuan dan isi deklinasi magnetis di Pengaturan.
- **Galeri GeoTag**: tampilan Grid, Besar, dan Daftar. Bisa membuka, memperbesar, mengunduh, membagikan, membuka peta, dan menghapus.
- **Pembuat Dokumen PDF A4**: jenis kegiatan (Dokumentasi Lapangan, Inspeksi Lokasi, Survei Tanah, atau isi sendiri), 1/2/4 foto per halaman, pilihan foto saja atau foto + keterangan yang bisa diedit, halaman otomatis, pratinjau, dan foto dari galeri maupun perangkat.
- **Lacak Lokasi Foto**: membaca GPS/EXIF foto apa pun, lalu menampilkan jarak dan panah arah ke lokasi itu dari posisi Anda.
- Semua data diproses dan disimpan **di perangkat** (IndexedDB). Tidak ada server dan tidak ada data yang dikirim.

## Cara memasang (wajib HTTPS)
Kamera, GPS, dan kompas hanya berfungsi di alamat **https://**.

**Paling mudah: Netlify Drop**
1. Ekstrak zip ini.
2. Buka https://app.netlify.com/drop, lalu seret folder `geokam` ke sana.
3. Buka tautan https yang diberikan di Chrome HP, lalu pilih menu ⋮ → **Tambahkan ke layar utama / Instal aplikasi**.

**Alternatif:** GitHub Pages, Vercel, Cloudflare Pages, atau hosting apa pun dengan HTTPS.

**Untuk dijadikan APK / dirilis di Play Store:** masukkan URL hasil hosting ke https://www.pwabuilder.com. Situs itu membuat paket Android (TWA) yang bisa langsung dipasang atau diunggah ke Play Console.

Untuk uji lokal di komputer: `python3 -m http.server` di folder ini, lalu buka http://localhost:8000 (localhost dianggap aman oleh browser).

## Struktur
```
index.html            tampilan & gaya
app.js                logika kamera, watermark, galeri, PDF, pelacak
geo.js                rumus proyeksi Transverse Mercator (UTM, TM-3° BPN)
sw.js                 cache offline
manifest.webmanifest  data instalasi PWA
lib/                  jsPDF, qrcode-generator, piexifjs, exifr (lisensi MIT)
icons/                ikon aplikasi
```

## Parameter TM-3°
Zona 3° (mis. 48.1 MS 103,5°, 48.2 MS 106,5°), k₀ = 0,9999, False Easting 200.000 m, False Northing 1.500.000 m, ellipsoid WGS84.

## Catatan
- Akurasi bergantung pada sensor dan sinyal GPS perangkat. Elevasi dari browser biasanya tinggi elipsoid, bukan MSL.
- Arah kompas di browser membaca utara magnetis. Isi deklinasi agar utara sejati benar.
- Video direkam dalam format MP4 atau WebM, tergantung browser.
- Unduh berkas penting secara berkala, karena data browser bisa terhapus jika situs dibersihkan.
