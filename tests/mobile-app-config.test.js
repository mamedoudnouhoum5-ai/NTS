'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const png = (relativePath) => fs.readFileSync(path.join(root, relativePath));

function assertPng(relativePath, expectedColorType) {
  const bytes = png(relativePath);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${relativePath}: signature PNG`);
  assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0, `${relativePath}: dimensions PNG valides`);
  assert.equal(bytes[25], expectedColorType, `${relativePath}: format de couleur PNG`);
  return bytes;
}

test('application mobile seule : Capacitor démarre sur l’accueil du serveur en ligne', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.appId, 'com.nouhtech.service');
  assert.equal(config.appName, 'NOUH-TECH');
  assert.equal(config.server.url, 'https://nouh-tech-service.onrender.com/index.html');
  assert.equal(config.server.cleartext, false);
});

test('APK Android : la nouvelle version peut remplacer la version 1.3 déjà diffusée', () => {
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /versionCode 5/);
  assert.match(gradle, /versionName "1\.4"/);
});

test('APK Android : icône adaptative et variantes Web/PWA partagent le logo NTS transparent', () => {
  const source = assertPng('public/logo-512.png', 6);
  const adaptive = read('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
  assert.match(adaptive, /@mipmap\/ic_launcher_foreground/);
  for (const [density, size] of [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432]]) {
    const bytes = assertPng(`android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`, 6);
    assert.equal(bytes.readUInt32BE(16), size);
    assert.notDeepEqual(bytes, source);
  }
  const manifest = JSON.parse(read('public/site.webmanifest'));
  assert.ok(manifest.icons.some((icon) => icon.src === '/logo-512.png'));
});

test('APK Android : les écrans de lancement utilisent le même emblème en toutes orientations', () => {
  for (const image of [
    'android/app/src/main/res/drawable/splash.png',
    'android/app/src/main/res/drawable-port-mdpi/splash.png',
    'android/app/src/main/res/drawable-port-xxxhdpi/splash.png',
    'android/app/src/main/res/drawable-land-mdpi/splash.png',
    'android/app/src/main/res/drawable-land-xxxhdpi/splash.png'
  ]) {
    assertPng(image, 2);
  }
});

test('application mobile seule : le workflow GitHub Actions construit un APK téléchargeable', () => {
  const workflow = read('.github/workflows/build-android.yml');
  assert.match(workflow, /manus\/\*\*/);
  assert.match(workflow, /assembleRelease/);
  assert.match(workflow, /upload-artifact/);
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64/);
  assert.match(workflow, /publish-release:[\s\S]*?permissions:\s+contents: write/);
  assert.match(workflow, /needs\.build-apk\.outputs\.signed == 'true'/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /NOUH-TECH\.apk/);
});

test('application mobile seule : le menu donne accès au téléchargement direct et partage de l’APK', () => {
  const app = read('public/js/app.js');
  assert.match(app, /Mise à jour de l’application/);
  assert.match(app, /Partager l’APK/);
  assert.match(app, /navigator\.share/);
  assert.match(app, /releases\/latest\/download\/NOUH-TECH\.apk/);
  assert.match(app, /navigator\.clipboard\.writeText\(APP_APK_URL\)/);
  assert.ok(app.indexOf("makeAppAction('Mise à jour") < app.indexOf('navigation.forEach'));
  assert.ok(app.indexOf("makeAppAction('Partager") < app.indexOf('navigation.forEach'));
});

test('APK Android : l’écran bleu natif reste au-dessus de Render jusqu’au chargement du site', () => {
  const activity = read('android/app/src/main/java/com/nouhtech/service/MainActivity.java');
  const plugin = read('android/app/src/main/java/com/nouhtech/service/NativeSplashPlugin.java');
  const app = read('public/js/app.js');
  assert.match(activity, /registerPlugin\(NativeSplashPlugin\.class\)/);
  assert.match(activity, /addContentView\(startupSplash/);
  assert.match(plugin, /@CapacitorPlugin\(name = "NativeSplash"\)/);
  assert.match(app, /registerPlugin\?\.\('NativeSplash'\)/);
  assert.match(read('public/css/style.css'), /nt-boot-spin/);
});

test('application mobile seule : la signature de release reste hors du dépôt', () => {
  const gitignore = read('.gitignore');
  assert.match(gitignore, /\*\.keystore/);
  assert.match(gitignore, /android\/keystore\.properties/);
});
