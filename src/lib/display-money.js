import { formatMoney } from './money-format.js';
import { convert, USD_RATE } from './rules/exchange.js';

// Monnaie d'affichage (module pur) : le joueur voit ses montants dans la monnaie de son choix,
// au taux du jour. Le compte, lui, garde sa monnaie : dépôts, retraits et achats s'y font.

/** @typedef {import('./money-format.js').CurrencyDisplay & { rate: bigint }} RatedDisplay */

/**
 * Monnaie dans laquelle le joueur voit ses montants : celle qu'il a choisie, sinon celle de
 * son pays.
 *
 * @param {{ displayCurrencyCode: string | null, country: { currencyCode: string } }} profile
 * @returns {string}
 */
export function displayCodeOf(profile) {
  return profile.displayCurrencyCode ?? profile.country.currencyCode;
}

/**
 * @typedef {object} MoneyDisplay
 * @property {RatedDisplay} account monnaie du compte
 * @property {RatedDisplay} display monnaie d'affichage (celle du compte si son taux manque)
 * @property {boolean} converted les montants affichés sont convertis au taux du jour
 * @property {(amount: bigint) => string} show montant du compte, dans la monnaie d'affichage
 * @property {(amount: bigint) => string} exact montant du compte, dans sa monnaie
 * @property {(amount: bigint) => string} both « 29 100 FC (10,00 $) » si converti, sinon exact
 */

/**
 * @param {{
 *   account: RatedDisplay,
 *   display: RatedDisplay | null | undefined,
 *   locale: import('@/i18n/config').Locale,
 * }} input
 * @returns {MoneyDisplay}
 */
export function createMoneyDisplay({ account, display, locale }) {
  const shown = display ?? account;
  const converted = shown.code !== account.code;
  const exact = (/** @type {bigint} */ amount) => formatMoney(amount, account, locale);
  const show = (/** @type {bigint} */ amount) => {
    if (!converted) return exact(amount);
    const value = convert(amount < 0n ? -amount : amount, account, shown);
    return formatMoney(amount < 0n ? -value : value, shown, locale);
  };
  return {
    account,
    display: shown,
    converted,
    show,
    exact,
    both: (amount) => (converted ? `${show(amount)} (${exact(amount)})` : exact(amount)),
  };
}

/**
 * Affichage des montants d'un joueur d'après les taux du jour.
 *
 * @param {{
 *   displayCurrencyCode: string | null,
 *   country: { currencyCode: string },
 *   currency: import('./money-format.js').CurrencyDisplay,
 * }} profile
 * @param {Map<string, RatedDisplay>} rated monnaies et taux du jour (getRatedCurrencies)
 * @param {import('@/i18n/config').Locale} locale
 * @returns {MoneyDisplay}
 */
export function profileMoneyDisplay(profile, rated, locale) {
  const account = rated.get(profile.currency.code);
  // Sans taux pour la monnaie du compte, rien n'est converti.
  return createMoneyDisplay({
    account: account ?? { ...profile.currency, rate: USD_RATE },
    display: account ? rated.get(displayCodeOf(profile)) : null,
    locale,
  });
}
