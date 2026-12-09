import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';

// Client Prisma unique (réutilisé entre les rechargements à chaud en dev).
// DATABASE_URL est la connexion poolée de Neon (hôte -pooler).
// Pas d'import 'server-only' ni d'alias '@/' ici : ce module est aussi chargé
// par le CLI Better Auth et par les scripts. Les garde-fous serveur sont posés
// dans les modules de plus haut niveau (src/lib/dal.js, src/lib/data...).
const globalForPrisma = /** @type {typeof globalThis & { __ilotPrisma?: PrismaClient }} */ (globalThis);

function createPrismaClient() {
  const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL ?? '' });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.__ilotPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__ilotPrisma = prisma;
}
