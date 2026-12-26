const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cekStatusGit,
  cekPembaruan,
  jalankanUpdateOta,
  jadwalkanRestart
} = require('../src/services/otaService');

test('otaService: cekPembaruan dan jalankanUpdateOta menarik commit baru dan install dependensi', async () => {
  let currentCommit = 'abc1111';
  const calls = [];

  const mockExec = async (cmd, args) => {
    calls.push([cmd, ...args]);
    const key = `${cmd} ${args.join(' ')}`;
    if (key === 'git rev-parse --is-inside-work-tree') return { stdout: 'true', stderr: '' };
    if (key === 'git rev-parse --abbrev-ref HEAD') return { stdout: 'main', stderr: '' };
    if (key === 'git rev-parse --short HEAD') return { stdout: currentCommit, stderr: '' };
    if (key === 'git log -1 --format=%ci') return { stdout: '2026-12-26 20:00:00 +0700', stderr: '' };
    if (key === 'git remote get-url origin') return { stdout: 'https://github.com/user/payra.git', stderr: '' };
    if (key === 'git fetch origin main') return { stdout: '', stderr: '' };
    if (key === 'git rev-list --count HEAD..origin/main') return { stdout: '2', stderr: '' };
    if (key === 'git status --porcelain --untracked-files=no') return { stdout: '', stderr: '' };
    if (key === 'git pull --ff-only origin main') {
      currentCommit = 'def2222';
      return { stdout: 'Updating abc1111..def2222', stderr: '' };
    }
    if (args[0] === 'install') return { stdout: '', stderr: '' };
    return { stdout: '', stderr: '' };
  };

  const status = await cekStatusGit('/app', mockExec);
  assert.equal(status.tersedia, true);
  assert.equal(status.commit, 'abc1111');

  const cek = await cekPembaruan('/app', mockExec);
  assert.equal(cek.jumlahPembaruan, 2);

  const hasil = await jalankanUpdateOta('/app', { execCmd: mockExec });
  assert.equal(hasil.diperbarui, true);
  assert.equal(hasil.commitLama, 'abc1111');
  assert.equal(hasil.commitBaru, 'def2222');
  assert.ok(calls.some((c) => c[1] === 'install' && c[2] === '--omit=dev'));
});

test('otaService: menolak update jika ada perubahan lokal pada berkas ter-track', async () => {
  const mockExec = async (cmd, args) => {
    const key = `${cmd} ${args.join(' ')}`;
    if (key === 'git rev-parse --is-inside-work-tree') return { stdout: 'true', stderr: '' };
    if (key === 'git rev-parse --abbrev-ref HEAD') return { stdout: 'main', stderr: '' };
    if (key === 'git rev-parse --short HEAD') return { stdout: 'abc1111', stderr: '' };
    if (key === 'git log -1 --format=%ci') return { stdout: '2026-12-26', stderr: '' };
    if (key === 'git remote get-url origin') return { stdout: 'https://github.com/user/payra.git', stderr: '' };
    if (key === 'git status --porcelain --untracked-files=no') return { stdout: ' M src/app.js', stderr: '' };
    return { stdout: '', stderr: '' };
  };

  await assert.rejects(
    () => jalankanUpdateOta('/app', { execCmd: mockExec }),
    /perubahan lokal/
  );
});

test('jadwalkanRestart memanggil closeDb dan exitFn(1)', async () => {
  let dbClosed = false;
  let exitCode = null;

  await new Promise((resolve) => {
    jadwalkanRestart({
      delayMs: 20,
      closeDb: () => {
        dbClosed = true;
      },
      exitFn: (code) => {
        exitCode = code;
        resolve();
      }
    });
  });

  assert.equal(dbClosed, true);
  assert.equal(exitCode, 1);
});
