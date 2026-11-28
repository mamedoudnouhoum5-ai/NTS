'use strict';

const fs = require('fs/promises');
const path = require('path');

async function getMediaDirectory() {
  const projectRoot = path.resolve(__dirname,'..','..');
  const configured = process.env.MEDIA_STORAGE_DIR || path.join(projectRoot,'data','media');
  const requestedRoot = path.resolve(configured);
  await fs.mkdir(requestedRoot,{recursive:true,mode:0o700});
  const realRoot = await fs.realpath(requestedRoot);
  await fs.chmod(realRoot,0o700).catch(()=>{});
  const publicRoot = await fs.realpath(path.join(projectRoot,'public'));
  if (realRoot === publicRoot || realRoot.startsWith(publicRoot + path.sep)) {
    throw new Error('MEDIA_STORAGE_DIR doit être situé hors du répertoire public, y compris après résolution des liens symboliques.');
  }
  return realRoot;
}

module.exports = { getMediaDirectory };
