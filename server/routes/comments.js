'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { sb, unwrap } = require('../db');
const { validateComment } = require('../utils/validation');
const { createRateLimitStore } = require('../utils/rate-limit-store');

const router = express.Router();
const windowMs = 60 * 60 * 1000;
const postLimiter = rateLimit({
  windowMs, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  store: createRateLimitStore(windowMs, 'comment-post'),
  message: { error: 'Trop de commentaires envoyés. Réessayez plus tard.' }
});

router.get('/', async (_req, res) => {
  const rows = unwrap(await sb().from('comments').select('id,author_name,message,rating,created_at').eq('status', 'approved').order('created_at', { ascending: false }).limit(50));
  res.set('Cache-Control', 'public, max-age=60');
  res.json(rows.map(r => ({ id: r.id, authorName: r.author_name, message: r.message, rating: r.rating, createdAt: r.created_at })));
});

// Les commentaires restent « en attente » jusqu'à validation par le propriétaire.
router.post('/', postLimiter, async (req, res) => {
  const v = validateComment(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  unwrap(await sb().from('comments').insert({ author_name: v.authorName, message: v.message, rating: v.rating }));
  res.status(201).json({ message: 'Merci ! Votre commentaire sera publié après validation.' });
});

module.exports = router;
