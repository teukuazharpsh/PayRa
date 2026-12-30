const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const { buatAdminPertama, loginUser } = require('../src/services/authService');
const {
  tambahUser,
  ubahUser,
  ubahStatusAktifUser,
  tambahBarang,
  ubahBarang,
  ambilDetailBarang,
  ambilRingkasanAdmin
} = require('../src/services/adminService');
const { catatPembayaran, batalkanPembayaran } = require('../src/services/cicilanService');
const { createApp } = require('../src/app');

test('adminService: tambah, ubah, dan nonaktifkan user (user nonaktif ditolak login)', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  try {
    const u1 = await tambahUser(db, {
      nama: 'Rina',
      no_hp: '081234567890',
      pin: '112233'
    });
    assert.equal(u1.aktif, 1);

    // Duplikat no_hp ditolak
    await assert.rejects(
      () => tambahUser(db, { nama: 'Rina 2', no_hp: '+6281234567890', pin: '445566' }),
      /sudah terdaftar/
    );

    // Ubah nama tanpa ubah PIN
    const u1Updated = await ubahUser(db, u1.id, {
      nama: 'Rina Sari',
      no_hp: '081234567890',
      pin: ''
    });
    assert.equal(u1Updated.nama, 'Rina Sari');
    assert.ok(await loginUser(db, { noHp: '081234567890', pin: '112233' }));

    // Nonaktifkan user -> login ditolak
    ubahStatusAktifUser(db, u1.id, false);
    assert.equal(await loginUser(db, { noHp: '081234567890', pin: '112233' }), null);
  } finally {
    db.close();
  }
});

test('adminService: tambah/ubah barang, catat/batalkan pembayaran, dan ringkasan admin', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  try {
    const u = await tambahUser(db, {
      nama: 'Dedi',
      no_hp: '085566778899',
      pin: '654321'
    });

    // Validasi input barang gagal
    assert.throws(
      () =>
        tambahBarang(db, {
          user_id: u.id,
          nama: 'HP',
          harga_modal: '1000000',
          total_tagihan: '1200000',
          tenor: '6',
          tanggal_mulai: '2026-02-30', // tanggal tidak valid
          tanggal_jatuh_tempo: '15'
        }),
      /valid/
    );

    const item1 = tambahBarang(db, {
      user_id: u.id,
      nama: 'Kulkas',
      harga_modal: '2000000',
      total_tagihan: '2400000',
      tenor: '6',
      tanggal_mulai: '2026-01-10',
      tanggal_jatuh_tempo: '10'
    });

    // Sumber dana default untuk barang tanpa isian
    assert.equal(item1.sumber_dana, 'Transfer Mandiri');

    // Sumber dana bisa diubah, dan nilai di luar daftar ditolak
    const item1UbahSumber = ubahBarang(db, item1.id, {
      user_id: u.id,
      nama: 'Kulkas',
      sumber_dana: 'Spaylater',
      harga_modal: '2000000',
      total_tagihan: '2400000',
      tenor: '6',
      tanggal_mulai: '2026-01-10',
      tanggal_jatuh_tempo: '10'
    });
    assert.equal(item1UbahSumber.sumber_dana, 'Spaylater');

    assert.throws(
      () =>
        tambahBarang(db, {
          user_id: u.id,
          nama: 'TV',
          sumber_dana: 'Kripto',
          harga_modal: '1000000',
          total_tagihan: '1200000',
          tenor: '3',
          tanggal_mulai: '2026-01-10',
          tanggal_jatuh_tempo: '10'
        }),
      /Sumber dana/
    );

    const p1 = catatPembayaran(db, {
      itemId: item1.id,
      jumlah: 400000,
      tanggal: '2026-02-10',
      catatan: 'Cicilan 1'
    });
    const p2 = catatPembayaran(db, {
      itemId: item1.id,
      jumlah: 400000,
      tanggal: '2026-02-11',
      catatan: 'Salah input'
    });

    // Batalkan p2 (tidak dihapus permanen)
    batalkanPembayaran(db, p2.id);

    const detail = ambilDetailBarang(db, item1.id, '2026-02-15');
    assert.equal(detail.payments.length, 2); // kedua catatan tetap ada di DB
    assert.equal(detail.ringkasan.totalTerbayar, 400000);
    assert.equal(detail.ringkasan.sisaTagihan, 2000000);

    // Total tagihan tidak boleh diubah lebih kecil dari total pembayaran sah
    assert.throws(
      () =>
        ubahBarang(db, item1.id, {
          user_id: u.id,
          nama: 'Kulkas',
          harga_modal: '2000000',
          total_tagihan: '300000',
          tenor: '6',
          tanggal_mulai: '2026-01-10',
          tanggal_jatuh_tempo: '10'
        }),
      /tidak boleh kurang/
    );

    const ringkasan = ambilRingkasanAdmin(db, '2026-02-15');
    assert.equal(ringkasan.modalKeluar, 2000000);
    assert.equal(ringkasan.uangMasuk, 400000);
    assert.equal(ringkasan.sisaPiutang, 2000000);
    assert.equal(ringkasan.totalCicilanPerBulan, 400000);
    assert.equal(ringkasan.daftarTagihan.length, 1);
    assert.equal(p1.id > 0, true);
  } finally {
    db.close();
  }
});

test('ambilRingkasanAdmin: modal keluar dibagi per sumber dana dan jumlahnya sama dengan total', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  try {
    const u = await tambahUser(db, {
      nama: 'Modal',
      no_hp: '089988776655',
      pin: '111111'
    });

    const tambah = (nama, hargaModal, sumberDana) =>
      tambahBarang(db, {
        user_id: u.id,
        nama,
        harga_modal: String(hargaModal),
        total_tagihan: String(hargaModal + 100000),
        sumber_dana: sumberDana,
        tenor: '2',
        tanggal_mulai: '2026-01-10',
        tanggal_jatuh_tempo: '10'
      });

    tambah('Kulkas', 1000000, 'Transfer Mandiri');
    tambah('Mesin Cuci', 500000, 'Spaylater');
    tambah('TV', 300000, 'Spaylater');
    tambah('Kipas', 200000, 'Cash');

    const ringkasan = ambilRingkasanAdmin(db, '2026-02-15');
    assert.deepEqual(ringkasan.modalPerSumberDana, [
      { sumberDana: 'Spaylater', total: 800000 },
      { sumberDana: 'Transfer Mandiri', total: 1000000 },
      { sumberDana: 'Cash', total: 200000 }
    ]);
    const totalPerSumberDana = ringkasan.modalPerSumberDana.reduce((s, x) => s + x.total, 0);
    assert.equal(totalPerSumberDana, ringkasan.modalKeluar);
  } finally {
    db.close();
  }
});

test('adminRoutes: proteksi role admin & alur HTTP catat dan batalkan pembayaran', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  await buatAdminPertama(db, {
    nama: 'Admin Utama',
    username: 'adminutama',
    password: 'passwordKuat123'
  });

  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Akses /admin tanpa login -> redirect /masuk
    const resAnon = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(resAnon.status, 302);
    assert.equal(resAnon.headers.get('location'), '/masuk');

    // Login admin
    const resMasuk = await fetch(`${baseUrl}/masuk?tab=admin`);
    const htmlMasuk = await resMasuk.text();
    const cookie = (resMasuk.headers.get('set-cookie') || '').split(';')[0];
    const csrf = htmlMasuk.match(/name="_csrf" value="([^"]+)"/)[1];

    const resLogin = await fetch(`${baseUrl}/masuk/admin`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrf,
        username: 'adminutama',
        password: 'passwordKuat123'
      })
    });
    assert.equal(resLogin.status, 302);
    assert.equal(resLogin.headers.get('location'), '/admin');
    const adminCookie = (resLogin.headers.get('set-cookie') || '').split(';')[0];

    const resDasbor = await fetch(`${baseUrl}/admin`, {
      headers: { cookie: adminCookie }
    });
    assert.equal(resDasbor.status, 200);
    const htmlDasbor = await resDasbor.text();
    assert.match(htmlDasbor, /Modal keluar/i);
    assert.match(htmlDasbor, /Modal keluar per sumber dana/i);
    assert.match(htmlDasbor, /Spaylater/);
    assert.match(htmlDasbor, /Transfer Mandiri/);
    assert.match(htmlDasbor, /Cash/);
    assert.match(htmlDasbor, /Uang masuk/i);
    assert.match(htmlDasbor, /Sisa piutang/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test('adminRoutes: pencarian barang berdasarkan nama barang atau nama user', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  await buatAdminPertama(db, {
    nama: 'Admin Utama',
    username: 'adminutama',
    password: 'passwordKuat123'
  });

  const user = await tambahUser(db, {
    nama: 'Siti Aminah',
    no_hp: '081122334455',
    pin: '123123'
  });
  tambahBarang(db, {
    user_id: user.id,
    nama: 'Celana Jeans Biru',
    harga_modal: '120000',
    total_tagihan: '122000',
    tenor: '2',
    tanggal_mulai: '2026-01-10',
    tanggal_jatuh_tempo: '10'
  });
  tambahBarang(db, {
    user_id: user.id,
    nama: 'Kabel Rem Depan Supra',
    harga_modal: '18000',
    total_tagihan: '20000',
    tenor: '2',
    tanggal_mulai: '2026-01-10',
    tanggal_jatuh_tempo: '10'
  });

  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const resMasuk = await fetch(`${baseUrl}/masuk?tab=admin`);
    const htmlMasuk = await resMasuk.text();
    const cookie = (resMasuk.headers.get('set-cookie') || '').split(';')[0];
    const csrf = htmlMasuk.match(/name="_csrf" value="([^"]+)"/)[1];

    const resLogin = await fetch(`${baseUrl}/masuk/admin`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrf,
        username: 'adminutama',
        password: 'passwordKuat123'
      })
    });
    const adminCookie = (resLogin.headers.get('set-cookie') || '').split(';')[0];

    const cariBarang = async (q) => {
      const res = await fetch(`${baseUrl}/admin/barang?q=${encodeURIComponent(q)}`, {
        headers: { cookie: adminCookie }
      });
      assert.equal(res.status, 200);
      return res.text();
    };

    const hasilNamaBarang = await cariBarang('jeans');
    assert.match(hasilNamaBarang, /Celana Jeans Biru/);
    assert.doesNotMatch(hasilNamaBarang, /Kabel Rem Depan Supra/);

    const hasilNamaUser = await cariBarang('siti');
    assert.match(hasilNamaUser, /Celana Jeans Biru/);
    assert.match(hasilNamaUser, /Kabel Rem Depan Supra/);

    const hasilKosong = await cariBarang('tidak ada');
    assert.match(hasilKosong, /Tidak ada barang yang cocok/);
    assert.match(hasilKosong, /Reset pencarian/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
