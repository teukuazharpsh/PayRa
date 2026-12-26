const express = require('express');
const { loginUserByKode, loginAdmin } = require('../services/authService');
const {
  rotasiSesi,
  hapusSesi,
  formatCookieSesi,
  formatHapusCookieSesi
} = require('../services/sessionService');
const { isSecureCookie } = require('../middleware/authMiddleware');

function createAuthRoutes({ db, rateLimiter }) {
  const router = express.Router();

  router.get('/masuk', (req, res) => {
    if (req.user) {
      return res.redirect('/');
    }
    const tab = req.query.tab === 'admin' ? 'admin' : 'user';
    return res.render('masuk', { tab, error: null, values: {} });
  });

  router.post('/masuk/user', async (req, res, next) => {
    try {
      const limitKey = `login:${req.ip || 'unknown'}`;
      const batas = rateLimiter.cekBatas(limitKey);
      if (batas.diblokir) {
        return res.status(429).render('masuk', {
          tab: 'user',
          error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${Math.ceil(batas.sisaDetik / 60)} menit.`,
          values: {
            kode_1: req.body.kode_1 || '',
            kode_2: req.body.kode_2 || '',
            kode_3: req.body.kode_3 || ''
          }
        });
      }

      const kode1 = String(req.body.kode_1 || '').trim();
      const kode2 = String(req.body.kode_2 || '').trim();
      const kode3 = String(req.body.kode_3 || '').trim();
      const kodeGabungan = req.body.kode_acak || `${kode1}${kode2}${kode3}`;

      const user = await loginUserByKode(db, kodeGabungan);

      if (!user) {
        rateLimiter.catatGagal(limitKey);
        return res.status(401).render('masuk', {
          tab: 'user',
          error: 'ID acak tidak ditemukan atau akun sedang nonaktif.',
          values: { kode_1: kode1, kode_2: kode2, kode_3: kode3 }
        });
      }

      rateLimiter.reset(limitKey);
      const sesiBaru = rotasiSesi(db, req.session && req.session.id, user.id);
      res.setHeader(
        'Set-Cookie',
        formatCookieSesi(sesiBaru.id, { secure: isSecureCookie(req) })
      );
      return res.redirect('/dasbor');
    } catch (err) {
      return next(err);
    }
  });

  router.post('/masuk/admin', async (req, res, next) => {
    try {
      const limitKey = `login:${req.ip || 'unknown'}`;
      const batas = rateLimiter.cekBatas(limitKey);
      if (batas.diblokir) {
        return res.status(429).render('masuk', {
          tab: 'admin',
          error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${Math.ceil(batas.sisaDetik / 60)} menit.`,
          values: { username: req.body.username || '' }
        });
      }

      const username = req.body.username || '';
      const password = req.body.password || '';
      const admin = await loginAdmin(db, { username, password });

      if (!admin) {
        rateLimiter.catatGagal(limitKey);
        return res.status(401).render('masuk', {
          tab: 'admin',
          error: 'Nama pengguna atau kata sandi salah.',
          values: { username }
        });
      }

      rateLimiter.reset(limitKey);
      const sesiBaru = rotasiSesi(db, req.session && req.session.id, admin.id);
      res.setHeader(
        'Set-Cookie',
        formatCookieSesi(sesiBaru.id, { secure: isSecureCookie(req) })
      );
      return res.redirect('/admin');
    } catch (err) {
      return next(err);
    }
  });

  router.post('/keluar', (req, res) => {
    if (req.session && req.session.id) {
      hapusSesi(db, req.session.id);
    }
    res.setHeader(
      'Set-Cookie',
      formatHapusCookieSesi({ secure: isSecureCookie(req) })
    );
    return res.redirect('/masuk');
  });

  return router;
}

module.exports = {
  createAuthRoutes
};
