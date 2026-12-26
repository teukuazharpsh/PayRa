const {
  hariIniJakarta,
  hitungRingkasanItem
} = require('./cicilanService');
const { parseId } = require('./adminService');

function ambilDaftarBarangUser(db, userId, hariIni = hariIniJakarta()) {
  const items = db
    .prepare('SELECT * FROM items WHERE user_id = ? ORDER BY id DESC')
    .all(userId);

  return items.map((item) => {
    const payments = db
      .prepare(
        'SELECT id, item_id, jumlah, tanggal, catatan, metode FROM payments WHERE item_id = ? AND dibatalkan_pada IS NULL ORDER BY tanggal DESC, id DESC'
      )
      .all(item.id);

    const ringkasan = hitungRingkasanItem(item, payments, hariIni);
    return {
      ...item,
      payments,
      ringkasan
    };
  });
}

function ambilDetailBarangUser(db, rawItemId, userId, hariIni = hariIniJakarta()) {
  const itemId = parseId(rawItemId, 'ID barang');
  const item = db
    .prepare('SELECT * FROM items WHERE id = ? AND user_id = ?')
    .get(itemId, userId);

  if (!item) {
    return null;
  }

  const payments = db
    .prepare(
      'SELECT id, item_id, jumlah, tanggal, catatan, metode FROM payments WHERE item_id = ? AND dibatalkan_pada IS NULL ORDER BY tanggal DESC, id DESC'
    )
    .all(item.id);

  const ringkasan = hitungRingkasanItem(item, payments, hariIni);
  return {
    item,
    payments,
    ringkasan
  };
}

module.exports = {
  ambilDaftarBarangUser,
  ambilDetailBarangUser
};
