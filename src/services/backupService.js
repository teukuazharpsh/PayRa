const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { resolveDbPath } = require('../db/connection');
const { runMigrations } = require('../db/migrate');

const SQLITE_MAGIC = 'SQLite format 3\0';
const REQUIRED_TABLES = ['users', 'items', 'payments'];

function timestampLabel(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return `${map.year}${map.month}${map.day}-${map.hour}${map.minute}${map.second}`;
}

function buatSnapshotDb(db, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) {
    fs.rmSync(destPath, { force: true });
  }
  const escaped = destPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  return destPath;
}

function validasiFileSqlite(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error('Berkas database tidak ditemukan.');
  }

  const stat = fs.statSync(filePath);
  if (stat.size < 100) {
    throw new Error('Berkas terlalu kecil dan bukan database SQLite yang valid.');
  }

  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    if (header.toString('utf8') !== SQLITE_MAGIC) {
      throw new Error('Berkas bukan format database SQLite 3 yang valid.');
    }
  } finally {
    fs.closeSync(fd);
  }

  const tempDb = new DatabaseSync(filePath, { readOnly: true });
  try {
    const integrity = tempDb.prepare('PRAGMA integrity_check;').get();
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error('Pemeriksaan integritas database gagal (berkas korup).');
    }

    const tables = tempDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);

    for (const tbl of REQUIRED_TABLES) {
      if (!tables.includes(tbl)) {
        throw new Error(`Database tidak memiliki tabel wajib '${tbl}'.`);
      }
    }
  } finally {
    tempDb.close();
  }
}

function pulihkanDariFile(sourcePath, {
  dbPath = resolveDbPath(),
  cadanganDir = path.join(path.dirname(resolveDbPath()), 'cadangan'),
  closeDb
} = {}) {
  validasiFileSqlite(sourcePath);

  if (typeof closeDb === 'function') {
    closeDb();
  }

  let emergencyBackupPath = null;
  if (fs.existsSync(dbPath)) {
    fs.mkdirSync(cadanganDir, { recursive: true });
    emergencyBackupPath = path.join(
      cadanganDir,
      `sebelum-restore-${timestampLabel()}.db`
    );
    fs.copyFileSync(dbPath, emergencyBackupPath);
  }

  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.copyFileSync(sourcePath, dbPath);

  const restoredDb = new DatabaseSync(dbPath);
  try {
    restoredDb.exec('PRAGMA foreign_keys = ON;');
    runMigrations(restoredDb);
  } finally {
    restoredDb.close();
  }

  return { emergencyBackupPath };
}

module.exports = {
  timestampLabel,
  buatSnapshotDb,
  validasiFileSqlite,
  pulihkanDariFile
};
