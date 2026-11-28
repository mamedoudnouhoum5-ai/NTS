## [6.1.1-mobile-layout-correction] — 2026-11-20

### Accueil et cartes flottantes
- Confirmation de la disposition demandée : **Compte sécurisé** en haut à gauche du logo ; **Intervention structurée** en bas à droite.
- Recentrage du texte dans les deux cartes flottantes ; largeur, césure et retours à la ligne contraints à l'espace disponible sur petits écrans.
- Contraintes `min-width: 0` et `max-width: 100%` ajoutées à la zone héro afin d'éviter qu'un enfant impose un débordement horizontal.

### Sélecteur de thème mobile
- Menu du sélecteur sorti du contexte de positionnement du commutateur et attaché au `body`.
- Positionnement calculé à partir du bouton déclencheur ; menu centré horizontalement sur le viewport mobile et recalculé au redimensionnement/défilement.
- Largeur limitée à la largeur visible moins les marges de sécurité ; hauteur limitée avec défilement interne sur les petits écrans.
- Libellés centrés, retours à la ligne autorisés et colonnes internes à largeur minimale nulle.

### Vérification
- Suite Node Test Runner : **85/85 tests réussis** (69 tests V6.1.1 + 12 tests de rectification initiale + 4 tests de correction mobile).
- Analyse PostCSS de `public/css/style.css` : 727 règles et 2 379 déclarations analysées sans erreur.
- `node --check` : `public/js/app.js`, `public/js/v611.js` et `public/js/admin.js` sans erreur de syntaxe.
- Chromium/Playwright en page isolée `page.set_content()` avec le HTML, CSS et JavaScript réels : contrôles réussis à 360, 390 et 412 CSS px ; aucun débordement horizontal, cartes aux positions confirmées, carte basse au-dessus de la navigation fixe, sélecteur centré dans les limites du viewport et aucune exception JavaScript.
- Cette recette isolée ne teste pas les routes Express ni SQLite natif ; la vérification sur Android physique reste à effectuer.

# Changelog — NOUH-TECH SERVICE

## [6.1.2] — 2026-11-21

### Sécurité et RBAC
- Unification des rôles `client`, `admin`, `owner` autour de `users.role`; suppression de la colonne historique `access_level` après validation contrôlée des propriétaires.
- Authentification TOTP obligatoire pour admin/owner, OTP email client, codes de récupération hachés à usage unique et confirmation de sauvegarde avant création de session.
- Limites de sessions différenciées (1 admin/owner, 3 client), révocation immédiate lors des changements de privilège et désactivation.
- Compteurs anti-brute-force admin distincts par compte/IP, HMAC des identifiants et délais progressifs configurables sans seuil numérique par défaut. Deux échecs MFA partagés déclenchent un verrouillage de deux heures.
- Séparation des notes internes de l’historique client et migration des anciennes notes. Workflow de demandes strict, assignation et historique transactionnels.
- Suspension client owner-only avec motif, notification et révocation des sessions ; suppression client owner-only avec anonymisation des demandes.
- Journaux administrateur filtrés, IP masquées, consultations tracées ; exports de demandes et de journaux owner-only ; conservation configurée à 365 jours.

### Administration et contenus
- Catalogue de services administrable, brouillons admin et approbation owner ; prix owner-only.
- CMS texte/JSON pour accueil, bannières, FAQ et informations pratiques ; coordonnées officielles owner-only.
- Téléversement de médias JPEG/PNG/WebP, stockage privé hors webroot, noms aléatoires et livraison par identifiant ; SVG direct refusé.
- Formulaire de demande et pages de catalogue alimentés par les services publiés.

### Vérification et limites
- Suite de tests Node actualisée ; voir `docs/V6.1.2-TEST-REPORT.md`.
- Aucune modification CSS dans cette étape.
- Compatibilité SQLite native sur Android Alpine ARMv7, décodage/réencodage complet des images, seuils numériques anti-brute-force, recette HTTP/E2E et APK physique restent à valider.



## [6.1.1-rectification] — 2026-11-20

### Identité visuelle et logo
- Conservation intacte du logo source dans `docs/source-assets/logo-source-original.webp`.
- Création de versions transparentes PNG RGBA et WebP RGBA : seul le fond blanc extérieur connecté au fond a été retiré ; les pixels du dessin, y compris les reflets blancs et métalliques internes, sont préservés dans le canal couleur.
- Ajout d'icônes PWA PNG `any` et `maskable`, la variante maskable étant composée sur un fond vert dédié.
- Correction du cadrage du logo de marque, du logo héro et du médaillon d'introduction afin d'éviter recadrage, déformation et débordement.

### Verre dépoli et composition
- Harmonisation des surfaces, cartes, champs, menus, navigation, tableaux, panneaux, fenêtres, boutons principaux/destructifs et messages d’état en verre dépoli premium sur Clair, Aurora et Sombre.
- Réglage du flou et de la saturation avec fallback lorsque `backdrop-filter` n'est pas pris en charge ; priorité donnée au contraste et à la lisibilité.
- Correction responsive de l'orbite de l'accueil et des cartes flottantes ; maintien de la préférence `prefers-reduced-motion`.
- Introduction cinématique recentrée sur l'emblème original, avec action permettant de passer l'introduction et mémorisation de première visite.

### Chiffres et graphiques
- Moteur de compteurs pour les valeurs KPI (`.stat-number` et `[data-nt-counter]`), avec animation de transition, format français et respect de la réduction des mouvements. Les références, dates, OTP et identifiants restent statiques.
- Ajout de `/api/admin/stats/timeline`, protégé par l'accès administrateur et limité aux périodes autorisées.
- Graphiques SVG alimentés par les données réelles des demandes et des statuts, avec période sélectionnable, points accessibles, filtre par statut, barres horizontales proportionnelles animées, transitions entre les séries, bouton d'actualisation manuelle et actualisation automatique toutes les 60 secondes lorsque le tableau de bord est visible.
- Aucune messagerie intégrée ajoutée.

### Vérification et limites
- Suite Node Test Runner : 81/81 tests réussis (69 tests V6.1.1 + 12 tests de rectification).
- Syntaxe des fichiers JavaScript modifiés vérifiée avec `node --check`.
- SQL temporel des graphiques exécuté dans une base SQLite de test avec plusieurs périodes et statuts : requêtes valides et paramètres de période fonctionnels.
- Canal alpha PNG/WebP et transparence des coins vérifiés ; source originale conservée.
- La tentative `npm ci --ignore-scripts --no-audit --no-fund --prefer-online` n'a pas abouti : accès au registre npm indisponible (`EAI_AGAIN`), téléchargement interrompu. L'installation partielle a été supprimée. Le bundle GSAP/ScrollTrigger/Three.js n'a donc pas été compilé dans cet environnement ; le runtime de repli est conservé.
- La suite complète backend/Express avec binding natif SQLite, le build esbuild réel, le rendu WebGL2 et la recette sur Android physique restent à valider avant production.

## [6.1.1] — 2026-11-19

### Ajouté
- Glassmorphism cohérent sur les thèmes Clair, Stylé/Aurora et Sombre.
- Sélecteur de couleur d'accentuation, contraste du texte calculé et persistance des préférences.
- Introduction cinématique de première visite avec action « Passer ».
- Palette de recherche avancée `Ctrl+K` / `Cmd+K`, navigation locale et recherche privée des demandes/utilisateurs selon le rôle.
- Préférences utilisateur SQLite via `user_preferences` et API authentifiée `/api/profile/preferences`.
- Widgets administratifs réorganisables par glisser-déposer et au clavier, avec boutons d'accès aux panneaux.
- Modules source GSAP/ScrollTrigger/Three.js, configuration esbuild et runtime de repli local en attendant la compilation.
- Scènes 3D prévues sur l'accueil, les pages de services et le tableau de bord ; vérification WebGL2, arrêt hors écran et libération des ressources.
- 21 tests V6.1.1 supplémentaires, dont les widgets client et leur persistance tactile.

### Sécurité et maintenance
- Recherche privée limitée aux données du compte courant pour les clients ; recherche utilisateurs/demandes réservée aux administrateurs.
- Validation serveur des thèmes, couleurs et identifiants de widgets ; requêtes SQL paramétrées.
- Suppression des anciens liens WhatsApp codés en dur et du script de contact qui les utilisait.
- Dépendances frontend épinglées : esbuild 0.28.2, GSAP 3.15.0, Three.js 0.186.1.

### Vérification
- 69 tests automatisés réussis.
- 30 contrôles navigateur isolés réussis avec Chromium/Playwright (HTML/CSS/JS réels injectés dans une page de test ; pas de serveur Express).
- Schéma SQLite testé indépendamment avec Python sqlite3 : SQL valide, contrainte CHECK et suppression en cascade validées.
- Compilation réelle non exécutée : accès au registre npm indisponible dans l'environnement (`EAI_AGAIN` / `ENOTCACHED`). Le bundle Three.js/GSAP reste à générer avant la recette finale.
- Tests backend/E2E avec SQLite natif et tests Android réels restent ouverts.

## [6.1.0] — 2026-11-18

### Ajouté
- Trois thèmes d'interface : Clair (par défaut), Stylé (Aurora) et Sombre.
- Sélecteur de thème dans l'en-tête et mémorisation locale du choix.
- Initialisation précoce du thème afin de limiter le flash de couleurs au chargement.
- Navigation verticale flottante sur ordinateur avec icônes SVG, infobulles et indication de page active.
- Navigation mobile inférieure avec Accueil, Services, Demandes, Profil et panneau « Plus » plein écran.
- Gestion du clavier et du focus sur le panneau de navigation mobile.
- Cartes et formulaires adaptés aux thèmes ; effet de survol des cartes.
- Cartes centrées pour les parcours d'authentification.
- Couleurs par défaut claires pour le manifeste PWA et les balises `theme-color`.
- Tests de régression dédiés à l'interface V6.1.

### Préservé
- Routes, API, sessions côté serveur, CSRF, OTP/2FA, RBAC, base SQLite et logique métier.
- Jetons visuels historiques Aurora, réutilisés dans le thème Stylé.

### Vérification
- 38 tests existants conservés.
- 10 tests de design V6.1 ajoutés ; total : 48 tests réussis.
- Rendu frontend isolé contrôlé sous Playwright : trois thèmes, mode mobile, ouverture/fermeture de Plus, absence d'exception JavaScript.
- Les tests backend/E2E restent à exécuter dans un environnement disposant du binding natif SQLite compatible avec la version Node cible ; voir le rapport de diagnostic.

## [6.1.1] — Correction complémentaire du centrage du logo — 2026-11-21

### Corrigé
- Le logo de l'accueil est désormais positionné en `absolute` au point géométrique central du conteneur héro (`top: 50%`, `left: 50%`, translation `-50%/-50%`).
- L'orbite externe utilise exactement le même point d'ancrage : le centre du logo coïncide avec le centre des trois cercles concentriques.
- Taille du logo réduite sur mobile (148 px maximum, 132 px maximum sous 380 px) pour préserver l'espace autour de l'emblème.
- Carte « Compte sécurisé » maintenue en haut à gauche ; carte « Intervention structurée » maintenue en bas à droite.
- La zone héro utilise une hauteur responsive explicite pour éviter que les éléments en flux déplacent le logo hors de l'orbite.

### Vérification
- 88 tests automatisés réussis, dont 3 nouveaux tests sur le centrage géométrique, la diagonale des cartes et les dimensions mobiles.
- La tentative de capture headless Chromium dans l'environnement de travail a expiré ; aucune capture navigateur n'est revendiquée pour cette étape.
- La vérification visuelle sur appareil Android physique reste nécessaire avant validation finale.
