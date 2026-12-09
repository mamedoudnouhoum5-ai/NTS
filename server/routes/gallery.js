'use strict';

const express = require('express');
const { sb, unwrap, publicUrl } = require('../db');

const router = express.Router();

// Galerie publique : deux blocs, photos et vidéos.
router.get('/', async (_req, res) => {
  const rows = unwrap(await sb().from('gallery_items').select('id,kind,title,description,storage_path,mime_type,position,created_at')
    .eq('published', true).order('position', { ascending: true }).order('created_at', { ascending: false }).limit(300));
  const items = rows.map(r => ({ id: r.id, kind: r.kind, title: r.title, description: r.description, url: publicUrl(r.storage_path), mimeType: r.mime_type, createdAt: r.created_at }));
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ photos: items.filter(i => i.kind === 'photo'), videos: items.filter(i => i.kind === 'video') });
});

module.exports = router;
