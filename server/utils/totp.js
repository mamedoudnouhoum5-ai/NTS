'use strict';

const crypto = require('crypto');
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

function base32Encode(buffer) {
  let bits = 0, value = 0, output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input) {
  const normalized = String(input || '').toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  if (!normalized || /[^A-Z2-7]/.test(normalized)) throw new Error('Secret TOTP Base32 invalide.');
  let bits = 0, value = 0;
  const output = [];
  for (const char of normalized) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function getEncryptionKey() {
  const configured = process.env.TOTP_ENCRYPTION_KEY;
  if (typeof configured !== 'string' || Buffer.byteLength(configured) < 32) {
    throw new Error('TOTP_ENCRYPTION_KEY doit contenir au moins 32 octets aléatoires.');
  }
  return crypto.createHash('sha256').update(configured, 'utf8').digest();
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.');
}

function decryptSecret(value) {
  const parts = String(value || '').split('.');
  if (parts.length !== 3) throw new Error('Secret TOTP chiffré invalide.');
  const [iv, tag, ciphertext] = parts.map(part => Buffer.from(part, 'base64url'));
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 10) throw new Error('Secret TOTP chiffré invalide.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function totpAt(secret, timestampMs = Date.now()) {
  const counter = BigInt(Math.floor(timestampMs / 1000 / STEP_SECONDS));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % (10 ** DIGITS)).padStart(DIGITS, '0');
}

function verifyTotp(secret, code, timestampMs = Date.now(), window = 1) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const currentStep = Math.floor(timestampMs / 1000 / STEP_SECONDS);
  for (let delta = -window; delta <= window; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    if (totpAt(secret, step * STEP_SECONDS * 1000) === code) return step;
  }
  return null;
}

function provisioningUri(secret, accountName) {
  const label = encodeURIComponent(`NOUH-TECH SERVICE:${String(accountName || 'admin').slice(0, 160)}`);
  const issuer = encodeURIComponent('NOUH-TECH SERVICE');
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

function hashRecoveryCode(code) {
  const pepper = process.env.RECOVERY_CODE_PEPPER;
  if (typeof pepper !== 'string' || Buffer.byteLength(pepper) < 32) {
    throw new Error('RECOVERY_CODE_PEPPER doit contenir au moins 32 octets aléatoires.');
  }
  const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

function generateRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(8).toString('hex').toUpperCase();
    return `NT-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12)}`;
  });
}

module.exports = {
  STEP_SECONDS,
  base32Encode,
  base32Decode,
  generateSecret,
  encryptSecret,
  decryptSecret,
  totpAt,
  verifyTotp,
  provisioningUri,
  hashRecoveryCode,
  generateRecoveryCodes
};
