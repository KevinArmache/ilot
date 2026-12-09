// Transactions Prisma partagées par les services qui écrivent de l'argent.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('@prisma/client').PrismaClient | Tx} Db */

/**
 * Exécute `run` dans une transaction (ou dans celle déjà ouverte, pour les tests).
 *
 * @template T
 * @param {Db} db
 * @param {(tx: Tx) => Promise<T>} run
 * @returns {Promise<T>}
 */
export function inTransaction(db, run) {
  return '$transaction' in db ? db.$transaction(run, { timeout: 20_000, maxWait: 10_000 }) : run(db);
}
