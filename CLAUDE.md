# Payra

Aplikasi web untuk mencatat cicilan barang yang dibelikan pemberi modal (admin) kepada user.

## Teknologi
- Node.js LTS
- Express
- SQLite
- EJS
- CSS dan JavaScript biasa (tanpa framework frontend)
- Ringan dan kompatibel dengan server Linux x64 maupun ARM

## Aturan Bisnis
- Admin mengelola user, barang, dan pembayaran.
- User hanya dapat melihat datanya sendiri: cicilan ke berapa, sisa tagihan, jatuh tempo berikutnya, dan riwayat pembayaran.
- Tagihan bersifat tetap, tanpa bunga berjalan dan tanpa denda.
- Satu user boleh memiliki banyak barang.
- Nilai uang disimpan sebagai bilangan bulat rupiah.
- Zona waktu: `Asia/Jakarta`.
- Antarmuka berbahasa Indonesia.

## Cara Kerja
1. Kerjakan **hanya** tahap yang diminta oleh pengguna.
2. Jangan menulis atau mengubah kode di luar tahap yang sedang diminta.
3. Setelah menyelesaikan satu tahap, jelaskan cara mengujinya.
4. Berhenti dan tunggu persetujuan pengguna sebelum melanjutkan ke tahap berikutnya.
