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

test('application mobile seule : Capacitor démarre sur le serveur en ligne, page Services', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.appId, 'com.nouhtech.service');
  assert.equal(config.appName, 'NOUH-TECH');
  assert.equal(config.server.url, 'https://nouh-tech-service.onrender.com/services1.html');
  assert.equal(config.server.cleartext, false);
});

test('APK Android : la nouvelle version peut remplacer la version 1.2 déjà diffusée', () => {
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /versionCode 4/);
  assert.match(gradle, /versionName "1\.3"/);
});

test('APK Android : garde son écran bleu natif pendant le démarrage à froid de Render', () => {
  const activity = read('android/app/src/main/java/com/nouhtech/service/MainActivity.java');
  const styles = read('android/app/src/main/res/values/styles.xml');
  assert.match(activity, /SplashScreen\.installSplashScreen\(this\)/);
  assert.match(activity, /setKeepOnScreenCondition\(\(\) -> !appPageReady\)/);
  assert.match(activity, /document\.title\.includes\('NOUH-TECH SERVICE'\)/);
  assert.match(activity, /postDelayed\(\(\) -> appPageReady = true, 75000\)/);
  assert.match(styles, /windowSplashScreenBackground">#07132e/);
  assert.match(styles, /windowSplashScreenAnimatedIcon">@mipmap\/ic_launcher/);
});

test('chargement web : fond bleu, logo NTS et indicateur animé remplacent l’écran technique Render', () => {
  const app = read('public/js/app.js');
  const css = read('public/css/style.css');
  assert.match(app, /id = 'nt-boot-splash'/);
  assert.match(app, /src="\/logo\.webp"/);
  assert.match(css, /#nt-boot-splash::after/);
  assert.match(css, /@keyframes nt-boot-spin/);
  assert.match(css, /radial-gradient\(circle at 50% 45%,#183b8f,#07132e 68%\)/);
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
});

test('application mobile seule : la signature de release reste hors du dépôt', () => {
  const gitignore = read('.gitignore');
  assert.match(gitignore, /\*\.keystore/);
  assert.match(gitignore, /android\/keystore\.properties/);
});
