# Déploiement de NTS

## Pré-requis

- Node.js 20 ou 22 ; Node.js 22 LTS est recommandé.
- HTTPS actif.
- Une base SQLite persistante ou un service de base compatible validé.
- SMTP configuré pour les OTP et la récupération de compte.
- Redis partagé en production multi-instance.
- Les variables de production définies dans le gestionnaire de secrets de l’hébergeur, jamais dans Git.

## Validation avant déploiement

```bash
npm ci
npm test
npm run build
npm audit --omit=dev --audit-level=high
```

La compatibilité Android ARMv7 doit être validée séparément sur l’appareil cible avec :

```bash
npm run android:sqlite-check
```

Un résultat Linux x64 ne certifie pas la compatibilité Android ARMv7.

## Configuration minimale de production

Définir au minimum les valeurs adaptées à l’environnement pour `NODE_ENV=production`, `APP_ORIGIN`, `COOKIE_SECURE=true`, SMTP, les peppers d’authentification, les paramètres de limitation des tentatives et, si nécessaire, `RATE_LIMIT_REDIS_URL`.

Ne jamais committer `.env`, `ADMIN_PASSWORD`, une clé SMTP, une clé Redis, un pepper ou une clé de chiffrement.

## Bootstrap initial

Sur une base vide uniquement :

```bash
npm run admin:create
```

Utiliser temporairement les variables `ADMIN_USERNAME`, `ADMIN_EMAIL` et `ADMIN_PASSWORD`, puis supprimer immédiatement le mot de passe de l’environnement de déploiement et confirmer l’enrôlement TOTP.

## Déploiement recommandé

1. Fusionner une pull request validée vers `main`.
2. Attendre la réussite des workflows CI et Security audit.
3. Construire l’application sur l’hébergeur avec `npm ci` puis `npm run build`.
4. Démarrer avec `npm start` derrière HTTPS.
5. Vérifier `APP_ORIGIN`, SMTP, la connexion administrateur et une demande de test.
6. Conserver le commit déployé et la date dans le journal d’exploitation.

Le workflow de déploiement automatique doit être relié à l’hébergeur choisi uniquement après avoir défini son URL, son mécanisme d’authentification et ses secrets dans GitHub Actions ou dans l’hébergeur.
