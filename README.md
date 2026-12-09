# Îlot

Tirelire en ligne en argent réel qui est aussi un jeu : plus on épargne, plus son île grandit.
Application Next.js (PWA), Prisma + Neon, Better Auth, Upstash Redis.

## Démarrer

Prérequis : Node.js 24, pnpm 11.

```bash
pnpm install              # installe et génère le client Prisma
cp .env.example .env      # puis compléter (voir ci-dessous)
pnpm db:migrate           # applique les migrations (prisma migrate deploy)
pnpm dev                  # http://localhost:3000 (panel : /admin)
```

Créer le premier administrateur (les admins ne s'inscrivent pas, ils sont créés) :

```bash
pnpm auth:create-admin --email prenom@exemple.com --password "un-mot-de-passe-long"
```

## Comptes

Tout le monde se connecte par **e-mail et mot de passe** (une seule instance Better Auth).

- Joueurs : inscription libre, adresse à confirmer par lien avant la première connexion,
  nouveau mot de passe par lien (les sessions ouvertes sont alors fermées).
- Administrateurs : rôle `admin`, posé par un administrateur, jamais par l'inscription.
- En développement, les e-mails ne partent pas : ils s'affichent dans la console de `pnpm dev`.
  En production, l'envoi échoue tant qu'aucun fournisseur d'e-mails n'est branché.

## Variables d'environnement

| Variable                                             | Rôle                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                                       | Neon, connexion **poolée** (hôte `-pooler`), utilisée par l'application |
| `DIRECT_URL`                                         | Neon, connexion directe (même URL sans `-pooler`), pour les migrations  |
| `BETTER_AUTH_SECRET`                                 | secret de session (32 caractères minimum)                               |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL`            | URL publique du site                                                    |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis (onglet REST API de la base)                              |

Pour l'instant, `.env` pointe sur la branche **production** de Neon (une branche de développement viendra plus tard).

## Offres gratuites

Le projet est pensé pour tenir sur Vercel Hobby, Upstash Free et Neon Free.

| Service       | Usage                             | Limites à surveiller                                                                                                                                      |
| ------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel Hobby  | pages, server actions, routes API | 1 M d'appels de fonctions et 4 h de CPU actif par mois ; tâches planifiées une fois par jour au plus. Au-delà, le compte peut être mis en pause 30 jours. |
| Upstash Redis | limitation de débit, cache court  | 500 000 commandes par mois, 250 Mo                                                                                                                        |
| Neon          | toutes les données, dont l'argent | stockage et heures de calcul de l'offre                                                                                                                   |

Règles qui en découlent :

- **Aucun processus permanent** (pas de worker, pas de connexion Redis ouverte) : tout passe par
  des requêtes HTTP courtes. Redis est appelé en REST (`src/lib/redis.js`).
- **Tâches de fond** : une tâche Vercel Cron quotidienne pour le rapprochement et les
  traitements de fin de mois ; Upstash QStash (1 000 messages par jour gratuits) pour ce qui
  doit partir à une date précise (fin d'un blocage, déblocage d'urgence, rappels). QStash
  appelle une route API signée, donc rien ne tourne en continu.
- **Redis ne garde rien d'important** : on peut le vider sans perdre d'argent ni de compte.
- **Limites de débit** : celles de Better Auth (en base) pour `/api/auth/*`, celles d'Upstash
  (`src/lib/rate-limit.js`) pour les server actions sensibles, en fenêtre fixe pour limiter
  le nombre de commandes.

## Argent

- **Montants** : `BigInt` dans la plus petite unité utilisée de la monnaie (le franc pour CDF
  et XOF, le centime pour USD). Jamais de nombre à virgule.
- **Règles** (`src/lib/rules/`, modules purs) : une seule fonction d'arrondi (`mulDivHalfUp`, au
  plus proche, moitié vers le haut), frais en points de base (2 % = 200), paliers, record, niveaux.
- **Frais** : réglages `fees.*` de la table `setting`. Mode de départ « ajoutés » : 100 000 crédités
  coûtent 102 000. Le déblocage d'urgence prend toujours ses 5 % sur la somme débloquée. Chaque
  journal garde le taux et le mode appliqués.
- **Ledger** (`src/lib/ledger/`) : partie double. Le solde d'un compte est la somme de ses lignes,
  chaque journal fait 0 par monnaie. Comptes des joueurs et revenus positifs, contreparties
  (`PARTNER_FLOAT`, `IN_TRANSIT`) négatives : `−partner_float = soldes des joueurs + revenus`.
- **Garde-fous dans la base** (migration `*_ledger`) : lignes, journaux et réglages immuables,
  journaux équilibrés à la validation, soldes tenus par trigger et jamais négatifs pour un joueur
  (même avec deux retraits simultanés). Une erreur se corrige par une écriture inverse
  (`reverseJournal`), une fois par journal.
- **Écrire** : construire le journal (`operations.js`), puis `postJournal(tx, journal)` dans une
  transaction Prisma. Une même clé d'idempotence n'écrit qu'une fois.
- **Contrôler** : `verifyLedger()` compare chaque solde à la somme de ses lignes.
- **Tests** : les tests d'intégration du ledger tournent dans des transactions annulées, en
  monnaie `XTS` (code ISO réservé aux tests) : rien n'est enregistré.

## Ajouter une migration

1. Modifier `prisma/schema.prisma`.
2. `pnpm db:diff` affiche le SQL à appliquer ; l'enregistrer dans
   `prisma/migrations/<AAAAMMJJHHMMSS>_<nom>/migration.sql` et le relire. Les contraintes et
   triggers que Prisma ne sait pas décrire s'ajoutent à la main dans le même fichier.
3. Faire valider la migration par le porteur, puis `pnpm db:migrate` l'applique
   (`prisma migrate deploy` : jamais de réinitialisation de la base).

## Scripts

| Script                  | Rôle                                                                           |
| ----------------------- | ------------------------------------------------------------------------------ |
| `pnpm test`             | tests unitaires (sans réseau)                                                  |
| `pnpm test:integration` | tests contre Neon et Upstash (comptes et compteurs de test supprimés à la fin) |
| `pnpm test:e2e`         | parcours Playwright, ordinateur et mobile                                      |
| `pnpm check`            | vérification des types JSDoc (`checkJs`)                                       |
| `pnpm lint`             | ESLint                                                                         |
| `pnpm auth:generate`    | régénère les tables Better Auth dans `prisma/schema.prisma`                    |
| `pnpm icons:generate`   | régénère favicon et icônes à partir de `src/lib/brand.js`                      |

## Organisation

```
prisma/            schéma et migrations
scripts/           scripts ponctuels (icônes)
e2e/               tests Playwright
src/app/           pages, routes API, metadata (SEO, Open Graph, manifest)
src/app/admin/     panel d'administration (rôle admin vérifié côté serveur)
src/actions/       server actions
src/components/    composants (ui, site, admin)
src/views/         vues de pages
src/i18n/          langues (fr, en) et fichiers de traduction
src/lib/           Prisma, Better Auth, Redis, accès (dal.js), règles métier
src/proxy.js       premier filtre des routes /admin
```

Règles : JavaScript + JSX uniquement (JSDoc + `checkJs`), montants en `BigInt` dans la plus petite
unité de chaque monnaie, toute valeur réglable en base de données, tous les textes visibles dans
`src/i18n/translations`.
