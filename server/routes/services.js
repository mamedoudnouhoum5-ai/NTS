'use strict';

const express = require('express');
const { sb, unwrap } = require('../db');

const router = express.Router();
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
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=3600');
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

module.exports = router;
