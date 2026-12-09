import { intlLocales } from '../../i18n/config.js';

// Affichage des dates du coffre-fort.

/**
 * Jour du calendrier (« 1 mars 2027 »), sans décalage de fuseau.
 *
 * @param {string | Date} date AAAA-MM-JJ, ou une colonne DATE lue par Prisma (minuit UTC)
 * @param {import('../../i18n/config.js').Locale} locale
 */
export function formatCalendarDate(date, locale) {
  const value = typeof date === 'string' ? new Date(`${date}T00:00:00Z`) : date;
  return new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'long', timeZone: 'UTC' }).format(value);
}

/**
 * Date et heure dans le fuseau du joueur (« 12 janv. 2027, 10:00 »).
 *
 * @param {Date} instant
 * @param {import('../../i18n/config.js').Locale} locale
 * @param {string} timeZone
 */
export function formatInstant(instant, locale, timeZone) {
  return new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    instant,
  );
}
