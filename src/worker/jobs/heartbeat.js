/**
 * Heartbeat : vérifie que la base de données répond et renvoie l'heure du contrôle.
 *
 * @param {{ $queryRaw: (query: TemplateStringsArray) => Promise<unknown> }} database client Prisma
 * @returns {Promise<{ checkedAt: string, database: 'ok' }>}
 */
export async function runHeartbeat(database) {
  await database.$queryRaw`SELECT 1`;
  return { checkedAt: new Date().toISOString(), database: 'ok' };
}
