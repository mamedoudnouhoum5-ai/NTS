'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { get, run, all } = require('../db');
const { validateProfile } = require('../utils/validation');

const router = express.Router();
router.use(requireAuth);

const THEMES = new Set(['light', 'aurora', 'dark']);
const DEFAULT_ACCENT = '#176b4e';
const WIDGET_IDS = new Set([
  'stat-users', 'stat-open-requests', 'stat-completed', 'stat-alerts', 'stat-revenue',
  'client-total', 'client-open', 'client-completed', 'client-unread'
]);
const ACCENT_RE = /^#[0-9a-fA-F]{6}$/;

function parseLayout(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    if (!Array.isArray(parsed) || parsed.length > WIDGET_IDS.size) return [];
    const unique = [...new Set(parsed.filter((id) => typeof id === 'string' && WIDGET_IDS.has(id)))];
    return unique;
  } catch (_) { return []; }
}

function normalizePreferences(row) {
  return {
    theme: THEMES.has(row?.theme) ? row.theme : 'light',
    accentColor: ACCENT_RE.test(row?.accent_color || '') ? row.accent_color : DEFAULT_ACCENT,
    widgetLayout: parseLayout(row?.widget_layout),
    introSeen: Boolean(row?.intro_seen)
  };
}

router.get('/', async (req, res) => {
  const user = await get('SELECT id,username,email,role,phone,city,quarter,created_at FROM users WHERE id=?', [req.user.id]);
  res.json({ user });
});

router.get('/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80) : '';
  if (query.length < 2) return res.json({ requests: [] });
  const rows = await all(`SELECT id,service,city,status,created_at AS createdAt FROM requests
    WHERE user_id=? AND (instr(lower(service),lower(?))>0 OR instr(lower(city),lower(?))>0 OR CAST(id AS TEXT)=?)
    ORDER BY created_at DESC LIMIT 8`, [req.user.id, query, query, query]);
  res.set('Cache-Control', 'no-store');
  res.json({ requests: rows });
});

router.get('/preferences', async (req, res) => {
  const row = await get('SELECT theme,accent_color,widget_layout,intro_seen FROM user_preferences WHERE user_id=?', [req.user.id]);
  res.set('Cache-Control', 'no-store');
  res.json({ hasSaved: Boolean(row), preferences: normalizePreferences(row) });
});

router.put('/preferences', async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const current = await get('SELECT theme,accent_color,widget_layout,intro_seen FROM user_preferences WHERE user_id=?', [req.user.id]);
  const previous = normalizePreferences(current);

  const theme = body.theme === undefined ? previous.theme : body.theme;
  const accentColor = body.accentColor === undefined ? previous.accentColor : body.accentColor;
  const widgetLayout = body.widgetLayout === undefined ? previous.widgetLayout : body.widgetLayout;
  const introSeen = body.introSeen === undefined ? previous.introSeen : body.introSeen;

  if (!THEMES.has(theme)) return res.status(400).json({ error: 'Thème non autorisé.' });
  if (typeof accentColor !== 'string' || !ACCENT_RE.test(accentColor)) return res.status(400).json({ error: 'Couleur d’accentuation invalide.' });
  if (!Array.isArray(widgetLayout) || widgetLayout.length > WIDGET_IDS.size || widgetLayout.some((id) => typeof id !== 'string' || !WIDGET_IDS.has(id)) || new Set(widgetLayout).size !== widgetLayout.length) {
    return res.status(400).json({ error: 'Disposition des widgets invalide.' });
  }
  if (typeof introSeen !== 'boolean') return res.status(400).json({ error: 'État de l’introduction invalide.' });

  await run(`INSERT INTO user_preferences (user_id,theme,accent_color,widget_layout,intro_seen,updated_at)
    VALUES (?,?,?,?,?,datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme,accent_color=excluded.accent_color,
      widget_layout=excluded.widget_layout,intro_seen=excluded.intro_seen,updated_at=datetime('now')`,
  [req.user.id, theme, accentColor, JSON.stringify(widgetLayout), introSeen ? 1 : 0]);

  res.set('Cache-Control', 'no-store');
  res.json({ message: 'Préférences enregistrées.', preferences: { theme, accentColor, widgetLayout, introSeen } });
});

router.put('/', async (req, res) => {
  if (req.user.role === 'owner') return res.status(403).json({ error: 'Les modifications du compte propriétaire suivent une procédure spéciale hors gestion ordinaire.' });
  const v = validateProfile(req.body);
  if (v.error) return res.status(400).json(v);
  await run('UPDATE users SET phone=?,city=?,quarter=?,updated_at=datetime(\'now\') WHERE id=?', [v.phone, v.city, v.quarter, req.user.id]);
  const user = await get('SELECT id,username,email,role,phone,city,quarter,created_at FROM users WHERE id=?', [req.user.id]);
  res.json({ message: 'Profil mis à jour.', user });
});

// La suppression définitive d’un compte client est réservée au propriétaire.
router.delete('/', async (_req,res) => {
  return res.status(403).json({ error: 'La suppression définitive d’un compte client est réservée au propriétaire. Contactez NOUH-TECH SERVICE.' });
});

module.exports = router;
