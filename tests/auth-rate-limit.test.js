'use strict';

process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'fake-key-for-tests';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

test('la connexion borne les essais par identifiant et par adresse IP', async () => {
  const app = require('../server');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const attempt = async (identifier) => fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier })
  });

  try {
    for (let i = 0; i < 5; i++) {
      assert.equal((await attempt('owner@example.test')).status, 400);
    }
    assert.equal((await attempt('owner@example.test')).status, 429, 'le sixième essai pour un identifiant est bloqué');
    assert.equal((await attempt('other@example.test')).status, 400, 'un identifiant distinct garde son quota');
    assert.equal((await attempt('another@example.test')).status, 400);
    assert.equal((await attempt('last@example.test')).status, 429, 'la limite IP s’applique aussi aux identifiants alternés');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
