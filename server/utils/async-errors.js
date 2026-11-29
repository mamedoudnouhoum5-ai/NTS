'use strict';

// Express 4 ne transmet pas les erreurs des handlers async au middleware d'erreurs :
// la requête reste sans réponse et, selon le cas, le processus peut s'arrêter.
// Express 5 transmet nativement les promesses rejetées ; ses modules internes ne
// doivent donc pas être importés ici.
const expressVersion = require('express/package.json').version;
const expressMajor = Number.parseInt(expressVersion.split('.')[0], 10);

if (expressMajor >= 5) return;

const Layer = require('express/lib/router/layer');

if (!Layer.prototype.__asyncErrorsPatched) {
  Layer.prototype.handle_request = function handleRequest(req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) return next(); // middleware d'erreur : on ne l'appelle pas ici
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (err) {
      next(err);
    }
  };
  Layer.prototype.__asyncErrorsPatched = true;
}
