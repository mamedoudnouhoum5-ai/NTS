'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'create-admin.js'), 'utf8');
const db = fs.readFileSync(path.join(__dirname, '..', 'server', 'db.js'), 'utf8');
const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');

test('admin:create est un bootstrap contrôlé et non une mise à jour de compte', () => {
  assert.match(script, /role='owner'/);
  assert.match(script, /Bootstrap refusé/);
  assert.match(script, /Aucun compte existant n'est modifié/);
  assert.doesNotMatch(script, /UPDATE users SET password_hash/);
});

test('le bootstrap utilise bcrypt et impose l’enrôlement TOTP au premier accès', () => {
  assert.match(script, /bcrypt\.hash\(password, 12\)/);
  assert.match(script, /role, token_version/);
  assert.doesNotMatch(script, /two_factor_enabled/);
  assert.match(script, /'owner', 0/);
  assert.match(script, /parcours TOTP/);
});

test('le bootstrap écrit un événement de sécurité', () => {
  assert.match(script, /INSERT INTO security_logs/);
  assert.match(script, /admin_bootstrap/);
});

test('le bootstrap est transactionnel', () => {
  assert.match(script, /BEGIN IMMEDIATE/);
  assert.match(script, /COMMIT/);
  assert.match(script, /ROLLBACK/);
});

test('le bootstrap ne contient aucun hash ou mot de passe administrateur statique', () => {
  assert.doesNotMatch(db, /OWNER_PASSWORD_HASH/);
  assert.doesNotMatch(db, /seedOwnerAdmins/);
  assert.doesNotMatch(script, /\$2[aby]?\$/);
});

test('la documentation décrit le bootstrap comme une opération du premier propriétaire', () => {
  assert.match(readme, /Bootstrap administrateur contrôlé/);
  assert.match(readme, /refuse de fonctionner si un propriétaire ou l’identité demandée existe déjà/);
  assert.match(readme, /écrit `admin_bootstrap` dans `security_logs`/);
});
