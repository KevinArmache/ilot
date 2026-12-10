import { describe, expect, it } from 'vitest';
import { checkPseudonym, generatePseudonym, pseudonymKey } from './pseudonym.js';

const BLOCKED = ['admin', 'ilot', 'merde'];

describe('pseudonyme', () => {
  it('donne une clé en minuscules et sans accents', () => {
    expect(pseudonymKey('ZèbreÉmeraude-42')).toBe('zebreemeraude-42');
    expect(pseudonymKey('Ça-Va_Bien')).toBe('ca-va_bien');
  });

  it('accepte lettres, accents, chiffres, tiret et soulignement', () => {
    expect(checkPseudonym('  Okapi_Jade-7 ', BLOCKED)).toEqual({
      ok: true,
      pseudonym: 'Okapi_Jade-7',
      key: 'okapi_jade-7',
    });
    expect(checkPseudonym('Hélène', BLOCKED)).toMatchObject({ ok: true, key: 'helene' });
  });

  it('refuse une longueur hors de 3 à 24 signes', () => {
    expect(checkPseudonym('Ab', BLOCKED)).toEqual({ ok: false, problem: 'length' });
    expect(checkPseudonym('A'.repeat(25), BLOCKED)).toEqual({ ok: false, problem: 'length' });
  });

  it('refuse espaces, symboles et lettres hors de la liste', () => {
    expect(checkPseudonym('Awa Mbuyi', BLOCKED)).toEqual({ ok: false, problem: 'characters' });
    expect(checkPseudonym('awa@ilot', BLOCKED)).toEqual({ ok: false, problem: 'characters' });
    expect(checkPseudonym('Œuvre', BLOCKED)).toEqual({ ok: false, problem: 'characters' });
  });

  it('refuse 5 chiffres de suite (un numéro de téléphone)', () => {
    expect(checkPseudonym('Awa0812345678', BLOCKED)).toEqual({ ok: false, problem: 'digits' });
    expect(checkPseudonym('Awa1234', BLOCKED)).toMatchObject({ ok: true });
  });

  it('refuse les mots interdits, même avec accents, majuscules ou tirets', () => {
    expect(checkPseudonym('Le-ADMIN', BLOCKED)).toEqual({ ok: false, problem: 'blocked' });
    expect(checkPseudonym('Mèr-de42', BLOCKED)).toEqual({ ok: false, problem: 'blocked' });
    expect(checkPseudonym('Îlot_fan', BLOCKED)).toEqual({ ok: false, problem: 'blocked' });
  });

  it('tire des pseudonymes valides', () => {
    for (let index = 0; index < 500; index += 1) {
      const pseudonym = generatePseudonym();
      expect(checkPseudonym(pseudonym, BLOCKED)).toMatchObject({ ok: true, pseudonym });
    }
    expect(generatePseudonym(() => 0)).toBe('DauphinAzur-10');
  });
});
