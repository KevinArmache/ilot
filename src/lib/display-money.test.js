import { describe, expect, it } from 'vitest';
import { createMoneyDisplay, displayCodeOf } from './display-money.js';

const USD = { code: 'USD', symbol: '$', decimals: 2, rate: 1_000_000n };
const CDF = { code: 'CDF', symbol: 'FC', decimals: 0, rate: 2_850_500_000n };
const XOF = { code: 'XOF', symbol: 'FCFA', decimals: 0, rate: 565_000_000n };

// Intl utilise des espaces insécables fines (U+202F) ou normales selon la langue.
const normalize = (/** @type {string} */ text) => text.replace(/[  ]/g, ' ');

describe('displayCodeOf', () => {
  it('prend la monnaie choisie, sinon celle du pays', () => {
    expect(displayCodeOf({ displayCurrencyCode: 'USD', country: { currencyCode: 'CDF' } })).toBe('USD');
    expect(displayCodeOf({ displayCurrencyCode: null, country: { currencyCode: 'CDF' } })).toBe('CDF');
  });
});

describe('createMoneyDisplay', () => {
  it('même monnaie que le compte : montants exacts, rien de converti', () => {
    const money = createMoneyDisplay({ account: CDF, display: CDF, locale: 'fr' });
    expect(money.converted).toBe(false);
    expect(normalize(money.show(28_505n))).toBe('28 505 FC');
    expect(money.both(28_505n)).toBe(money.exact(28_505n));
  });

  it('sans taux pour la monnaie choisie : retombe sur celle du compte', () => {
    const money = createMoneyDisplay({ account: USD, display: null, locale: 'fr' });
    expect(money.converted).toBe(false);
    expect(normalize(money.show(1_000n))).toBe('10,00 $');
  });

  it('compte en dollars vu en francs congolais, au taux du jour', () => {
    const money = createMoneyDisplay({ account: USD, display: CDF, locale: 'fr' });
    expect(money.converted).toBe(true);
    expect(normalize(money.show(1_000n))).toBe('28 505 FC');
    expect(normalize(money.exact(1_000n))).toBe('10,00 $');
    expect(normalize(money.both(1_000n))).toBe('28 505 FC (10,00 $)');
  });

  it('entre deux monnaies locales, en passant par le dollar', () => {
    const money = createMoneyDisplay({ account: CDF, display: XOF, locale: 'fr' });
    // 28 505 FC = 10 $ = 5 650 FCFA
    expect(normalize(money.show(28_505n))).toBe('5 650 FCFA');
  });

  it('garde le signe d’un montant négatif', () => {
    const money = createMoneyDisplay({ account: USD, display: CDF, locale: 'en' });
    expect(normalize(money.show(-1_000n))).toBe('-28,505 FC');
  });
});
