const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/connection');
const { createApp } = require('../src/app');

test('GET /health mengembalikan status ok', async () => {
  const db = createDatabase(':memory:');
  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.app, 'Payra');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test('GET / mengarahkan ke /masuk jika belum login', async () => {
  const db = createDatabase(':memory:');
  const app = createApp({ db });
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/masuk');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
