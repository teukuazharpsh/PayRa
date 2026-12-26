const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');

const execFileAsync = promisify(execFile);
const DEFAULT_REPO_DIR = path.join(__dirname, '..', '..');

async function runCmd(cmd, args, cwd) {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd,
    timeout: 120000,
    windowsHide: true
  });
  return {
    stdout: (stdout || '').trim(),
    stderr: (stderr || '').trim()
  };
}

async function cekStatusGit(repoDir = DEFAULT_REPO_DIR, execCmd = runCmd) {
  try {
    const inside = await execCmd('git', ['rev-parse', '--is-inside-work-tree'], repoDir);
    if (inside.stdout !== 'true') {
      return { tersedia: false, pesan: 'Direktori bukan repositori Git.' };
    }

    const [branchRes, commitRes, tanggalRes, remoteRes] = await Promise.all([
      execCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoDir),
      execCmd('git', ['rev-parse', '--short', 'HEAD'], repoDir),
      execCmd('git', ['log', '-1', '--format=%ci'], repoDir).catch(() => ({ stdout: '-' })),
      execCmd('git', ['remote', 'get-url', 'origin'], repoDir).catch(() => ({ stdout: '-' }))
    ]);

    return {
      tersedia: true,
      branch: branchRes.stdout,
      commit: commitRes.stdout,
      tanggalCommit: tanggalRes.stdout,
      remote: remoteRes.stdout
    };
  } catch (err) {
    return {
      tersedia: false,
      pesan: `Git tidak tersedia atau belum diinisialisasi: ${err.message}`
    };
  }
}

async function cekPembaruan(repoDir = DEFAULT_REPO_DIR, execCmd = runCmd) {
  const status = await cekStatusGit(repoDir, execCmd);
  if (!status.tersedia) {
    throw new Error(status.pesan);
  }
  if (!status.remote || status.remote === '-') {
    throw new Error('Remote origin belum dikonfigurasi.');
  }

  await execCmd('git', ['fetch', 'origin', status.branch], repoDir);
  const aheadRes = await execCmd(
    'git',
    ['rev-list', '--count', `HEAD..origin/${status.branch}`],
    repoDir
  );
  const jumlahPembaruan = Number(aheadRes.stdout) || 0;

  return {
    ...status,
    jumlahPembaruan
  };
}

async function jalankanUpdateOta(
  repoDir = DEFAULT_REPO_DIR,
  { pasangDependensi = true, execCmd = runCmd } = {}
) {
  const status = await cekStatusGit(repoDir, execCmd);
  if (!status.tersedia) {
    throw new Error(status.pesan);
  }
  if (!status.remote || status.remote === '-') {
    throw new Error('Remote origin belum dikonfigurasi.');
  }

  const dirty = await execCmd('git', ['status', '--porcelain', '--untracked-files=no'], repoDir);
  if (dirty.stdout.length > 0) {
    throw new Error('Terdapat perubahan lokal pada berkas ter-track. Update OTA dibatalkan demi keamanan.');
  }

  const commitLama = status.commit;
  const pullRes = await execCmd('git', ['pull', '--ff-only', 'origin', status.branch], repoDir);
  const commitBaruRes = await execCmd('git', ['rev-parse', '--short', 'HEAD'], repoDir);
  const commitBaru = commitBaruRes.stdout;
  const diperbarui = commitLama !== commitBaru;

  if (diperbarui && pasangDependensi) {
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    await execCmd(npmBin, ['install', '--omit=dev'], repoDir);
  }

  return {
    diperbarui,
    commitLama,
    commitBaru,
    log: pullRes.stdout || 'Sudah versi terbaru.'
  };
}

function jadwalkanRestart({ closeDb, exitFn = process.exit, delayMs = 800 } = {}) {
  const timer = setTimeout(() => {
    try {
      if (typeof closeDb === 'function') {
        closeDb();
      }
    } catch {
      // Abaikan error penutupan DB saat shutdown
    }
    // Exit code 1 memicu Restart=on-failure pada systemd
    exitFn(1);
  }, delayMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

module.exports = {
  cekStatusGit,
  cekPembaruan,
  jalankanUpdateOta,
  jadwalkanRestart
};
