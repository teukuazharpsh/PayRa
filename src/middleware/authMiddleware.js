const crypto = require('node:crypto');
const {
  SESSION_COOKIE_NAME,
  parseCookies,
  buatSesi,
  ambilSesi,
  formatCookieSesi
} = require('../services/sessionService');

function isSecureCookie(req) {
  return process.env.NODE_ENV === 'production' && (req.secure || req.headers['x-forwarded-proto'] === 'https');
}

function attachSession(db) {
  return (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE_NAME];
    let sesi = ambilSesi(db, sid);

    if (!sesi && (req.method === 'GET' || req.method === 'HEAD')) {
      sesi = buatSesi(db, null);
      res.setHeader(
        'Set-Cookie',
        formatCookieSesi(sesi.id, { secure: isSecureCookie(req) })
      );
    }

    req.session = sesi;
    req.user = sesi ? sesi.user : null;
    res.locals.user = req.user;
    res.locals.csrfToken = sesi ? sesi.csrf_token : '';
    next();
  };
}

function tokenCocok(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string' || !expected || !actual) {
    return false;
  }
  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(actual, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function csrfProtection(req, res, next) {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  const submittedToken =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'];

  if (!req.session || !tokenCocok(req.session.csrf_token, submittedToken)) {
    return res.status(403).render('error', {
      statusCode: 403,
      judul: 'Akses Ditolak',
      pesan: 'Permintaan tidak valid karena token keamanan (CSRF) tidak cocok.'
    });
  }

  return next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.redirect('/masuk');
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.redirect('/masuk');
  }
  if (req.user.role !== 'admin') {
    return res.status(403).render('error', {
      statusCode: 403,
      judul: 'Akses Ditolak',
      pesan: 'Anda tidak memiliki izin untuk membuka halaman ini.'
    });
  }
  return next();
}

function requireUser(req, res, next) {
  if (!req.user) {
    return res.redirect('/masuk');
  }
  if (req.user.role !== 'user') {
    return res.status(403).render('error', {
      statusCode: 403,
      judul: 'Akses Ditolak',
      pesan: 'Halaman ini hanya tersedia untuk akun user.'
    });
  }
  return next();
}

module.exports = {
  isSecureCookie,
  attachSession,
  csrfProtection,
  requireAuth,
  requireAdmin,
  requireUser
};
