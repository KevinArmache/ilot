import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';

// Client Prisma unique par processus : réutilisé entre les rechargements à chaud en dev, et
// partagé entre les pages et les route handlers, que Next.js charge dans des modules séparés
// (sinon deux pools de connexions ; la base PGlite des parcours n'en accepte qu'une).
// DATABASE_URL est la connexion poolée de Neon (hôte -pooler). Une base locale (127.0.0.1 ou
// localhost : PGlite des tests `db`, PostgreSQL de développement) passe par le pilote pg.
// Pas d'import 'server-only' ni d'alias '@/' ici : ce module est aussi chargé
// par le CLI Better Auth et par les scripts. Les garde-fous serveur sont posés
// dans les modules de plus haut niveau (src/lib/dal.js, src/lib/data...).
const globalForPrisma = /** @type {typeof globalThis & { __ilotPrisma?: PrismaClient }} */ (globalThis);

/**
 * @param {string} url
 * @returns {URL | null} l'URL si la base est locale
 */
function localDatabase(url) {
  try {
    const parsed = new URL(url);
    return ['127.0.0.1', 'localhost'].includes(parsed.hostname) ? parsed : null;
  } catch {
    return null;
  }
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL ?? '';
  const local = localDatabase(connectionString);
  const adapter = local
    ? new PrismaPg({ connectionString, max: Number(local.searchParams.get('connection_limit')) || 5 })
    : new PrismaNeon({ connectionString });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.__ilotPrisma ?? createPrismaClient();
globalForPrisma.__ilotPrisma = prisma;
