// Calculs d'argent (module pur, utilisable côté serveur et côté affichage).
// Tous les montants sont des BigInt dans la plus petite unité utilisée de la monnaie
// (le franc pour CDF et XOF, le centime pour USD). Jamais de nombre à virgule.

/** 100 % exprimé en points de base (1 point de base = 0,01 %). */
export const BPS_SCALE = 10_000n;

/**
 * Vérifie qu'un montant est un BigInt positif ou nul.
 *
 * @param {unknown} value
 * @param {string} [name]
 * @returns {asserts value is bigint}
 */
export function assertAmount(value, name = 'amount') {
  if (typeof value !== 'bigint') throw new TypeError(`${name} must be a BigInt`);
  if (value < 0n) throw new RangeError(`${name} must not be negative`);
}

/**
 * Vérifie qu'un montant est un BigInt strictement positif.
 *
 * @param {unknown} value
 * @param {string} [name]
 * @returns {asserts value is bigint}
 */
export function assertPositiveAmount(value, name = 'amount') {
  assertAmount(value, name);
  if (value === 0n) throw new RangeError(`${name} must be greater than zero`);
}

/**
 * Taux en points de base (2 % = 200), entier de 0 à 10 000.
 * Accepte un nombre entier (valeur lue en JSON dans les réglages) ou un BigInt.
 *
 * @param {number | bigint} rateBps
 * @returns {bigint}
 */
export function toRateBps(rateBps) {
  if (typeof rateBps === 'number' && !Number.isSafeInteger(rateBps)) {
    throw new TypeError('rateBps must be an integer');
  }
  if (typeof rateBps !== 'number' && typeof rateBps !== 'bigint') throw new TypeError('rateBps must be an integer');
  const rate = BigInt(rateBps);
  if (rate < 0n || rate > BPS_SCALE) throw new RangeError('rateBps must be between 0 and 10000');
  return rate;
}

/**
 * LA règle d'arrondi d'Îlot : amount × numerator ÷ denominator, arrondi à l'unité la plus
 * proche, la moitié vers le haut. Toute division d'un montant passe par cette fonction.
 *
 * @param {bigint} amount
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {bigint}
 */
export function mulDivHalfUp(amount, numerator, denominator) {
  assertAmount(amount);
  assertAmount(numerator, 'numerator');
  assertPositiveAmount(denominator, 'denominator');
  // floor(x + 1/2) = floor((2 × a × n + d) / (2 × d)), exact sur des entiers positifs
  return (2n * amount * numerator + denominator) / (2n * denominator);
}

/**
 * Pourcentage d'un montant, arrondi selon mulDivHalfUp.
 *
 * @param {bigint} amount
 * @param {number | bigint} rateBps
 * @returns {bigint}
 */
export function percentOf(amount, rateBps) {
  return mulDivHalfUp(amount, toRateBps(rateBps), BPS_SCALE);
}
