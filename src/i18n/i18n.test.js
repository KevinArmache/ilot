import { describe, expect, it } from 'vitest';
import { defaultLocale, hasLocale, locales, resolveLocale } from './config.js';
import fr from './translations/fr.json';
import en from './translations/en.json';

/**
 * Liste les chemins de clés d'un objet de traduction (les tableaux comptent leurs éléments).
 *
 * @param {unknown} value
 * @param {string} [prefix]
 * @returns {string[]}
 */
function keyPaths(value, prefix = '') {
  if (Array.isArray(value)) return value.flatMap((item, index) => keyPaths(item, `${prefix}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
  }
  return [prefix];
}

describe('fichiers de traduction', () => {
  it('fr et en ont exactement les mêmes clés', () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(fr).sort());
  });

  it('aucun texte n’est vide', () => {
    for (const dictionary of [fr, en]) {
      const empty = keyPaths(dictionary).filter((path) => {
        const value = path
          .split(/\.|\[|\]/)
          .filter(Boolean)
          .reduce((node, key) => /** @type {any} */ (node)?.[key], /** @type {unknown} */ (dictionary));
        return typeof value === 'string' && value.trim() === '';
      });
      expect(empty).toEqual([]);
    }
  });

  it('chaque e-mail a un bouton, et chaque notification a son e-mail', () => {
    for (const dictionary of [fr, en]) {
      expect(dictionary.email.verifyEmail.button).toBeTruthy();
      expect(dictionary.email.resetPassword.button).toBeTruthy();
      // Le lien est ajouté par la mise en page, jamais écrit dans le texte.
      expect(JSON.stringify(dictionary.email)).not.toContain('{url}');
      expect(Object.keys(dictionary.email.notifications).sort()).toEqual(Object.keys(dictionary.push.messages).sort());
    }
  });

  it('après un envoi d’e-mail, l’écran dit de regarder dans les spams', () => {
    for (const dictionary of [fr, en]) {
      expect(dictionary.account.spamHint).toMatch(/spam/i);
      // Une seule mention, sous le message : plus de rappel en double dans le texte de l'inscription.
      expect(dictionary.account.signUp.done).not.toMatch(/spam|indésirable/i);
    }
  });
});

describe('langues', () => {
  it('le français est la langue par défaut', () => {
    expect(defaultLocale).toBe('fr');
    expect(locales).toEqual(['fr', 'en']);
  });

  it('résout une langue inconnue vers la langue par défaut', () => {
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('de')).toBe('fr');
    expect(resolveLocale(undefined)).toBe('fr');
    expect(hasLocale('fr')).toBe(true);
    expect(hasLocale('FR')).toBe(false);
  });
});
