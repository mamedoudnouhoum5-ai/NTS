# V6.1.1 — Planche et captures UI/UX

La planche `PLANCHE-UI-UX.png` assemble des captures réelles du frontend V6.1.1 isolé dans Chromium : thèmes, espace client, espace administrateur et menu mobile « Plus ».

## Captures

- `LIGHT-DESKTOP.png` : accueil en thème Clair.
- `AURORA-DESKTOP.png` : accueil en thème Stylé/Aurora.
- `DARK-DESKTOP.png` : accueil en thème Sombre.
- `MOBILE-PLUS.png` : navigation plein écran mobile ; les liens d'administration et de déconnexion sont masqués pour un visiteur.
- `CLIENT-DASHBOARD.png` : quatre widgets client alimentés par les demandes et notifications simulées dans le test navigateur.
- `ADMIN-DASHBOARD.png` : cinq widgets administrateur, données de test fournies par un mock API.

## Limite de représentation

Ces captures vérifient les composants HTML/CSS/JavaScript. Elles ne représentent pas encore le rendu final des scènes GSAP/Three.js : le bundle `public/assets/v611-motion.js` n'a pas pu être compilé, car le registre npm était inaccessible dans l'environnement de travail. Les scènes 3D seront activées après installation des dépendances et `npm run build`.


## Rectification responsive mobile — 20 novembre 2026

- `PLANCHE-RECTIFICATION-RESPONSIVE.png` : planche conceptuelle de présentation actualisée. Il s'agit d'une illustration de conception, et non d'une capture navigateur ; les statistiques qu'elle présente sont illustratives.
- `ACCUEIL-HERO-MOBILE-390.png` : capture du frontend isolé à 390 CSS px après défilement vers le visuel héro, avec logo source alpha ; carte « Compte sécurisé » en haut à gauche et carte « Intervention structurée » en bas à droite, entièrement au-dessus de la navigation fixe.
- `SELECTEUR-THEME-MOBILE-390.png` : capture du sélecteur ouvert, centré dans le viewport ; largeur 362 px dans un viewport 390 px, libellés centrés et sans débordement horizontal.

Les vérifications Chromium/Playwright ont injecté les fichiers HTML, CSS et JavaScript réels avec `page.set_content()`. Elles couvrent 360, 390 et 412 CSS px. Elles vérifient l'absence de débordement horizontal, le positionnement des deux cartes, le centrage/containment du menu et l'absence d'exception JavaScript. Ces contrôles frontend isolés ne testent pas Express, SQLite natif ni les requêtes réseau réelles.
