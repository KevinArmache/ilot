import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Deux projets :
// - unit : `pnpm test`, sans réseau ni base de données (règles, i18n, configuration) ;
// - integration : `pnpm test:integration`, contre la branche Neon development et le Redis local.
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
    ],
  },
});
