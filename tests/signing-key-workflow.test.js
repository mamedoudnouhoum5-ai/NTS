'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('signature Android par téléphone : le workflow génère la clé une seule fois', () => {
  const workflow = read('.github/workflows/generate-signing-key.yml');
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /keytool -genkeypair/);
  assert.match(workflow, /-alias nouhtech/);
  assert.match(workflow, /release\.keystore\.enc/);
});

test('signature Android par téléphone : la clé n\'est jamais publiée en clair', () => {
  const workflow = read('.github/workflows/generate-signing-key.yml');
  assert.match(workflow, /openssl enc -aes-256-cbc/);
  assert.match(workflow, /SIGNING_BACKUP_PASSPHRASE/);
  assert.match(workflow, /rm -f release\.keystore/);
  assert.doesNotMatch(workflow, /upload-artifact/);
});

test('signature Android par téléphone : le build déchiffre la clé déposée', () => {
  const build = read('.github/workflows/build-android.yml');
  assert.match(build, /signing\/release\.keystore\.enc/);
  assert.match(build, /openssl enc -d/);
  assert.match(build, /SIGNING_BACKUP_PASSPHRASE/);
});

test('signature Android par téléphone : la documentation décrit les secrets à créer', () => {
  const readme = read('README.md');
  assert.match(readme, /SIGNING_BACKUP_PASSPHRASE/);
  assert.match(readme, /ANDROID_KEYSTORE_PASSWORD/);
  assert.match(readme, /ANDROID_KEY_PASSWORD/);
});
