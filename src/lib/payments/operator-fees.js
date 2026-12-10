import { fromDecimalString } from '../money-format.js';

// Estimation des frais de l'opérateur (module pur), d'après les paliers de SasPay
// (GET /pricing/my-rates/) gardés dans paymentNetwork. Quand SasPay les ajoute au montant
// (fee_charge_mode ADD_ON), le payeur les paie en plus : on les annonce avant la validation.

/**
 * Palier tel que SasPay le donne (nombres ou textes décimaux).
 *
 * @typedef {object} FeeTier
 * @property {number | string} [min_amount]
 * @property {number | string | null} [max_amount]
 * @property {string} [currency]
 * @property {number | string} [percent]
 * @property {number | string | null} [fixed]
 * @property {number | string | null} [min_fee]
 * @property {number | string | null} [floor_amount]
 * @property {number | string | null} [cap_amount]
 * @property {string} [fee_charge_mode]
 */

const EXTRA = 6;
const EXTRA_SCALE = 10n ** BigInt(EXTRA);

/**
 * Montant en plus petites unités, arrondi au-dessus (0,06 $ de frais minimum reste 6 cents ;
 * 0,5 FC devient 1 FC).
 *
 * @param {unknown} value
 * @param {number} decimals
 * @returns {bigint | null}
 */
function minorUnits(value, decimals) {
  if (value === null || value === undefined || value === '') return null;
  const precise = fromDecimalString(value, decimals + EXTRA);
  if (precise === null) return null;
  return (precise + EXTRA_SCALE - 1n) / EXTRA_SCALE;
}

/**
 * @param {unknown} tiers paliers SasPay (payinFees ou payoutFees)
 * @param {bigint} amount montant payé, en plus petites unités de `currency`
 * @param {{ code: string, decimals: number }} currency
 * @returns {bigint | null} frais ajoutés par l'opérateur ; null : pas de palier connu
 */
export function estimateOperatorFee(tiers, amount, currency) {
  if (!Array.isArray(tiers) || amount <= 0n) return null;
  for (const raw of tiers) {
    if (!raw || typeof raw !== 'object') continue;
    const tier = /** @type {FeeTier} */ (raw);
    if (tier.currency !== currency.code || (tier.fee_charge_mode ?? 'ADD_ON') !== 'ADD_ON') continue;
    const min = minorUnits(tier.min_amount, currency.decimals) ?? 0n;
    const max = minorUnits(tier.max_amount, currency.decimals);
    if (amount < min || (max !== null && amount > max)) continue;
    // Pourcentage en millièmes de point (4,7 % → 4 700), arrondi au-dessus comme les frais.
    const percent = fromDecimalString(tier.percent ?? 0, 3);
    if (percent === null) return null;
    let fee = (amount * percent + 99_999n) / 100_000n + (minorUnits(tier.fixed, currency.decimals) ?? 0n);
    for (const floor of [tier.min_fee, tier.floor_amount]) {
      const bound = minorUnits(floor, currency.decimals);
      if (bound !== null && fee < bound) fee = bound;
    }
    const cap = minorUnits(tier.cap_amount, currency.decimals);
    if (cap !== null && fee > cap) fee = cap;
    return fee;
  }
  return null;
}
