# Opérations GitHub de NTS

## Automatisé dans le dépôt

- CI sur `main` et les pull requests : tests et build sur Node.js 20 et 22.
- Audit hebdomadaire des dépendances de production avec `npm audit`.
- Revue des changements de dépendances dans les pull requests.
- Dependabot hebdomadaire pour npm et mensuel pour GitHub Actions.
- Documentation de déploiement, de sauvegarde/restauration et de sécurité.

## À configurer dans GitHub ou chez l’hébergeur

- Protection de `main` : le plan actuel ne permet pas cette fonction pour ce dépôt privé.
- Déploiement automatique : nécessite un hébergeur choisi, une URL de production et des secrets d’authentification.
- Stockage des sauvegardes : nécessite un fournisseur et une politique de rétention.
- Secret scanning et code scanning : disponibilité dépendante du plan GitHub et des réglages du dépôt.
- Release officielle : à créer après validation de la CI et choix du numéro de version.
- GitHub Project : le service est activé ; le tableau et ses colonnes doivent être définis selon votre organisation.

Les secrets et données clients ne doivent jamais être ajoutés au dépôt.
