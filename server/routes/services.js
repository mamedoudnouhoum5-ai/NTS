'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { sb, unwrap } = require('../db');
const { createRateLimitStore } = require('../utils/rate-limit-store');

const router = express.Router();
const viewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 180,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createRateLimitStore(15 * 60 * 1000, 'service-view'),
  message: { error: 'Trop de consultations. Réessayez plus tard.' }
});
const CATEGORY_LABELS = {
  tv: 'TV & paraboles',
  informatique: 'Informatique & réseau',
  documents: 'Documents & formation',
  autre: 'Autres services'
};

router.get('/', async (_req, res) => {
  const rows = unwrap(await sb().from('service_catalog')
    .select('id,slug,category,title,description,comment,image_path,image_url,position')
    .eq('active', true).order('position', { ascending: true }).order('id', { ascending: true }).limit(200));
  res.set('Cache-Control', 'no-store, max-age=0');
  res.json(rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category] || CATEGORY_LABELS.autre,
    title: row.title,
    description: row.description,
    comment: row.comment || '',
    imageUrl: row.image_path ? `/media/gallery/${row.image_path}` : row.image_url,
    position: row.position
  })));
});

router.post('/:id/view', viewLimiter, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Service invalide.' });
  const service = unwrap(await sb().from('service_catalog').select('id').eq('id', id).eq('active', true).maybeSingle());
  if (!service) return res.status(404).json({ error: 'Service introuvable.' });
  unwrap(await sb().from('service_view_events').insert({ service_id: id }));
  res.status(204).end();
});

module.exports = router;
