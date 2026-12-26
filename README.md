# NOUH-TECH SERVICE — V6.4 (catalogue administrable, mode invité hors-ligne)

Site Express + Supabase (PostgreSQL et stockage de fichiers).

- **Clients : aucun compte.** Ils déposent une demande, consultent le catalogue et la galerie, et laissent des commentaires. Au premier dépôt, ils reçoivent un identifiant `NTS-XXXX-XXXX-XXXX`. La page « Mes demandes » liste leurs demandes sur leur téléphone, et la recherche par identifiant les retrouve sur n'importe quel appareil.
- **Un seul administrateur : le propriétaire.** La section « Services » affiche les fiches avec leurs photos ; en sélectionnant un service, le propriétaire peut modifier ses informations, sa description et son commentaire, remplacer/supprimer sa photo, ou supprimer la fiche. L’ajout d’un service se fait depuis la même section.
- **Galerie** publique : blocs Photos et Vidéos, alimentés depuis le panel (50 Mo max par fichier ; JPG, PNG, WebP, MP4, WebM).
- **Hors-ligne :** FAQ, réalisations, galerie, services, formulaire et page « Mes demandes » sont disponibles après l’installation de l’App. Les demandes déjà consultées sur l’appareil restent visibles hors-ligne ; une nouvelle demande est gardée localement, peut être supprimée avant envoi, puis se synchronise dès le retour du réseau (Background Sync lorsqu’il est pris en charge). Les informations du formulaire sont conservées dans IndexedDB sur l’appareil jusqu’à leur transmission. Les données privées ne sont jamais mises en cache par le service worker ; seules les lectures publiques du catalogue/galerie et 50 photos (2,5 Mo maximum chacune) sont mises en cache.
- **Parcours client :** navigation et libellés familiers, choix de services regroupés, formulaire divisé en étapes avec progression, cibles tactiles de 48 px, retour immédiat à l’envoi, demandes en attente visuellement distinctes et confirmation finale avec référence. Ces repères améliorent la prévisibilité, limitent la charge de mémoire et rendent l’avancement visible jusqu’à la transmission.
## Thème sombre unique

Le site utilise un **thème sombre unique** (`data-theme="dark"` sur toutes les pages, palette sombre dans `public/css/style.css` et `public/css/public-refresh.css`). Il n'y a plus de thème clair ni de bouton de bascule : le bouton lune/soleil, le sélecteur de thème et le stockage `nt-theme` ont été supprimés du frontend (HTML, CSS et JavaScript). Le manifeste PWA (`public/site.webmanifest`) et la meta `theme-color` utilisent la couleur sombre `#0d1422`.

Le backend ne stocke aucun thème : `server.js` et les routes sous `server/` ne gèrent ni préférence de thème ni endpoint de profil. Seule la couleur d'accentuation reste personnalisable dans le navigateur (clé `nt-accent`, sans envoi au serveur).

## Supabase

Le projet Supabase `NTS` est configuré avec le schéma versionné dans `supabase/migrations/` : le schéma initial, `20261223163500_service_catalog.sql` pour le catalogue et `20261223170400_service_comments.sql` pour le commentaire éditorial facultatif de chaque service. Le catalogue conserve les données de départ, les index et les règles RLS sans accès direct pour `anon`/`authenticated`. Les photos sont conservées dans le bucket public `gallery` (écriture réservée au serveur). Le fichier `.env.example` pointe vers ce projet ; il ne contient aucune clé secrète.

Pour appliquer une nouvelle migration au projet Supabase lié, exécuter `supabase db push` (ou appliquer le fichier SQL dans le SQL Editor) **avant le déploiement du backend**. La version initiale se met en place avec `supabase link --project-ref <ref>` puis `supabase db push`. La migration `20261225225600_offline_request_idempotency.sql` ajoute une clé d’idempotence afin que la synchronisation d’une demande ne crée pas de doublon après une coupure réseau. Ne jamais exposer `SUPABASE_SERVICE_ROLE_KEY` côté navigateur, dans Git ou dans un ZIP.

Supabase fournit la base PostgreSQL et le stockage, mais n’héberge pas ce serveur Express : le site doit tourner sur un hébergeur Node.js (le Blueprint Render `render.yaml` est fourni).

## Installation locale

```bash
pkg install nodejs git
git clone https://github.com/mamedoudnouhoum5-ai/NTS.git
cd NTS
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
4. Créer le propriétaire : le Shell de Render est payant, donc sur le plan gratuit ajouter aussi `ADMIN_USERNAME`, `ADMIN_EMAIL` et `ADMIN_PASSWORD` (16 caractères minimum) dans **Settings → Environment** du service. Au démarrage suivant, le serveur crée le compte une seule fois. Si un propriétaire existe déjà, rien n'est modifié. En local ou sur un plan payant, `npm run owner:create` reste possible.

## Application mobile

Le site est une PWA (manifeste, icônes, service worker) configurée en **mode App d'abord** : l'application installée démarre directement sur la page Services TV & Paraboles (`start_url: /services1.html`), sans passer par la page d'accueil vitrine ni par la page des demandes, qui restent accessibles depuis la navigation du site. Les raccourcis de l'icône pointent vers « Nouvelle demande », « Mes demandes », « Suivre une demande » et « Galerie ». Pour changer la page d'ouverture, modifier `"start_url"` et `"id"` dans `public/site.webmanifest` (par exemple `/index.html` pour revenir à l'accueil vitrine).

Publication de l'App d'abord, site vitrine ensuite : mettre le serveur en ligne sur Render (voir ci-dessus), ouvrir le site en https sur le téléphone pour installer la PWA, ou générer un APK avec PWABuilder (pwabuilder.com) puis « Android ». Le serveur doit rester en ligne : l'APK n'embarque pas Express ni la base de données, il ouvre le site en mode application. Les pages vitrines restent accessibles mais ne sont pas mises en avant tant que l'App est publiée seule.

### Application mobile seule (APK Android, Capacitor)

L'application mobile seule est préparée avec **Capacitor** : `capacitor.config.json` fait démarrer l'APK directement sur le serveur en ligne (`server.url` → page Services), sans embarquer le site vitrine. Le projet Android est dans `android/` (identifiant `com.nouhtech.service`, nom « NOUH-TECH »).

1. Mettre le serveur en ligne sur Render ; vérifier que l'adresse du service correspond à `server.url` dans `capacitor.config.json` (adapter si Render donne une autre URL).
2. Générer la clé de signature **une seule fois** et la garder précieusement (perdue = impossible de mettre à jour l'App). Deux méthodes :

   **Méthode téléphone uniquement (recommandée sans ordinateur)** : la clé est générée par GitHub Actions, chiffrée avec votre phrase secrète, puis déposée dans le dépôt (`signing/release.keystore.enc`) ; le build la déchiffre automatiquement à chaque APK signé.

   a. Dans GitHub (**Settings → Secrets and variables → Actions → New repository secret**), créer trois secrets — tapez-les uniquement dans GitHub, jamais dans une conversation :

   | Secret | Valeur |
   |---|---|
   | `SIGNING_BACKUP_PASSPHRASE` | une phrase de sauvegarde de 16 caractères ou plus, à conserver précieusement : elle déchiffre la clé déposée dans le dépôt |
   | `ANDROID_KEYSTORE_PASSWORD` | mot de passe du fichier de clé, 16 caractères ou plus |
   | `ANDROID_KEY_PASSWORD` | mot de passe de la clé, 16 caractères ou plus |

   b. Onglet **Actions** → workflow **« Générer la clé de signature Android (téléphone uniquement) »** → **Run workflow**. Le workflow refuse de régénérer si la clé existe déjà.
   c. Ensuite, le workflow **Build Android** produit l'APK de release signé (artefact `nouh-tech-android`).

   **Méthode ordinateur (keytool en local)** :

   ```bash
   keytool -genkeypair -v -keystore android/release.keystore -alias nouhtech -keyalg RSA -keysize 2048 -validity 10000
   base64 -w 0 android/release.keystore   # à coller dans le secret GitHub ci-dessous
   ```

3. Méthode ordinateur uniquement : dans GitHub (**Settings → Secrets and variables → Actions**), créer les secrets `ANDROID_KEYSTORE_BASE64` (le contenu base64 ci-dessus), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`nouhtech`), `ANDROID_KEY_PASSWORD`. Ne jamais committer le fichier `.keystore` (il est dans `.gitignore`).
4. Le workflow `.github/workflows/build-android.yml` construit automatiquement un **APK de release signé** à chaque push sur `main` ou sur la branche de travail Manus : onglet **Actions** du dépôt → exécution « Build Android » → artefact `nouh-tech-android` téléchargeable. Après une fusion vers `main`, téléchargez puis installez l’APK sur le téléphone; Android demandera confirmation. L’écran bleu natif reste affiché pendant le démarrage à froid de Render, jusqu’au chargement de NOUH-TECH (au plus 75 secondes). Sans secrets de signature, le workflow produit un APK de test (debug) à ne pas distribuer.
5. Distribuer l'APK aux clients (téléchargement direct) ou le publier plus tard sur le Play Store.

Build local (avec le SDK Android installé) : `npm ci && npx cap sync android && cd android && ./gradlew assembleRelease`.

## Base de données

Tables : `owners`, `sessions`, `clients`, `client_devices`, `requests`, `request_events`, `security_logs`, `rate_limit_counters`, `gallery_items`, `comments`, et le bucket de stockage `gallery`. La sécurité par ligne (RLS) est activée sans politique publique : seul le serveur (clé `service_role`) lit et écrit.

## Tests

```bash
npm test
```
