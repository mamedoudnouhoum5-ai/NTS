'use strict';

function dimensions(width, height) {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= 8000 && height <= 8000 && width * height <= 24000000;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validatePng(buffer) {
  const signature = Buffer.from([137,80,78,71,13,10,26,10]);
  if (buffer.length < 45 || !buffer.subarray(0,8).equals(signature)) return null;
  let offset = 8, sawHeader = false, sawData = false, sawEnd = false, width = 0, height = 0;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const chunkEnd = offset + 12 + length;
    if (length > buffer.length || chunkEnd > buffer.length) return null;
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = buffer.readUInt32BE(offset + 8 + length);
    if (crc32(buffer.subarray(offset + 4, offset + 8 + length)) !== expectedCrc) return null;
    if (!sawHeader) {
      if (type !== 'IHDR' || length !== 13) return null;
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); sawHeader = true;
      if (!dimensions(width,height)) return null;
    } else if (type === 'IHDR') return null;
    if (type === 'IDAT') sawData = true;
    if (type === 'IEND') {
      if (length !== 0 || !sawData || chunkEnd !== buffer.length) return null;
      sawEnd = true; break;
    }
    offset = chunkEnd;
  }
  return sawHeader && sawData && sawEnd ? { extension: '.png', mimeType: 'image/png', width, height } : null;
}

function validateJpeg(buffer) {
  if (buffer.length < 16 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff || buffer[buffer.length-2] !== 0xff || buffer[buffer.length-1] !== 0xd9) return null;
  let offset = 2, width = 0, height = 0, sawFrame = false, sawScan = false;
  const frameMarkers = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  while (offset < buffer.length - 2) {
    if (buffer[offset] !== 0xff) return null;
    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset++];
    if (marker === 0xd9) break;
    if (marker === 0xda) { sawScan = true; break; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) return null;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) return null;
    if (frameMarkers.has(marker)) {
      if (length < 8) return null;
      height = buffer.readUInt16BE(offset + 3); width = buffer.readUInt16BE(offset + 5);
      if (!dimensions(width,height)) return null;
      sawFrame = true;
    }
    offset += length;
  }
  return sawFrame && sawScan ? { extension: '.jpg', mimeType: 'image/jpeg', width, height } : null;
}

function validateWebp(buffer) {
  if (buffer.length < 30 || buffer.toString('ascii',0,4) !== 'RIFF' || buffer.toString('ascii',8,12) !== 'WEBP' || buffer.readUInt32LE(4) !== buffer.length - 8) return null;
  let offset = 12, width = 0, height = 0, found = false;
  while (offset + 8 <= buffer.length) {
    const type = buffer.toString('ascii',offset,offset+4);
    const length = buffer.readUInt32LE(offset+4);
    const start = offset + 8, end = start + length;
    if (end > buffer.length) return null;
    if (type === 'VP8X' && length >= 10) {
      width = 1 + buffer[start+4] + (buffer[start+5] << 8) + (buffer[start+6] << 16);
      height = 1 + buffer[start+7] + (buffer[start+8] << 8) + (buffer[start+9] << 16);
      found = true;
    } else if (type === 'VP8 ' && length >= 10 && buffer[start+3] === 0x9d && buffer[start+4] === 0x01 && buffer[start+5] === 0x2a) {
      width = buffer.readUInt16LE(start+6) & 0x3fff;
      height = buffer.readUInt16LE(start+8) & 0x3fff;
      found = true;
    } else if (type === 'VP8L' && length >= 5 && buffer[start] === 0x2f) {
      const b1=buffer[start+1], b2=buffer[start+2], b3=buffer[start+3], b4=buffer[start+4];
      width = 1 + b1 + ((b2 & 0x3f) << 8);
      height = 1 + ((b2 >> 6) & 0x03) + (b3 << 2) + ((b4 & 0x0f) << 10);
      found = true;
    }
    offset = end + (length & 1);
  }
  return found && offset === buffer.length && dimensions(width,height) ? { extension: '.webp', mimeType: 'image/webp', width, height } : null;
}

function validateImage(buffer, contentType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer.length > 5 * 1024 * 1024) return null;
  let result = null;
  if (contentType === 'image/png') result = validatePng(buffer);
  else if (contentType === 'image/jpeg') result = validateJpeg(buffer);
  else if (contentType === 'image/webp') result = validateWebp(buffer);
  return result && result.mimeType === contentType ? result : null;
}

module.exports = { validateImage, validatePng, validateJpeg, validateWebp, crc32 };
