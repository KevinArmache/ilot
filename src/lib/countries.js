import 'server-only';
import { prisma } from './prisma.js';

// Pays et monnaies (réglés dans le panel, D15).

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Db */

const countrySelect = /** @type {const} */ ({
  code: true,
  currencyCode: true,
  defaultLocale: true,
  timeZone: true,
  dialCode: true,
  isOpen: true,
  keepsLeadingZero: true,
  currency: { select: { code: true, symbol: true, decimals: true, smallMilestone: true, bigMilestone: true } },
});

/**
 * Tous les pays, ouverts ou non.
 *
 * @param {{ db?: Db }} [options]
 */
export function getCountries({ db = prisma } = {}) {
  return db.country.findMany({ select: countrySelect, orderBy: { code: 'asc' } });
}

/**
 * Pays où l'inscription est ouverte.
 *
 * @param {{ db?: Db }} [options]
 */
export function getOpenCountries({ db = prisma } = {}) {
  return db.country.findMany({ where: { isOpen: true }, select: countrySelect, orderBy: { code: 'asc' } });
}

/**
 * Nom du pays dans la langue de l'interface (données Intl, sans fichier de traduction).
 *
 * @param {string} code ISO 3166-1 alpha-2
 * @param {import('@/i18n/config').Locale} locale
 * @returns {string}
 */
export function countryName(code, locale) {
  return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
}

/**
 * Nom de la monnaie dans la langue de l'interface.
 *
 * @param {string} code ISO 4217
 * @param {import('@/i18n/config').Locale} locale
 * @returns {string}
 */
export function currencyName(code, locale) {
  return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code;
}
