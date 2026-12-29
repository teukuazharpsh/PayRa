const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const {
  sapaanWaktuJakarta,
  hitungCicilanPerBulan,
  hitungTanggalJatuhTempo,
  hitungRingkasanItem,
  catatPembayaran,
  batalkanPembayaran
} = require('../src/services/cicilanService');

function setupDb() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const userRes = db
    .prepare('INSERT INTO users (nama, username, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('Budi', 'budi', 'hash', 'user');
  const userId = Number(userRes.lastInsertRowid);
  return { db, userId };
}

function buatItem(db, userId, overrides = {}) {
  const data = {
    nama: 'Laptop',
    harga_modal: 900000,
    total_tagihan: 1000000,
    tenor: 3,
    tanggal_mulai: '2026-01-15',
    tanggal_jatuh_tempo: 15,
    ...overrides
  };
  const res = db
    .prepare(
      'INSERT INTO items (user_id, nama, harga_modal, total_tagihan, tenor, tanggal_mulai, tanggal_jatuh_tempo) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      userId,
      data.nama,
      data.harga_modal,
      data.total_tagihan,
      data.tenor,
      data.tanggal_mulai,
      data.tanggal_jatuh_tempo
    );
  return db.prepare('SELECT * FROM items WHERE id = ?').get(res.lastInsertRowid);
}

test('sapaanWaktuJakarta mengembalikan sapaan sesuai jam Asia/Jakarta', () => {
  assert.equal(sapaanWaktuJakarta(new Date('2026-12-26T00:00:00Z')), 'Selamat pagi');   // 07:00 WIB
  assert.equal(sapaanWaktuJakarta(new Date('2026-12-26T05:00:00Z')), 'Selamat siang');  // 12:00 WIB
  assert.equal(sapaanWaktuJakarta(new Date('2026-12-26T09:00:00Z')), 'Selamat sore');   // 16:00 WIB
  assert.equal(sapaanWaktuJakarta(new Date('2026-12-26T15:00:00Z')), 'Selamat malam');  // 22:00 WIB
});

test('barang tanpa isian sumber dana tersimpan sebagai Transfer Mandiri', () => {
  const { db, userId } = setupDb();
  try {
    const item = buatItem(db, userId);
    assert.equal(item.sumber_dana, 'Transfer Mandiri');
  } finally {
    db.close();
  }
});

test('hitungCicilanPerBulan: sisa pembulatan masuk ke cicilan terakhir', () => {
  const hasil = hitungCicilanPerBulan(1000000, 3);
  assert.equal(hasil.cicilanPerBulan, 333333);
  assert.equal(hasil.sisaPembulatan, 1);
  assert.equal(hasil.cicilanTerakhir, 333334);
  assert.equal(hasil.cicilanPerBulan * 2 + hasil.cicilanTerakhir, 1000000);
});

test('hitungTanggalJatuhTempo: menangani jatuh tempo tanggal 31 (Februari & April)', () => {
  // Mulai Jan 2026, jatuh tempo tgl 31
  assert.equal(hitungTanggalJatuhTempo('2026-01-31', 31, 1), '2026-02-28'); // Feb non-kabisat
  assert.equal(hitungTanggalJatuhTempo('2026-01-31', 31, 2), '2026-03-31'); // Maret 31 hari
  assert.equal(hitungTanggalJatuhTempo('2026-01-31', 31, 3), '2026-04-30'); // April 30 hari
  // Tahun kabisat 2028
  assert.equal(hitungTanggalJatuhTempo('2028-01-31', 31, 1), '2028-02-29');
});

test('bayar sebagian: jumlahCicilanLunas belum bertambah, sisa tagihan berkurang', () => {
  const item = {
    total_tagihan: 1000000,
    tenor: 3,
    tanggal_mulai: '2026-01-15',
    tanggal_jatuh_tempo: 15
  };
  const payments = [{ jumlah: 200000, dibatalkan_pada: null }];
  const ringkasan = hitungRingkasanItem(item, payments, '2026-02-10');

  assert.equal(ringkasan.totalTerbayar, 200000);
  assert.equal(ringkasan.sisaTagihan, 800000);
  assert.equal(ringkasan.jumlahCicilanLunas, 0);
  assert.equal(ringkasan.cicilanKe, 1);
  assert.equal(ringkasan.jatuhTempoBerikutnya, '2026-02-15');
  assert.equal(ringkasan.status, 'lancar');
});

test('bayar beberapa bulan sekaligus: jumlahCicilanLunas dan jatuh tempo berikutnya maju', () => {
  const item = {
    total_tagihan: 1000000,
    tenor: 3,
    tanggal_mulai: '2026-01-31',
    tanggal_jatuh_tempo: 31
  };
  // Bayar 700.000 -> melunasi cicilan 1 (333.333) dan cicilan 2 (333.333), sisa masuk cicilan 3
  const payments = [{ jumlah: 700000, dibatalkan_pada: null }];
  const ringkasan = hitungRingkasanItem(item, payments, '2026-05-01');

  assert.equal(ringkasan.jumlahCicilanLunas, 2);
  assert.equal(ringkasan.cicilanKe, 3);
  assert.equal(ringkasan.sisaTagihan, 300000);
  assert.equal(ringkasan.jatuhTempoBerikutnya, '2026-04-30');
  assert.equal(ringkasan.status, 'terlambat');
});

test('pelunasan penuh mengubah status menjadi lunas dan jatuh tempo null', () => {
  const item = {
    total_tagihan: 1000000,
    tenor: 3,
    tanggal_mulai: '2026-01-15',
    tanggal_jatuh_tempo: 15
  };
  const payments = [
    { jumlah: 333333, dibatalkan_pada: null },
    { jumlah: 333333, dibatalkan_pada: null },
    { jumlah: 333334, dibatalkan_pada: null }
  ];
  const ringkasan = hitungRingkasanItem(item, payments, '2026-12-01');

  assert.equal(ringkasan.jumlahCicilanLunas, 3);
  assert.equal(ringkasan.sisaTagihan, 0);
  assert.equal(ringkasan.jatuhTempoBerikutnya, null);
  assert.equal(ringkasan.status, 'lunas');
});

test('pembayaran yang dibatalkan tidak dihitung sebagai pembayaran sah', () => {
  const { db, userId } = setupDb();
  try {
    const item = buatItem(db, userId, { total_tagihan: 900000, tenor: 3 });

    const p1 = catatPembayaran(db, {
      itemId: item.id,
      jumlah: 300000,
      tanggal: '2026-02-10',
      catatan: 'Cicilan 1'
    });
    const p2 = catatPembayaran(db, {
      itemId: item.id,
      jumlah: 300000,
      tanggal: '2026-02-11',
      catatan: 'Salah input'
    });

    batalkanPembayaran(db, p2.id, '2026-02-11T10:00:00Z');

    const semuaPembayaran = db
      .prepare('SELECT * FROM payments WHERE item_id = ?')
      .all(item.id);
    const ringkasan = hitungRingkasanItem(item, semuaPembayaran, '2026-02-12');

    assert.equal(p1.jumlah, 300000);
    assert.equal(ringkasan.totalTerbayar, 300000);
    assert.equal(ringkasan.sisaTagihan, 600000);
    assert.equal(ringkasan.jumlahCicilanLunas, 1);
    assert.equal(ringkasan.cicilanKe, 2);
  } finally {
    db.close();
  }
});

test('tolak pembayaran yang melebihi sisa tagihan', () => {
  const { db, userId } = setupDb();
  try {
    const item = buatItem(db, userId, { total_tagihan: 500000, tenor: 2 });

    catatPembayaran(db, {
      itemId: item.id,
      jumlah: 300000,
      tanggal: '2026-02-10'
    });

    assert.throws(
      () =>
        catatPembayaran(db, {
          itemId: item.id,
          jumlah: 200001,
          tanggal: '2026-02-15'
        }),
      /melebihi sisa tagihan/
    );
  } finally {
    db.close();
  }
});

test('metode pembayaran mendukung CASH dan Transfer serta menolak metode lain', () => {
  const { db, userId } = setupDb();
  try {
    const item = buatItem(db, userId, { total_tagihan: 500000, tenor: 2 });

    const pCash = catatPembayaran(db, {
      itemId: item.id,
      jumlah: 100000,
      tanggal: '2026-02-10',
      metode: 'CASH'
    });
    assert.equal(pCash.metode, 'CASH');

    const pTransfer = catatPembayaran(db, {
      itemId: item.id,
      jumlah: 100000,
      tanggal: '2026-02-11',
      metode: 'Transfer'
    });
    assert.equal(pTransfer.metode, 'Transfer');

    assert.throws(
      () =>
        catatPembayaran(db, {
          itemId: item.id,
          jumlah: 100000,
          tanggal: '2026-02-12',
          metode: 'Kripto'
        }),
      /CASH atau Transfer/
    );
  } finally {
    db.close();
  }
});
