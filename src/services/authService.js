const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = 10;
const KODE_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function buatKodeAcak() {
  let hasil = '';
  for (let i = 0; i < 9; i += 1) {
    hasil += KODE_CHARS[crypto.randomInt(0, KODE_CHARS.length)];
  }
  return hasil;
}

function normalisasiKodeAcak(input) {
  if (typeof input !== 'string') {
    throw new Error('Kode akses wajib diisi');
  }
  const bersih = input.toUpperCase().replace(/[\s\-]+/g, '');
  if (!/^[A-Z0-9]{9}$/.test(bersih)) {
    throw new Error('Kode akses harus 9 huruf/angka (3 kotak masing-masing 3 karakter)');
  }
  return bersih;
}

function formatKodeAcak(kode) {
  if (typeof kode !== 'string' || kode.length !== 9) {
    return kode || '-';
  }
  return `${kode.slice(0, 3)} ${kode.slice(3, 6)} ${kode.slice(6, 9)}`;
}

function generateKodeAcakUnik(db) {
  const cek = db.prepare('SELECT 1 FROM users WHERE kode_acak = ?');
  for (let i = 0; i < 20; i += 1) {
    const kandidat = buatKodeAcak();
    if (!cek.get(kandidat)) {
      return kandidat;
    }
  }
  throw new Error('Gagal membuat kode acak unik');
}

function normalisasiNoHp(noHp) {
  if (typeof noHp !== 'string') {
    throw new Error('Nomor HP wajib diisi');
  }
  let bersih = noHp.trim().replace(/[\s\-().+]/g, '');
  if (bersih.startsWith('62') && bersih.length >= 10) {
    bersih = '0' + bersih.slice(2);
  }
  if (!/^\d{8,15}$/.test(bersih)) {
    throw new Error('Format nomor HP tidak valid (8-15 digit)');
  }
  return bersih;
}

function validasiPin(pin) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) {
    throw new Error('PIN harus berupa 6 digit angka');
  }
  return pin;
}

async function hashRahasia(plain) {
  if (typeof plain !== 'string' || plain.length === 0) {
    throw new Error('Kata sandi atau PIN wajib diisi');
  }
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

async function verifikasiRahasia(plain, hash) {
  if (typeof plain !== 'string' || typeof hash !== 'string' || !hash) {
    return false;
  }
  return bcrypt.compare(plain, hash);
}

async function buatAdminPertama(db, { nama, username, password }) {
  const namaBersih = typeof nama === 'string' ? nama.trim() : '';
  const usernameBersih = typeof username === 'string' ? username.trim() : '';

  if (!namaBersih) {
    throw new Error('Nama admin wajib diisi');
  }
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(usernameBersih)) {
    throw new Error('Nama pengguna harus 3-32 karakter (huruf, angka, titik, garis bawah, atau hubung)');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Kata sandi admin minimal 8 karakter');
  }

  const adminSudahAda = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get();
  if (adminSudahAda) {
    throw new Error('Akun admin sudah ada di database');
  }

  const passwordHash = await hashRahasia(password);
  const res = db
    .prepare('INSERT INTO users (nama, username, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(namaBersih, usernameBersih, passwordHash, 'admin');

  return db
    .prepare('SELECT id, nama, username, role, dibuat_pada FROM users WHERE id = ?')
    .get(res.lastInsertRowid);
}

async function loginUser(db, { noHp, pin }) {
  let hpBersih;
  let pinBersih;
  try {
    hpBersih = normalisasiNoHp(noHp);
    pinBersih = validasiPin(pin);
  } catch {
    return null;
  }

  const user = db
    .prepare("SELECT id, nama, no_hp, role, aktif, password_hash FROM users WHERE no_hp = ? AND role = 'user'")
    .get(hpBersih);

  if (!user || user.aktif !== 1) {
    return null;
  }

  const cocok = await verifikasiRahasia(pinBersih, user.password_hash);
  if (!cocok) {
    return null;
  }

  return {
    id: user.id,
    nama: user.nama,
    no_hp: user.no_hp,
    role: user.role
  };
}

async function loginUserByKode(db, kodeInput) {
  let kodeBersih;
  try {
    kodeBersih = normalisasiKodeAcak(kodeInput);
  } catch {
    return null;
  }

  const user = db
    .prepare(
      "SELECT id, nama, no_hp, role, aktif, kode_acak FROM users WHERE kode_acak = ? AND role = 'user'"
    )
    .get(kodeBersih);

  if (!user || user.aktif !== 1) {
    return null;
  }

  return {
    id: user.id,
    nama: user.nama,
    no_hp: user.no_hp,
    kode_acak: user.kode_acak,
    role: user.role
  };
}

async function loginAdmin(db, { username, password }) {
  const usernameBersih = typeof username === 'string' ? username.trim() : '';
  if (!usernameBersih || typeof password !== 'string' || !password) {
    return null;
  }

  const admin = db
    .prepare("SELECT id, nama, username, role, password_hash FROM users WHERE username = ? AND role = 'admin'")
    .get(usernameBersih);

  if (!admin) {
    return null;
  }

  const cocok = await verifikasiRahasia(password, admin.password_hash);
  if (!cocok) {
    return null;
  }

  return {
    id: admin.id,
    nama: admin.nama,
    username: admin.username,
    role: admin.role
  };
}

module.exports = {
  buatKodeAcak,
  normalisasiKodeAcak,
  formatKodeAcak,
  generateKodeAcakUnik,
  normalisasiNoHp,
  validasiPin,
  hashRahasia,
  verifikasiRahasia,
  buatAdminPertama,
  loginUser,
  loginUserByKode,
  loginAdmin
};
