# Îlot

Tirelire en ligne en argent réel qui est aussi un jeu : plus on épargne, plus son île grandit.
Application Next.js (PWA), Prisma + Neon, Better Auth.

## Démarrer

Prérequis : Node.js 24, pnpm 11, Docker Desktop (pour Redis).

```bash
pnpm install              # installe et génère le client Prisma
cp .env.example .env      # puis compléter (voir ci-dessous)
docker compose up -d      # Redis local pour le worker
pnpm db:migrate           # applique les migrations (prisma migrate deploy)
pnpm dev                  # http://localhost:3000 (panel : /admin)
pnpm worker               # tâches de fond (BullMQ), dans un second terminal
```

Créer le premier administrateur (l'inscription est fermée) :

```bash
pnpm auth:create-admin --email prenom@exemple.com --password "un-mot-de-passe-long"
```

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Neon, connexion **poolée** (hôte `-pooler`), utilisée par l'application |
| `DIRECT_URL` | Neon, connexion directe (même URL sans `-pooler`), pour les migrations |
| `BETTER_AUTH_SECRET` | secret de session (32 caractères minimum) |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL` | URL publique du site |
| `REDIS_URL` | Redis du worker (`redis://localhost:6379` en local) |

Pour l'instant, `.env` pointe sur la branche **production** de Neon (une branche de développement viendra plus tard).

## Ajouter une migration

1. Modifier `prisma/schema.prisma`.
2. `pnpm db:diff` affiche le SQL à appliquer ; l'enregistrer dans
   `prisma/migrations/<AAAAMMJJHHMMSS>_<nom>/migration.sql` et le relire.
3. `pnpm db:migrate` l'applique (`prisma migrate deploy` : jamais de réinitialisation de la base).

## Scripts

| Script | Rôle |
|---|---|
| `pnpm test` | tests unitaires (sans réseau) |
| `pnpm test:integration` | tests contre Neon et Redis local (comptes de test supprimés à la fin) |
| `pnpm test:e2e` | parcours Playwright, ordinateur et mobile |
| `pnpm check` | vérification des types JSDoc (`checkJs`) |
| `pnpm lint` | ESLint |
| `pnpm auth:generate` | régénère les tables Better Auth dans `prisma/schema.prisma` |
| `pnpm icons:generate` | régénère favicon et icônes à partir de `src/lib/brand.js` |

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
src/lib/           Prisma, Better Auth, accès (dal.js), règles métier
src/worker/        processus BullMQ (`pnpm worker`)
src/proxy.js       premier filtre des routes /admin
```

Règles : JavaScript + JSX uniquement (JSDoc + `checkJs`), montants en `BigInt` dans la plus petite
unité de chaque monnaie, toute valeur réglable en base de données, tous les textes visibles dans
`src/i18n/translations`.
