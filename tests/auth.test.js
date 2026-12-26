const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const {
  normalisasiNoHp,
  normalisasiKodeAcak,
  formatKodeAcak,
  hashRahasia,
  buatAdminPertama,
  loginUser,
  loginUserByKode,
  loginAdmin
} = require('../src/services/authService');
const { createLoginRateLimiter } = require('../src/services/rateLimitService');
const { createApp } = require('../src/app');

function ekstrakCookieDanCsrf(res, html) {
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  return {
    cookie,
    setCookie,
    csrf: match ? match[1] : ''
  };
}

test('buatAdminPertama menyimpan hash bcrypt dan menolak admin kedua', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  try {
    const admin = await buatAdminPertama(db, {
      nama: 'Pemilik Modal',
      username: 'admin1',
      password: 'passwordAman123'
    });
    assert.equal(admin.username, 'admin1');
    assert.equal(admin.role, 'admin');

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(admin.id);
    assert.ok(row.password_hash.startsWith('$2'));

    const hasilLogin = await loginAdmin(db, {
      username: 'admin1',
      password: 'passwordAman123'
    });
    assert.equal(hasilLogin.id, admin.id);

    await assert.rejects(
      () =>
        buatAdminPertama(db, {
          nama: 'Admin Kedua',
          username: 'admin2',
          password: 'passwordAman123'
        }),
      /sudah ada/
    );
  } finally {
    db.close();
  }
});

test('user login dengan nomor HP dan PIN 6 digit (hash bcrypt)', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  try {
    const pinHash = await hashRahasia('123456');
    db.prepare('INSERT INTO users (nama, no_hp, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('Siti', normalisasiNoHp('+62 812-3456-7890'), pinHash, 'user');

    const ok = await loginUser(db, { noHp: '081234567890', pin: '123456' });
    assert.equal(ok.nama, 'Siti');

    const salah = await loginUser(db, { noHp: '081234567890', pin: '654321' });
    assert.equal(salah, null);
  } finally {
    db.close();
  }
});

test('alur masuk HTTP: cookie httpOnly, perlindungan CSRF, rate limit, dan keluar', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const pinHash = await hashRahasia('246810');
  db.prepare('INSERT INTO users (nama, no_hp, password_hash, role, kode_acak) VALUES (?, ?, ?, ?, ?)')
    .run('Andi', '081122334455', pinHash, 'user', '2A34GH1AA');

  assert.equal(formatKodeAcak('2A34GH1AA'), '2A3 4GH 1AA');
  assert.equal(normalisasiKodeAcak('2a3 4gh 1aa'), '2A34GH1AA');
  assert.ok(await loginUserByKode(db, '2A3 4GH 1AA'));

  const limiter = createLoginRateLimiter({ maxAttempts: 3, windowMs: 60000 });
  const app = createApp({ db, rateLimiter: limiter });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Tolak POST tanpa CSRF token
    const resTanpaCsrf = await fetch(`${baseUrl}/masuk/user`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ kode_1: '2A3', kode_2: '4GH', kode_3: '1AA' })
    });
    assert.equal(resTanpaCsrf.status, 403);

    // 2. Ambil halaman /masuk untuk mendapat sesi cookie httpOnly dan CSRF token
    const resGetMasuk = await fetch(`${baseUrl}/masuk`);
    assert.equal(resGetMasuk.status, 200);
    const htmlMasuk = await resGetMasuk.text();
    const { cookie, setCookie, csrf } = ekstrakCookieDanCsrf(resGetMasuk, htmlMasuk);
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(csrf.length > 10);

    // 3. Coba salah kode 3x hingga kena rate limit 429
    for (let i = 0; i < 3; i += 1) {
      const resGagal = await fetch(`${baseUrl}/masuk/user`, {
        method: 'POST',
        headers: {
          cookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({ _csrf: csrf, kode_1: '000', kode_2: '000', kode_3: '000' })
      });
      assert.equal(resGagal.status, 401);
    }

    const resDiblokir = await fetch(`${baseUrl}/masuk/user`, {
      method: 'POST',
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ _csrf: csrf, kode_1: '2A3', kode_2: '4GH', kode_3: '1AA' })
    });
    assert.equal(resDiblokir.status, 429);

    // 4. Reset limiter lalu login berhasil dengan 3 kotak
    limiter.reset('login:::ffff:127.0.0.1');
    limiter.reset('login:127.0.0.1');

    const resBerhasil = await fetch(`${baseUrl}/masuk/user`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ _csrf: csrf, kode_1: '2A3', kode_2: '4GH', kode_3: '1AA' })
    });
    assert.equal(resBerhasil.status, 302);
    assert.equal(resBerhasil.headers.get('location'), '/dasbor');
    const cookieLogin = (resBerhasil.headers.get('set-cookie') || '').split(';')[0];
    assert.notEqual(cookieLogin, cookie); // rotasi sesi saat login

    // 5. Akses halaman terproteksi /dasbor setelah login
    const resBeranda = await fetch(`${baseUrl}/dasbor`, {
      headers: { cookie: cookieLogin }
    });
    assert.equal(resBeranda.status, 200);
    const htmlBeranda = await resBeranda.text();
    assert.ok(htmlBeranda.includes('Andi'));
    const { csrf: csrfBeranda } = ekstrakCookieDanCsrf(resBeranda, htmlBeranda);

    // 6. Keluar
    const resKeluar = await fetch(`${baseUrl}/keluar`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        cookie: cookieLogin,
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ _csrf: csrfBeranda })
    });
    assert.equal(resKeluar.status, 302);
    assert.equal(resKeluar.headers.get('location'), '/masuk');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
