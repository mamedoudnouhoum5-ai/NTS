'use strict';

const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const outdir = path.join(root, 'public', 'assets');
fs.mkdirSync(outdir, { recursive: true });

esbuild.build({
  entryPoints: [path.join(root, 'src', 'frontend', 'motion.js')],
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: 'browser',
  target: ['es2020'],
  format: 'iife',
  globalName: 'NTMotionBundle',
  outfile: path.join(outdir, 'v611-motion.bundle.js'),
  legalComments: 'eof',
  logLevel: 'info'
}).catch((error) => {
  console.error('[BUILD FRONTEND]', error);
  process.exitCode = 1;
});
