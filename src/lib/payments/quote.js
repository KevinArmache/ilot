import { quoteDeposit, quoteWithdrawal } from '../rules/fees.js';
import { convert } from '../rules/exchange.js';

// Devis d'un paiement (module pur) et contrôle des plafonds. Le serveur décide avec ces
// fonctions ; l'écran les utilise seulement pour afficher le détail avant la confirmation.

/** @typedef {'DEPOSIT' | 'WITHDRAWAL'} PaymentKind */
/** @typedef {{ minDeposit: bigint, maxDeposit: bigint, minWithdrawal: bigint, maxWithdrawal: bigint }} PaymentLimits */

/**
 * @typedef {object} PaymentQuote
 * @property {PaymentKind} kind
 * @property {bigint} amount montant saisi
 * @property {bigint} fee frais d'Îlot
 * @property {bigint} providerAmount dépôt : payé ; retrait : envoyé
 * @property {bigint} ledgerAmount dépôt : crédité ; retrait : débité
 * @property {number} rateBps
 * @property {import('../rules/fees.js').FeeMode} mode
 */

/**
 * @param {PaymentKind} kind
 * @param {bigint} amount
 * @param {{ depositBps: number, withdrawalBps: number, mode: import('../rules/fees.js').FeeMode }} fees
 * @returns {PaymentQuote}
 */
export function paymentQuote(kind, amount, fees) {
  if (kind === 'DEPOSIT') {
    const quote = quoteDeposit({ amount, rateBps: fees.depositBps, mode: fees.mode });
    return {
      kind,
      amount,
      fee: quote.fee,
      providerAmount: quote.paid,
      ledgerAmount: quote.credited,
      rateBps: quote.rateBps,
      mode: quote.mode,
    };
  }
  const quote = quoteWithdrawal({ amount, rateBps: fees.withdrawalBps, mode: fees.mode });
  return {
    kind,
    amount,
    fee: quote.fee,
    providerAmount: quote.sent,
    ledgerAmount: quote.debited,
    rateBps: quote.rateBps,
    mode: quote.mode,
  };
}

/**
 * Montant saisi hors plafonds ? (plafonds par opération du niveau KYC du joueur)
 *
 * @param {PaymentKind} kind
 * @param {bigint} amount
 * @param {PaymentLimits} limits
 * @returns {{ problem: 'min' | 'max', bound: bigint } | null}
 */
export function checkPaymentLimit(kind, amount, limits) {
  const [min, max] =
    kind === 'DEPOSIT' ? [limits.minDeposit, limits.maxDeposit] : [limits.minWithdrawal, limits.maxWithdrawal];
  if (amount < min || amount <= 0n) return { problem: 'min', bound: min };
  if (amount > max) return { problem: 'max', bound: max };
  return null;
}

/**
 * Montant à payer ou à envoyer par le mobile money, dans sa monnaie : le montant du compte
 * converti au taux du jour (compte en dollars payé en francs), ou tel quel.
 *
 * @param {bigint} providerAmount dans la monnaie du compte
 * @param {{ code: string, decimals: number, rate: bigint }} account
 * @param {{ code: string, decimals: number, rate: bigint }} pay
 * @returns {bigint}
 */
export function payAmountOf(providerAmount, account, pay) {
  return account.code === pay.code ? providerAmount : convert(providerAmount, account, pay);
}

/**
 * Taux appliqué, pour l'affichage : ce que vaut une unité de la monnaie du compte dans celle du
 * mobile money (1 $ → 2 268 FC), en plus petites unités de la monnaie payée.
 *
 * @param {{ code: string, decimals: number, rate: bigint }} account
 * @param {{ code: string, decimals: number, rate: bigint }} pay
 * @returns {bigint}
 */
export function unitRate(account, pay) {
  return convert(10n ** BigInt(account.decimals), account, pay);
}

/**
 * Valeurs d'un paiement enregistré, sous la forme attendue par les journaux du ledger.
 * Les journaux reprennent les montants figés à la création, jamais un nouveau calcul.
 *
 * @param {{ amount: bigint, fee: bigint, providerAmount: bigint, ledgerAmount: bigint, feeRateBps: number, feeMode: string, currency: string, payCurrency: string, payAmount: bigint }} payment
 */
export function storedQuote(payment) {
  const mode = /** @type {import('../rules/fees.js').FeeMode} */ (payment.feeMode);
  return {
    exchange:
      payment.payCurrency === payment.currency ? null : { currency: payment.payCurrency, amount: payment.payAmount },
    deposit: {
      amount: payment.amount,
      fee: payment.fee,
      credited: payment.ledgerAmount,
      paid: payment.providerAmount,
      rateBps: payment.feeRateBps,
      mode,
    },
    withdrawal: {
      amount: payment.amount,
      fee: payment.fee,
      debited: payment.ledgerAmount,
      sent: payment.providerAmount,
      rateBps: payment.feeRateBps,
      mode,
    },
  };
}
