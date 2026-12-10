import { assertPositiveAmount } from '../rules/money.js';
import { ACCOUNT_KINDS, platformAccount, userAccount } from './accounts.js';
import { buildJournal, JOURNAL_KINDS } from './journal.js';

// Journaux des opérations d'Îlot (module pur), construits à partir des devis de
// src/lib/rules/fees.js. Chaque journal garde dans ses métadonnées le taux et le mode
// appliqués. Une ligne à zéro (frais nuls) est simplement omise.

const {
  USER_AVAILABLE,
  USER_LOCKED,
  FEES_DEPOSIT,
  FEES_WITHDRAWAL,
  FEES_EMERGENCY,
  SHOP_REVENUE,
  PARTNER_FLOAT,
  IN_TRANSIT,
  FX_POSITION,
} = ACCOUNT_KINDS;

/** @typedef {import('./journal.js').JournalLineInput} JournalLineInput */
/** @typedef {{ userId: string, currency: string, idempotencyKey: string, metadata?: Record<string, unknown> }} OperationBase */
/**
 * Paiement mobile money dans une autre monnaie que celle du compte (compte en dollars payé en
 * francs) : monnaie et montant réellement payés ou envoyés.
 *
 * @typedef {{ currency: string, amount: bigint } | null} Exchange
 */

/**
 * @param {JournalLineInput[]} lines
 * @returns {JournalLineInput[]}
 */
const withoutZeroLines = (lines) => lines.filter((line) => line.amount !== 0n);

/**
 * @param {Exchange | undefined} exchange
 * @param {string} currency monnaie du compte
 * @returns {exchange is { currency: string, amount: bigint }}
 */
function converted(exchange, currency) {
  if (!exchange || exchange.currency === currency) return false;
  assertPositiveAmount(exchange.amount, 'exchange.amount');
  return true;
}

/**
 * Dépôt réussi : l'argent payé arrive chez le partenaire, le joueur est crédité, Îlot garde les frais.
 * Payé dans une autre monnaie : les francs reçus vont à la position de change, qui doit en
 * échange les dollars crédités (chaque monnaie reste à zéro).
 *
 * @param {OperationBase & { quote: import('../rules/fees.js').DepositQuote, exchange?: Exchange }} input
 */
export function depositJournal({ userId, currency, idempotencyKey, metadata = {}, quote, exchange = null }) {
  const fx = converted(exchange, currency) ? exchange : null;
  return buildJournal({
    kind: JOURNAL_KINDS.DEPOSIT,
    idempotencyKey,
    metadata: {
      ...metadata,
      amount: quote.amount,
      fee: quote.fee,
      rateBps: quote.rateBps,
      mode: quote.mode,
      ...(fx ? { payCurrency: fx.currency, payAmount: fx.amount } : {}),
    },
    lines: withoutZeroLines([
      ...(fx
        ? [
            { account: platformAccount(PARTNER_FLOAT, fx.currency), amount: -fx.amount },
            { account: platformAccount(FX_POSITION, fx.currency), amount: fx.amount },
            { account: platformAccount(FX_POSITION, currency), amount: -quote.paid },
          ]
        : [{ account: platformAccount(PARTNER_FLOAT, currency), amount: -quote.paid }]),
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: quote.credited },
      { account: platformAccount(FEES_DEPOSIT, currency), amount: quote.fee },
    ]),
  });
}

/**
 * Retrait : le disponible du joueur est débité, l'argent envoyé sort de chez le partenaire.
 *
 * @param {OperationBase & { quote: import('../rules/fees.js').WithdrawalQuote }} input
 */
export function withdrawalJournal({ userId, currency, idempotencyKey, metadata = {}, quote }) {
  return buildJournal({
    kind: JOURNAL_KINDS.WITHDRAWAL,
    idempotencyKey,
    metadata: { ...metadata, amount: quote.amount, fee: quote.fee, rateBps: quote.rateBps, mode: quote.mode },
    lines: withoutZeroLines([
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: -quote.debited },
      { account: platformAccount(FEES_WITHDRAWAL, currency), amount: quote.fee },
      { account: platformAccount(PARTNER_FLOAT, currency), amount: quote.sent },
    ]),
  });
}

/**
 * Retrait, 1re étape : dès la demande, le montant débité quitte le disponible et attend en
 * `IN_TRANSIT`. Le joueur ne peut ni le dépenser ni le retirer deux fois.
 * Si l'envoi échoue, ce journal est annulé par une écriture inverse.
 *
 * @param {OperationBase & { quote: import('../rules/fees.js').WithdrawalQuote }} input
 */
export function withdrawalHoldJournal({ userId, currency, idempotencyKey, metadata = {}, quote }) {
  return buildJournal({
    kind: JOURNAL_KINDS.WITHDRAWAL,
    idempotencyKey,
    metadata: { ...metadata, step: 'hold', amount: quote.amount, debited: quote.debited },
    lines: [
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: -quote.debited },
      { account: platformAccount(IN_TRANSIT, currency), amount: quote.debited },
    ],
  });
}

/**
 * Retrait, 2e étape : le fournisseur confirme l'envoi. L'argent envoyé sort de chez le
 * partenaire, Îlot garde les frais. Les deux étapes ensemble valent `withdrawalJournal`.
 * Envoyé dans une autre monnaie : la position de change reçoit les dollars débités et fournit
 * les francs envoyés.
 *
 * @param {OperationBase & { quote: import('../rules/fees.js').WithdrawalQuote, exchange?: Exchange }} input
 */
export function withdrawalSettleJournal({ userId, currency, idempotencyKey, metadata = {}, quote, exchange = null }) {
  const fx = converted(exchange, currency) ? exchange : null;
  return buildJournal({
    kind: JOURNAL_KINDS.WITHDRAWAL,
    idempotencyKey,
    metadata: {
      ...metadata,
      step: 'settle',
      userId,
      amount: quote.amount,
      fee: quote.fee,
      rateBps: quote.rateBps,
      mode: quote.mode,
      ...(fx ? { payCurrency: fx.currency, payAmount: fx.amount } : {}),
    },
    lines: withoutZeroLines([
      { account: platformAccount(IN_TRANSIT, currency), amount: -quote.debited },
      { account: platformAccount(FEES_WITHDRAWAL, currency), amount: quote.fee },
      ...(fx
        ? [
            { account: platformAccount(FX_POSITION, currency), amount: quote.sent },
            { account: platformAccount(FX_POSITION, fx.currency), amount: -fx.amount },
            { account: platformAccount(PARTNER_FLOAT, fx.currency), amount: fx.amount },
          ]
        : [{ account: platformAccount(PARTNER_FLOAT, currency), amount: quote.sent }]),
    ]),
  });
}

/**
 * Blocage d'une somme dans le coffre-fort, sans frais.
 *
 * @param {OperationBase & { amount: bigint }} input
 */
export function lockJournal({ userId, currency, idempotencyKey, metadata = {}, amount }) {
  assertPositiveAmount(amount);
  return buildJournal({
    kind: JOURNAL_KINDS.LOCK,
    idempotencyKey,
    metadata,
    lines: [
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: -amount },
      { account: userAccount(USER_LOCKED, currency, userId), amount },
    ],
  });
}

/**
 * Fin normale d'un blocage, à la date prévue, sans frais.
 *
 * @param {OperationBase & { amount: bigint }} input
 */
export function unlockJournal({ userId, currency, idempotencyKey, metadata = {}, amount }) {
  assertPositiveAmount(amount);
  return buildJournal({
    kind: JOURNAL_KINDS.UNLOCK,
    idempotencyKey,
    metadata,
    lines: [
      { account: userAccount(USER_LOCKED, currency, userId), amount: -amount },
      { account: userAccount(USER_AVAILABLE, currency, userId), amount },
    ],
  });
}

/**
 * Déblocage d'urgence : les frais sont pris sur la somme débloquée.
 *
 * @param {OperationBase & { quote: import('../rules/fees.js').EmergencyUnlockQuote }} input
 */
export function emergencyUnlockJournal({ userId, currency, idempotencyKey, metadata = {}, quote }) {
  return buildJournal({
    kind: JOURNAL_KINDS.EMERGENCY_UNLOCK,
    idempotencyKey,
    metadata: { ...metadata, amount: quote.amount, fee: quote.fee, rateBps: quote.rateBps },
    lines: withoutZeroLines([
      { account: userAccount(USER_LOCKED, currency, userId), amount: -quote.amount },
      { account: platformAccount(FEES_EMERGENCY, currency), amount: quote.fee },
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: quote.released },
    ]),
  });
}

/**
 * Achat dans la boutique, payé avec le disponible (jamais avec le bloqué).
 *
 * @param {OperationBase & { price: bigint }} input
 */
export function purchaseJournal({ userId, currency, idempotencyKey, metadata = {}, price }) {
  assertPositiveAmount(price, 'price');
  return buildJournal({
    kind: JOURNAL_KINDS.PURCHASE,
    idempotencyKey,
    metadata: { ...metadata, price },
    lines: [
      { account: userAccount(USER_AVAILABLE, currency, userId), amount: -price },
      { account: platformAccount(SHOP_REVENUE, currency), amount: price },
    ],
  });
}

/**
 * Changement de monnaie du compte : le disponible quitte l'ancienne monnaie pour la position de
 * change, qui le rend dans la nouvelle (chaque monnaie reste à zéro). Le montant reçu, arrondi
 * vers le bas, peut être nul pour un reste de moins d'une unité : il reste alors à Îlot.
 *
 * @param {{ userId: string, idempotencyKey: string, metadata?: Record<string, unknown>,
 *   from: { currency: string, amount: bigint }, to: { currency: string, amount: bigint } }} input
 */
export function conversionJournal({ userId, idempotencyKey, metadata = {}, from, to }) {
  assertPositiveAmount(from.amount, 'from.amount');
  if (from.currency === to.currency) throw new RangeError('conversion needs two currencies');
  return buildJournal({
    kind: JOURNAL_KINDS.CONVERSION,
    idempotencyKey,
    metadata: { ...metadata, from: from.currency, fromAmount: from.amount, to: to.currency, toAmount: to.amount },
    lines: withoutZeroLines([
      { account: userAccount(USER_AVAILABLE, from.currency, userId), amount: -from.amount },
      { account: platformAccount(FX_POSITION, from.currency), amount: from.amount },
      { account: platformAccount(FX_POSITION, to.currency), amount: -to.amount },
      { account: userAccount(USER_AVAILABLE, to.currency, userId), amount: to.amount },
    ]),
  });
}

/**
 * Écriture inverse : corrige un journal sans jamais le modifier.
 *
 * @param {{ id: string, lines: JournalLineInput[] }} original
 * @param {{ idempotencyKey: string, metadata?: Record<string, unknown> }} options
 */
export function reversalJournal(original, { idempotencyKey, metadata = {} }) {
  return buildJournal({
    kind: JOURNAL_KINDS.REVERSAL,
    idempotencyKey,
    reversesId: original.id,
    metadata,
    lines: original.lines.map(({ account, amount }) => ({ account, amount: -amount })),
  });
}
