import { assertAmount, assertPositiveAmount, mulDivHalfUp } from './money.js';

// Change entre monnaies (module pur, BigInt uniquement).
// Un taux est le nombre d'unités de la monnaie pour 1 dollar, en millionièmes :
// 2 850,5 FC pour 1 $ s'écrit 2_850_500_000n. Le dollar vaut toujours RATE_SCALE.
// Tous les montants de référence d'Îlot sont en cents de dollar : chaque monnaie en reçoit
// l'équivalent au taux du jour, pour que paliers, plafonds et prix aient partout la même valeur.

/** Échelle des taux : un millionième d'unité. */
export const RATE_SCALE = 1_000_000n;

/** Taux du dollar contre lui-même. */
export const USD_RATE = RATE_SCALE;

/**
 * @typedef {object} CurrencyUnit
 * @property {string} code ISO 4217
 * @property {number} decimals décimales utilisées (0 pour CDF, 2 pour USD)
 */

/**
 * @param {number} decimals
 * @returns {bigint}
 */
function unitScale(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) throw new RangeError('decimals must be 0 to 4');
  return 10n ** BigInt(decimals);
}

/**
 * @param {unknown} rate
 * @returns {asserts rate is bigint}
 */
function assertRate(rate) {
  if (typeof rate !== 'bigint') throw new TypeError('rate must be a BigInt');
  if (rate <= 0n) throw new RangeError('rate must be greater than zero');
}

/**
 * Lit un taux écrit en décimal (« 2850.5 », « 0.00035087 ») en millionièmes, arrondi au plus
 * proche. Avec invert, le texte donne des dollars pour une unité de la monnaie et on prend
 * l'inverse (2 850,5 FC pour 1 $ à partir de « 0.000350815… »).
 *
 * @param {string} text
 * @param {{ invert?: boolean }} [options]
 * @returns {bigint}
 */
export function parseRate(text, { invert = false } = {}) {
  const match = /^(\d{1,12})(?:\.(\d{1,12}))?$/.exec(String(text).trim());
  if (!match) throw new RangeError(`invalid rate: ${text}`);
  const fraction = match[2] ?? '';
  const numerator = BigInt(match[1] + fraction);
  const denominator = 10n ** BigInt(fraction.length);
  if (numerator === 0n) throw new RangeError('rate must be greater than zero');
  const rate = invert
    ? mulDivHalfUp(RATE_SCALE, denominator, numerator)
    : mulDivHalfUp(numerator, RATE_SCALE, denominator);
  if (rate === 0n) throw new RangeError(`rate too small: ${text}`);
  return rate;
}

/**
 * Convertit un montant d'une monnaie à une autre (plus petites unités des deux côtés),
 * arrondi selon mulDivHalfUp. Un montant positif ne devient jamais nul.
 *
 * @param {bigint} amount
 * @param {CurrencyUnit & { rate: bigint }} from
 * @param {CurrencyUnit & { rate: bigint }} to
 * @returns {bigint}
 */
export function convert(amount, from, to) {
  assertAmount(amount);
  assertRate(from.rate);
  assertRate(to.rate);
  if (from.code === to.code) return amount;
  // amount ÷ 10^df ÷ taux_from × taux_to × 10^dt
  const converted = mulDivHalfUp(amount, to.rate * unitScale(to.decimals), from.rate * unitScale(from.decimals));
  return amount > 0n && converted === 0n ? 1n : converted;
}

/**
 * Arrondit un montant à `digits` chiffres significatifs (moitié vers le haut) :
 * 14 250 → 14 300, 2 837 → 2 840. Les montants plus courts restent tels quels.
 *
 * @param {bigint} amount
 * @param {number} [digits]
 * @returns {bigint}
 */
export function roundSignificant(amount, digits = 3) {
  assertAmount(amount);
  const length = amount.toString().length;
  if (length <= digits) return amount;
  const factor = 10n ** BigInt(length - digits);
  return mulDivHalfUp(amount, 1n, factor) * factor;
}

/**
 * Équivalent exact d'un montant en cents de dollar dans une monnaie.
 *
 * @param {bigint} cents
 * @param {CurrencyUnit} currency
 * @param {bigint} rate unités de la monnaie pour 1 $, en millionièmes
 * @returns {bigint}
 */
export function fromUsdExact(cents, currency, rate) {
  return convert(cents, { code: 'USD', decimals: 2, rate: USD_RATE }, { ...currency, rate });
}

/**
 * Montant de référence (cents de dollar) dans une monnaie, arrondi à 3 chiffres significatifs
 * pour rester lisible (écart d'au plus 0,5 %). En dollars, le montant reste exact.
 *
 * @param {bigint} cents
 * @param {CurrencyUnit} currency
 * @param {bigint} rate
 * @returns {bigint}
 */
export function fromUsd(cents, currency, rate) {
  assertPositiveAmount(cents, 'cents');
  if (currency.code === 'USD') return cents;
  const amount = roundSignificant(fromUsdExact(cents, currency, rate));
  return amount > 0n ? amount : 1n;
}

/**
 * Équivalent en cents de dollar d'un montant d'une monnaie.
 *
 * @param {bigint} amount
 * @param {CurrencyUnit} currency
 * @param {bigint} rate
 * @returns {bigint}
 */
export function toUsd(amount, currency, rate) {
  if (currency.code === 'USD') return amount;
  return convert(amount, { ...currency, rate }, { code: 'USD', decimals: 2, rate: USD_RATE });
}

/**
 * Écart relatif entre deux taux, en points de base (contrôle avant d'accepter un nouveau taux).
 *
 * @param {bigint} previous
 * @param {bigint} next
 * @returns {bigint}
 */
export function rateChangeBps(previous, next) {
  assertRate(previous);
  assertRate(next);
  const difference = next > previous ? next - previous : previous - next;
  return mulDivHalfUp(difference, 10_000n, previous);
}

/**
 * Conversion arrondie vers le bas : pour changer la monnaie d'un compte, le joueur ne gagne
 * jamais sur l'arrondi (sinon des allers-retours FC ↔ $ créeraient de l'argent). Un reste de
 * moins d'une unité peut donc devenir 0.
 *
 * @param {bigint} amount
 * @param {CurrencyUnit & { rate: bigint }} from
 * @param {CurrencyUnit & { rate: bigint }} to
 * @returns {bigint}
 */
export function convertDown(amount, from, to) {
  assertAmount(amount);
  assertRate(from.rate);
  assertRate(to.rate);
  if (from.code === to.code) return amount;
  return (amount * to.rate * unitScale(to.decimals)) / (from.rate * unitScale(from.decimals));
}
