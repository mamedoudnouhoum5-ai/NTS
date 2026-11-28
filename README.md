# NOUH-TECH SERVICE — V6.1.2

Site vitrine + portail client + centre d’administration pour NOUH-TECH SERVICE.

## Version V6.1.2 — RBAC, sécurité et administration

- Trois rôles avec une source unique : `client`, `admin`, `owner`. Le champ historique `access_level` est migré puis supprimé après validation manuelle des anciens propriétaires.
- Sessions serveur : 8 heures maximum ; une session active pour chaque compte admin/owner et trois sessions maximum par client. Nouvelle connexion admin : révocation de la session précédente ; quatrième session client : révocation de la plus ancienne.
- Les mots de passe sont hachés avec bcrypt (12 rounds) ; longueur minimale 12 caractères à l’inscription, 16 pour le bootstrap owner, et limite de 72 octets UTF-8 imposée par bcrypt. TOTP obligatoire pour admin/owner ; OTP email pour client. Les codes de récupération sont hachés, à usage unique, et affichés dans un parcours de confirmation avant création de la session.
- Après deux échecs MFA (TOTP ou code de récupération), verrouillage du compte pendant deux heures et révocation des sessions/challenges. Les échecs de mot de passe admin utilisent des compteurs séparés par compte et IP avec délais progressifs configurables. **Aucun seuil numérique n’est fourni par défaut : les variables `ADMIN_PASSWORD_*` doivent être définies avant toute connexion admin ; en production, le serveur refuse de démarrer si elles manquent.**
- Les notes internes de demandes sont séparées de l’historique client. Les transitions d’état sont strictes et les changements d’état/événements sont transactionnels.
- Suspension client jusqu’à réactivation manuelle par owner, motif obligatoire, notification et révocation de sessions. La suppression définitive de compte client est réservée à owner et anonymise les demandes tout en préservant la trace opérationnelle.
- Administration des services, contenus et médias : brouillons de nouveaux services par admin, approbation owner, prix et coordonnées officielles owner-only. Médias JPEG/PNG/WebP uniquement, stockés hors `public/`.
- Journaux admin filtrés et IP partiellement masquées ; vue complète et export des journaux réservés à owner. Export CSV des demandes réservé à owner. Conservation technique configurée à 365 jours, sous réserve de validation juridique par finalité.
- La gestion de contenu utilise du texte/JSON et `textContent`, pas de HTML libre. Les services publiés alimentent le formulaire de demande et les pages de catalogue.

## Rectification responsive mobile — 20 novembre 2026

- Sur l'accueil, la carte **Compte sécurisé** est placée en haut à gauche du logo ; la carte **Intervention structurée** est placée en bas à droite.
- Le texte des deux cartes est centré et autorise les retours à la ligne sur les petits écrans.
- Le sélecteur de thème mobile est centré par rapport au viewport, sa largeur est bornée à la zone visible et son contenu peut défiler verticalement si nécessaire.
- Les contrôles de largeur minimale empêchent la zone héro et les cartes flottantes d'élargir la page horizontalement.
- Vérification automatisée : 85/85 tests réussis ; analyse PostCSS CSS valide. Chromium/Playwright isolé sur 360, 390 et 412 CSS px : aucun débordement horizontal, sélecteur de thème centré, cartes correctement placées et aucune exception JavaScript. La recette sur Android physique et backend réel reste requise.

## Sécurité et architecture d’authentification

- Sessions **côté serveur** dans SQLite : le navigateur ne reçoit qu’un identifiant de session aléatoire, stocké en cookie HttpOnly. Le hash persistant de l’identifiant utilise `SESSION_PEPPER`. Les jetons CSRF sont également signés avec `CSRF_PEPPER`.
- Aucune session JWT et aucune dépendance `jsonwebtoken`.
- Nouvelle session créée uniquement après validation du mot de passe + 2FA.
- Sessions invalidées après changement/réinitialisation du mot de passe.
- OTP e-mail protégé par `OTP_PEPPER`, avec challenge à usage unique contrôlé atomiquement.
- À chaque nouvelle connexion administrateur : révocation de l’ancienne session admin. Les clients peuvent conserver jusqu’à trois sessions actives ; une quatrième révoque la plus ancienne.
- CSRF, Helmet/CSP, cookies Secure en production, SameSite=Strict et RBAC.
- Export CSV protégé contre l'exécution de formules dans les tableurs.
- RBAC à source unique : `role=client|admin|owner`. Le bootstrap initial crée le compte propriétaire avec `role=owner`; aucun privilège n’est lu depuis un champ secondaire. Les changements de rôle révoquent les sessions et challenges concernés immédiatement.

## Bootstrap administrateur contrôlé

Aucun compte administrateur, mot de passe ou hash administrateur n’est intégré au code. Le premier compte est créé uniquement lors d’une opération explicitement lancée par l’opérateur :

```text
Déploiement
   ↓
Base vide
   ↓
npm run admin:create
   ↓
Création du premier admin
   ↓
Mot de passe → bcrypt
   ↓
RBAC = owner (premier administrateur)
   ↓
Premier accès : enrôlement TOTP obligatoire
   ↓
Sauvegarde/confirmation des codes de récupération
   ↓
Audit de sécurité
   ↓
Serveur prêt
```

Le script refuse de fonctionner si un propriétaire ou l’identité demandée existe déjà. Il ne met jamais à jour un compte existant et génère un hash bcrypt (coût 12). Le TOTP est enrôlé au premier accès ; la session n’est créée qu’après confirmation de sauvegarde des codes de récupération. Le script écrit `admin_bootstrap` dans `security_logs` et annule la transaction en cas d’échec.

Pour le bootstrap, fournir temporairement `ADMIN_USERNAME`, `ADMIN_EMAIL` et `ADMIN_PASSWORD` (16 caractères minimum, 72 octets UTF-8 maximum), puis :

```bash
npm run admin:create
```

Supprimer `ADMIN_PASSWORD` immédiatement après. Ne jamais conserver cette valeur dans Git, un Dockerfile, une image ou un fichier du projet.

Générer séparément chaque secret de 32 octets avec Node.js (ne pas réutiliser la même valeur) :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Renseigner les résultats dans `SESSION_PEPPER`, `CSRF_PEPPER`, `OTP_PEPPER`, `TOTP_ENCRYPTION_KEY`, `RECOVERY_CODE_PEPPER` et `AUTH_FAILURE_PEPPER` selon leurs fonctions. Ne jamais committer `.env`.

## Migration des anciens mots de passe

Les anciennes installations pouvant avoir une colonne `password` en clair ne recopient plus cette valeur dans `password_hash`. Au démarrage de la migration :

1. les anciennes valeurs sont transformées en bcrypt ;
2. les valeurs déjà au format bcrypt sont conservées ;
3. les anciennes colonnes `password` sont supprimées ;
4. aucun mot de passe en clair n’est volontairement conservé dans la base.

Une installation possédant uniquement un ancien format de hash non convertible reçoit un mot de passe aléatoire inutilisable afin de forcer le passage par la récupération de mot de passe plutôt que d’accepter ou de re-hacher le hash inconnu.

## Anti-brute-force administrateur

Le verrouillage MFA est fixé à deux échecs partagés TOTP/code de récupération, puis deux heures. Les échecs de mot de passe utilisent des compteurs distincts par compte et par IP, des fenêtres d’observation et un délai progressif exponentiel plafonné. Les valeurs restent à décider : aucun seuil arbitraire n’est activé. Définir `AUTH_FAILURE_PEPPER` et les variables `ADMIN_PASSWORD_ACCOUNT_LIMIT`, `ADMIN_PASSWORD_ACCOUNT_WINDOW_SECONDS`, `ADMIN_PASSWORD_IP_LIMIT`, `ADMIN_PASSWORD_IP_WINDOW_SECONDS`, `ADMIN_PASSWORD_DELAY_BASE_MS`, `ADMIN_PASSWORD_DELAY_MULTIPLIER` et `ADMIN_PASSWORD_DELAY_MAX_MS`. Les valeurs sont obligatoires pour les connexions admin et au démarrage en production. Elles ne sont volontairement pas préremplies : les seuils, fenêtres et délais doivent être validés avant d’autoriser les connexions admin.

## Rate limiting

Le rate limiting n’utilise plus le store mémoire par défaut d’Express :

- développement / instance unique : store SQLite persistant ;
- production multi-instance : store Redis partagé recommandé et activé par défaut si `RATE_LIMIT_STORE` n’est pas précisé.

Configurer `RATE_LIMIT_REDIS_URL` avec une URL Redis/TLS fournie par le prestataire retenu. Aucun fournisseur n’est imposé par le code : Upstash, Redis Cloud, un Redis managé d’hébergeur ou un Redis privé conviennent.

## Administration des services, contenus et médias

- `admin` peut modifier les descriptions, créer des brouillons de services, publier les contenus autorisés, gérer les médias et archiver les contenus opérationnels.
- `owner` approuve les nouveaux services, modifie les prix et les coordonnées officielles, supprime définitivement les contenus et gère les comptes administrateurs/clients.
- Les médias sont limités à JPEG, PNG et WebP, 5 Mo maximum, signature et structure vérifiées, dimensions limitées, nom aléatoire, stockage privé hors `public/` et livraison par identifiant. Le décodeur/réencodeur d’image complet reste à ajouter/valider avant production.
- Les exports CSV des demandes et des journaux sont réservés à `owner`. Les exports neutralisent les formules de tableur.
- Les notes internes sont consultables uniquement dans l’administration ; elles ne sont pas incluses dans l’historique client.

## Demandes sans compte

`POST /api/requests` est désormais accessible aux visiteurs sans authentification. Les demandes publiques collectent au minimum : nom, téléphone, ville/village, quartier, service et description. L’e-mail est facultatif. Les demandes d’un utilisateur connecté continuent d’être rattachées à son compte.

Les demandes publiques sont limitées par IP et sont visibles dans l’administration. Une adresse e-mail fournie peut recevoir la confirmation et les mises à jour.

## Installation

1. Node.js 22 LTS recommandé (Node.js 20+ minimum selon les dépendances).
2. Copier `.env.example` vers `.env`.
3. Configurer SMTP pour la 2FA/récupération.
4. `npm ci` pour installer les dépendances verrouillées.
5. `npm run build` pour compiler GSAP, ScrollTrigger et Three.js en ressources locales dans `public/assets/`.
6. Développement : `npm run dev`.
7. Production : `npm start` derrière HTTPS. Le build frontend doit être exécuté avant le démarrage de la version livrée.

## Développement Android et compatibilité SQLite

L’environnement Android diagnostiqué est Acode/Alpine Linux 3.21.9 `armv7l`, Node.js 22.23.5, npm 10.9.1 et SQLite runtime 3.48.0. `sqlite3@5.1.7` n’annonce pas de binaire précompilé `linuxmusl-arm`; la compilation `node-gyp` depuis les sources est donc requise sur cet environnement. Le fait que `require.resolve("sqlite3")` réussisse ne prouve pas que `node_sqlite3.node` existe ni que le moteur fonctionne. Après installation, exécuter `npm run android:sqlite-check` : le script vérifie le binaire natif, ouvre une base mémoire, exécute une transaction, contrôle `PRAGMA foreign_key_check` et vérifie qu’une référence étrangère invalide est rejetée.

La compatibilité SQLite sur Android ARMv7 n’est pas encore certifiée. Un `npm ci` exécuté sur Linux x64 ne valide pas la cible ARMv7. Le dépôt upstream `node-sqlite3` a été archivé en lecture seule le 1er juillet 2026 ; son cycle de maintenance est donc un risque supplémentaire. Avant production, comparer un driver maintenu ou un fork compatible ARMv7/musl et vérifier sa chaîne de compilation. Ne pas livrer l’APK ni considérer le backend prêt tant que le test sur l’appareil Android n’a pas réussi.

## Production

- `NODE_ENV=production`
- `COOKIE_SECURE=true`
- HTTPS obligatoire
- `APP_ORIGIN` doit être l’URL réelle du site
- SMTP configuré
- Redis partagé recommandé/nécessaire en multi-instance
- sauvegardes hors serveur et restauration testée
- dépendances verrouillées et mises à jour régulièrement

Le serveur refuse en production une configuration incohérente du cookie sécurisé, de l’origine, du SMTP ou du rate limiting Redis lorsque ce backend est sélectionné.

## Tests

```bash
npm test
# Audit dynamique sur environnement isolé
npm run audit:dynamic
```

Les tests vérifient notamment l’absence de JWT, l’existence du store de session, la migration bcrypt des mots de passe legacy, le bootstrap administrateur, le rate limiting persistant et le parcours de demande publique.

## Interface V6.1 — thèmes et navigation responsive

La version V6.1 ajoute une couche d'interface commune sans modifier les routes métier ni le modèle d'authentification :

- Thème **Clair** appliqué par défaut, avec des surfaces blanches et des champs lisibles.
- Thème **Stylé** qui conserve l'identité sombre Aurora existante.
- Thème **Sombre** basé sur des gris profonds et des accents verts.
- Sélecteur de thème dans l'en-tête ; la préférence est mémorisée dans `localStorage` sous la clé `nt-theme`. Le script `public/js/theme-init.js` s'exécute avant la feuille CSS pour appliquer le choix sans flash de thème.
- Sur ordinateur : rail vertical flottant à gauche, icônes SVG, libellés au survol et état actif déterminé selon l'URL.
- Sur téléphone/tablette : navigation inférieure avec Accueil, Services, Demandes et Profil ; « Plus » ouvre une navigation plein écran avec fermeture clavier et gestion du focus.
- Les pages de connexion, d'inscription, de vérification 2FA et de récupération du mot de passe conservent leur formulaire dans une carte centrée.
- Les cartes possèdent un léger effet de survol ; la préférence `prefers-reduced-motion` existante reste respectée.
- Le manifeste PWA et les balises `theme-color` utilisent la couleur du thème clair par défaut. Le sélecteur met à jour la balise `theme-color` côté document lorsque le thème change.

Le CSS centralisé reste dans `public/css/style.css`. Les pages partagent `public/js/app.js` pour la navigation et le sélecteur, tandis que `public/js/theme-init.js` initialise le thème très tôt.

### Tests de design V6.1

```bash
npm test
```

La suite V6.1.2 comprend les tests historiques, UI et sécurité/RBAC. Le résultat actualisé et la portée exacte des tests sont consignés dans `docs/V6.1.2-TEST-REPORT.md`. Les 30 contrôles Chromium mentionnés dans le rapport appartiennent à la vérification isolée de la base V6.1.1 antérieure à la dernière rectification ; ils ne remplacent pas une recette HTTP/Express réelle et Android physique après celle-ci. Voir `SUIVI_DIAGNOSTIC_NOUH_TECH_SERVICE.md` pour les limites de vérification.


## Interface V6.1.1 — expérience immersive et widgets

- Glassmorphism étendu aux trois thèmes et couleur d'accentuation personnalisable avec contraste du texte calculé.
- Introduction cinématique sur la première visite, avec possibilité de passer ; l'état est conservé localement pour les visiteurs et dans SQLite pour les comptes connectés.
- Recherche avancée avec `Ctrl+K` / `Cmd+K`, résultats de navigation locaux et recherche de demandes/utilisateurs selon le rôle.
- Widgets client et administrateur alimentés par les données réelles, réorganisables par glisser-déposer, clavier et commandes tactiles, avec accès aux vues détaillées.
- Table `user_preferences` créée de façon additive ; l'API `/api/profile/preferences` est réservée aux utilisateurs authentifiés.
- GSAP 3.15.0, Three.js 0.186.1 et esbuild 0.28.2 sont épinglés dans `devDependencies` et le lockfile. Le bundle `public/assets/v611-motion.js` est généré avec `npm run build` ; un runtime de repli est fourni à cet emplacement tant que le bundle GSAP/Three.js n’est pas compilé.
- Les anciens liens WhatsApp et le numéro de téléphone non confirmé ont été supprimés ; les visiteurs utilisent la demande en ligne ou l’adresse email de contact. La localisation de référence est Bafilo, Assoli, région de la Kara, Togo.

**Attention à l'environnement de compilation :** la récupération npm a échoué dans l'environnement de travail avec `EAI_AGAIN` / `ENOTCACHED`. Le code source et le lockfile sont présents, mais le bundle compilé GSAP/Three.js doit encore être généré dans un environnement ayant accès au registre npm. Sans le bundle compilé, le site utilise le runtime de repli CSS/JavaScript et n'affiche pas les scènes Three.js ni les animations GSAP avancées.

Les captures de référence UI/UX et le rapport détaillé des tests se trouvent dans `docs/ui-ux-v6111/` et `docs/V6.1.1-TEST-REPORT.md`.


## Rectifications UI V6.1.1 — 20 novembre 2026

- Le logo public `/logo.webp` et les variantes `/logo.png`, `/images/logo.png`, `/logo-512.png` sont des ressources avec canal alpha. La source intacte est conservée dans `docs/source-assets/logo-source-original.webp`. Le blanc extérieur connecté au bord a été rendu transparent ; les reflets métalliques internes du dessin sont conservés.
- Le thème Clair, Aurora et Sombre utilisent le système de surfaces Frosted Glass ; les champs et contrôles gardent un contraste lisible. Les navigateurs sans `backdrop-filter` reçoivent un fond opaque/translucide de repli.
- L'introduction cinématique est centrée sur l'emblème. Elle n'est montrée qu'à la première visite (et peut être passée).
- Les KPI portant `.stat-number` ou `[data-nt-counter]` utilisent le moteur de compteurs ; les identifiants, références, codes et dates ne sont pas animés.
- Le tableau de bord admin utilise `/api/admin/stats/timeline` pour ses graphiques SVG. La période peut être changée, les statuts ouvrent les demandes filtrées et l'actualisation est manuelle ou automatique toutes les 60 secondes lorsque le tableau de bord est visible. La route est protégée par `requireAuth` et `requireAdmin`, les périodes sont autorisées par liste blanche et la réponse est `no-store`.
- Aucun module de messagerie n'est ajouté.

### Compilation des animations GSAP / Three.js

Après installation réseau des dépendances verrouillées :

```bash
npm ci
npm run build
```

`npm run build` génère `public/assets/v611-motion.js` depuis `src/frontend/motion.js` avec esbuild. Tant que les dépendances ne sont pas installées et que le build n'a pas réussi, le runtime de repli est servi : les animations GSAP et scènes Three.js ne doivent pas être considérées comme validées. Ne pas remplacer le runtime de repli par un bundle vide ou non compilé.

### Statut de validation de la rectification

- Les résultats historiques V6.1.1 ne sont pas utilisés comme preuve de validation V6.1.2. Les tests actuels et leurs limites sont consignés dans `docs/V6.1.2-TEST-REPORT.md`.
- Le registre npm a renvoyé `EAI_AGAIN` pendant l’installation/audit dans l’environnement de travail.
- À compléter avant production : installation des dépendances, `npm run build`, `npm audit`, tests backend avec SQLite natif, contrôles HTTP/E2E et recette sur Android physique.
