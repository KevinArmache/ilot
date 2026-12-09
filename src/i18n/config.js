// Langues de l'interface (module pur, utilisable partout).
// Les URL ne contiennent jamais la langue : elle est mémorisée dans un cookie
// (puis dans le profil du joueur, à partir de J2). Le français est la langue par défaut.
export const locales = /** @type {const} */ (['fr', 'en']);
export const defaultLocale = 'fr';
export const LOCALE_COOKIE = 'ilot-locale';

/** @typedef {(typeof locales)[number]} Locale */

export const localeNames = {
  fr: 'Français',
  en: 'English',
};

// Locales Intl (formatage des montants et des dates)
export const intlLocales = {
  fr: 'fr-FR',
  en: 'en-US',
};

// Locales OpenGraph
export const ogLocales = {
  fr: 'fr_FR',
  en: 'en_US',
};

/**
 * @param {unknown} value
 * @returns {value is Locale}
 */
export function hasLocale(value) {
  return typeof value === 'string' && /** @type {readonly string[]} */ (locales).includes(value);
}

/**
 * @param {unknown} value
 * @returns {Locale}
 */
export function resolveLocale(value) {
  return hasLocale(value) ? value : defaultLocale;
}
