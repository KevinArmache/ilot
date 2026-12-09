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
