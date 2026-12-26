function createLoginRateLimiter({
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000
} = {}) {
  const attempts = new Map();

  function bersihkanJikaKedaluwarsa(key, now) {
    const entry = attempts.get(key);
    if (!entry) return null;
    if (now - entry.firstAttemptAt >= windowMs) {
      attempts.delete(key);
      return null;
    }
    return entry;
  }

  function cekBatas(key, now = Date.now()) {
    const entry = bersihkanJikaKedaluwarsa(key, now);
    if (!entry) {
      return { diblokir: false, sisaDetik: 0 };
    }
    if (entry.count >= maxAttempts) {
      const sisaMs = Math.max(0, windowMs - (now - entry.firstAttemptAt));
      return {
        diblokir: true,
        sisaDetik: Math.ceil(sisaMs / 1000)
      };
    }
    return { diblokir: false, sisaDetik: 0 };
  }

  function catatGagal(key, now = Date.now()) {
    const entry = bersihkanJikaKedaluwarsa(key, now);
    if (!entry) {
      attempts.set(key, { count: 1, firstAttemptAt: now });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }

  function reset(key) {
    attempts.delete(key);
  }

  return {
    cekBatas,
    catatGagal,
    reset
  };
}

module.exports = {
  createLoginRateLimiter
};
