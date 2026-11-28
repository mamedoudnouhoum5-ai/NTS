'use strict';

const express = require('express');
const { all } = require('../db');

const router = express.Router();

router.get('/services', async (_req, res) => {
  const services = await all(`SELECT s.id,s.slug,s.name,s.category,s.media_id AS mediaId,s.description,s.price_amount AS priceAmount,s.price_currency AS priceCurrency,
      CASE WHEN m.id IS NOT NULL THEN '/api/media/' || m.id ELSE NULL END AS mediaUrl
    FROM service_catalog s LEFT JOIN media_assets m ON m.id=s.media_id AND m.archived_at IS NULL
    WHERE s.status='published' AND s.archived_at IS NULL ORDER BY s.name COLLATE NOCASE`);
  res.set('Cache-Control','public, max-age=300, stale-while-revalidate=60');
  res.json(services);
});

router.get('/content', async (_req, res) => {
  const content = await all(`SELECT content_key AS key,content_value AS value,content_type AS type
    FROM site_content WHERE status='published' AND archived_at IS NULL ORDER BY content_key`);
  res.set('Cache-Control','public, max-age=120, stale-while-revalidate=60');
  res.json(content);
});

module.exports = router;
