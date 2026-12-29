const { generateKodeAcakUnik } = require('../services/authService');

const MIGRATIONS = [
  {
    id: '001_initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nama TEXT NOT NULL,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
        no_hp TEXT,
        dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        nama TEXT NOT NULL,
        harga_modal INTEGER NOT NULL CHECK (harga_modal >= 0),
        total_tagihan INTEGER NOT NULL CHECK (total_tagihan > 0),
        tenor INTEGER NOT NULL CHECK (tenor > 0),
        tanggal_mulai TEXT NOT NULL,
        tanggal_jatuh_tempo INTEGER NOT NULL CHECK (tanggal_jatuh_tempo BETWEEN 1 AND 31),
        catatan TEXT,
        dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
        jumlah INTEGER NOT NULL CHECK (jumlah > 0),
        tanggal TEXT NOT NULL,
        catatan TEXT,
        dibatalkan_pada TEXT,
        dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_items_user_id ON items(user_id);
      CREATE INDEX IF NOT EXISTS idx_payments_item_id ON payments(item_id);
    `
  },
  {
    id: '002_auth_and_sessions',
    sql: `
      PRAGMA foreign_keys = OFF;

      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nama TEXT NOT NULL,
        username TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
        no_hp TEXT UNIQUE,
        dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT INTO users_new (id, nama, username, password_hash, role, no_hp, dibuat_pada)
      SELECT id, nama, username, password_hash, role, no_hp, dibuat_pada FROM users;

      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;

      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        csrf_token TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    `
  },
  {
    id: '003_user_aktif',
    sql: `
      ALTER TABLE users ADD COLUMN aktif INTEGER NOT NULL DEFAULT 1;
    `
  },
  {
    id: '004_payment_metode',
    sql: `
      ALTER TABLE payments ADD COLUMN metode TEXT NOT NULL DEFAULT 'CASH';
    `
  },
  {
    id: '005_user_kode_acak',
    sql: `
      ALTER TABLE users ADD COLUMN kode_acak TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_kode_acak ON users(kode_acak) WHERE kode_acak IS NOT NULL;
    `
  },
  {
    id: '006_item_sumber_dana',
    sql: `
      ALTER TABLE items ADD COLUMN sumber_dana TEXT NOT NULL DEFAULT 'Transfer Mandiri';
      UPDATE items SET sumber_dana = 'Transfer Mandiri';
    `
  },
  {
    id: '007_pulihkan_metode_pembayaran',
    // Sebagian database pernah menjalankan migrasi sementara yang mengubah
    // kolom payments.metode menjadi payments.sumber_dana, lalu kodenya
    // dikembalikan. Migrasi ini memulihkan kolom metode agar sesuai kode.
    run(db) {
      const kolom = db
        .prepare('PRAGMA table_info(payments)')
        .all()
        .map((k) => k.name);

      if (!kolom.includes('metode')) {
        db.exec("ALTER TABLE payments ADD COLUMN metode TEXT NOT NULL DEFAULT 'CASH';");
        if (kolom.includes('sumber_dana')) {
          db.exec(
            "UPDATE payments SET metode = CASE WHEN lower(sumber_dana) = 'cash' THEN 'CASH' ELSE 'Transfer' END"
          );
        }
      }

      if (kolom.includes('sumber_dana')) {
        try {
          db.exec('ALTER TABLE payments DROP COLUMN sumber_dana;');
        } catch {
          // Kolom sisa ini tidak dipakai kode; abaikan bila SQLite menolak.
        }
      }
    }
  }
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const cekMigrasi = db.prepare('SELECT 1 FROM migrations WHERE id = ?');
  const catatMigrasi = db.prepare('INSERT INTO migrations (id) VALUES (?)');

  for (const migration of MIGRATIONS) {
    const sudahAda = cekMigrasi.get(migration.id);
    if (!sudahAda) {
      db.exec('BEGIN');
      try {
        if (typeof migration.run === 'function') {
          migration.run(db);
        } else {
          db.exec(migration.sql);
        }
        catatMigrasi.run(migration.id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // Isi kode_acak untuk semua user yang belum memilikinya (termasuk database lama)
  const usersTanpaKode = db
    .prepare("SELECT id FROM users WHERE role = 'user' AND (kode_acak IS NULL OR kode_acak = '')")
    .all();

  if (usersTanpaKode.length > 0) {
    const updateKode = db.prepare('UPDATE users SET kode_acak = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const u of usersTanpaKode) {
        updateKode.run(generateKodeAcakUnik(db), u.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

module.exports = {
  MIGRATIONS,
  runMigrations
};
