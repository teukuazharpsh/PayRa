const path = require('path');
const { DatabaseSync } = require('node:sqlite');

let defaultDb = null;

function resolveDbPath(customPath) {
  if (customPath) {
    return customPath;
  }
  return process.env.DB_PATH || path.join(__dirname, '..', '..', 'payra.db');
}

function createDatabase(customPath) {
  const dbPath = resolveDbPath(customPath);
  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  return db;
}

function getDb() {
  if (!defaultDb) {
    defaultDb = createDatabase();
  }
  return defaultDb;
}

function closeDb() {
  if (defaultDb) {
    defaultDb.close();
    defaultDb = null;
  }
}

module.exports = {
  resolveDbPath,
  createDatabase,
  getDb,
  closeDb
};
