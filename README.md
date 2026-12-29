# Payra

Aplikasi web ringan untuk mencatat cicilan barang yang dibelikan pemberi modal (admin) kepada user. Dibangun dengan Node.js LTS, Express, SQLite (`node:sqlite`), EJS, CSS, dan JavaScript biasa, serta kompatibel dengan server Linux x64 maupun ARM.

## Fitur Utama
- **Aturan Bisnis**:
  - Tagihan tetap tanpa bunga berjalan dan tanpa denda.
  - Satu user dapat memiliki banyak barang cicilan.
  - Nilai uang disimpan sebagai bilangan bulat rupiah.
  - Sisa pembulatan cicilan dimasukkan ke cicilan terakhir.
  - Penanganan jatuh tempo tanggal 31 (menyesuaikan akhir bulan, termasuk Februari/tahun kabisat).
  - Zona waktu `Asia/Jakarta` dan antarmuka berbahasa Indonesia.
- **Admin**:
  - Ringkasan modal keluar, uang masuk, sisa piutang, dan daftar tagihan.
  - Tambah, ubah, dan nonaktifkan user (login menggunakan nomor HP + PIN 6 digit).
  - Tambah dan ubah barang cicilan.
  - Catat pembayaran (menolak nominal melebihi sisa tagihan) dan batalkan pembayaran (soft-cancel dengan `dibatalkan_pada`, tidak dihapus permanen).
- **User**:
  - Tampilan hanya baca (*read-only*) untuk data milik sendiri: sisa tagihan, progres `"Sudah X dari Y cicilan"`, kotak cicilan hijau bertanda centang, jatuh tempo berikutnya, dan riwayat pembayaran.
- **Keamanan**:
  - Hash kata sandi dan PIN menggunakan `bcryptjs`.
  - Sesi cookie `httpOnly` dengan rotasi sesi saat masuk.
  - Perlindungan CSRF, pembatasan percobaan masuk (*rate limit*), dan header keamanan `helmet`.

## Instalasi
Prasyarat: **Node.js 22+ / 24 LTS** (sudah menyertakan modul bawaan `node:sqlite`).

```bash
npm install
```

## Konfigurasi
Salin berkas `.env.example` menjadi `.env`, lalu sesuaikan nilainya:

```bash
cp .env.example .env
```

Variabel lingkungan yang tersedia:
- `PORT`: port server (default `5000`).
- `NODE_ENV`: `development` atau `production`.
- `TZ`: zona waktu aplikasi (default `Asia/Jakarta`).
- `DB_PATH`: lokasi berkas basis data SQLite (default `./payra.db`).
- `SESSION_SECRET`: kunci acak untuk konfigurasi sesi.
- `TRUST_PROXY`: isi `1` jika aplikasi dijalankan di balik reverse proxy (misalnya Nginx/Caddy) agar cookie `Secure` dan pembatasan IP bekerja akurat.

## Membuat Admin Pertama
Aplikasi tidak memiliki akun bawaan di dalam kode. Buat akun admin pertama melalui CLI:

```bash
npm run create-admin
```

Atau langsung dengan argumen:

```bash
node src/cli/createAdmin.js --nama "Nama Admin" --username "admin" --password "kataSandiMinimal8Karakter"
```

## Menjalankan Aplikasi
- Mode pengembangan (*auto-reload*):
  ```bash
  npm run dev
  ```
- Mode produksi:
  ```bash
  npm start
  ```

Buka `http://localhost:5000/masuk` di browser.

## Kinerja
- Font (Plus Jakarta Sans & Newsreader) disajikan sendiri dari `public/fonts`, tidak lagi memanggil Google Fonts, sehingga halaman tidak menunggu jaringan pihak ketiga. Lisensi OFL tersedia di folder yang sama.
- Semua respons teks (HTML, CSS, JS) dikompresi Brotli/gzip oleh middleware `compression`.
- Aset statis di-cache browser selama 30 hari. Jika mengubah `styles.css`, `theme.js`, `masuk.js`, atau `kalkulator.js`, naikkan angka `?v=` di `src/views/partials/head.ejs` dan view terkait agar pengguna menerima versi baru.
- Jalankan dengan `NODE_ENV=production` agar template EJS di-cache dan tidak dibaca ulang dari disk setiap permintaan.

## Pengujian
Jalankan seluruh unit test dan integration test:

```bash
npm test
```

Periksa kerentanan dependensi:

```bash
npm audit
```

## Cadangan Basis Data (Backup)
Simpan cadangan ke folder `cadangan/` (sudah diabaikan oleh `.gitignore`).

### Cara aman dengan `sqlite3` CLI (saat server berjalan):
```bash
mkdir -p cadangan
sqlite3 payra.db ".backup 'cadangan/payra-$(date +%Y%m%d-%H%M%S).db'"
```

### Cara manual (hentikan server terlebih dahulu):
```bash
mkdir -p cadangan
cp payra.db "cadangan/payra-$(date +%Y%m%d-%H%M%S).db"
```

### Pemulihan (*Restore*):
Hentikan server, salin berkas cadangan ke lokasi `DB_PATH` (hapus berkas `-wal` / `-shm` lama jika ada), lalu jalankan server kembali.
