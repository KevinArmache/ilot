import { describe, expect, it } from 'vitest';
import { formatMoney, fromDecimalString, toDecimalString } from './money-format.js';

const CDF = { code: 'CDF', symbol: 'FC', decimals: 0 };
const XOF = { code: 'XOF', symbol: 'FCFA', decimals: 0 };
const USD = { code: 'USD', symbol: '$', decimals: 2 };

// Intl utilise des espaces insécables fines (U+202F) ou normales selon la langue.
const normalize = (/** @type {string} */ text) => text.replace(/[  ]/g, ' ');

describe('toDecimalString', () => {
  it.each([
    [0n, 0, '0'],
    [10_000n, 0, '10000'],
    [500n, 2, '5.00'],
    [5n, 2, '0.05'],
    [123_456n, 2, '1234.56'],
    [-150n, 2, '-1.50'],
  ])('%s avec %s décimales → %s', (amount, decimals, expected) => {
    expect(toDecimalString(amount, decimals)).toBe(expected);
  });

  it('reste exact au-delà de la précision des nombres à virgule', () => {
    expect(toDecimalString(123_456_789_012_345_678_901n, 2)).toBe('1234567890123456789.01');
  });
});

describe('formatMoney', () => {
  it('écrit les montants du cahier des charges', () => {
    expect(normalize(formatMoney(5_000n, CDF, 'fr'))).toBe('5 000 FC');
    expect(normalize(formatMoney(3_000n, XOF, 'fr'))).toBe('3 000 FCFA');
    expect(normalize(formatMoney(500n, USD, 'fr'))).toBe('5,00 $');
  });

  it('suit les usages anglais', () => {
    expect(formatMoney(500n, USD, 'en')).toBe('$5.00');
    expect(normalize(formatMoney(100_000n, CDF, 'en'))).toBe('100,000 FC');
  });
});

describe('fromDecimalString', () => {
  it.each([
    ['2500.00', 0, 2_500n],
    ['2500', 0, 2_500n],
    ['10.2', 2, 1_020n],
    ['10.20', 2, 1_020n],
    ['0.05', 2, 5n],
    [2500, 0, 2_500n],
    [10.2, 2, 1_020n],
  ])('%s avec %s décimales → %s', (value, decimals, expected) => {
    expect(fromDecimalString(value, decimals)).toBe(expected);
  });

  it.each([
    ['2500.50', 0],
    ['10.205', 2],
    ['-5.00', 2],
    ['1e3', 0],
    ['', 0],
    [' ', 2],
    ['12,50', 2],
    [null, 2],
    [Number.NaN, 2],
  ])('refuse %s avec %s décimales', (value, decimals) => {
    expect(fromDecimalString(value, decimals)).toBeNull();
  });
});
