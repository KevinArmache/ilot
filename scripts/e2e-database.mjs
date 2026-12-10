// Base PGlite pour les parcours de bout en bout (`pnpm test:e2e:journey`) : toutes les
// migrations, la RDC ouverte et huit joueurs de test (quatre parcours, un par projet Playwright), servie sur
// 127.0.0.1. Rien ne touche à Neon. Le processus tourne jusqu'à ce qu'on l'arrête.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { hashPassword } from 'better-auth/crypto';
import { pinTestRates } from '../src/test/test-rates.js';

export const E2E_PASSWORD = 'mot de passe de test e2e';
export const E2E_PLAYERS = [
  'e2e-desktop@ilot.test',
  'e2e-mobile@ilot.test',
  'e2e-shop-desktop@ilot.test',
  'e2e-shop-mobile@ilot.test',
  'e2e-board-desktop@ilot.test',
  'e2e-board-mobile@ilot.test',
  'e2e-friend-desktop@ilot.test',
  'e2e-friend-mobile@ilot.test',
];

const port = Number(process.env.E2E_DB_PORT ?? 5433);
const db = new PGlite();
const migrationsDir = 'prisma/migrations';
for (const name of readdirSync(migrationsDir)
  .filter((entry) => /^\d{14}_/.test(entry))
  .sort()) {
  await db.exec(readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8'));
}
await pinTestRates(db);
await db.exec(`UPDATE "country" SET "isOpen" = true WHERE "code" = 'CD'`);
const hash = await hashPassword(E2E_PASSWORD);
for (const [index, email] of E2E_PLAYERS.entries()) {
  const id = `e2e-player-${index}`;
  await db.query(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "updatedAt") VALUES ($1, '', $2, true, 'user', now())`,
    [id, email],
  );
  await db.query(
    `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "updatedAt")
     VALUES ($1, $2, 'credential', $2, $3, now())`,
    [`${id}-account`, id, hash],
  );
}

const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 1 });
await server.start();
console.log(`e2e database ready on 127.0.0.1:${port}`);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
