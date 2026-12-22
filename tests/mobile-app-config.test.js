'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('application mobile seule : Capacitor démarre sur le serveur en ligne, page Services', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.appId, 'com.nouhtech.service');
  assert.equal(config.appName, 'NOUH-TECH');
  assert.equal(config.server.url, 'https://nouh-tech-service.onrender.com/services1.html');
  assert.equal(config.server.cleartext, false);
});

test('application mobile seule : le workflow GitHub Actions construit un APK téléchargeable', () => {
  const workflow = read('.github/workflows/build-android.yml');
  assert.match(workflow, /assembleRelease/);
  assert.match(workflow, /upload-artifact/);
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64/);
});

test('application mobile seule : la signature de release reste hors du dépôt', () => {
  const gitignore = read('.gitignore');
  assert.match(gitignore, /\*\.keystore/);
  assert.match(gitignore, /android\/keystore\.properties/);
});
