'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');

test('le logo et l’orbite partagent exactement le même centre géométrique', () => {
  const finalRules = css.slice(css.lastIndexOf('V6.1.1 — CORRECTION FINALE DU HERO MOBILE'));
  assert.match(finalRules, /\.hero-visual\s*>\s*\.hero-orbit\s*\{[\s\S]*?top:\s*50%[\s\S]*?left:\s*50%[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/);
  assert.match(finalRules, /\.hero-visual\s*>\s*\.hero-logo\s*\{[\s\S]*?top:\s*50%[\s\S]*?left:\s*50%[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/);
});

test('les cartes suivent la diagonale inversée demandée sans recouvrir le centre', () => {
  const finalRules = css.slice(css.lastIndexOf('V6.1.1 — CORRECTION FINALE DU HERO MOBILE'));
  assert.match(finalRules, /\.hero-visual\s*>\s*\.float-a\s*\{[\s\S]*?right:\s*1\.5%[\s\S]*?bottom:\s*6%/);
  assert.match(finalRules, /\.hero-visual\s*>\s*\.float-b\s*\{[\s\S]*?top:\s*6%[\s\S]*?left:\s*1\.5%/);
  assert.match(html, /<div class="floating-card float-a"><strong>Suivi sans compte/);
  assert.match(html, /<div class="floating-card float-b"><strong>Intervention structurée/);
});

test('le logo est légèrement réduit sur mobile et les orbites restent dans le viewport', () => {
  const finalRules = css.slice(css.lastIndexOf('V6.1.1 — CORRECTION FINALE DU HERO MOBILE'));
  assert.match(finalRules, /@media\s*\(max-width:\s*640px\)[\s\S]*?width:\s*min\(38vw,\s*148px\)/);
  assert.match(finalRules, /max-width:\s*calc\(100vw\s*-\s*52px\)/);
  assert.match(finalRules, /@media\s*\(max-width:\s*380px\)[\s\S]*?width:\s*min\(37vw,\s*132px\)/);
});
