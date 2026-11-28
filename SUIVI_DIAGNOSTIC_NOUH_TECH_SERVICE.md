# Suivi diagnostic — NOUH-TECH SERVICE V6.1

**Date :** 18 novembre 2026  
**Périmètre :** refonte UI/UX frontend V6.1 à partir de l'archive fournie  
**Référence de travail :** `NH-TECH/service-final`  
**Sauvegarde :** le ZIP source V6 a été conservé ; les modifications ont été faites dans une copie de travail.

## 1. État initial observé

- Le projet principal contient un site multi-pages servi par Express, avec `public/css/style.css`, `public/js/app.js`, plusieurs scripts métier et 24+ pages HTML.
- Le thème CSS initial est sombre Aurora et les pages portent une balise `theme-color` sombre.
- La navigation d'origine est un en-tête horizontal avec liens répétés dans chaque document et un menu de débordement.
- `site.webmanifest` déclare une couleur de thème sombre.
- Les règles de réduction de mouvement et les états de focus clavier existaient déjà.
- Suite de tests avant modification : **38 réussis, 0 échoué**.

## 2. Modifications réalisées en V6.1

### Thèmes
- Ajout des thèmes `light`, `aurora` et `dark` via `data-theme` sur l'élément racine.
- Le thème `light` est le choix par défaut ; `aurora` conserve les tokens visuels antérieurs ; `dark` ajoute une palette sombre à dominante verte.
- Sélecteur de thème ajouté à l'en-tête.
- Préférence stockée avec `localStorage` (`nt-theme`) et accès au stockage protégé par `try/catch` pour ne pas bloquer l'affichage si le stockage est indisponible.
- `public/js/theme-init.js` applique le thème avant le chargement de la feuille CSS.
- La balise `theme-color` est actualisée lors d'un changement de thème. Le manifeste PWA démarre sur la couleur claire.

### Navigation
- Le menu horizontal historique est remplacé à l'exécution par un rail vertical flottant sur écran large.
- Icônes vectorielles SVG, infobulles au survol/focus et état actif basé sur l'URL.
- Sur écran mobile/tablette : barre inférieure avec Accueil, Services, Demandes et Profil ; menu « Plus » plein écran.
- Le panneau plein écran comprend fermeture par bouton, clic sur fond, touche Échap et confinement du focus au clavier.
- Les classes `guest-only`, `user-only`, `admin-only` et `logout-link` sont conservées pour préserver l'affichage conditionnel lié à la session.

### Composants et pages
- Surfaces, champs, boutons, statuts et pied de page harmonisés par variables de thème ; les paires de texte/fond essentielles du thème clair sont contrôlées automatiquement à 4,5:1 minimum. Les boutons destructifs ont un couple de couleurs dédié à chaque thème.
- Les cartes restent blanches sans verre en thème clair ; l'effet de verre historique est conservé dans Aurora.
- Léger soulèvement des cartes au survol (non activé sur appareils tactiles).
- Pages d'authentification gardées sous forme de cartes centrées ; elles ont l'en-tête de thème mais pas le rail de navigation de l'espace public.
- Styles responsive et safe-area pour la barre mobile.
- README, CHANGELOG et tests dédiés ajoutés.

### Fichiers modifiés/ajoutés
- `public/css/style.css`
- `public/js/app.js`
- `public/js/theme-init.js` (nouveau)
- `public/*.html` (initialisation de thème, métadonnées)
- `public/site.webmanifest`
- `tests/v61-design.test.js` (nouveau)
- `README.md`
- `CHANGELOG.md` (nouveau)
- `SUIVI_DIAGNOSTIC_NOUH_TECH_SERVICE.md` (nouveau)

## 3. Tests exécutés

- Suite existante avant modification : **38/38 réussis**.
- Après la refonte initiale, un test statique existant sur le RBAC a détecté une forme de code attendue par le test ; la condition a été rétablie sans modifier la logique d'autorisation.
- Suite des 38 tests existants après correction : **38/38 réussis**.
- Analyse syntaxique JavaScript avec `node --check` : réussie pour `public/js/app.js` et `public/js/theme-init.js`.
- Analyse syntaxique CSS via PostCSS : réussie.
- Suite complète après refonte : **48/48 réussis** (38 tests existants + 10 tests de design V6.1), dont un contrôle de contraste automatisé des couleurs essentielles du thème clair (seuil AA de 4,5:1 pour les paires déclarées).
- Vérification navigateur isolée avec Playwright et le HTML/CSS/JS réels intégrés dans une page de test : thème clair initial, bascule Aurora/Sombre, mise à jour de `theme-color`, 4 liens mobiles, masquage du rail sur mobile, ouverture du panneau « Plus » (16 destinations), fermeture par Échap ; **aucune exception JavaScript navigateur**. Les quatre pages d’authentification (connexion, inscription, vérification 2FA, réinitialisation) ont aussi été rendues isolément : classe de page dédiée, carte présente et titre de page, sans rail ni barre mobile ; aucune exception JavaScript. Captures générées pour ordinateur clair/Aurora et téléphone sombre/Plus.

## 4. Limites de vérification

- Le serveur complet n'a pas été démarré pour un test navigateur avec backend : le binding natif `sqlite3` est absent de l'environnement de vérification (Node v22.16.0 x64, module attendu sous `node-v127-linux-x64`). C'est un problème de dépendance native/runtime déjà connu dans le contexte du projet, pas une régression causée par la refonte CSS/JS.
- Le navigateur automatisé a été bloqué par l'environnement (`ERR_BLOCKED_BY_ADMINISTRATOR`) pour les navigations HTTP/`file://`. Le contrôle visuel a donc été réalisé en injectant le HTML/CSS/JS réels dans une page Playwright via `page.set_content()` ; ce contrôle vérifie le rendu frontend et les interactions, mais ne constitue pas un parcours sur le serveur Express réel.
- Le backend n'a pas été démarré : `require('sqlite3')` échoue dans l'environnement de vérification, car le binding natif n'est pas présent pour Node v22.16.0 x64 (ABI `node-v127`). Les routes API, sessions, formulaires en réseau et parcours d'administration n'ont donc pas été déclarés comme testés.
- Les contrôles navigateur sur données injectées ne remplacent pas la validation réelle sur Android/Acode, Chrome mobile et bureau.
- Le comportement du manifeste PWA dépend du navigateur ; la balise `theme-color` du document permet d'actualiser la barre du navigateur lorsqu'il supporte cette métadonnée.

## 5. Sources techniques consultées

1. MDN — `<meta name="color-scheme">` : le document peut annoncer la prise en charge des modes clair et sombre et influencer les contrôles natifs.  
   https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/color-scheme
2. MDN — `color-scheme` CSS : renseigne le navigateur sur les palettes convenant aux surfaces, contrôles et barres de défilement.  
   https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/color-scheme
3. MDN — `HTMLMetaElement.media` : décrit la métadonnée `theme-color` et son association possible à des conditions média.  
   https://developer.mozilla.org/en-US/docs/Web/API/HTMLMetaElement/media
4. W3C — Web Application Manifest, membre `theme_color` : couleur de thème par défaut du contexte d'application, susceptible d'être remplacée par la métadonnée du document.  
   https://www.w3.org/TR/appmanifest/
5. MDN — Web Storage API : `localStorage` est associé à l'origine et persiste au-delà de la fermeture du navigateur ; la disponibilité peut toutefois être restreinte par l'environnement.  
   https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API
6. MDN — `prefers-reduced-motion` : permet de réduire ou supprimer les animations non essentielles lorsque l'utilisateur le demande dans les préférences système.  
   https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion

## 6. Points ouverts avant production

- Effectuer la recette finale sur Chrome Android/Acode (360–430 px), tablette et bureau, notamment les contrastes et la navigation en situation réelle.
- Vérifier sur le backend réel la visibilité exacte des liens clients/admin et la déconnexion avec sessions actives.
- Exécuter les tests de parcours réels (connexion + 2FA, demande publique, espace client, admin).
- Résoudre/reconstruire le binding `sqlite3` sur l'environnement Node/Alpine ARM cible avant la livraison en production ; la compatibilité ABI dépend de la version exacte de Node, de l'architecture et de la compilation native.
- Revoir les contrastes sur les statuts colorés en thème Aurora/Sombre sur appareils réels.


## 7. Audit et travaux V6.1.1 — 2026-11-19

### 7.1 Base et état initial
- Archive source : `NOUH-TECH_SERVICE-V6.1.zip`, 114 entrées ; `ZipFile.testzip()` ne détecte aucune corruption.
- Copie de travail indépendante : `NOUH-V61.1-WORK/.../service-final` ; l'archive d'origine n'a pas été modifiée.
- Architecture confirmée : HTML/CSS/JavaScript natif, Express 4, SQLite, sessions serveur et CSP existante.
- Suite initiale exécutée avant les changements V6.1.1 : 48/48 réussis. Le README antérieur indiquait 47, ce qui était une incohérence documentaire.
- Le routeur `/api/profile` est monté avec `csrfProtection`; `profileRoutes` applique `requireAuth`. Le routeur `/api/admin` applique `requireAuth` et `requireAdmin`.

### 7.2 Modifications effectuées
- `server/db.js` : création additive de `user_preferences` avec FK `users(id) ON DELETE CASCADE`, valeurs de thème limitées à `light|aurora|dark`, couleur, disposition JSON et état `intro_seen`.
- `server/routes/profile.js` : lecture/écriture des préférences validées et recherche limitée aux demandes du compte authentifié.
- `server/routes/admin.js` : recherche d'utilisateurs et demandes réservée au routeur admin ; les requêtes utilisent des paramètres et `instr(lower(...),lower(?))` pour éviter les jokers `%`/`_` dans la recherche.
- `public/js/theme-init.js` : application précoce du thème et de l'accent local.
- `public/js/v611.js` : persistance des préférences, introduction de première visite, palette Ctrl/Cmd+K, recherche autorisée, personnalisation d'accent et réorganisation clavier/souris/tactile des widgets client et administrateur.
- `public/assets/v611-motion.js` : runtime de repli progressif pour éviter une 404 et conserver les transitions CSS tant que les dépendances GSAP/Three.js ne sont pas compilées.
- `public/mes-demandes.html` et `public/js/requests.js` : tableau de bord client avec quatre widgets calculés depuis les demandes et notifications réelles ; filtres « ouvertes » et « terminées » ; réorganisation sauvegardée dans SQLite.
- Tableau de bord administrateur contrôlé dans Chromium : cinq widgets, statistiques de démonstration issues du mock API, accès aux panneaux Utilisateurs/Demandes/Journaux et sauvegarde de l’ordre des widgets.
- `public/js/app.js` : suppression des préférences locales au logout afin d'éviter qu'un compte suivant récupère le thème ou l'accent du compte précédent.
- `public/css/style.css` : correction du masquage des liens Connexion/Administration/Déconnexion dans les menus, car les règles `display:flex` écrasaient l'attribut HTML `hidden`.
- `src/frontend/motion.js` : GSAP, ScrollTrigger, Three.js, respect de `prefers-reduced-motion`, contrôle WebGL2, `WebGLRenderer.setAnimationLoop()`, rendu suspendu hors écran, mise à jour de la couleur d’accent et libération des ressources à la sortie de page.
- `scripts/build-frontend.js` : compilation esbuild vers `public/assets/v611-motion.js`, avec conservation des mentions de licence en fin de bundle (`legalComments: eof`).
- `public/css/style.css` : Glass UI sur les trois thèmes, styles de l'introduction, palette de recherche, accent, widgets et hôtes 3D.
- Scripts `v611.js` ajoutés aux pages HTML ; doublons de scripts supprimés.
- Suppression des anciens liens WhatsApp, du numéro de téléphone non confirmé et du script `public/js/contact.js` devenu inutilisé.
- Correction de la localisation de référence sur les pages publiques : Bafilo, Assoli, région de la Kara, Togo ; suppression de l’ancienne mention de Kparatao comme localisation principale.
- Suppression des scripts correctifs ponctuels `apply-fixes.js` et `apply-fixe2.js` du répertoire racine : leurs changements sont déjà présents dans le code et ils n’étaient référencés par aucune procédure active. Le téléphone reste présenté comme lien téléphonique ; aucune URL WhatsApp ne subsiste dans les pages HTML.
- `README.md`, `CHANGELOG.md`, tests et ce suivi mis à jour.

### 7.3 Résultats des vérifications V6.1.1
- Suite Node Test Runner : **69/69 réussis** (48 historiques + 21 nouveaux tests statiques).
- `node --check` : réussi pour `public/js/v611.js`, `public/js/theme-init.js`, `server/db.js`, `server/routes/profile.js`, `server/routes/admin.js`, `src/frontend/motion.js` et `scripts/build-frontend.js`.
- Chromium/Playwright : **30/30 contrôles isolés** réussis sur la base V6.1.1 avant la rectification du 20 novembre (16 interactions public/mobile + 6 client + 7 admin + 1 runtime de repli), en injectant les fichiers dans une page isolée. Cette exécution antérieure ne constitue pas une nouvelle recette navigateur après la rectification du logo, du CSS et des graphiques.
- SQLite via Python `sqlite3` : SQL de `user_preferences` accepté, contrainte CHECK des thèmes appliquée, suppression en cascade vérifiée.
- `npm ci --dry-run --offline --no-audit --no-fund` : lockfile reconnu et plan d'installation calculé.

### 7.4 Limites et risques encore ouverts
- L'accès au registre npm a échoué (`EAI_AGAIN`), puis `npm ci --ignore-scripts --offline` a échoué (`ENOTCACHED` pour `three-0.186.1.tgz`). `npm run build` échoue donc faute du module `esbuild` installé. Les dépendances ne sont pas présentes dans `node_modules` et le bundle GSAP/Three.js n'a pas pu être compilé ; le fichier présent à `public/assets/v611-motion.js` est le runtime de repli, qui sera remplacé par le bundle lors de `npm run build`. Le repli CSS fonctionne, mais GSAP/Three.js ne sont pas encore actifs.
- La navigation HTTP réelle du navigateur automatisé est bloquée par l'environnement (`ERR_BLOCKED_BY_ADMINISTRATOR`). Les contrôles Chromium ont donc été faits par `page.set_content()` avec les fichiers réels injectés ; ils ne testent pas les routes Express, cookies, CSRF, ni les appels réseau backend.
- Le binding natif `sqlite3` n'a pas été construit/chargé dans l'environnement de vérification ; les tests backend/E2E et la migration sur une copie de base réelle restent à exécuter.
- La compatibilité esbuild 0.28.2 sur Alpine Linux armv7/musl doit être vérifiée avec l'installation réelle. Le lockfile inclut les binaires Linux ARM et Linux x64 nécessaires aux environnements ciblés.
- Les scènes 3D n'ont pas encore été rendues en navigateur, faute de bundle compilé ; aucune performance GPU réelle n'est revendiquée.
- La recette finale doit encore contrôler les contrastes de toutes les pages et tous les formulaires, les widgets admin avec données réelles, la synchronisation SQLite/localStorage après login/logout, et le parcours de première visite multi-appareils.

### 7.5 Sources Web consultées pour V6.1.1
1. GSAP — documentation ScrollTrigger : https://gsap.com/docs/v3/Plugins/ScrollTrigger/
2. GSAP — documentation `matchMedia()` : https://gsap.com/docs/v3/GSAP/gsap.matchMedia/
3. Three.js — WebGLRenderer : https://threejs.org/docs/#api/en/renderers/WebGLRenderer
4. esbuild — API et bundling : https://esbuild.github.io/api/
5. OWASP — HTML5 Security Cheat Sheet (localStorage/session) : https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html
6. OWASP — Content Security Policy Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
7. MDN — prefers-reduced-motion : https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
8. Snyk — esbuild : https://security.snyk.io/package/npm/esbuild
9. Snyk — GSAP : https://security.snyk.io/package/npm/gsap
10. Snyk — Three.js : https://security.snyk.io/package/npm/three
11. Three.js — guide de libération des ressources : https://threejs.org/manual/pages/how-to-dispose-of-objects.html
12. Snyk — Three.js 0.186.1 : https://security.snyk.io/package/npm/three/0.186.1
13. Snyk — GSAP 3.15.0 : https://security.snyk.io/package/npm/gsap/versions
14. Snyk — esbuild 0.28.2 : https://security.snyk.io/package/npm/esbuild/0.28.2

Les fiches Snyk consultées indiquent zéro vulnérabilité directe connue pour esbuild 0.28.2, GSAP 3.15.0 et Three.js 0.186.1 à la date de consultation. La page Snyk indique également que GSAP 3.15.1 est disponible et sans vulnérabilité directe connue ; 3.15.0 est conservé dans ce lockfile pour maintenir les versions et intégrités actuellement verrouillées. Les versions sont épinglées. Cela ne remplace pas `npm audit` sur l'arbre complet installé ni une vérification continue. L'installation n'ayant pas abouti, l'audit transitif complet reste ouvert.

### 7.6 Statut
**V6.1.1 : développement source partiellement intégré, tests statiques et contrôles frontend isolés réussis ; livraison non certifiée production.** Les étapes bloquantes restantes sont l'installation des dépendances, compilation du bundle, tests backend SQLite natifs, tests E2E sur serveur réel et recette Android.

### 7.7 Présentation et identité publique
- Planche UI/UX assemblée à partir des captures isolées dans `docs/ui-ux-v6111/PLANCHE-UI-UX.png` ; captures Clair, Aurora, Sombre, menu mobile Plus, tableau de bord client et tableau de bord administrateur.
- La localisation de référence a été harmonisée sur les pages publiques : **Bafilo, Assoli, région de la Kara, Togo**. Les anciennes mentions de Kparatao comme localisation principale ont été remplacées.
- Le numéro de téléphone non confirmé et les anciens liens WhatsApp ont été retirés des pages publiques ; les parcours de contact renvoient vers l'email et la demande de service.
- Rapport de tests : `docs/V6.1.1-TEST-REPORT.md`.


## 8. Rectification visuelle et données V6.1.1 — 2026-11-20

### 8.1 Décisions de Mamdoud
- Logo : traitement fidèle de l'original ; seul le fond blanc extérieur doit devenir transparent.
- Graphiques : actualisation automatique toutes les 60 secondes lorsque le tableau de bord est visible, plus actualisation manuelle.
- Introduction : cinématique centrée sur l'emblème.
- Verre dépoli premium sur les trois thèmes ; flou cible esthétique 70 %, à ajuster par composant pour préserver le contraste.
- Animations immersives, compteurs KPI animés, graphiques interactifs, lisibilité prioritaire.

### 8.2 Copie de travail et logo
- Copie de travail indépendante créée depuis `NOUH-TECH_SERVICE-V6.1.1.zip` sous `/mnt/data/NOUH-TECH_SERVICE-V6.1.1-RECTIFICATION-WORK/`. L'archive source n'a pas été modifiée.
- Logo source sauvegardé sans modification dans `docs/source-assets/logo-source-original.webp`.
- La source mesurait 1530 × 1536 px en RGB, sans canal alpha ; les variantes `public/logo.png`, `public/logo.webp`, `public/images/logo.png` ont été réexportées en RGBA avec suppression du fond blanc extérieur. Les pixels RGB du dessin n'ont pas été recolorisés ; la transparence est portée par le canal alpha.
- PNG et WebP transparents testés ; les quatre coins extérieurs ont alpha = 0. Icônes PWA `any` et `maskable` séparées.
- CSS : logo marqué `object-fit: contain`, cadrage responsive de l'orbite et du logo héros ; pas de `border-radius` sur les images du logo.

### 8.3 Verre, intro, compteurs
- `public/css/style.css` : bloc rectification Frosted Glass appliqué aux cartes, champs, fenêtres, menus, tableaux, navigation et pied de page sur les thèmes Clair, Aurora et Sombre ; fallback hors `backdrop-filter` ; réglage mobile du flou ; règles de réduction des mouvements.
- `public/js/v611.js` et `src/frontend/motion.js` : introduction avec emblème centré, orbitage décoratif et action pour passer ; conservation de la logique première visite.
- `public/js/v611.js` : moteur de compteurs pour `.stat-number` et `[data-nt-counter]`. Les identifiants, codes OTP, dates et références ne sont pas destinés à l'animation.

### 8.4 Graphiques administrateur
- `server/routes/admin.js` : nouvelle route `GET /api/admin/stats/timeline`, héritant du middleware `requireAuth` + `requireAdmin` du routeur admin. Périodes limitées à `7d`, `30d`, `90d`, `12m`, paramètres SQL liés, réponse `Cache-Control: no-store`.
- Source de données : tables existantes `requests` et champs `created_at` / `status`. Aucune donnée de démonstration codée en dur.
- `public/admin.html` et `public/js/admin.js` : graphiques SVG, période sélectionnable, répartition des statuts en barres proportionnelles actionnables et animées, transition des séries, bouton manuel et actualisation automatique toutes les 60 secondes seulement lorsque le document et l'onglet tableau de bord sont visibles.
- SQL exécuté sur SQLite Python en mémoire pour les quatre périodes et groupes de statuts : résultat valide. Cela n'est pas un test HTTP Express ni une recette avec le binding natif `sqlite3`.

### 8.5 Résultats des tests
- `npm test` exécuté le 2026-11-20 : **81/81 réussis**, soit 69 tests V6.1.1 et 12 nouveaux tests de rectification (logo, Glass UI, compteurs, API/graphes et contrôles secondaires).
- `node --check` réussi pour `public/js/v611.js`, `public/js/admin.js`, `src/frontend/motion.js`, `server/routes/admin.js`.
- Validation du manifeste JSON et des images RGBA réussie.

### 8.6 Blocages et limites
- Tentative `npm ci --no-audit --no-fund --ignore-scripts --prefer-online` du 2026-11-20 : registre npm inaccessible (`EAI_AGAIN` sur les tarballs esbuild, GSAP, Three.js et autres packages). Opération interrompue ; `node_modules` incomplet supprimé.
- Le bundle `public/assets/v611-motion.js` reste le runtime de repli. Les sources GSAP/ScrollTrigger/Three.js ne sont pas considérées comme actives tant que `npm ci` et `npm run build` n'ont pas abouti.
- Non exécutés : `npm audit` sur l'arbre réel, compilation réelle esbuild, backend Express avec SQLite natif, tests HTTP/E2E et recette sur téléphone Android physique/WebGL2.
- Aucune certification production n'est revendiquée.

### 8.7 Sources Web documentaires consultées
- GSAP `matchMedia()` : https://gsap.com/docs/v3/GSAP/gsap.matchMedia/
- GSAP ScrollTrigger : https://gsap.com/docs/v3/Plugins/ScrollTrigger/
- Three.js `WebGLRenderer` : https://threejs.org/docs/#api/en/renderers/WebGLRenderer
- esbuild API : https://esbuild.github.io/api/
- MDN `backdrop-filter` : https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter
- MDN `prefers-reduced-motion` : https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
- W3C WCAG 2.2 : https://www.w3.org/TR/WCAG22/
- Google Core Web Vitals : https://web.dev/articles/vitals

### 8.8 État
**Rectification source intégrée et 81/81 tests automatisés réussis. V6.1.1 reste candidate de recette, non certifiée production, jusqu'à la compilation GSAP/Three.js et aux tests backend/Android manquants.**

## 8.9 Correction mobile complémentaire — 2026-11-20

### Décisions confirmées par Mamdoud
- Carte **Compte sécurisé** : haut gauche du logo.
- Carte **Intervention structurée** : bas droite du logo.
- Le contenu textuel doit être recentré ; aucun texte ne doit être rogné à gauche.
- Le sélecteur de thème doit être centré, contenu dans la largeur visible et ne pas provoquer de débordement de l'écran.

### Modifications appliquées dans la copie de travail
- `public/index.html` : échange du contenu des deux cartes flottantes afin que leurs classes de position correspondent à la disposition validée.
- `public/css/style.css` : contraintes de largeur minimale/maximum sur `.hero`, ses enfants et `.hero-visual` ; centrage des textes des cartes ; largeur responsive des cartes ; césure et retours à la ligne.
- `public/js/app.js` : menu de thème déplacé directement sous `body` pour éviter le contexte de positionnement/clipping du header ; géométrie calculée depuis le déclencheur ; centrage horizontal mobile ; repositionnement au redimensionnement et au défilement ; fermeture au clic extérieur et par Échap conservée.
- `public/css/style.css` : menu mobile borné à `100vw - 28px`, max-height adaptée à `100dvh`, défilement vertical interne, libellés centrés et grille interne `minmax(0,1fr)`.
- `tests/v6111-rectification.test.js` : ajout de quatre tests de régression concernant l'ordre des cartes, le centrage du menu, les contraintes responsive et le dégagement de la carte basse au-dessus de la navigation.

### Résultats observés
- Node Test Runner : **85/85 tests réussis**.
- PostCSS : **727 règles et 2 379 déclarations** analysées sans erreur.
- `node --check` : `public/js/app.js`, `public/js/v611.js`, `public/js/admin.js` réussis.
- Chromium/Playwright en mode isolé avec `page.set_content()` a ensuite validé les sources frontend réelles à 360, 390 et 412 CSS px : scrollWidth égal à innerWidth, cartes positionnées comme demandé, carte bas-droite au-dessus de la navigation fixe, sélecteur entièrement centré/visible, zéro exception JavaScript. Captures archivées dans `docs/ui-ux-v6111/`.
- Le navigateur était alimenté directement avec les fichiers HTML/CSS/JS et le logo source (data URI) ; la navigation HTTP a été bloquée par l'environnement. Aucun test Express/SQLite natif ni test sur téléphone physique n'est revendiqué.

### Vérification restante
- Ouvrir la copie corrigée sur Android en largeur réelle et vérifier les résolutions 360, 390 et 412 CSS px.
- Vérifier l'ouverture du sélecteur de thème, son centrage et le focus clavier/tactile.
- Vérifier l'absence de défilement horizontal sur la page d'accueil.
- Confirmer visuellement les cartes autour du logo et vérifier que le bandeau cookie ne masque pas les actions.

### Statut
Correction de code intégrée dans la copie de travail et tests automatisés réussis ; **validation visuelle Android physique encore ouverte**.

## 8.10 Rectification du centrage de l'emblème — 2026-11-21

### Décision utilisateur
Mamdoud a confirmé que le centre du logo doit coïncider exactement avec le centre des trois cercles concentriques. Le logo doit être légèrement réduit. Les cartes restent en diagonale : « Compte sécurisé » en haut à gauche et « Intervention structurée » en bas à droite.

### Diagnostic sur la capture reçue
La capture Android du 21 novembre montre un écart vertical manifeste entre le centre des orbites (dans la moitié supérieure de la zone héro) et le logo (plus bas, proche des cartes). Les cartes semblent donc empiéter sur le logo. La correction précédente des cartes et du sélecteur n'a pas résolu cet écart logo/orbite.

### Correction appliquée
- `public/css/style.css` : ajout d'un bloc de rectification final. `.hero-orbit` et `.hero-logo` partagent le même ancrage `top:50% / left:50%` et la même translation `translate(-50%,-50%)`.
- La zone `.hero-visual` possède une hauteur responsive explicite afin de stabiliser son centre.
- Taille du logo plafonnée à 148 px en mobile et 132 px sous 380 px.
- Les cartes sont ancrées aux coins opposés : haut gauche et bas droite ; elles restent indépendantes du centrage de l'emblème.
- Ajout de `tests/v6112-hero-centering.test.js` avec trois tests de non-régression.
- Planche de présentation conceptuelle ajoutée dans `docs/ui-ux-v6111/PLANCHE-CENTRAGE-LOGO.png`.

### Résultats
- `node --test tests/*.test.js` : **88 tests réussis, 0 échec**.
- Une tentative de capture Chromium headless sur serveur statique a expiré dans l'environnement de travail. Ce résultat n'est pas présenté comme une validation visuelle navigateur.
- Aucun test sur appareil Android physique n'a encore été exécuté.

### État restant
La correction CSS et les tests automatisés sont intégrés dans la copie de travail. Il faut installer/ouvrir cette archive dans l'environnement Android réel, vérifier le centre du logo sur les trois orbites, contrôler le non-chevauchement des cartes, puis confirmer le résultat sur les largeurs effectives de l'appareil.

## 8.11 Mise en œuvre RBAC et backend V6.1.2 — 2026-11-21

### Autorisation de travail et périmètre
Mamdoud a autorisé l’application des décisions RBAC V6.1.2 dans une copie de travail, sans modifier l’archive source ni la base réelle. La cible d’exécution confirmée est Android / Acode / Alpine Linux ARMv7. Le choix final entre backend local Android et backend centralisé n’a toutefois pas été confirmé ; aucune décision de déploiement ni construction APK n’est donc revendiquée.

Archive source conservée : `/mnt/data/NOUH-TECH_SERVICE-V6.1.2.zip`  
SHA-256 source : `0b49377631102bcf0fc4c7d21aef6cda82bcee24f574d3f2c93bf508837e1302`  
Copie de travail : `/mnt/data/NOUH-TECH_SERVICE-V6.1.2-WORK/NOUH-TECH_SERVICE-V6.1.2/NH-TECH/service-final`

### Modifications appliquées dans la copie
- Unification des autorisations autour de `users.role` (`client`, `admin`, `owner`) ; migration contrôlée de `access_level`, vérification manuelle des anciens owners et bootstrap du premier owner même si des comptes admin existent déjà.
- TOTP obligatoire pour admin/owner ; OTP email client ; codes de récupération à usage unique, hachés, confirmation explicite de sauvegarde avant création de session.
- Verrouillage MFA partagé : deux échecs TOTP/récupération déclenchent deux heures de verrouillage et révocation sessions/challenges.
- Nouveau garde anti-brute-force admin avec compteurs séparés par compte et IP, HMAC des identifiants, fenêtres et délais progressifs plafonnés. Les paramètres numériques ne sont pas inventés : ils sont obligatoires dans `.env` ; l’admin ne peut pas se connecter tant qu’ils sont absents et le serveur de production refuse le démarrage sans eux.
- Limites sessions : une session admin/owner, trois sessions client, TTL absolu huit heures et révocation immédiate sur changement de privilège/désactivation.
- Workflow strict des demandes ; transactions pour transitions, événements, affectations, notes internes, création et modification client ; notes internes séparées de l’historique client.
- Suspension client owner-only avec motif et notification ; suppression client owner-only avec confirmation par mot de passe et TOTP, anonymisation des données de demandes et conservation des traces.
- Gestion des services, contenus et médias ; brouillons admin/approbation owner ; prix et coordonnées officielles owner-only ; médias JPEG/PNG/WebP seulement, SVG refusé, stockage privé hors `public/`.
- Journaux admin filtrés et IP masquées ; journaux complets et exports owner-only ; export CSV des demandes owner-only.
- Ajout d’un script `scripts/android-sqlite-check.js` pour vérifier le module natif et les transactions SQLite directement dans Acode/Alpine après installation des dépendances.
- Documentation, changelog, métadonnées package et rapport de tests mis à jour.
- Aucune feuille CSS modifiée pendant cette étape ; comparaison SHA-256 : les deux fichiers CSS sont identiques à ceux de l’archive source.

### Commandes exécutées et résultats
- `node --check server.js` et vérification de tous les fichiers JavaScript sous `server/`, `public/js/`, `scripts/`, `tests/` : réussis.
- `npm test` sous Linux x64, Node.js `v22.16.0`, npm `10.9.2` : **107/107 réussis**.
- Script Python `sqlite3` exécutant les 17 déclarations `CREATE TABLE` extraites du schéma, ajoutant les colonnes idempotentes et exécutant `PRAGMA foreign_key_check` : réussi, zéro violation. Python `3.13.5`, SQLite `3.46.1`.
- Migration synthétique en SQLite mémoire : conservation des rôles, notes internes, anonymisation des demandes et vérification FK : réussie. Ce n’est pas une migration de base réelle.
- `HTMLParser` : 24 pages HTML analysées sans exception.
- `tinycss2` : 2 CSS, 591 nœuds de premier niveau, zéro erreur.
- Comparaison CSS avec l’archive : 0 CSS modifié.
- `npm ci --no-audit --no-fund` : tentative de 300 secondes, non terminée à cause de l’accès au registre npm ; le dossier `node_modules` partiel a été supprimé.
- `npm audit --json` : échec réseau `EAI_AGAIN` vers `registry.npmjs.org`; aucune conclusion de sécurité des dépendances.
- `npm run build` : bloqué car `esbuild` n’a pas pu être installé.
- `npm run audit:dynamic` : bloqué car les dépendances runtime (`express`, `sqlite3`, etc.) ne sont pas installées.
- `npm run android:sqlite-check` : non exécuté ; le module natif `sqlite3` est absent du conteneur de travail.

### Sources Web consultées
- OWASP Authorization Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- OWASP Authentication Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Logging Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- OWASP File Upload Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- SQLite PRAGMA : https://www.sqlite.org/pragma.html
- SQLite ALTER TABLE : https://www.sqlite.org/lang_altertable.html
- SQLite Transactions : https://www.sqlite.org/lang_transaction.html
- RFC 6238 TOTP : https://www.rfc-editor.org/rfc/rfc6238
- bcrypt.js — limite 72 octets UTF-8 : https://github.com/dcodeIO/bcrypt.js/blob/main/types.d.ts
- node-sqlite3 : https://github.com/TryGhost/node-sqlite3
- Loi togolaise n° 2019-014, source ANID : https://anid.gouv.tg/wp-content/uploads/2024/11/Loi_2019-014_relative_a_la_protection_des_donnees_a_caractere_personnel.pdf

### Risques résiduels
1. Le dépôt upstream `node-sqlite3` est archivé en lecture seule depuis le 1er juillet 2026 ; la compatibilité `linux-musl-armv7` n’a pas de binaire précompilé annoncé. Évaluer un driver maintenu ou un fork avant production.
2. Les seuils de tentatives du mot de passe admin restent à valider : variables `ADMIN_PASSWORD_*` sans valeurs par défaut.
3. L’audit npm est bloqué par le DNS ; vulnérabilités de dépendances non vérifiées.
4. Les médias sont validés structurellement mais pas encore décodés/réencodés avec une bibliothèque d’image maintenue.
5. Aucune vraie base SQLite n’était présente dans le ZIP ; sauvegarde/restauration et migration réelle à tester sur une copie de la base Android.
6. Les 365 jours de conservation des journaux sont une configuration technique, pas une validation juridique générale ; analyse par finalité requise au regard de la loi togolaise.
7. Les notes internes préservées peuvent contenir des données personnelles en texte libre ; une procédure d’examen/épuration est à définir.
8. Le test du driver SQLite natif, le démarrage HTTP, les tests E2E, l’arrêt/reprise Android et la recette sur appareil physique restent à faire.
9. Aucun APK n’a été construit ; l’architecture réseau finale n’est pas encore confirmée.
10. Les anciens mots de passe dépassant 72 octets UTF-8 doivent être renouvelés par récupération de compte.

### Statut
Les changements RBAC/backend sont intégrés dans la copie de travail et les tests automatisés/static smoke tests réussissent. **La livraison n’est pas déclarée prête pour la production ou Android APK** tant que le driver natif, les dépendances, l’audit, la vraie migration et la recette Android n’ont pas réussi.
