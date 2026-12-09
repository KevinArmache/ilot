import { inject } from 'vitest';
import { config } from 'dotenv';

// Projet `db` : la base est PGlite (src/test/pglite-server.js), jamais Neon.
// Le .env local fournit les autres secrets (PIN_PEPPER…) ; la CI les fournit en variables.
config({ quiet: true });

const databaseUrl = /** @type {(key: string) => unknown} */ (inject)('databaseUrl');
if (typeof databaseUrl !== 'string' || !databaseUrl.startsWith('postgresql://postgres:postgres@127.0.0.1:')) {
  throw new Error('Base PGlite locale introuvable : les tests `db` ne tournent jamais sur Neon');
}
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_URL = databaseUrl;
