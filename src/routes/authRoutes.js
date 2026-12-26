const express = require('express');
const { loginUser, loginAdmin } = require('../services/authService');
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
          values: { no_hp: req.body.no_hp || '' }
        });
      }

      const noHp = req.body.no_hp || '';
      const pin = req.body.pin || '';
      const user = await loginUser(db, { noHp, pin });

      if (!user) {
        rateLimiter.catatGagal(limitKey);
        return res.status(401).render('masuk', {
          tab: 'user',
          error: 'Nomor HP atau PIN salah.',
          values: { no_hp: noHp }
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
