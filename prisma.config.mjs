import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma CLI (generate, migrate). Les migrations passent par la connexion
// directe Neon (DIRECT_URL, sans -pooler). L'application utilise DATABASE_URL (poolée).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
  },
});
