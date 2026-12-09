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

  it('les e-mails de compte contiennent le lien', () => {
    for (const dictionary of [fr, en]) {
      expect(dictionary.email.verifyEmail.text).toContain('{url}');
      expect(dictionary.email.resetPassword.text).toContain('{url}');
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
