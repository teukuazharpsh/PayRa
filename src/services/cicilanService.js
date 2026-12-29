function hariIniJakarta(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function sapaanWaktuJakarta(date = new Date()) {
  const jamStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    hour12: false
  }).format(date);
  const jam = Number(jamStr) % 24;

  if (jam >= 4 && jam < 11) return 'Selamat pagi';
  if (jam >= 11 && jam < 15) return 'Selamat siang';
  if (jam >= 15 && jam < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function jumlahHariDalamBulan(tahun, bulan) {
  return new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
}

function formatTanggal(tahun, bulan, hari) {
  const yyyy = String(tahun).padStart(4, '0');
  const mm = String(bulan).padStart(2, '0');
  const dd = String(hari).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function hitungTanggalJatuhTempo(tanggalMulai, tanggalJatuhTempo, cicilanKe) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalMulai)) {
    throw new Error('Format tanggal_mulai harus YYYY-MM-DD');
  }
  if (!Number.isInteger(tanggalJatuhTempo) || tanggalJatuhTempo < 1 || tanggalJatuhTempo > 31) {
    throw new Error('tanggal_jatuh_tempo harus bilangan bulat antara 1 dan 31');
  }
  if (!Number.isInteger(cicilanKe) || cicilanKe < 1) {
    throw new Error('cicilanKe harus bilangan bulat positif');
  }

  const [tahunAwal, bulanAwal] = tanggalMulai.split('-').map(Number);
  const totalBulan = tahunAwal * 12 + (bulanAwal - 1) + cicilanKe;
  const tahunTarget = Math.floor(totalBulan / 12);
  const bulanTarget = (totalBulan % 12) + 1;

  const hariMaks = jumlahHariDalamBulan(tahunTarget, bulanTarget);
  const hariTarget = Math.min(tanggalJatuhTempo, hariMaks);

  return formatTanggal(tahunTarget, bulanTarget, hariTarget);
}

function hitungCicilanPerBulan(totalTagihan, tenor) {
  if (!Number.isInteger(totalTagihan) || totalTagihan <= 0) {
    throw new Error('total_tagihan harus bilangan bulat positif');
  }
  if (!Number.isInteger(tenor) || tenor <= 0) {
    throw new Error('tenor harus bilangan bulat positif');
  }

  const cicilanPerBulan = Math.floor(totalTagihan / tenor);
  const sisaPembulatan = totalTagihan - cicilanPerBulan * tenor;
  const cicilanTerakhir = cicilanPerBulan + sisaPembulatan;

  return {
    cicilanPerBulan,
    cicilanTerakhir,
    sisaPembulatan
  };
}

function hitungRingkasanItem(item, payments = [], hariIni = hariIniJakarta()) {
  const { cicilanPerBulan, cicilanTerakhir } = hitungCicilanPerBulan(
    item.total_tagihan,
    item.tenor
  );

  const pembayaranSah = payments.filter((p) => p.dibatalkan_pada == null);
  const totalTerbayar = pembayaranSah.reduce((acc, p) => acc + p.jumlah, 0);
  const sisaTagihan = Math.max(0, item.total_tagihan - totalTerbayar);

  let jumlahCicilanLunas;
  if (sisaTagihan === 0) {
    jumlahCicilanLunas = item.tenor;
  } else if (cicilanPerBulan === 0) {
    jumlahCicilanLunas = 0;
  } else {
    jumlahCicilanLunas = Math.min(
      item.tenor - 1,
      Math.floor(totalTerbayar / cicilanPerBulan)
    );
  }

  const cicilanKe = sisaTagihan === 0 ? item.tenor : jumlahCicilanLunas + 1;
  const jatuhTempoBerikutnya =
    sisaTagihan === 0
      ? null
      : hitungTanggalJatuhTempo(item.tanggal_mulai, item.tanggal_jatuh_tempo, cicilanKe);

  let status = 'lancar';
  if (sisaTagihan === 0) {
    status = 'lunas';
  } else if (hariIni > jatuhTempoBerikutnya) {
    status = 'terlambat';
  }

  return {
    cicilanPerBulan,
    cicilanTerakhir,
    totalTerbayar,
    sisaTagihan,
    jumlahCicilanLunas,
    cicilanKe,
    jatuhTempoBerikutnya,
    status
  };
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

function validasiPembayaran(sisaTagihan, jumlah) {
  if (!Number.isInteger(jumlah) || jumlah <= 0) {
    throw new Error('Jumlah pembayaran harus bilangan bulat lebih dari 0');
  }
  if (jumlah > sisaTagihan) {
    throw new Error(`Pembayaran (${jumlah}) melebihi sisa tagihan (${sisaTagihan})`);
  }
}

function catatPembayaran(db, { itemId, jumlah, tanggal, catatan = null, sumberDana = SUMBER_DANA_DEFAULT }) {
  const sumberDanaSah = validasiSumberDana(sumberDana);
  db.exec('BEGIN IMMEDIATE');
  try {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item) {
      throw new Error('Barang tidak ditemukan');
    }

    const row = db
      .prepare(
        'SELECT COALESCE(SUM(jumlah), 0) AS total_terbayar FROM payments WHERE item_id = ? AND dibatalkan_pada IS NULL'
      )
      .get(itemId);

    const sisaTagihan = Math.max(0, item.total_tagihan - row.total_terbayar);
    validasiPembayaran(sisaTagihan, jumlah);

    const result = db
      .prepare(
        'INSERT INTO payments (item_id, jumlah, tanggal, catatan, sumber_dana) VALUES (?, ?, ?, ?, ?)'
      )
      .run(itemId, jumlah, tanggal, catatan, sumberDanaSah);

    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ?')
      .get(result.lastInsertRowid);

    db.exec('COMMIT');
    return payment;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function batalkanPembayaran(db, paymentId, waktuBatal = new Date().toISOString()) {
  const result = db
    .prepare('UPDATE payments SET dibatalkan_pada = ? WHERE id = ? AND dibatalkan_pada IS NULL')
    .run(waktuBatal, paymentId);

  if (result.changes === 0) {
    throw new Error('Pembayaran tidak ditemukan atau sudah dibatalkan');
  }

  return db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
}

module.exports = {
  hariIniJakarta,
  sapaanWaktuJakarta,
  hitungTanggalJatuhTempo,
  hitungCicilanPerBulan,
  hitungRingkasanItem,
  validasiPembayaran,
  validasiSumberDana,
  catatPembayaran,
  batalkanPembayaran,
  SUMBER_DANA,
  SUMBER_DANA_DEFAULT
};
