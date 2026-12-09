import 'server-only';
import { randomUUID } from 'node:crypto';
import { allowsNegative } from './accounts.js';
import { JOURNAL_KINDS, LedgerError } from './journal.js';
import { reversalJournal } from './operations.js';

// Enregistrement des journaux dans la base. Toujours appelé dans une transaction Prisma
// (`prisma.$transaction(async (tx) => …)`) : si une étape échoue, rien n'est écrit.
// La base refuse d'elle-même un journal déséquilibré, un découvert ou une modification
// (voir la migration *_ledger) ; ce module traduit ces refus en erreurs lisibles.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('./journal.js').Journal} Journal */

export class InsufficientFundsError extends LedgerError {
  constructor() {
    super('insufficient funds');
    this.name = 'InsufficientFundsError';
  }
}

export class IdempotencyConflictError extends LedgerError {
  /** @param {string} idempotencyKey */
  constructor(idempotencyKey) {
    super(`idempotency key ${idempotencyKey} was already used for a different journal`);
    this.name = 'IdempotencyConflictError';
  }
}

/**
 * @param {unknown} error
 * @returns {never}
 */
function rethrowLedgerError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('ledgerAccount_balance_check')) throw new InsufficientFundsError();
  throw error;
}

/**
 * Enregistre un journal construit par buildJournal (ou par operations.js).
 * - Même clé d'idempotence et même contenu : rien n'est réécrit, le journal existant est renvoyé.
 * - Même clé, contenu différent : IdempotencyConflictError.
 * - Solde insuffisant : InsufficientFundsError (la transaction est alors annulée).
 *
 * @param {Tx} tx
 * @param {Journal} journal
 * @param {{ createdById?: string | null }} [options]
 * @returns {Promise<{ journalId: string, replayed: boolean }>}
 */
export async function postJournal(tx, journal, { createdById = null } = {}) {
  // Les contrôles d'équilibre sont différés le temps d'écrire le journal puis ses lignes.
  await tx.$executeRaw`SET CONSTRAINTS "ledgerJournal_balanced", "ledgerEntry_balanced" DEFERRED`;

  const journalId = randomUUID();
  const { count } = await tx.ledgerJournal.createMany({
    data: [
      {
        id: journalId,
        kind: journal.kind,
        idempotencyKey: journal.idempotencyKey,
        payloadHash: journal.payloadHash,
        reversesId: journal.reversesId,
        metadata: /** @type {import('@prisma/client').Prisma.InputJsonObject} */ (journal.metadata),
        createdById,
      },
    ],
    skipDuplicates: true,
  });

  if (count === 0) {
    const existing = await tx.ledgerJournal.findUnique({
      where: { idempotencyKey: journal.idempotencyKey },
      select: { id: true, payloadHash: true },
    });
    if (!existing) throw new LedgerError(`journal ${journal.reversesId} has already been reversed`);
    if (existing.payloadHash !== journal.payloadHash) throw new IdempotencyConflictError(journal.idempotencyKey);
    return { journalId: existing.id, replayed: true };
  }

  // Comptes créés à la première utilisation (à zéro), puis lignes dans l'ordre des clés :
  // deux transactions verrouillent toujours les comptes dans le même ordre (pas d'interblocage).
  await tx.ledgerAccount.createMany({
    data: journal.lines.map(({ key, account }) => ({
      id: randomUUID(),
      key,
      kind: account.kind,
      currency: account.currency,
      userId: account.userId,
      allowNegative: allowsNegative(account.kind),
    })),
    skipDuplicates: true,
  });
  const accounts = await tx.ledgerAccount.findMany({
    where: { key: { in: journal.lines.map((line) => line.key) } },
    select: { id: true, key: true },
  });
  const idByKey = new Map(accounts.map((account) => [account.key, account.id]));

  try {
    await tx.ledgerEntry.createMany({
      data: journal.lines.map(({ key, account, amount }) => ({
        journalId,
        accountId: /** @type {string} */ (idByKey.get(key)),
        currency: account.currency,
        amount,
      })),
    });
    // Contrôle d'équilibre tout de suite, pour une erreur claire avant la validation.
    await tx.$executeRaw`SET CONSTRAINTS "ledgerJournal_balanced", "ledgerEntry_balanced" IMMEDIATE`;
  } catch (error) {
    rethrowLedgerError(error);
  }
  return { journalId, replayed: false };
}

/**
 * Annule un journal par une écriture inverse (une seule fois par journal).
 *
 * @param {Tx} tx
 * @param {string} journalId
 * @param {{ idempotencyKey: string, metadata?: Record<string, unknown>, createdById?: string | null }} options
 * @returns {Promise<{ journalId: string, replayed: boolean }>}
 */
export async function reverseJournal(tx, journalId, { idempotencyKey, metadata = {}, createdById = null }) {
  const original = await tx.ledgerJournal.findUnique({
    where: { id: journalId },
    select: {
      id: true,
      kind: true,
      entries: { select: { amount: true, account: { select: { kind: true, currency: true, userId: true } } } },
    },
  });
  if (!original) throw new LedgerError(`journal ${journalId} does not exist`);
  if (original.kind === JOURNAL_KINDS.REVERSAL) {
    throw new LedgerError('a reversal cannot be reversed: post a new journal instead');
  }
  const journal = reversalJournal(
    { id: original.id, lines: original.entries.map(({ account, amount }) => ({ account, amount })) },
    { idempotencyKey, metadata },
  );
  return postJournal(tx, journal, { createdById });
}
