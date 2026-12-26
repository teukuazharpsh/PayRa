const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { runMigrations } = require('../src/db/migrate');
const {
  buatSnapshotDb,
  validasiFileSqlite,
  pulihkanDariFile
} = require('../src/services/backupService');
const {
  uploadBackupToGdrive,
  listBackupsFromGdrive,
  downloadBackupFromGdrive
} = require('../src/services/gdriveService');

test('backupService: buatSnapshotDb, validasiFileSqlite, dan pulihkanDariFile', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payra-bak-'));
  const dbPath = path.join(tmpDir, 'payra.db');
  const snapshotPath = path.join(tmpDir, 'cadangan', 'snap.db');
  const badFilePath = path.join(tmpDir, 'bukan-db.db');

  try {
    let db = new DatabaseSync(dbPath);
    runMigrations(db);
    db.prepare("INSERT INTO users (nama, no_hp, password_hash, role) VALUES (?, ?, ?, 'user')")
      .run('Budi', '081234567890', 'hash');

    // Buat snapshot sebelum ada perubahan tambahan
    buatSnapshotDb(db, snapshotPath);
    validasiFileSqlite(snapshotPath);

    // Tambah data baru lalu uji restore ke snapshot lama
    db.prepare("INSERT INTO users (nama, no_hp, password_hash, role) VALUES (?, ?, ?, 'user')")
      .run('Andi', '089999999999', 'hash');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM users').get().c, 2);

    const hasilRestore = pulihkanDariFile(snapshotPath, {
      dbPath,
      cadanganDir: path.join(tmpDir, 'cadangan'),
      closeDb: () => {
        db.close();
      }
    });
    assert.ok(hasilRestore.emergencyBackupPath);
    assert.ok(fs.existsSync(hasilRestore.emergencyBackupPath));

    db = new DatabaseSync(dbPath);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM users').get().c, 1);
    db.close();

    // Tolak file bukan SQLite
    fs.writeFileSync(badFilePath, Buffer.alloc(200, 'A'));
    assert.throws(() => validasiFileSqlite(badFilePath), /bukan format database SQLite/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('gdriveService: upload, list, dan download menggunakan fetch mock', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payra-gd-'));
  const filePath = path.join(tmpDir, 'payra-test.db');
  const downPath = path.join(tmpDir, 'downloaded.db');
  fs.writeFileSync(filePath, 'SQLite format 3\0dummy');

  const config = {
    clientId: 'cid',
    clientSecret: 'csec',
    refreshToken: 'rtok',
    folderId: 'folder123'
  };

  const mockFetch = async (url) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'tok-abc' })
      };
    }
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'file99', name: 'payra-test.db', size: '21' })
      };
    }
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ files: [{ id: 'file99', name: 'payra-test.db' }] })
      };
    }
    if (url === 'https://www.googleapis.com/drive/v3/files/file99?alt=media') {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from('SQLite format 3\0dummy')
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const uploaded = await uploadBackupToGdrive(filePath, 'payra-test.db', config, mockFetch);
    assert.equal(uploaded.id, 'file99');

    const files = await listBackupsFromGdrive(config, mockFetch);
    assert.equal(files.length, 1);
    assert.equal(files[0].name, 'payra-test.db');

    await downloadBackupFromGdrive('file99', downPath, config, mockFetch);
    assert.equal(fs.readFileSync(downPath, 'utf8'), 'SQLite format 3\0dummy');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
