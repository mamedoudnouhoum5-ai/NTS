'use strict';

const crypto = require('crypto');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0, 1

function group(length) {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

// Identifiant client : NTS-XXXX-XXXX-XXXX
const newClientCode = () => `NTS-${group(4)}-${group(4)}-${group(4)}`;
// Référence de demande : NTS-R-XXXX-XXXX
const newTrackingCode = () => `NTS-R-${group(4)}-${group(4)}`;

module.exports = { newClientCode, newTrackingCode };
