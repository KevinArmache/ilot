import 'server-only';
import { ACCOUNT_KINDS } from './accounts.js';

// Lecture des soldes et contrôle du ledger.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Db */

/**
 * Soldes d'un joueur dans une monnaie (0 tant qu'aucun compte n'a servi).
 *
 * @param {Db} db
 * @param {string} userId
 * @param {string} currency
 * @returns {Promise<{ available: bigint, locked: bigint, total: bigint }>}
 */
export async function getBalances(db, userId, currency) {
  const accounts = await db.ledgerAccount.findMany({
    where: { userId, currency },
    select: { kind: true, balance: true },
  });
  const balanceOf = (/** @type {string} */ kind) => accounts.find((account) => account.kind === kind)?.balance ?? 0n;
  const available = balanceOf(ACCOUNT_KINDS.USER_AVAILABLE);
  const locked = balanceOf(ACCOUNT_KINDS.USER_LOCKED);
  return { available, locked, total: available + locked };
}

/**
 * Vérifie le ledger entier : chaque solde stocké égale la somme de ses lignes, et les lignes
 * font 0 dans chaque monnaie. Base du rapprochement quotidien (J3). Ne renvoie que les écarts.
 *
 * @param {Db} db
 * @returns {Promise<{ ok: boolean, drift: { key: string, stored: bigint, computed: bigint }[], unbalanced: { currency: string, total: bigint }[] }>}
 */
export async function verifyLedger(db) {
  /** @type {{ key: string, stored: string, computed: string }[]} */
  const driftRows = await db.$queryRaw`
    SELECT a."key", a."balance"::text AS "stored", coalesce(sum(e."amount"), 0)::text AS "computed"
    FROM "ledgerAccount" a
    LEFT JOIN "ledgerEntry" e ON e."accountId" = a."id"
    GROUP BY a."id", a."key", a."balance"
    HAVING a."balance" <> coalesce(sum(e."amount"), 0)`;
  /** @type {{ currency: string, total: string }[]} */
  const unbalancedRows = await db.$queryRaw`
    SELECT "currency"::text AS "currency", sum("amount")::text AS "total"
    FROM "ledgerEntry"
    GROUP BY "currency"
    HAVING sum("amount") <> 0`;
  const drift = driftRows.map((row) => ({ key: row.key, stored: BigInt(row.stored), computed: BigInt(row.computed) }));
  const unbalanced = unbalancedRows.map((row) => ({ currency: row.currency, total: BigInt(row.total) }));
  return { ok: drift.length === 0 && unbalanced.length === 0, drift, unbalanced };
}
