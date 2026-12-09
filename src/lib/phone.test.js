import { describe, expect, it } from 'vitest';
import { isE164, placeholderEmailForPhone } from './phone.js';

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

describe('placeholderEmailForPhone', () => {
  it('produit une adresse technique non routable, unique par numéro', () => {
    expect(placeholderEmailForPhone('+243812345678')).toBe('243812345678@phone.ilot.invalid');
  });
});
