import { intlLocales } from '@/i18n/config';

// Affichage des montants (module pur). Les montants restent des BigInt en plus petite unité ;
// on construit une chaîne décimale exacte avant de la confier à Intl, sans jamais passer
// par un nombre à virgule.

/** @typedef {{ code: string, symbol: string, decimals: number }} CurrencyDisplay */

/**
 * @param {bigint} amount en plus petite unité
 * @param {number} decimals
 * @returns {string} par exemple "1234.50"
 */
export function toDecimalString(amount, decimals) {
  const negative = amount < 0n;
  const digits = (negative ? -amount : amount).toString().padStart(decimals + 1, '0');
  const whole = decimals ? digits.slice(0, -decimals) : digits;
  const fraction = decimals ? `.${digits.slice(-decimals)}` : '';
  return `${negative ? '-' : ''}${whole}${fraction}`;
}

/**
 * Lecture stricte d'un montant décimal écrit par une machine (« 2500.00 », 12.5) : l'inverse de
 * toDecimalString. Les chiffres au-delà des décimales de la monnaie doivent être des zéros.
 *
 * @param {unknown} value texte ou nombre
 * @param {number} decimals
 * @returns {bigint | null} null : illisible, négatif ou plus précis que la monnaie
 */
export function fromDecimalString(value, decimals) {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== 'string') return null;
  const match = /^(\d{1,18})(?:\.(\d{1,12}))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(decimals, '0');
  if (/[^0]/.test(fraction.slice(decimals))) return null;
  return BigInt(match[1] + fraction.slice(0, decimals));
}

/**
 * « 10 000 FC », « 3 000 FCFA », « 5,00 $ » en français ; « $5.00 » en anglais.
 *
 * @param {bigint} amount
 * @param {CurrencyDisplay} currency
 * @param {import('@/i18n/config').Locale} locale
 * @returns {string}
 */
export function formatMoney(amount, currency, locale) {
  const number = new Intl.NumberFormat(intlLocales[locale], {
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  }).format(/** @type {any} */ (toDecimalString(amount, currency.decimals)));
  if (locale === 'en' && currency.symbol === '$') {
    return number.startsWith('-') ? `-$${number.slice(1)}` : `$${number}`;
  }
  return `${number} ${currency.symbol}`;
}
