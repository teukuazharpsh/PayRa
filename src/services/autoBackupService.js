const fs = require('node:fs');
const path = require('node:path');
const { resolveDbPath } = require('../db/connection');
const { timestampLabel, buatSnapshotDb } = require('./backupService');
const {
  getGdriveConfig,
  isGdriveConfigured,
  uploadBackupToGdrive
} = require('./gdriveService');

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const SATU_HARI_MS = 24 * 60 * 60 * 1000;
const SATU_JAM_MS = 60 * 60 * 1000;

function hitungWaktuBerikutnyaJam2Wib(nowMs = Date.now()) {
  const wibNow = new Date(nowMs + WIB_OFFSET_MS);
  let targetUtcMs =
    Date.UTC(
      wibNow.getUTCFullYear(),
      wibNow.getUTCMonth(),
      wibNow.getUTCDate(),
      2,
      0,
      0,
      0
    ) - WIB_OFFSET_MS;

  if (targetUtcMs <= nowMs) {
    targetUtcMs += SATU_HARI_MS;
  }

  return targetUtcMs;
}

async function jalankanBackupSekali({ db, dbPath = resolveDbPath(), env = process.env } = {}) {
  const config = getGdriveConfig(env);
  if (!isGdriveConfigured(config)) {
    return { dilewati: true, alasan: 'Google Drive API belum dikonfigurasi' };
  }

  const cadanganDir = path.join(path.dirname(dbPath), 'cadangan');
  const namaFile = `payra-${timestampLabel()}.db`;
  const snapshotPath = path.join(cadanganDir, namaFile);

  try {
    buatSnapshotDb(db, snapshotPath);
    const uploaded = await uploadBackupToGdrive(snapshotPath, namaFile, config);
    return { dilewati: false, berhasil: true, file: uploaded };
  } finally {
    fs.rmSync(snapshotPath, { force: true });
  }
}

function startAutoBackupScheduler({
  db,
  dbPath = resolveDbPath(),
  backupFn = () => jalankanBackupSekali({ db, dbPath }),
  retryDelayMs = SATU_JAM_MS,
  nowFn = () => Date.now(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  logger = console
} = {}) {
  let timer = null;
  let stopped = false;

  function jadwalkan(delayMs) {
    if (stopped) return;
    if (timer) {
      clearTimeoutFn(timer);
    }
    timer = setTimeoutFn(eksekusi, delayMs);
    if (timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  async function eksekusi() {
    if (stopped) return;
    try {
      const hasil = await backupFn();
      if (hasil && hasil.dilewati) {
        logger.log(`[AutoBackup] Dilewati: ${hasil.alasan}`);
      } else {
        logger.log(`[AutoBackup] Berhasil unggah ke Google Drive: ${hasil.file && hasil.file.name}`);
      }
      const nextMs = hitungWaktuBerikutnyaJam2Wib(nowFn());
      jadwalkan(Math.max(1000, nextMs - nowFn()));
    } catch (err) {
      logger.error(`[AutoBackup] Gagal: ${err.message}. Mencoba ulang dalam 1 jam.`);
      jadwalkan(retryDelayMs);
    }
  }

  const initialDelay = Math.max(1000, hitungWaktuBerikutnyaJam2Wib(nowFn()) - nowFn());
  jadwalkan(initialDelay);

  return {
    eksekusiSekarang: eksekusi,
    stop() {
      stopped = true;
      if (timer) {
        clearTimeoutFn(timer);
        timer = null;
      }
    }
  };
}

module.exports = {
  SATU_JAM_MS,
  hitungWaktuBerikutnyaJam2Wib,
  jalankanBackupSekali,
  startAutoBackupScheduler
};
