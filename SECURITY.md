# Sécurité

## Signaler une vulnérabilité

Ne publiez pas une vulnérabilité dans une issue publique. Utilisez la fonction de signalement privé de vulnérabilité de GitHub si elle est disponible pour ce dépôt, ou contactez directement le propriétaire du projet avec une description minimale et sans données personnelles.

Incluez :

- la version ou le commit concerné ;
- les étapes minimales de reproduction ;
- l’impact observé ;
- une proposition de correction si elle est connue.

## Règles de développement

- Ne jamais committer `.env`, secrets, mots de passe, peppers ou tokens.
- Utiliser les secrets de l’hébergeur ou de GitHub Actions.
- Faire passer les tests et l’audit npm avant fusion.
- Examiner les mises à jour Dependabot avant déploiement.
- Ne pas utiliser une base réelle dans les tests CI.
- Révoquer immédiatement tout secret exposé et le remplacer côté fournisseur.

## Portée

Les contrôles applicatifs existants comprennent notamment bcrypt, sessions serveur, CSRF, Helmet/CSP, cookies sécurisés, RBAC, MFA et rate limiting. Ils ne remplacent pas un audit de production ni une revue de configuration de l’hébergeur.
