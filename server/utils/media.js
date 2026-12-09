'use strict';

// Détection du vrai type de fichier par ses premiers octets (on ne se fie pas au nom ni au type déclaré).
function detectMedia(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'photo', mime: 'image/png', ext: 'png' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { kind: 'photo', mime: 'image/webp', ext: 'webp' };
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  return null;
}

module.exports = { detectMedia, MAX_BYTES: 50 * 1024 * 1024 };
