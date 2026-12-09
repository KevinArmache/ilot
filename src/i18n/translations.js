import { resolveLocale } from './config.js';

// Fichiers de traduction : src/i18n/translations/fr.json et en.json
// (mêmes clés dans les deux fichiers, vérifié par un test).
// Pas de 'server-only' ici : le module est aussi utilisé par l'envoi des e-mails (src/lib/email.js).
const loaders = {
  fr: () => import('./translations/fr.json').then((module) => module.default),
  en: () => import('./translations/en.json').then((module) => module.default),
};

/** @typedef {typeof import('./translations/fr.json')} Translations */

/**
 * @param {unknown} locale
 * @returns {Promise<Translations>}
 */
export function loadTranslations(locale) {
  return loaders[resolveLocale(locale)]();
}
