import { createHash } from 'node:crypto';
import { accountKey, normalizeAccount } from './accounts.js';

// Journaux du ledger (module pur) : un journal regroupe des lignes signées qui font 0
// dans chaque monnaie. La base vérifie la même règle au moment de valider la transaction ;
// ce module la vérifie avant, pour donner une erreur claire sans aller jusqu'à la base.

export const JOURNAL_KINDS = /** @type {const} */ ({
  DEPOSIT: 'DEPOSIT',
  WITHDRAWAL: 'WITHDRAWAL',
  LOCK: 'LOCK',
  UNLOCK: 'UNLOCK',
  EMERGENCY_UNLOCK: 'EMERGENCY_UNLOCK',
  PURCHASE: 'PURCHASE',
  CONVERSION: 'CONVERSION',
  REVERSAL: 'REVERSAL',
  ADJUSTMENT: 'ADJUSTMENT',
});

/** @typedef {(typeof JOURNAL_KINDS)[keyof typeof JOURNAL_KINDS]} JournalKind */
/** @typedef {import('./accounts.js').AccountRef} AccountRef */
/** @typedef {{ account: { kind: string, currency: string, userId?: string | null }, amount: bigint }} JournalLineInput */
/** @typedef {{ key: string, account: AccountRef, amount: bigint }} JournalLine */
/**
 * @typedef {object} Journal
 * @property {JournalKind} kind
 * @property {string} idempotencyKey
 * @property {JournalLine[]} lines triées par clé de compte
 * @property {Record<string, unknown>} metadata valeurs JSON (les BigInt deviennent des chaînes)
 * @property {string | null} reversesId journal annulé par celui-ci
 * @property {string} payloadHash empreinte du contenu financier (type, lignes, annulation)
 */

export class LedgerError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'LedgerError';
  }
}

/**
 * Convertit en valeurs JSON stockables : BigInt → chaîne, Date → ISO, clés triées.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function toJsonValue(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => /** @type {Record<string, unknown>} */ (value)[key] !== undefined)
        .map((key) => [key, toJsonValue(/** @type {Record<string, unknown>} */ (value)[key])]),
    );
  }
  return value;
}

/**
 * Empreinte du contenu financier d'un journal. Deux envois avec la même clé d'idempotence
 * doivent avoir la même empreinte ; les métadonnées (horodatages, détails) n'en font pas partie.
 *
 * @param {{ kind: string, lines: JournalLine[], reversesId: string | null }} journal
 * @returns {string}
 */
export function hashJournal({ kind, lines, reversesId }) {
  const payload = JSON.stringify({
    kind,
    reversesId,
    lines: lines.map(({ key, amount }) => [key, amount.toString()]),
  });
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Construit un journal équilibré, ou lève une LedgerError.
 *
 * @param {{
 *   kind: JournalKind,
 *   idempotencyKey: string,
 *   lines: JournalLineInput[],
 *   metadata?: Record<string, unknown>,
 *   reversesId?: string | null,
 * }} input
 * @returns {Journal}
 */
export function buildJournal({ kind, idempotencyKey, lines, metadata = {}, reversesId = null }) {
  if (!Object.values(JOURNAL_KINDS).includes(kind)) throw new LedgerError(`unknown journal kind: ${kind}`);
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0 || idempotencyKey.length > 200) {
    throw new LedgerError('idempotencyKey must be a string of 1 to 200 characters');
  }
  if ((kind === JOURNAL_KINDS.REVERSAL) !== Boolean(reversesId)) {
    throw new LedgerError('a REVERSAL journal, and only it, must name the journal it reverses');
  }
  if (!Array.isArray(lines) || lines.length < 2) throw new LedgerError('a journal needs at least two lines');

  /** @type {Map<string, bigint>} */
  const totals = new Map();
  /** @type {Set<string>} */
  const seen = new Set();
  const normalized = lines.map(({ account, amount }) => {
    if (typeof amount !== 'bigint') throw new LedgerError('line amounts must be BigInt');
    if (amount === 0n) throw new LedgerError('line amounts must not be zero');
    const ref = normalizeAccount(account);
    const key = accountKey(ref);
    if (seen.has(key)) throw new LedgerError(`account ${key} appears twice in the journal`);
    seen.add(key);
    totals.set(ref.currency, (totals.get(ref.currency) ?? 0n) + amount);
    return { key, account: ref, amount };
  });
  for (const [currency, total] of totals) {
    if (total !== 0n) throw new LedgerError(`journal is unbalanced in ${currency} by ${total}`);
  }
  normalized.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const journal = { kind, lines: normalized, reversesId };
  return {
    ...journal,
    idempotencyKey,
    metadata: /** @type {Record<string, unknown>} */ (toJsonValue(metadata)),
    payloadHash: hashJournal(journal),
  };
}
