'use strict';

// Crée le compte propriétaire (administrateur unique). À lancer une seule fois :
//   ADMIN_USERNAME=... ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run owner:create
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { sb, unwrap } = require('../server/db');

(async () => {
  const username = process.env.ADMIN_USERNAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !email || !password) throw new Error('Définissez ADMIN_USERNAME, ADMIN_EMAIL et ADMIN_PASSWORD pour cette opération.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ADMIN_EMAIL est invalide.');
  if (username.length < 3 || username.length > 80) throw new Error('ADMIN_USERNAME doit contenir entre 3 et 80 caractères.');
  if (password.length < 16) throw new Error('ADMIN_PASSWORD doit contenir au moins 16 caractères.');

  const existing = unwrap(await sb().from('owners').select('id,username').limit(1));
  if (existing.length) throw new Error(`Un propriétaire existe déjà (${existing[0].username}). Aucun compte n'a été modifié.`);

  const created = unwrap(await sb().from('owners').insert({ username, email, password_hash: await bcrypt.hash(password, 12) }).select('id').single());
  await sb().from('security_logs').insert({ owner_id: created.id, event_type: 'owner_bootstrap', status: 'success', ip: 'bootstrap', user_agent: 'npm run owner:create' });
  console.log(`Compte propriétaire créé : ${username}`);
})().catch(err => { console.error(`[OWNER BOOTSTRAP] ${err.message}`); process.exitCode = 1; });
