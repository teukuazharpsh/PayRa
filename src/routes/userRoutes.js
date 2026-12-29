const express = require('express');
const { requireUser } = require('../middleware/authMiddleware');
const { formatRupiah, formatTanggalId, formatBulanTahun } = require('./adminRoutes');
const { sapaanWaktuJakarta } = require('../services/cicilanService');
const {
  ambilDaftarBarangUser,
  ambilDetailBarangUser,
  hitungRingkasanUser
} = require('../services/userService');

function createUserRoutes({ db }) {
  const router = express.Router();

  router.use((req, res, next) => {
    res.locals.formatRupiah = formatRupiah;
    res.locals.formatTanggalId = formatTanggalId;
    res.locals.formatBulanTahun = formatBulanTahun;
    res.locals.sapaanWaktu = sapaanWaktuJakarta();
    next();
  });

  router.get('/dasbor', requireUser, (req, res) => {
    const items = ambilDaftarBarangUser(db, req.user.id);
    const ringkasanUser = hitungRingkasanUser(items);
    res.render('user/dasbor', { items, ringkasanUser });
  });

  router.get('/barang/:id', requireUser, (req, res) => {
    let detail = null;
    try {
      detail = ambilDetailBarangUser(db, req.params.id, req.user.id);
    } catch {
      return res.status(404).send('Barang tidak ditemukan.');
    }

    if (!detail) {
      return res.status(404).send('Barang tidak ditemukan.');
    }

    return res.render('user/barang_detail', detail);
  });

  return router;
}

module.exports = {
  createUserRoutes
};
