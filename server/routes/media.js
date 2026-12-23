'use strict';

const express = require('express');
const { Readable } = require('node:stream');

const router = express.Router();
const SAFE_OBJECT = /^(?:photos|videos|services)\/[0-9a-f-]{36}\.(?:jpg|png|webp|mp4|webm)$/i;
const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' };

router.get('/gallery/*', async (req, res) => {
  const objectPath = req.params[0] || '';
  if (!SAFE_OBJECT.test(objectPath)) return res.status(404).end();
  const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  if (!base) return res.status(503).end();
  try {
    const url = `${base}/storage/v1/object/public/gallery/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
    const range = /^bytes=\d*-\d*$/.test(req.get('Range') || '') ? req.get('Range') : null;
    const upstream = await fetch(url, { headers: range ? { Range: range } : {} });
    if (!upstream.ok || !upstream.body) return res.status(upstream.status === 404 ? 404 : 502).end();
    const ext = objectPath.split('.').pop().toLowerCase();
    res.status(upstream.status);
    res.set('Content-Type', MIME_BY_EXT[ext]);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    const length = upstream.headers.get('content-length');
    if (length) res.set('Content-Length', length);
    for (const header of ['content-range', 'accept-ranges']) {
      const value = upstream.headers.get(header);
      if (value) res.set(header, value);
    }
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (_) {
    if (!res.headersSent) res.status(502).end();
  }
});

module.exports = router;
