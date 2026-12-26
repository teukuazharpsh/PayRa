const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'payra_sid';
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 hari

function parseCookies(cookieHeader) {
  const hasil = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return hasil;
  }

  const bagian = cookieHeader.split(';');
  for (const item of bagian) {
    const idx = item.indexOf('=');
    if (idx === -1) continue;
    const kunci = item.slice(0, idx).trim();
    const nilai = item.slice(idx + 1).trim();
    if (kunci) {
      try {
        hasil[kunci] = decodeURIComponent(nilai);
      } catch {
        hasil[kunci] = nilai;
      }
    }
  }
  return hasil;
}

function buatTokenAcak() {
  return crypto.randomBytes(32).toString('hex');
}

function buatSesi(db, userId = null, ttlMs = DEFAULT_TTL_MS, nowMs = Date.now()) {
  const id = buatTokenAcak();
  const csrfToken = buatTokenAcak();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();

  db.prepare(
    'INSERT INTO sessions (id, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)'
  ).run(id, userId, csrfToken, expiresAt);

  return {
    id,
    user_id: userId,
    csrf_token: csrfToken,
    expires_at: expiresAt
  };
}

function ambilSesi(db, sessionId, nowMs = Date.now()) {
  if (!sessionId || typeof sessionId !== 'string') {
    return null;
  }

  const sesi = db
    .prepare(
      `SELECT s.id, s.user_id, s.csrf_token, s.expires_at,
              u.nama AS user_nama, u.username AS user_username,
              u.no_hp AS user_no_hp, u.role AS user_role, u.aktif AS user_aktif
       FROM sessions s
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(sessionId);

  if (!sesi) {
    return null;
  }

  if (Date.parse(sesi.expires_at) <= nowMs) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }

  if (sesi.user_id && sesi.user_aktif !== 1) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }

  return {
    id: sesi.id,
    user_id: sesi.user_id,
    csrf_token: sesi.csrf_token,
    expires_at: sesi.expires_at,
    user: sesi.user_id
      ? {
          id: sesi.user_id,
          nama: sesi.user_nama,
          username: sesi.user_username,
          no_hp: sesi.user_no_hp,
          role: sesi.user_role
        }
      : null
  };
}

function rotasiSesi(db, oldSessionId, userId, ttlMs = DEFAULT_TTL_MS, nowMs = Date.now()) {
  if (oldSessionId) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(oldSessionId);
  }
  return buatSesi(db, userId, ttlMs, nowMs);
}

function hapusSesi(db, sessionId) {
  if (!sessionId) return;
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

function bersihkanSesiKedaluwarsa(db, nowMs = Date.now()) {
  const isoNow = new Date(nowMs).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(isoNow);
}

function formatCookieSesi(sessionId, { maxAgeSeconds = Math.floor(DEFAULT_TTL_MS / 1000), secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function formatHapusCookieSesi({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

module.exports = {
  SESSION_COOKIE_NAME,
  DEFAULT_TTL_MS,
  parseCookies,
  buatSesi,
  ambilSesi,
  rotasiSesi,
  hapusSesi,
  bersihkanSesiKedaluwarsa,
  formatCookieSesi,
  formatHapusCookieSesi
};
