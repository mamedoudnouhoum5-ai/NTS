# Sauvegarde et restauration de NTS

## Principes

GitHub sauvegarde le code et son historique, mais ne doit pas recevoir la base SQLite réelle contenant les données clients. Les sauvegardes doivent être stockées dans un emplacement séparé, chiffré et soumis à un contrôle d’accès distinct.

## Sauvegarde

Le projet fournit :

```bash
npm run backup
```

La procédure d’exploitation doit ensuite :

1. créer une sauvegarde cohérente de la base ;
2. vérifier son intégrité ;
3. chiffrer le fichier avant transfert ;
4. le déposer dans un stockage séparé ;
5. conserver plusieurs générations ;
6. enregistrer le commit applicatif correspondant ;
7. vérifier régulièrement qu’une restauration est possible.

Ne pas ajouter les fichiers de base, exports clients, pièces jointes ou sauvegardes dans Git.

## Restauration contrôlée

1. Arrêter l’instance ou activer une fenêtre de maintenance.
2. Conserver une copie de la base actuelle avant remplacement.
3. Restaurer une sauvegarde vérifiée dans un environnement isolé.
4. Exécuter les contrôles SQLite et les tests applicatifs.
5. Vérifier les migrations, les rôles, les sessions et les demandes.
6. Redémarrer l’instance derrière HTTPS.
7. Vérifier une connexion client, une connexion admin et une demande de test.
8. Documenter la date, la sauvegarde utilisée, le commit et le résultat.

La restauration de données de production nécessite une validation opérationnelle distincte ; elle n’est pas exécutée par le workflow CI.
