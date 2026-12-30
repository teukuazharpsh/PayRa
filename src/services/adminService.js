const {
  normalisasiNoHp,
  validasiPin,
  hashRahasia,
  generateKodeAcakUnik
} = require('./authService');
const {
  hariIniJakarta,
  hitungRingkasanItem
} = require('./cicilanService');

function parseId(raw, label = 'ID') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`${label} tidak valid`);
  }
  return num;
}

function parseBilanganBulat(raw, label, { minimal = 1 } = {}) {
  const teks = typeof raw === 'number' ? String(raw) : String(raw ?? '').trim();
  if (!/^-?\d+$/.test(teks)) {
    throw new Error(`${label} harus berupa bilangan bulat`);
  }
  const nilai = Number(teks);
  if (!Number.isSafeInteger(nilai) || nilai < minimal) {
    throw new Error(`${label} minimal ${minimal}`);
  }
  return nilai;
}

function validasiTanggalIso(raw, label = 'Tanggal') {
  const teks = typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(teks)) {
    throw new Error(`${label} harus berformat YYYY-MM-DD`);
  }
  const [tahun, bulan, hari] = teks.split('-').map(Number);
  const cek = new Date(Date.UTC(tahun, bulan - 1, hari));
  if (
    cek.getUTCFullYear() !== tahun ||
    cek.getUTCMonth() + 1 !== bulan ||
    cek.getUTCDate() !== hari
  ) {
    throw new Error(`${label} bukan tanggal kalender yang valid`);
  }
  return teks;
}

function daftarUser(db) {
  return db
    .prepare(
      `SELECT id, nama, no_hp, kode_acak, aktif, dibuat_pada
       FROM users
       WHERE role = 'user'
       ORDER BY aktif DESC, nama ASC, id ASC`
    )
    .all();
}

function ambilUserById(db, id) {
  const userId = parseId(id, 'ID user');
  return db
    .prepare("SELECT id, nama, no_hp, kode_acak, role, aktif, dibuat_pada FROM users WHERE id = ? AND role = 'user'")
    .get(userId) || null;
}

async function tambahUser(db, { nama, no_hp, pin }) {
  const namaBersih = typeof nama === 'string' ? nama.trim() : '';
  if (!namaBersih) {
    throw new Error('Nama user wajib diisi');
  }

  const hpBersih = normalisasiNoHp(no_hp);
  const pinTeks = typeof pin === 'string' ? pin.trim() : '';
  if (pinTeks.length > 0) {
    validasiPin(pinTeks);
  }

  const duplikat = db.prepare('SELECT id FROM users WHERE no_hp = ?').get(hpBersih);
  if (duplikat) {
    throw new Error('Nomor HP sudah terdaftar');
  }

  const pinHash = await hashRahasia(pinTeks || '000000');
  const kodeAcak = generateKodeAcakUnik(db);
  const res = db
    .prepare(
      'INSERT INTO users (nama, no_hp, password_hash, role, aktif, kode_acak) VALUES (?, ?, ?, ?, 1, ?)'
    )
    .run(namaBersih, hpBersih, pinHash, 'user', kodeAcak);

  return ambilUserById(db, res.lastInsertRowid);
}

async function ubahUser(db, id, { nama, no_hp, pin }) {
  const user = ambilUserById(db, id);
  if (!user) {
    throw new Error('User tidak ditemukan');
  }

  const namaBersih = typeof nama === 'string' ? nama.trim() : '';
  if (!namaBersih) {
    throw new Error('Nama user wajib diisi');
  }

  const hpBersih = normalisasiNoHp(no_hp);
  const duplikat = db
    .prepare('SELECT id FROM users WHERE no_hp = ? AND id != ?')
    .get(hpBersih, user.id);
  if (duplikat) {
    throw new Error('Nomor HP sudah digunakan user lain');
  }

  const pinTeks = typeof pin === 'string' ? pin.trim() : '';
  if (pinTeks.length > 0) {
    validasiPin(pinTeks);
    const pinHash = await hashRahasia(pinTeks);
    db.prepare('UPDATE users SET nama = ?, no_hp = ?, password_hash = ? WHERE id = ?').run(
      namaBersih,
      hpBersih,
      pinHash,
      user.id
    );
  } else {
    db.prepare('UPDATE users SET nama = ?, no_hp = ? WHERE id = ?').run(
      namaBersih,
      hpBersih,
      user.id
    );
  }

  return ambilUserById(db, user.id);
}

function ubahStatusAktifUser(db, id, aktif) {
  const user = ambilUserById(db, id);
  if (!user) {
    throw new Error('User tidak ditemukan');
  }
  const nilaiAktif = aktif ? 1 : 0;
  db.prepare('UPDATE users SET aktif = ? WHERE id = ?').run(nilaiAktif, user.id);
  if (nilaiAktif === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  }
  return ambilUserById(db, user.id);
}

const SUMBER_DANA = ['Spaylater', 'Transfer Mandiri', 'Cash'];
const SUMBER_DANA_DEFAULT = 'Transfer Mandiri';

function validasiSumberDana(sumberDana = SUMBER_DANA_DEFAULT) {
  const teks = typeof sumberDana === 'string' ? sumberDana.trim().toLowerCase() : '';
  if (teks === 'spaylater' || teks === 'spay later') return 'Spaylater';
  if (teks === 'transfer mandiri' || teks === 'transfer') return 'Transfer Mandiri';
  if (teks === 'cash' || teks === 'tunai') return 'Cash';
  throw new Error('Sumber dana harus Spaylater, Transfer Mandiri, atau Cash');
}

function validasiDataBarang(db, input) {
  const userId = parseId(input.user_id, 'User');
  const user = ambilUserById(db, userId);
  if (!user) {
    throw new Error('User tidak ditemukan');
  }

  const nama = typeof input.nama === 'string' ? input.nama.trim() : '';
  if (!nama) {
    throw new Error('Nama barang wajib diisi');
  }

  const sumberDana = validasiSumberDana(input.sumber_dana);

  const hargaModal = parseBilanganBulat(input.harga_modal, 'Harga modal', { minimal: 0 });
  const totalTagihan = parseBilanganBulat(input.total_tagihan, 'Total tagihan', { minimal: 1 });
  const tenor = parseBilanganBulat(input.tenor, 'Tenor', { minimal: 1 });
  const tanggalMulai = validasiTanggalIso(input.tanggal_mulai, 'Tanggal mulai');
  const tanggalJatuhTempo = parseBilanganBulat(
    input.tanggal_jatuh_tempo,
    'Tanggal jatuh tempo',
    { minimal: 1 }
  );
  if (tanggalJatuhTempo > 31) {
    throw new Error('Tanggal jatuh tempo maksimal 31');
  }

  const catatan = typeof input.catatan === 'string' && input.catatan.trim()
    ? input.catatan.trim()
    : null;

  return {
    user_id: userId,
    nama,
    sumber_dana: sumberDana,
    harga_modal: hargaModal,
    total_tagihan: totalTagihan,
    tenor,
    tanggal_mulai: tanggalMulai,
    tanggal_jatuh_tempo: tanggalJatuhTempo,
    catatan
  };
}

function tambahBarang(db, input) {
  const data = validasiDataBarang(db, input);
  const res = db
    .prepare(
      `INSERT INTO items (
        user_id, nama, sumber_dana, harga_modal, total_tagihan, tenor,
        tanggal_mulai, tanggal_jatuh_tempo, catatan
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.user_id,
      data.nama,
      data.sumber_dana,
      data.harga_modal,
      data.total_tagihan,
      data.tenor,
      data.tanggal_mulai,
      data.tanggal_jatuh_tempo,
      data.catatan
    );

  return db.prepare('SELECT * FROM items WHERE id = ?').get(res.lastInsertRowid);
}

function ubahBarang(db, id, input) {
  const itemId = parseId(id, 'ID barang');
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  if (!existing) {
    throw new Error('Barang tidak ditemukan');
  }

  const data = validasiDataBarang(db, input);

  const row = db
    .prepare(
      'SELECT COALESCE(SUM(jumlah), 0) AS total_terbayar FROM payments WHERE item_id = ? AND dibatalkan_pada IS NULL'
    )
    .get(itemId);

  if (data.total_tagihan < row.total_terbayar) {
    throw new Error(
      `Total tagihan (${data.total_tagihan}) tidak boleh kurang dari total pembayaran sah (${row.total_terbayar})`
    );
  }

  db.prepare(
    `UPDATE items
     SET user_id = ?, nama = ?, sumber_dana = ?, harga_modal = ?, total_tagihan = ?,
         tenor = ?, tanggal_mulai = ?, tanggal_jatuh_tempo = ?, catatan = ?
     WHERE id = ?`
  ).run(
    data.user_id,
    data.nama,
    data.sumber_dana,
    data.harga_modal,
    data.total_tagihan,
    data.tenor,
    data.tanggal_mulai,
    data.tanggal_jatuh_tempo,
    data.catatan,
    itemId
  );

  return db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
}

function ambilDetailBarang(db, id, hariIni = hariIniJakarta()) {
  const itemId = parseId(id, 'ID barang');
  const item = db
    .prepare(
      `SELECT i.*, u.nama AS user_nama, u.no_hp AS user_no_hp, u.aktif AS user_aktif
       FROM items i
       JOIN users u ON u.id = i.user_id
       WHERE i.id = ?`
    )
    .get(itemId);

  if (!item) {
    return null;
  }

  const payments = db
    .prepare('SELECT * FROM payments WHERE item_id = ? ORDER BY tanggal DESC, id DESC')
    .all(itemId);

  const ringkasan = hitungRingkasanItem(item, payments, hariIni);

  return {
    item,
    payments,
    ringkasan
  };
}

function ambilRingkasanAdmin(db, hariIni = hariIniJakarta()) {
  const items = db
    .prepare(
      `SELECT i.*, u.nama AS user_nama, u.no_hp AS user_no_hp, u.aktif AS user_aktif
       FROM items i
       JOIN users u ON u.id = i.user_id
       ORDER BY i.id DESC`
    )
    .all();

  const allPayments = db
    .prepare('SELECT * FROM payments WHERE dibatalkan_pada IS NULL')
    .all();

  const paymentsByItem = new Map();
  for (const p of allPayments) {
    if (!paymentsByItem.has(p.item_id)) {
      paymentsByItem.set(p.item_id, []);
    }
    paymentsByItem.get(p.item_id).push(p);
  }

  let modalKeluar = 0;
  let uangMasuk = 0;
  let sisaPiutang = 0;
  let totalCicilanPerBulan = 0;
  const modalPerSumberDana = SUMBER_DANA.map((sumberDana) => ({ sumberDana, total: 0 }));

  const perUserMap = new Map();

  const daftarTagihan = items.map((item) => {
    const payments = paymentsByItem.get(item.id) || [];
    const ringkasan = hitungRingkasanItem(item, payments, hariIni);
    modalKeluar += item.harga_modal;
    const sumber = modalPerSumberDana.find((s) => s.sumberDana === item.sumber_dana);
    if (sumber) {
      sumber.total += item.harga_modal;
    }
    uangMasuk += ringkasan.totalTerbayar;
    sisaPiutang += ringkasan.sisaTagihan;

    const cicilanBulanIni =
      ringkasan.cicilanKe === item.tenor
        ? ringkasan.cicilanTerakhir
        : ringkasan.cicilanPerBulan;

    if (ringkasan.sisaTagihan > 0) {
      totalCicilanPerBulan += cicilanBulanIni;
    }

    if (!perUserMap.has(item.user_id)) {
      perUserMap.set(item.user_id, {
        user_id: item.user_id,
        user_nama: item.user_nama,
        user_no_hp: item.user_no_hp,
        user_aktif: item.user_aktif,
        jumlahBarang: 0,
        totalSisaHutang: 0,
        totalCicilanPerBulan: 0,
        daftarTagihan: []
      });
    }

    const grup = perUserMap.get(item.user_id);
    grup.jumlahBarang += 1;
    grup.totalSisaHutang += ringkasan.sisaTagihan;
    if (ringkasan.sisaTagihan > 0) {
      grup.totalCicilanPerBulan += cicilanBulanIni;
    }
    grup.daftarTagihan.push({
      ...item,
      ringkasan
    });

    return {
      ...item,
      ringkasan
    };
  });

  const daftarTagihanPerUser = Array.from(perUserMap.values()).sort((a, b) => {
    if (b.totalSisaHutang !== a.totalSisaHutang) {
      return b.totalSisaHutang - a.totalSisaHutang;
    }
    return a.user_nama.localeCompare(b.user_nama, 'id');
  });

  return {
    modalKeluar,
    modalPerSumberDana,
    uangMasuk,
    sisaPiutang,
    totalCicilanPerBulan,
    daftarTagihan,
    daftarTagihanPerUser
  };
}

module.exports = {
  parseId,
  parseBilanganBulat,
  validasiTanggalIso,
  validasiSumberDana,
  SUMBER_DANA,
  SUMBER_DANA_DEFAULT,
  daftarUser,
  ambilUserById,
  tambahUser,
  ubahUser,
  ubahStatusAktifUser,
  tambahBarang,
  ubahBarang,
  ambilDetailBarang,
  ambilRingkasanAdmin
};
