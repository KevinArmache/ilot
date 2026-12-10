import { fromUsd } from '../rules/exchange.js';

// Montants qui découlent des taux : les paliers de chaque monnaie et les prix de la boutique
// sont fixés en dollars, puis convertis au taux en vigueur (3 chiffres significatifs, voir
// rules/exchange.js). Calcul pur, partagé par la relecture des taux et la base de test.

/** @typedef {{ code: string, decimals: number, rate: bigint }} RatedUnit */

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {bigint}
 */
function cents(value, name) {
  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value)) throw new Error(`invalid amount for ${name}`);
  return BigInt(value);
}

/**
 * Lit le réglage amounts.usd (montants en cents de dollar, écrits en texte).
 *
 * @param {unknown} value
 */
export function parseUsdAmounts(value) {
  if (!value || typeof value !== 'object') throw new Error('invalid amounts.usd setting');
  const record = /** @type {Record<string, unknown>} */ (value);
  const amounts = {
    smallMilestone: cents(record.smallMilestone, 'smallMilestone'),
    bigMilestone: cents(record.bigMilestone, 'bigMilestone'),
    minDeposit: cents(record.minDeposit, 'minDeposit'),
    maxDeposit: cents(record.maxDeposit, 'maxDeposit'),
    minWithdrawal: cents(record.minWithdrawal, 'minWithdrawal'),
    maxWithdrawal: cents(record.maxWithdrawal, 'maxWithdrawal'),
    streakMinDeposit: cents(record.streakMinDeposit, 'streakMinDeposit'),
  };
  for (const [name, amount] of Object.entries(amounts)) {
    if (amount <= 0n) throw new Error(`amounts.usd.${name} must be positive`);
  }
  if (amounts.bigMilestone <= amounts.smallMilestone) throw new Error('amounts.usd: big milestone too small');
  if (amounts.maxDeposit < amounts.minDeposit || amounts.maxWithdrawal < amounts.minWithdrawal) {
    throw new Error('amounts.usd: max below min');
  }
  return amounts;
}

/** @typedef {ReturnType<typeof parseUsdAmounts>} UsdAmounts */

/**
 * Paliers de l'île dans une monnaie.
 *
 * @param {Pick<UsdAmounts, 'smallMilestone' | 'bigMilestone'>} usd
 * @param {RatedUnit} currency
 */
export function currencyMilestones(usd, currency) {
  return {
    smallMilestone: fromUsd(usd.smallMilestone, currency, currency.rate),
    bigMilestone: fromUsd(usd.bigMilestone, currency, currency.rate),
  };
}

/**
 * Seuil et prix d'un objet de la boutique dans une monnaie.
 *
 * @param {{ unlockAtUsd: bigint, priceUsd: bigint }} item
 * @param {RatedUnit} currency
 */
export function shopItemAmounts(item, currency) {
  return {
    unlockAt: item.unlockAtUsd === 0n ? 0n : fromUsd(item.unlockAtUsd, currency, currency.rate),
    price: fromUsd(item.priceUsd, currency, currency.rate),
  };
}

/**
 * Plafonds de paiement et minimum de la série dans une monnaie.
 *
 * @param {UsdAmounts} usd
 * @param {RatedUnit} currency
 */
export function paymentAmounts(usd, currency) {
  const convert = (/** @type {bigint} */ amount) => fromUsd(amount, currency, currency.rate);
  return {
    deposit: { min: convert(usd.minDeposit), max: convert(usd.maxDeposit) },
    withdrawal: { min: convert(usd.minWithdrawal), max: convert(usd.maxWithdrawal) },
    streakMinDeposit: convert(usd.streakMinDeposit),
  };
}
