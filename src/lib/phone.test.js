import { describe, expect, it } from 'vitest';
import { isE164, isMobileNumberOf } from './phone.js';

describe('isE164', () => {
  it.each(['+243812345678', '+2250701020304', '+233201234567', '+254712345678'])('accepte %s', (phone) => {
    expect(isE164(phone)).toBe(true);
  });

  it.each(['0812345678', '243812345678', '+0243812345678', '+243 81 234 5678', '+12', '+1234567890123456', '', null])(
    'refuse %s',
    (phone) => {
      expect(isE164(phone)).toBe(false);
    },
  );
});

describe('isMobileNumberOf', () => {
  it.each([
    ['+243812345678', 'CD'],
    ['+243997654321', 'CD'],
    ['+2250701020304', 'CI'],
    ['+2290197505050', 'BJ'],
    ['+233201234567', 'GH'],
    ['+254712345678', 'KE'],
  ])('accepte %s (%s)', (number, country) => {
    expect(isMobileNumberOf(number, country)).toBe(true);
  });

  it('refuse un numéro de RDC auquel il manque un chiffre', () => {
    expect(isMobileNumberOf('+24381234567', 'CD')).toBe(false);
  });

  it('refuse un numéro en trop long', () => {
    expect(isMobileNumberOf('+2438123456789', 'CD')).toBe(false);
  });

  it('refuse un numéro d’un autre pays', () => {
    expect(isMobileNumberOf('+254712345678', 'CD')).toBe(false);
  });

  it('refuse un numéro de ligne fixe', () => {
    // Abidjan, ligne fixe (préfixe 27).
    expect(isMobileNumberOf('+2252720212223', 'CI')).toBe(false);
  });

  it.each(['', '0812345678', 'abc'])('refuse %s', (number) => {
    expect(isMobileNumberOf(number, 'CD')).toBe(false);
  });
});
