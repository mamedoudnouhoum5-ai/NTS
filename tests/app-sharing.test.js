'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');

test('le menu propose le partage natif et des choix de secours', () => {
  assert.match(app, /Partager l’application/);
  assert.match(app, /navigator\.share\(\{ title, text, url \}\)/);
  assert.match(app, /https:\/\/wa\.me\/\?text=/);
  assert.match(app, /https:\/\/t\.me\/share\/url/);
  assert.match(app, /mailto:\?subject=/);
  assert.match(app, /services1\.html/);
});
