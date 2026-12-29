const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { runMigrations } = require('../src/db/migrate');
const { tambahUser, tambahBarang } = require('../src/services/adminService');
const { catatPembayaran } = require('../src/services/cicilanService');
const { ambilDaftarBarangUser } = require('../src/services/userService');

function kolomTabel(db, tabel) {
  return db
    .prepare(`PRAGMA table_info(${tabel})`)
    .all()
    .map((k) => k.name);
}

test('migrasi memulihkan kolom payments.metode pada database yang sempat terganti ke sumber_dana', async () => {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const user = await tambahUser(db, {
    nama: 'User Uji',
    no_hp: '081234000000',
    pin: '123456'
  });
  const item = tambahBarang(db, {
    user_id: user.id,
    nama: 'Barang Uji',
    harga_modal: '40000',
    total_tagihan: '44000',
    tenor: '1',
    tanggal_mulai: '2026-12-26',
    tanggal_jatuh_tempo: '23'
  });
  catatPembayaran(db, {
    itemId: item.id,
    jumlah: 10000,
    tanggal: '2026-12-26',
    metode: 'CASH'
  });

  // Tiru database yang sempat menjalankan migrasi sementara
  // 006_payment_sumber_dana, lalu kodenya dikembalikan.
  db.exec(`
    ALTER TABLE payments ADD COLUMN sumber_dana TEXT NOT NULL DEFAULT 'Transfer Mandiri';
    UPDATE payments SET sumber_dana = 'Transfer Mandiri';
    ALTER TABLE payments DROP COLUMN metode;
    DELETE FROM migrations WHERE id = '007_pulihkan_metode_pembayaran';
  `);

  assert.equal(kolomTabel(db, 'payments').includes('metode'), false);

  runMigrations(db);

  const kolom = kolomTabel(db, 'payments');
  assert.equal(kolom.includes('metode'), true);
  assert.equal(kolom.includes('sumber_dana'), false);

  const pembayaran = db.prepare('SELECT metode FROM payments').get();
  assert.equal(pembayaran.metode, 'Transfer');

  // Alur yang tadinya 500 harus kembali berjalan.
  const daftar = ambilDaftarBarangUser(db, user.id);
  assert.equal(daftar.length, 1);
  assert.equal(daftar[0].payments.length, 1);
  assert.equal(daftar[0].payments[0].metode, 'Transfer');
});
