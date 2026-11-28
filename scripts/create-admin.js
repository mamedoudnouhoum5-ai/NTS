'use strict';

require('dotenv').config();
const bcrypt = require('bcryptjs');
const { get, run, ready } = require('../server/db');

function fail(message) {
  throw new Error(message);
}

function validateBootstrapInput(username, email, password) {
  if (!username || !email || !password) {
    fail('Bootstrap refusé : définissez ADMIN_USERNAME, ADMIN_EMAIL et ADMIN_PASSWORD uniquement pour cette opération.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    fail('Bootstrap refusé : ADMIN_EMAIL est invalide.');
  }
  if (username.length < 3 || username.length > 80) {
    fail('Bootstrap refusé : ADMIN_USERNAME doit contenir entre 3 et 80 caractères.');
  }
  if (password.length < 16 || Buffer.byteLength(password,'utf8') > 72) {
    fail('Bootstrap refusé : ADMIN_PASSWORD doit contenir au moins 16 caractères et 72 octets UTF-8 maximum.');
  }
  if (/^(change_me|password|admin|123456789|1234567890)/i.test(password)) {
    fail('Bootstrap refusé : utilisez un mot de passe administrateur réellement aléatoire et unique.');
  }
}

(async () => {
  const username = process.env.ADMIN_USERNAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  validateBootstrapInput(username, email, password);
  await ready;

  await run('BEGIN IMMEDIATE');
  try {
    const existingAdmin = await get("SELECT id, username, email, role FROM users WHERE role='owner' LIMIT 1");
    if (existingAdmin) {
      fail(`Bootstrap refusé : un propriétaire existe déjà (${existingAdmin.username}). Utilisez une procédure d'administration authentifiée pour les changements ultérieurs.`);
    }

    const existingIdentity = await get('SELECT id, username, email, role FROM users WHERE username = ? OR email = ? LIMIT 1', [username, email]);
    if (existingIdentity) {
      fail(`Bootstrap refusé : l'identifiant ou l'adresse e-mail existe déjà (${existingIdentity.username}). Aucun compte existant n'est modifié.`);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await run(
      "INSERT INTO users (username, email, password_hash, role, token_version) VALUES (?, ?, ?, 'owner', 0)",
      [username, email, passwordHash]
    );

    await run(
      "INSERT INTO security_logs (user_id, event_type, status, ip, user_agent) VALUES (?, 'admin_bootstrap', 'success', 'bootstrap', 'npm run admin:create')",
      [created.lastID]
    );

    await run('COMMIT');
    console.log(`Premier compte administrateur créé avec succès : ${username}`);
    console.log('RBAC : owner | 2FA : activation à finaliser selon le parcours TOTP | Mot de passe : hash bcrypt uniquement | Audit : enregistré');
  } catch (error) {
    try { await run('ROLLBACK'); } catch {}
    throw error;
  } finally {
    // Réduit la durée de vie des valeurs sensibles dans l'environnement du processus.
    delete process.env.ADMIN_PASSWORD;
  }
})().catch(error => {
  console.error(`[ADMIN BOOTSTRAP] ${error.message}`);
  process.exitCode = 1;
});
