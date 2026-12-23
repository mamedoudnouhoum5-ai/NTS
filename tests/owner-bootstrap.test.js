'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('propriétaire sans Shell : le serveur crée le compte au démarrage si ADMIN_* est défini', () => {
  const server = read('server.js');
  assert.match(server, /ensureOwnerOnStartup/);
  assert.match(server, /ADMIN_USERNAME/);
  assert.match(server, /ADMIN_EMAIL/);
  assert.match(server, /ADMIN_PASSWORD/);
  assert.match(server, /password\.length < 16/);
  assert.match(server, /owner_bootstrap/);
});

test('propriétaire sans Shell : aucun second compte ne peut être créé au démarrage', () => {
  const server = read('server.js');
  assert.match(server, /Propriétaire déjà présent/);
  assert.match(server, /création automatique ignorée/);
});

test('propriétaire sans Shell : la documentation Render ne dépend plus du Shell payant', () => {
  const readme = read('README.md');
  assert.match(readme, /ADMIN_USERNAME/);
  assert.match(readme, /démarrage/);
  assert.doesNotMatch(readme, /Créer le propriétaire avec le \*Shell\* de Render/);
});
