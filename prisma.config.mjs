import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma CLI (generate, migrate). Les migrations passent par la connexion
// directe Neon (DIRECT_URL, sans -pooler). L'application utilise DATABASE_URL (poolée).
// Les variables déjà présentes dans l'environnement priment sur le .env
// (c'est ce qui permet à `pnpm db:migrate:prod` de viser la production).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
  },
});
