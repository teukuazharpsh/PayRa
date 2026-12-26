const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SATU_JAM_MS,
  hitungWaktuBerikutnyaJam2Wib,
  startAutoBackupScheduler
} = require('../src/services/autoBackupService');

test('hitungWaktuBerikutnyaJam2Wib memilih pukul 02.00 WIB terdekat di masa depan', () => {
  // 2026-12-26 18:00:00 UTC == 2026-12-27 01:00:00 WIB -> target 02:00 WIB (19:00 UTC)
  const sebelumJam2 = Date.UTC(2026, 11, 26, 18, 0, 0);
  assert.equal(
    hitungWaktuBerikutnyaJam2Wib(sebelumJam2),
    Date.UTC(2026, 11, 26, 19, 0, 0)
  );

  // 2026-12-26 20:00:00 UTC == 2026-12-27 03:00:00 WIB -> target besok 02:00 WIB (2026-12-27 19:00 UTC)
  const setelahJam2 = Date.UTC(2026, 11, 26, 20, 0, 0);
  assert.equal(
    hitungWaktuBerikutnyaJam2Wib(setelahJam2),
    Date.UTC(2026, 11, 27, 19, 0, 0)
  );
});

test('startAutoBackupScheduler: retry tiap 1 jam saat gagal hingga berhasil, lalu kembali ke jadwal jam 2 pagi', async () => {
  const delays = [];
  const callbacks = [];
  let percobaan = 0;

  const fakeNow = Date.UTC(2026, 11, 26, 18, 0, 0); // 01:00 WIB
  const scheduler = startAutoBackupScheduler({
    nowFn: () => fakeNow,
    retryDelayMs: SATU_JAM_MS,
    setTimeoutFn: (fn, delay) => {
      delays.push(delay);
      callbacks.push(fn);
      return { unref() {} };
    },
    clearTimeoutFn: () => {},
    logger: { log() {}, error() {} },
    backupFn: async () => {
      percobaan += 1;
      if (percobaan < 3) {
        throw new Error('Jaringan putus');
      }
      return { dilewati: false, berhasil: true, file: { name: 'payra-ok.db' } };
    }
  });

  // Jadwal awal: 1 jam lagi menuju 02:00 WIB
  assert.equal(delays.length, 1);
  assert.equal(delays[0], SATU_JAM_MS);

  // Eksekusi 1 (gagal) -> jadwalkan retry 1 jam
  await callbacks[0]();
  assert.equal(delays.length, 2);
  assert.equal(delays[1], SATU_JAM_MS);

  // Eksekusi 2 (gagal) -> jadwalkan retry 1 jam
  await callbacks[1]();
  assert.equal(delays.length, 3);
  assert.equal(delays[2], SATU_JAM_MS);

  // Eksekusi 3 (berhasil) -> jadwalkan kembali ke 02:00 WIB
  await callbacks[2]();
  assert.equal(percobaan, 3);
  assert.equal(delays.length, 4);

  scheduler.stop();
});
