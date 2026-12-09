import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Deux projets :
// - unit : `pnpm test`, sans réseau ni base de données (règles, i18n, configuration) ;
// - integration : `pnpm test:integration`, contre la base Neon et l'Upstash Redis du .env ;
// - db : `pnpm test:db`, les tests d'intégration de la base sur PGlite (PostgreSQL embarqué,
//   toutes les migrations appliquées), sans réseau : lancés aussi par la CI.
// Les tests sont rangés à côté du code : *.test.js et *.integration.test.js.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 'server-only' lève une erreur hors des Server Components : neutralisé dans les tests.
      'server-only': fileURLToPath(new URL('./node_modules/server-only/empty.js', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.js'],
          exclude: ['src/**/*.integration.test.js'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['src/**/*.integration.test.js'],
          setupFiles: ['./src/test/load-env.js'],
          testTimeout: 30_000,
          hookTimeout: 30_000,
          // Une seule base de développement partagée : les fichiers ne tournent pas en parallèle.
          fileParallelism: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['src/**/*.integration.test.js'],
          // Upstash n'a pas d'équivalent local.
          exclude: ['src/lib/rate-limit.integration.test.js'],
          globalSetup: ['./src/test/pglite-server.js'],
          setupFiles: ['./src/test/use-pglite.js'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
