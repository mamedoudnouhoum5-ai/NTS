'use strict';

const { getSessionOwner, SESSION_COOKIE } = require('../utils/sessions');

// Un seul rôle : le propriétaire (administrateur à accès total).
async function requireOwner(req, res, next) {
  try {
    const owner = await getSessionOwner(req.cookies[SESSION_COOKIE]);
    if (!owner) return res.status(401).json({ error: 'Connexion administrateur requise.' });
    req.owner = owner;
    next();
  } catch {
    res.status(401).json({ error: 'Session invalide ou expirée.' });
  }
}

async function requireOwnerPage(req, res, next) {
  try {
    const owner = await getSessionOwner(req.cookies[SESSION_COOKIE]);
    if (!owner) return res.redirect('/admin-login.html');
    req.owner = owner;
    next();
  } catch {
    res.redirect('/admin-login.html');
  }
}

module.exports = { requireOwner, requireOwnerPage };
