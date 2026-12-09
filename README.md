# NOUH-TECH SERVICE — V6.2 (sans comptes clients, Supabase)

Site Express + Supabase (PostgreSQL et stockage de fichiers).

- **Clients : aucun compte.** Ils déposent une demande, consultent le catalogue et la galerie, et laissent des commentaires. Au premier dépôt, ils reçoivent un identifiant `NTS-XXXX-XXXX-XXXX`. La page « Mes demandes » liste leurs demandes sur leur téléphone, et la recherche par identifiant les retrouve sur n'importe quel appareil.
- **Un seul administrateur : le propriétaire.** Lien « Panel administratif » → page de connexion → panel (demandes, clients, galerie photos/vidéos, commentaires, journaux, export CSV).
- **Galerie** publique : blocs Photos et Vidéos, alimentés depuis le panel (50 Mo max par fichier ; JPG, PNG, WebP, MP4, WebM).
- **Commentaires** : publiés seulement après validation du propriétaire.

## Installation (Termux)

```bash
pkg install nodejs git
cd NTS-V6.1.2/service-final
npm install
cp .env.example .env
nano .env        # renseigner SUPABASE_SERVICE_ROLE_KEY (voir ci-dessous)
```

La clé `service_role` se trouve dans Supabase : **Project Settings → API**. Elle donne un accès total à la base : ne la mettez **jamais** dans Git, dans un ZIP ou dans un navigateur.

Créer le propriétaire (une seule fois) :

```bash
ADMIN_USERNAME="votre-nom" ADMIN_EMAIL="vous@exemple.com" ADMIN_PASSWORD="un-mot-de-passe-de-16-caracteres-ou-plus" npm run owner:create
```

Lancer le site : `npm start` puis ouvrir `http://localhost:3000`.

## Mise en ligne (Render)

1. Envoyer le code sur un dépôt GitHub **privé** (`.env` est ignoré par Git).
2. Sur Render : *New → Blueprint* (le fichier `render.yaml` est fourni) ou *Web Service* : build `npm install`, start `npm start`.
3. Dans Render, renseigner les variables d'environnement : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_ORIGIN` (l'adresse https du site), `SESSION_PEPPER` et `CSRF_PEPPER` (32 caractères aléatoires chacun), `COOKIE_SECURE=true`, `TRUST_PROXY=true`.
4. Créer le propriétaire avec le *Shell* de Render (même commande `npm run owner:create`).

## Application mobile

Le site est une PWA (manifeste, icônes, service worker). Pour obtenir un APK : une fois le site en ligne en https, utiliser PWABuilder (pwabuilder.com) avec l'adresse du site, puis « Android ». Le serveur doit être en ligne : l'APK n'embarque pas Express.

## Base de données

Tables : `owners`, `sessions`, `clients`, `client_devices`, `requests`, `request_events`, `security_logs`, `rate_limit_counters`, `gallery_items`, `comments`, et le bucket de stockage `gallery`. La sécurité par ligne (RLS) est activée sans politique publique : seul le serveur (clé `service_role`) lit et écrit.

## Tests

```bash
npm test
```
