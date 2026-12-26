const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const { buatAdminPertama } = require('../src/services/authService');
const { createApp } = require('../src/app');

function ambilCookie(res) {
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

function ambilCsrf(html) {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  return match ? match[1] : '';
}

test('alur utama: admin kelola user/barang/pembayaran, user pantau cicilan, helmet & halaman galat', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  await buatAdminPertama(db, {
    nama: 'Pemilik Modal',
    username: 'boss',
    password: 'passwordRahasia99'
  });

  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Cek header keamanan helmet dan halaman 404
    const res404 = await fetch(`${baseUrl}/halaman-tidak-ada`);
    assert.equal(res404.status, 404);
    assert.ok(res404.headers.get('x-content-type-options') === 'nosniff');
    assert.ok(res404.headers.get('content-security-policy'));
    assert.ok(!res404.headers.get('content-security-policy').includes('upgrade-insecure-requests'));
    assert.equal(res404.headers.get('x-powered-by'), null);
    const html404 = await res404.text();
    assert.ok(html404.includes('Halaman Tidak Ditemukan'));

    // 2. Admin masuk
    const resMasukAdmin = await fetch(`${baseUrl}/masuk?tab=admin`);
    const cookiePre = ambilCookie(resMasukAdmin);
    const csrfPre = ambilCsrf(await resMasukAdmin.text());

    const resLoginAdmin = await fetch(`${baseUrl}/masuk/admin`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: cookiePre, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrfPre,
        username: 'boss',
        password: 'passwordRahasia99'
      })
    });
    assert.equal(resLoginAdmin.status, 302);
    const adminCookie = ambilCookie(resLoginAdmin);

    // 3. Admin tambah user baru
    const resUserPage = await fetch(`${baseUrl}/admin/user`, {
      headers: { cookie: adminCookie }
    });
    const csrfAdmin = ambilCsrf(await resUserPage.text());

    const resTambahUser = await fetch(`${baseUrl}/admin/user`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrfAdmin,
        nama: 'Tono',
        no_hp: '081999888777',
        pin: '135790'
      })
    });
    assert.equal(resTambahUser.status, 302);

    const userRow = db.prepare("SELECT id, kode_acak FROM users WHERE no_hp = '081999888777'").get();
    assert.ok(userRow);
    assert.equal(userRow.kode_acak.length, 9);

    // 4. Admin tambah barang untuk Tono
    const resTambahBarang = await fetch(`${baseUrl}/admin/barang`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrfAdmin,
        user_id: String(userRow.id),
        nama: 'Kulkas Pintar',
        harga_modal: '2500000',
        total_tagihan: '3000000',
        tenor: '3',
        tanggal_mulai: '2026-01-10',
        tanggal_jatuh_tempo: '10',
        catatan: 'Tanpa bunga'
      })
    });
    assert.equal(resTambahBarang.status, 302);
    const itemLocation = resTambahBarang.headers.get('location');
    assert.ok(itemLocation.startsWith('/admin/barang/'));

    // 5. Admin catat pembayaran pertama Rp1.000.000
    const resBayar = await fetch(`${baseUrl}${itemLocation}/pembayaran`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrfAdmin,
        jumlah: '1000000',
        tanggal: '2026-02-10',
        catatan: 'Tunai'
      })
    });
    assert.equal(resBayar.status, 302);

    // 6. User Tono masuk dan melihat progres cicilan
    const resMasukUser = await fetch(`${baseUrl}/masuk`);
    const cookieUserPre = ambilCookie(resMasukUser);
    const csrfUserPre = ambilCsrf(await resMasukUser.text());

    const resLoginUser = await fetch(`${baseUrl}/masuk/user`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: cookieUserPre, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrfUserPre,
        kode_1: userRow.kode_acak.slice(0, 3),
        kode_2: userRow.kode_acak.slice(3, 6),
        kode_3: userRow.kode_acak.slice(6, 9)
      })
    });
    assert.equal(resLoginUser.status, 302);
    assert.equal(resLoginUser.headers.get('location'), '/dasbor');
    const userCookie = ambilCookie(resLoginUser);

    const resDasborUser = await fetch(`${baseUrl}/dasbor`, {
      headers: { cookie: userCookie }
    });
    assert.equal(resDasborUser.status, 200);
    const htmlDasborUser = await resDasborUser.text();
    assert.ok(htmlDasborUser.includes('Kulkas Pintar'));
    assert.ok(htmlDasborUser.includes('Rp2 000 000'));
    assert.ok(htmlDasborUser.includes('Sudah <strong>1</strong> dari <strong>3</strong> cicilan'));

    // 7. Admin membatalkan pembayaran tersebut
    const paymentRow = db.prepare('SELECT id FROM payments LIMIT 1').get();
    const resBatal = await fetch(`${baseUrl}/admin/pembayaran/${paymentRow.id}/batalkan`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrfAdmin })
    });
    assert.equal(resBatal.status, 302);

    // 8. User melihat tagihan kembali menjadi 0 dari 3 cicilan
    const resDasborUserSetelahBatal = await fetch(`${baseUrl}/dasbor`, {
      headers: { cookie: userCookie }
    });
    const htmlSetelahBatal = await resDasborUserSetelahBatal.text();
    assert.ok(htmlSetelahBatal.includes('Rp3 000 000'));
    assert.ok(htmlSetelahBatal.includes('Sudah <strong>0</strong> dari <strong>3</strong> cicilan'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
