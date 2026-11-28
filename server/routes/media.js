'use strict';

const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const { get } = require('../db');
const { getMediaDirectory } = require('../utils/media-storage');

const router = express.Router();

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).end();
  try {
    const asset = await get('SELECT storage_key,mime_type,size_bytes FROM media_assets WHERE id=? AND archived_at IS NULL', [id]);
    if (!asset || !/^[a-f0-9]{48}\.(jpg|png|webp)$/.test(asset.storage_key)) return res.status(404).end();
    const file = path.join(await getMediaDirectory(),asset.storage_key);
    const content = await fs.readFile(file);
    if (content.length !== asset.size_bytes) return res.status(404).end();
    res.set({
      'Content-Type': asset.mime_type,
      'Content-Length': String(content.length),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-site',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'public, max-age=86400, immutable',
      'Content-Disposition': 'inline; filename="nouh-tech-media"'
    });
    res.send(content);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[MEDIA SERVE]',error.message);
    res.status(404).end();
  }
});

module.exports = router;
