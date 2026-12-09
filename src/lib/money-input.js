// Saisie d'un montant (module pur) : « 10 000 », « 10000 », « 10,50 » ou « 10.50 » → BigInt en
// plus petite unité. Plus de décimales que la monnaie n'en utilise : refusé, jamais arrondi.

const MAX_WHOLE_DIGITS = 15;

/**
 * @param {unknown} input
 * @param {number} decimals décimales utilisées par la monnaie (0 pour CDF, 2 pour USD)
 * @returns {bigint | null} null si la saisie n'est pas un montant valable
 */
export function parseMoneyInput(input, decimals) {
  const cleaned = String(input ?? '')
    .trim()
    .replace(/[\s  ']/g, '');
  const match = new RegExp(`^(\\d{1,${MAX_WHOLE_DIGITS}})(?:[.,](\\d+))?$`).exec(cleaned);
  if (!match) return null;
  const [, whole, fraction = ''] = match;
  if (fraction.length > decimals) return null;
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}
