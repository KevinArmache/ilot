import { describe, expect, it } from 'vitest';
import { parseMobileNumber, parseOnboarding, toInternationalNumber } from './onboarding.js';

const COUNTRIES = [
  { code: 'CD', currencyCode: 'CDF', dialCode: '+243', isOpen: true },
  { code: 'CI', currencyCode: 'XOF', dialCode: '+225', isOpen: false, keepsLeadingZero: true },
];

const valid = {
  countryCode: 'CD',
  currencyCode: 'CDF',
  locale: 'fr',
  legalName: '  Awa   Mbuyi ',
  localNumber: '081 234 5678',
  pin: '2580',
  pinConfirmation: '2580',
};

describe('toInternationalNumber', () => {
  it.each([
    ['081 234 5678', '+243812345678'],
    ['0812345678', '+243812345678'],
    ['812345678', '+243812345678'],
    ['+243812345678', '+243812345678'],
    ['00243812345678', '+243812345678'],
    ['081-234-56.78', '+243812345678'],
  ])('%s → %s', (input, expected) => {
    expect(toInternationalNumber(input, '+243')).toBe(expected);
  });

  it.each(['', 'abc', '12', '+2250701020304', '+24381'])('refuse %s', (input) => {
    expect(toInternationalNumber(input, '+243')).toBeNull();
  });

  it.each([
    ['07 01 02 03 04', '+225', '+2250701020304'],
    ['01 97 50 50 50', '+229', '+2290197505050'],
    ['+2250701020304', '+225', '+2250701020304'],
  ])('garde le 0 initial là où il fait partie du numéro : %s', (input, dialCode, expected) => {
    expect(toInternationalNumber(input, dialCode, { keepsLeadingZero: true })).toBe(expected);
  });
});

describe('parseMobileNumber', () => {
  const congo = COUNTRIES[0];

  it('accepte un numéro mobile complet', () => {
    expect(parseMobileNumber('081 234 5678', congo)).toBe('+243812345678');
  });

  it('refuse un numéro auquel il manque un chiffre (refusé ensuite par SasPay)', () => {
    expect(parseMobileNumber('081 234 567', congo)).toBeNull();
    expect(parseMobileNumber('+24381234567', congo)).toBeNull();
  });

  it('garde le 0 initial en Côte d’Ivoire', () => {
    expect(parseMobileNumber('07 01 02 03 04', COUNTRIES[1])).toBe('+2250701020304');
  });
});

describe('parseOnboarding', () => {
  it('accepte un formulaire complet et nettoie les saisies', () => {
    expect(parseOnboarding(valid, COUNTRIES)).toEqual({
      ok: true,
      data: {
        countryCode: 'CD',
        currencyCode: 'CDF',
        locale: 'fr',
        legalName: 'Awa Mbuyi',
        mobileMoneyNumber: '+243812345678',
        pin: '2580',
      },
    });
  });

  it('accepte le dollar à la place de la monnaie du pays (D12)', () => {
    expect(parseOnboarding({ ...valid, currencyCode: 'USD' }, COUNTRIES)).toMatchObject({ ok: true });
  });

  it('refuse une monnaie d’un autre pays', () => {
    expect(parseOnboarding({ ...valid, currencyCode: 'XOF' }, COUNTRIES)).toEqual({
      ok: false,
      errors: { currencyCode: 'currency' },
    });
  });

  it('refuse un pays fermé ou inconnu', () => {
    expect(
      parseOnboarding({ ...valid, countryCode: 'CI', currencyCode: 'XOF', localNumber: '0701020304' }, COUNTRIES),
    ).toMatchObject({ ok: false, errors: { countryCode: 'closed' } });
    expect(parseOnboarding({ ...valid, countryCode: 'FR' }, COUNTRIES)).toMatchObject({
      ok: false,
      errors: { countryCode: 'required' },
    });
  });

  it('accepte un pays fermé pour un administrateur, jamais un pays inconnu', () => {
    const closed = { ...valid, countryCode: 'CI', currencyCode: 'XOF', localNumber: '0701020304' };
    expect(parseOnboarding(closed, COUNTRIES, { allowClosed: true })).toMatchObject({
      ok: true,
      data: { countryCode: 'CI', currencyCode: 'XOF' },
    });
    expect(parseOnboarding({ ...valid, countryCode: 'FR' }, COUNTRIES, { allowClosed: true })).toMatchObject({
      ok: false,
      errors: { countryCode: 'required' },
    });
  });

  it('signale chaque champ en défaut', () => {
    const result = parseOnboarding(
      { ...valid, locale: 'de', legalName: 'A', localNumber: '12', pin: '1234', pinConfirmation: '1234' },
      COUNTRIES,
    );
    expect(result).toEqual({
      ok: false,
      errors: { locale: 'required', legalName: 'required', localNumber: 'invalid', pin: 'trivial' },
    });
  });

  it('refuse deux codes PIN différents', () => {
    expect(parseOnboarding({ ...valid, pinConfirmation: '2581' }, COUNTRIES)).toEqual({
      ok: false,
      errors: { pin: 'mismatch' },
    });
  });
});
