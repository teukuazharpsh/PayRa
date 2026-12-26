require('dotenv/config');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { getDb, closeDb } = require('../db/connection');
const { runMigrations } = require('../db/migrate');
const { buatAdminPertama } = require('../services/authService');

function parseArgs(argv) {
  const hasil = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--') && i + 1 < argv.length) {
      hasil[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return hasil;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let nama = args.nama;
  let username = args.username;
  let password = args.password;

  if (!nama || !username || !password) {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    try {
      if (!nama) {
        nama = await rl.question('Nama lengkap admin: ');
      }
      if (!username) {
        username = await rl.question('Nama pengguna (username): ');
      }
      if (!password) {
        password = await rl.question('Kata sandi (minimal 8 karakter): ');
      }
    } finally {
      rl.close();
    }
  }

  const db = getDb();
  try {
    runMigrations(db);
    const admin = await buatAdminPertama(db, { nama, username, password });
    console.log(`Admin pertama berhasil dibuat: ${admin.nama} (@${admin.username})`);
  } finally {
    closeDb();
  }
}

main().catch((err) => {
  console.error(`Gagal membuat admin: ${err.message}`);
  process.exit(1);
});
