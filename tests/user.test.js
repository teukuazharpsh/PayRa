const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const { tambahUser, tambahBarang } = require('../src/services/adminService');
const { catatPembayaran } = require('../src/services/cicilanService');
const { ambilDaftarBarangUser, hitungRingkasanUser } = require('../src/services/userService');
const { createApp } = require('../src/app');

async function loginSebagaiUser(baseUrl, kodeAcak) {
  const resMasuk = await fetch(`${baseUrl}/masuk`);
  const htmlMasuk = await resMasuk.text();
  const cookie = (resMasuk.headers.get('set-cookie') || '').split(';')[0];
  const csrf = htmlMasuk.match(/name="_csrf" value="([^"]+)"/)[1];

  const resLogin = await fetch(`${baseUrl}/masuk/user`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: csrf,
      kode_1: kodeAcak.slice(0, 3),
      kode_2: kodeAcak.slice(3, 6),
      kode_3: kodeAcak.slice(6, 9)
    })
  });
  assert.equal(resLogin.status, 302);
  return (resLogin.headers.get('set-cookie') || '').split(';')[0];
}

test('halaman user menampilkan progres cicilan dan mencegah akses data user lain via URL', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const userA = await tambahUser(db, {
    nama: 'User A',
    no_hp: '081111111111',
    pin: '111111'
  });
  const userB = await tambahUser(db, {
    nama: 'User B',
    no_hp: '082222222222',
    pin: '222222'
  });

  const itemA = tambahBarang(db, {
    user_id: userA.id,
    nama: 'Mesin Cuci A',
    harga_modal: '1500000',
    total_tagihan: '1800000',
    tenor: '3',
    tanggal_mulai: '2026-01-10',
    tanggal_jatuh_tempo: '10'
  });

  const itemA2 = tambahBarang(db, {
    user_id: userA.id,
    nama: 'Kulkas A',
    harga_modal: '800000',
    total_tagihan: '1000000',
    tenor: '5',
    tanggal_mulai: '2026-01-10',
    tanggal_jatuh_tempo: '10'
  });

  catatPembayaran(db, {
    itemId: itemA.id,
    jumlah: 600000,
    tanggal: '2026-02-10',
    catatan: 'Transfer BCA'
  });

  const ringkasanUserA = hitungRingkasanUser(ambilDaftarBarangUser(db, userA.id));
  assert.equal(ringkasanUserA.totalSisaHutang, 2200000);
  assert.equal(ringkasanUserA.totalCicilanBulanan, 800000);
  assert.equal(ringkasanUserA.jumlahBarangAktif, 2);
  assert.equal(ringkasanUserA.jumlahBarang, 2);

  const itemB = tambahBarang(db, {
    user_id: userB.id,
    nama: 'Rahasia User B',
    harga_modal: '2000000',
    total_tagihan: '2500000',
    tenor: '5',
    tanggal_mulai: '2026-01-15',
    tanggal_jatuh_tempo: '15'
  });

  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const cookieA = await loginSebagaiUser(baseUrl, userA.kode_acak);

    // 1. User A melihat dasbornya sendiri
    const resDasbor = await fetch(`${baseUrl}/dasbor`, {
      headers: { cookie: cookieA }
    });
    assert.equal(resDasbor.status, 200);
    const htmlDasbor = await resDasbor.text();
    assert.ok(htmlDasbor.includes('Total pembayaran bulanan'));
    assert.ok(htmlDasbor.includes('Rp800 000'));
    assert.ok(htmlDasbor.includes('Total sisa hutang'));
    assert.ok(htmlDasbor.includes('Rp2 200 000'));
    assert.ok(htmlDasbor.includes('Mesin Cuci A'));
    assert.ok(htmlDasbor.includes('Sudah <strong>1</strong> dari <strong>3</strong> cicilan'));
    assert.ok(htmlDasbor.includes('cicilan-box lunas'));
    assert.ok(htmlDasbor.includes('Transfer BCA'));
    assert.ok(!htmlDasbor.includes('Rahasia User B'));

    // 2. User A melihat detail barang miliknya sendiri
    const resDetailA = await fetch(`${baseUrl}/barang/${itemA.id}`, {
      headers: { cookie: cookieA }
    });
    assert.equal(resDetailA.status, 200);

    // 3. User A mencoba mengubah URL ke barang milik User B -> ditolak 404
    const resDetailB = await fetch(`${baseUrl}/barang/${itemB.id}`, {
      headers: { cookie: cookieA }
    });
    assert.equal(resDetailB.status, 404);
    const bodyDetailB = await resDetailB.text();
    assert.ok(!bodyDetailB.includes('Rahasia User B'));

    // 4. User A mencoba mengakses halaman admin -> ditolak 403
    const resAdmin = await fetch(`${baseUrl}/admin`, {
      headers: { cookie: cookieA }
    });
    assert.equal(resAdmin.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
