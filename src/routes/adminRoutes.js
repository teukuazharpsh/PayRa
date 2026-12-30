const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { requireAdmin } = require('../middleware/authMiddleware');
const { formatKodeAcak } = require('../services/authService');
const { resolveDbPath, closeDb } = require('../db/connection');
const {
  hariIniJakarta,
  catatPembayaran,
  batalkanPembayaran
} = require('../services/cicilanService');
const {
  cekStatusGit,
  cekPembaruan,
  jalankanUpdateOta,
  jadwalkanRestart
} = require('../services/otaService');
const {
  timestampLabel,
  buatSnapshotDb,
  pulihkanDariFile
} = require('../services/backupService');
const {
  getGdriveConfig,
  isGdriveConfigured,
  uploadBackupToGdrive,
  listBackupsFromGdrive,
  downloadBackupFromGdrive
} = require('../services/gdriveService');
const {
  parseId,
  parseBilanganBulat,
  validasiTanggalIso,
  SUMBER_DANA,
  SUMBER_DANA_DEFAULT,
  daftarUser,
  ambilUserById,
  tambahUser,
  ubahUser,
  ubahStatusAktifUser,
  tambahBarang,
  ubahBarang,
  ambilDetailBarang,
  ambilRingkasanAdmin
} = require('../services/adminService');

const formatterAngka = new Intl.NumberFormat('id-ID');

function formatRupiah(angka) {
  return 'Rp' + formatterAngka.format(Number(angka || 0)).replace(/\./g, ' ');
}

const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatTanggalId(isoDate, denganTahun = true) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || '-';
  }
  const [tahun, bulan, hari] = isoDate.split('-').map(Number);
  const namaBulan = BULAN_ID[bulan - 1] || '';
  return denganTahun ? `${hari} ${namaBulan} ${tahun}` : `${hari} ${namaBulan}`;
}

const BULAN_PANJANG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function formatBulanTahun(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || '-';
  }
  const [tahun, bulan] = isoDate.split('-').map(Number);
  return `${BULAN_PANJANG[bulan - 1] || ''} ${tahun}`.trim();
}

// Status Git dipakai hanya untuk informasi di halaman Konfigurasi.
// Perintah git relatif lambat, jadi hasilnya disimpan sebentar dan
// diperbarui di latar belakang agar halaman tidak ikut menunggu.
const TTL_STATUS_GIT_MS = 30000;
let cacheStatusGit = { nilai: null, waktu: 0, sedang: null };

function perbaruiStatusGit() {
  if (cacheStatusGit.sedang) {
    return cacheStatusGit.sedang;
  }
  const target = cacheStatusGit;
  target.sedang = cekStatusGit()
    .then((nilai) => {
      if (cacheStatusGit === target) {
        target.nilai = nilai;
        target.waktu = Date.now();
        target.sedang = null;
      }
      return nilai;
    })
    .catch((err) => {
      if (cacheStatusGit === target) {
        target.sedang = null;
      }
      throw err;
    });
  return target.sedang;
}

function ambilStatusGit() {
  if (cacheStatusGit.nilai && Date.now() - cacheStatusGit.waktu < TTL_STATUS_GIT_MS) {
    return Promise.resolve(cacheStatusGit.nilai);
  }
  if (cacheStatusGit.nilai) {
    // Tampilkan nilai lama, segarkan di latar belakang.
    perbaruiStatusGit().catch(() => {});
    return Promise.resolve(cacheStatusGit.nilai);
  }
  return perbaruiStatusGit();
}

function lupakanStatusGit() {
  cacheStatusGit = { nilai: null, waktu: 0, sedang: null };
}

function createAdminRoutes({ db }) {
  const router = express.Router();

  router.use(requireAdmin);
  router.use((req, res, next) => {
    res.locals.formatRupiah = formatRupiah;
    res.locals.formatTanggalId = formatTanggalId;
    res.locals.formatBulanTahun = formatBulanTahun;
    res.locals.formatKodeAcak = formatKodeAcak;
    res.locals.hariIni = hariIniJakarta();
    res.locals.activeNav = 'ringkasan';
    res.locals.sumberDanaList = SUMBER_DANA;
    res.locals.sumberDanaDefault = SUMBER_DANA_DEFAULT;
    next();
  });

  router.get('/', (req, res) => {
    res.locals.activeNav = 'ringkasan';
    const ringkasan = ambilRingkasanAdmin(db);
    res.render('admin/dasbor', { ringkasan });
  });

  // --- Manajemen User ---
  router.get('/user', (req, res) => {
    res.locals.activeNav = 'user';
    const users = daftarUser(db);
    res.render('admin/users', { users, error: null, values: {} });
  });

  router.post('/user', async (req, res) => {
    res.locals.activeNav = 'user';
    try {
      await tambahUser(db, {
        nama: req.body.nama,
        no_hp: req.body.no_hp,
        pin: req.body.pin
      });
      return res.redirect('/admin/user');
    } catch (err) {
      const users = daftarUser(db);
      return res.status(400).render('admin/users', {
        users,
        error: err.message,
        values: {
          nama: req.body.nama || '',
          no_hp: req.body.no_hp || ''
        }
      });
    }
  });

  router.get('/user/:id/ubah', (req, res) => {
    res.locals.activeNav = 'user';
    let targetUser = null;
    try {
      targetUser = ambilUserById(db, req.params.id);
    } catch {
      return res.status(404).send('User tidak ditemukan.');
    }
    if (!targetUser) {
      return res.status(404).send('User tidak ditemukan.');
    }
    return res.render('admin/user_ubah', {
      targetUser,
      error: null,
      values: { nama: targetUser.nama, no_hp: targetUser.no_hp }
    });
  });

  router.post('/user/:id/ubah', async (req, res) => {
    res.locals.activeNav = 'user';
    let targetUser = null;
    try {
      targetUser = ambilUserById(db, req.params.id);
    } catch {
      return res.status(404).send('User tidak ditemukan.');
    }
    if (!targetUser) {
      return res.status(404).send('User tidak ditemukan.');
    }

    try {
      await ubahUser(db, targetUser.id, {
        nama: req.body.nama,
        no_hp: req.body.no_hp,
        pin: req.body.pin
      });
      return res.redirect('/admin/user');
    } catch (err) {
      return res.status(400).render('admin/user_ubah', {
        targetUser,
        error: err.message,
        values: {
          nama: req.body.nama || '',
          no_hp: req.body.no_hp || ''
        }
      });
    }
  });

  router.post('/user/:id/status', (req, res) => {
    try {
      const aktif = req.body.aktif === '1';
      ubahStatusAktifUser(db, req.params.id, aktif);
      return res.redirect('/admin/user');
    } catch (err) {
      return res.status(400).send(err.message);
    }
  });

  // --- Manajemen Barang ---
  router.get('/barang', (req, res) => {
    res.locals.activeNav = 'barang';
    const ringkasan = ambilRingkasanAdmin(db);
    const kata = String(req.query.q || '').trim();
    const kataCari = kata.toLowerCase();
    const items = kataCari
      ? ringkasan.daftarTagihan.filter(
          (it) =>
            it.nama.toLowerCase().includes(kataCari) ||
            it.user_nama.toLowerCase().includes(kataCari)
        )
      : ringkasan.daftarTagihan;
    res.render('admin/barang_list', { items, kata });
  });

  router.get('/barang/tambah', (req, res) => {
    res.locals.activeNav = 'barang';
    const users = daftarUser(db);
    res.render('admin/barang_form', {
      mode: 'tambah',
      users,
      item: null,
      error: null,
      values: {
        tanggal_mulai: hariIniJakarta(),
        tanggal_jatuh_tempo: '1'
      }
    });
  });

  router.post('/barang', (req, res) => {
    res.locals.activeNav = 'barang';
    try {
      const item = tambahBarang(db, req.body);
      return res.redirect(`/admin/barang/${item.id}`);
    } catch (err) {
      const users = daftarUser(db);
      return res.status(400).render('admin/barang_form', {
        mode: 'tambah',
        users,
        item: null,
        error: err.message,
        values: req.body
      });
    }
  });

  router.get('/barang/:id', (req, res) => {
    res.locals.activeNav = 'barang';
    let detail = null;
    try {
      detail = ambilDetailBarang(db, req.params.id);
    } catch {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    if (!detail) {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    return res.render('admin/barang_detail', {
      ...detail,
      error: null,
      values: { tanggal: hariIniJakarta() }
    });
  });

  router.get('/barang/:id/ubah', (req, res) => {
    res.locals.activeNav = 'barang';
    let detail = null;
    try {
      detail = ambilDetailBarang(db, req.params.id);
    } catch {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    if (!detail) {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    const users = daftarUser(db);
    return res.render('admin/barang_form', {
      mode: 'ubah',
      users,
      item: detail.item,
      error: null,
      values: detail.item
    });
  });

  router.post('/barang/:id/ubah', (req, res) => {
    res.locals.activeNav = 'barang';
    let detail = null;
    try {
      detail = ambilDetailBarang(db, req.params.id);
    } catch {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    if (!detail) {
      return res.status(404).send('Barang tidak ditemukan.');
    }

    try {
      const updated = ubahBarang(db, detail.item.id, req.body);
      return res.redirect(`/admin/barang/${updated.id}`);
    } catch (err) {
      const users = daftarUser(db);
      return res.status(400).render('admin/barang_form', {
        mode: 'ubah',
        users,
        item: detail.item,
        error: err.message,
        values: req.body
      });
    }
  });

  // --- Pembayaran ---
  router.get('/pembayaran', (req, res) => {
    res.locals.activeNav = 'pembayaran';
    const ringkasan = ambilRingkasanAdmin(db);
    const itemsAktif = ringkasan.daftarTagihan.filter((i) => i.ringkasan.sisaTagihan > 0);
    const payments = db
      .prepare(
        `SELECT p.*, i.nama AS item_nama, u.nama AS user_nama
         FROM payments p
         JOIN items i ON i.id = p.item_id
         JOIN users u ON u.id = i.user_id
         ORDER BY p.tanggal DESC, p.id DESC
         LIMIT 50`
      )
      .all();
    res.render('admin/pembayaran', {
      itemsAktif,
      payments,
      error: null,
      values: { tanggal: hariIniJakarta() }
    });
  });

  router.post('/pembayaran', (req, res) => {
    res.locals.activeNav = 'pembayaran';
    try {
      const itemId = parseId(req.body.item_id, 'Barang');
      const jumlah = parseBilanganBulat(req.body.jumlah, 'Jumlah pembayaran', { minimal: 1 });
      const tanggal = validasiTanggalIso(req.body.tanggal, 'Tanggal pembayaran');
      const catatan = typeof req.body.catatan === 'string' && req.body.catatan.trim()
        ? req.body.catatan.trim()
        : null;

      const metode = req.body.metode || 'CASH';

      catatPembayaran(db, { itemId, jumlah, tanggal, catatan, metode });
      return res.redirect('/admin/pembayaran');
    } catch (err) {
      const ringkasan = ambilRingkasanAdmin(db);
      const itemsAktif = ringkasan.daftarTagihan.filter((i) => i.ringkasan.sisaTagihan > 0);
      const payments = db
        .prepare(
          `SELECT p.*, i.nama AS item_nama, u.nama AS user_nama
           FROM payments p
           JOIN items i ON i.id = p.item_id
           JOIN users u ON u.id = i.user_id
           ORDER BY p.tanggal DESC, p.id DESC
           LIMIT 50`
        )
        .all();
      return res.status(400).render('admin/pembayaran', {
        itemsAktif,
        payments,
        error: err.message,
        values: req.body
      });
    }
  });

  router.post('/barang/:id/pembayaran', (req, res) => {
    res.locals.activeNav = 'barang';
    let detail = null;
    try {
      detail = ambilDetailBarang(db, req.params.id);
    } catch {
      return res.status(404).send('Barang tidak ditemukan.');
    }
    if (!detail) {
      return res.status(404).send('Barang tidak ditemukan.');
    }

    try {
      const jumlah = parseBilanganBulat(req.body.jumlah, 'Jumlah pembayaran', { minimal: 1 });
      const tanggal = validasiTanggalIso(req.body.tanggal, 'Tanggal pembayaran');
      const catatan = typeof req.body.catatan === 'string' && req.body.catatan.trim()
        ? req.body.catatan.trim()
        : null;

      const metode = req.body.metode || 'CASH';

      catatPembayaran(db, {
        itemId: detail.item.id,
        jumlah,
        tanggal,
        catatan,
        metode
      });
      return res.redirect(`/admin/barang/${detail.item.id}`);
    } catch (err) {
      return res.status(400).render('admin/barang_detail', {
        ...detail,
        error: err.message,
        values: {
          jumlah: req.body.jumlah || '',
          tanggal: req.body.tanggal || hariIniJakarta(),
          catatan: req.body.catatan || ''
        }
      });
    }
  });

  router.post('/pembayaran/:id/batalkan', (req, res) => {
    try {
      const paymentId = parseId(req.params.id, 'ID pembayaran');
      const payment = batalkanPembayaran(db, paymentId);
      return res.redirect(`/admin/barang/${payment.item_id}`);
    } catch (err) {
      return res.status(400).send(err.message);
    }
  });

  // --- Konfigurasi, Update OTA, & Backup/Restore ---
  async function renderKonfigurasi(res, extra = {}, statusCode = 200) {
    const gitStatus = await ambilStatusGit();
    const gdriveAktif = isGdriveConfigured();
    let gdriveFiles = [];
    let gdriveError = null;

    if (gdriveAktif && !extra.skipGdriveList) {
      try {
        gdriveFiles = await listBackupsFromGdrive();
      } catch (err) {
        gdriveError = err.message;
      }
    }

    return res.status(statusCode).render('admin/konfigurasi', {
      gitStatus,
      gdriveAktif,
      gdriveFiles,
      gdriveError,
      cekHasil: null,
      updateHasil: null,
      backupPesan: null,
      error: null,
      ...extra
    });
  }

  router.get('/konfigurasi', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    return renderKonfigurasi(res);
  });

  router.post('/konfigurasi/cek', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    try {
      const cekHasil = await cekPembaruan();
      return renderKonfigurasi(res, { gitStatus: cekHasil, cekHasil });
    } catch (err) {
      return renderKonfigurasi(res, { error: err.message }, 400);
    }
  });

  router.post('/konfigurasi/update', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    try {
      const updateHasil = await jalankanUpdateOta();
      if (updateHasil.diperbarui) {
        lupakanStatusGit();
        jadwalkanRestart({ closeDb });
      }
      return renderKonfigurasi(res, {
        updateHasil,
        skipGdriveList: updateHasil.diperbarui
      });
    } catch (err) {
      return renderKonfigurasi(res, { error: err.message }, 400);
    }
  });

  router.get('/konfigurasi/backup/unduh', (req, res, next) => {
    const dbPath = resolveDbPath();
    const cadanganDir = path.join(path.dirname(dbPath), 'cadangan');
    const namaFile = `payra-${timestampLabel()}.db`;
    const snapshotPath = path.join(cadanganDir, namaFile);

    try {
      buatSnapshotDb(db, snapshotPath);
      return res.download(snapshotPath, namaFile, (err) => {
        fs.rmSync(snapshotPath, { force: true });
        if (err && !res.headersSent) {
          next(err);
        }
      });
    } catch (err) {
      fs.rmSync(snapshotPath, { force: true });
      return next(err);
    }
  });

  router.post('/konfigurasi/backup/gdrive', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    const dbPath = resolveDbPath();
    const cadanganDir = path.join(path.dirname(dbPath), 'cadangan');
    const namaFile = `payra-${timestampLabel()}.db`;
    const snapshotPath = path.join(cadanganDir, namaFile);

    try {
      buatSnapshotDb(db, snapshotPath);
      const uploaded = await uploadBackupToGdrive(snapshotPath, namaFile, getGdriveConfig());
      fs.rmSync(snapshotPath, { force: true });
      return renderKonfigurasi(res, {
        backupPesan: `Backup berhasil diunggah ke Google Drive (${uploaded.name}).`
      });
    } catch (err) {
      fs.rmSync(snapshotPath, { force: true });
      return renderKonfigurasi(res, { error: err.message }, 400);
    }
  });

  router.post('/konfigurasi/restore/gdrive', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    const dbPath = resolveDbPath();
    const cadanganDir = path.join(path.dirname(dbPath), 'cadangan');
    const tempPath = path.join(cadanganDir, `restore-gdrive-${timestampLabel()}.db`);

    try {
      fs.mkdirSync(cadanganDir, { recursive: true });
      await downloadBackupFromGdrive(req.body.file_id, tempPath, getGdriveConfig());
      pulihkanDariFile(tempPath, { dbPath, cadanganDir, closeDb });
      fs.rmSync(tempPath, { force: true });
      jadwalkanRestart({ closeDb });

      return renderKonfigurasi(res, {
        skipGdriveList: true,
        backupPesan: 'Database berhasil dipulihkan dari Google Drive. Server sedang restart otomatis...'
      });
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      return renderKonfigurasi(res, { error: err.message }, 400);
    }
  });

  router.post('/konfigurasi/restore/upload', async (req, res) => {
    res.locals.activeNav = 'konfigurasi';
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return renderKonfigurasi(res, { error: 'Pilih berkas database (.db) terlebih dahulu.' }, 400);
    }

    const dbPath = resolveDbPath();
    const cadanganDir = path.join(path.dirname(dbPath), 'cadangan');
    const tempPath = path.join(cadanganDir, `restore-upload-${timestampLabel()}.db`);

    try {
      fs.mkdirSync(cadanganDir, { recursive: true });
      fs.writeFileSync(tempPath, req.file.buffer);
      pulihkanDariFile(tempPath, { dbPath, cadanganDir, closeDb });
      fs.rmSync(tempPath, { force: true });
      jadwalkanRestart({ closeDb });

      return renderKonfigurasi(res, {
        skipGdriveList: true,
        backupPesan: 'Database berhasil dipulihkan dari berkas upload. Server sedang restart otomatis...'
      });
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      return renderKonfigurasi(res, { error: err.message }, 400);
    }
  });

  // Hangatkan status Git agar halaman Konfigurasi tidak perlu menunggu
  // perintah git pada pembukaan pertama.
  perbaruiStatusGit().catch(() => {});

  return router;
}

module.exports = {
  createAdminRoutes,
  formatRupiah,
  formatTanggalId,
  formatBulanTahun
};
