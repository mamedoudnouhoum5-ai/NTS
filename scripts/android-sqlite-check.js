'use strict';

const os = require('os');

function fail(message) {
  console.error(`ÉCHEC SQLite natif : ${message}`);
  process.exitCode = 1;
}

console.log('===== ENVIRONNEMENT NODE =====');
console.log(`Node.js : ${process.version}`);
console.log(`Plateforme : ${process.platform}`);
console.log(`Architecture : ${process.arch}`);
console.log(`N-API : ${process.versions.napi || 'non disponible'}`);
console.log(`OS : ${os.type()} ${os.release()}`);

let sqlite3;
try {
  sqlite3 = require('sqlite3');
} catch (error) {
  fail(`le module sqlite3 ou son binaire natif est absent : ${error.message}`);
  process.exit(1);
}

const db = new sqlite3.Database(':memory:', error => {
  if (error) {
    fail(`ouverture de la base mémoire impossible : ${error.message}`);
    return;
  }
  db.serialize(() => {
    db.get('SELECT sqlite_version() AS version', (versionError, row) => {
      if (versionError) return closeWithError(versionError);
      console.log(`SQLite natif : ${row.version}`);
    });
    db.run('PRAGMA foreign_keys=ON', error => { if (error) closeWithError(error); });
    db.run('CREATE TABLE parent (id INTEGER PRIMARY KEY)', error => { if (error) closeWithError(error); });
    db.run('CREATE TABLE child (id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES parent(id))', error => { if (error) closeWithError(error); });
    db.run('BEGIN IMMEDIATE', error => { if (error) return closeWithError(error); });
    db.run('INSERT INTO parent (id) VALUES (1)', error => { if (error) return closeWithError(error); });
    db.run('INSERT INTO child (id,parent_id) VALUES (1,1)', error => { if (error) return closeWithError(error); });
    db.run('COMMIT', error => {
      if (error) return closeWithError(error);
      db.get('PRAGMA foreign_key_check', (checkError, violation) => {
        if (checkError) return closeWithError(checkError);
        if (violation) return closeWithError(new Error('une violation de clé étrangère a été détectée'));
        db.run('INSERT INTO child (id,parent_id) VALUES (2,999)', invalidError => {
          if (!invalidError) return closeWithError(new Error('les clés étrangères ne sont pas appliquées'));
          console.log('Transaction SQLite : OK');
          console.log('PRAGMA foreign_keys : actif');
          console.log('PRAGMA foreign_key_check : aucune violation');
          console.log('Rejet d’une référence étrangère invalide : OK');
          db.close(closeError => {
            if (closeError) fail(closeError.message);
            else console.log('ANDROID_SQLITE_CHECK=PASS');
          });
        });
      });
    });
  });
});

function closeWithError(error) {
  fail(error.message || String(error));
  db.close(() => {});
}
