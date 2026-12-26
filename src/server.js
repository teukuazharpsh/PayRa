require('dotenv/config');

if (!process.env.TZ) {
  process.env.TZ = 'Asia/Jakarta';
}

const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 5000;
const app = createApp();

const server = app.listen(PORT, () => {
  console.log(`Server Payra berjalan di http://localhost:${PORT}`);
});

module.exports = server;
