import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { pinTestRates } from './test-rates.js';

// Projet de tests `db` (`pnpm test:db`) : PostgreSQL embarqué (PGlite), sans réseau ni Neon.
// Toutes les migrations de prisma/migrations sont appliquées dans l'ordre, puis la base est
// servie sur un port local libre, avec des taux de change ronds (test-rates.js). Une seule
// connexion : PGlite n'a qu'une session, deux connexions mélangeraient leurs transactions.

const MIGRATIONS_DIR = 'prisma/migrations';

/** @returns {Promise<number>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** @param {import('vitest/node').TestProject} project */
export default async function setup(project) {
  const db = new PGlite();
  const migrations = readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d{14}_/.test(name))
    .sort();
  for (const name of migrations) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8'));
  }
  await pinTestRates(db);
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 1 });
  await server.start();
  /** @type {(key: string, value: string) => void} */ (project.provide)(
    'databaseUrl',
    `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?connection_limit=1`,
  );
  return async () => {
    await server.stop();
    await db.close();
  };
}
