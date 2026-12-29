const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const { getDb } = require('./db/connection');
const { runMigrations } = require('./db/migrate');
const { createLoginRateLimiter } = require('./services/rateLimitService');
const {
  attachSession,
  csrfProtection,
  requireAuth
} = require('./middleware/authMiddleware');
const { parseMultipartSingleFile } = require('./middleware/uploadMiddleware');
const { createAuthRoutes } = require('./routes/authRoutes');
const { createAdminRoutes } = require('./routes/adminRoutes');
const { createUserRoutes } = require('./routes/userRoutes');

function createApp({ db, rateLimiter } = {}) {
  const activeDb = db || getDb();
  runMigrations(activeDb);

  const activeLimiter = rateLimiter || createLoginRateLimiter();
  const app = express();

  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : process.env.TRUST_PROXY);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null
        }
      }
    })
  );

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  if (process.env.NODE_ENV === 'production') {
    app.enable('view cache');
  }

  app.use(compression());
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(
    express.static(path.join(__dirname, '..', 'public'), {
      maxAge: '30d',
      immutable: true
    })
  );

  app.get('/health', (req, res) => {
    res.status(200).json({
      status: 'ok',
      app: 'Payra',
      timezone: process.env.TZ || 'Asia/Jakarta'
    });
  });

  app.use(attachSession(activeDb));
  app.post('/admin/konfigurasi/restore/upload', parseMultipartSingleFile('backup_db'));
  app.use(csrfProtection);
  app.use(createAuthRoutes({ db: activeDb, rateLimiter: activeLimiter }));
  app.use('/admin', createAdminRoutes({ db: activeDb }));
  app.use(createUserRoutes({ db: activeDb }));

  app.get('/', requireAuth, (req, res) => {
    if (req.user.role === 'admin') {
      return res.redirect('/admin');
    }
    return res.redirect('/dasbor');
  });

  app.use((req, res) => {
    res.status(404).render('error', {
      statusCode: 404,
      judul: 'Halaman Tidak Ditemukan',
      pesan: 'Halaman yang Anda cari tidak tersedia.'
    });
  });

  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) {
      return next(err);
    }
    return res.status(500).render('error', {
      statusCode: 500,
      judul: 'Kesalahan Server',
      pesan: 'Terjadi kesalahan pada server. Silakan coba beberapa saat lagi.'
    });
  });

  return app;
}

module.exports = {
  createApp
};
