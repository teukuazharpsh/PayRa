require('dotenv/config');

if (!process.env.TZ) {
  process.env.TZ = 'Asia/Jakarta';
}

const { createApp } = require('./app');
const { getDb, resolveDbPath } = require('./db/connection');
const { startAutoBackupScheduler } = require('./services/autoBackupService');

const PORT = Number(process.env.PORT) || 5000;
const app = createApp();

const server = app.listen(PORT, () => {
  console.log(`Server Payra berjalan di http://localhost:${PORT}`);
});

const autoBackup = startAutoBackupScheduler({
  db: getDb(),
  dbPath: resolveDbPath()
});

server.on('close', () => {
  autoBackup.stop();
});

module.exports = server;
