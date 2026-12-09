import { describe, expect, it } from 'vitest';
import { checkNewPin, hashPin, isTrivialPin, verifyPinHash } from './pin.js';

const PEPPER = 'test-pepper-'.padEnd(44, 'x');

describe('checkNewPin', () => {
  it('accepte un code de 4 chiffres confirmé', () => {
    expect(checkNewPin('2580', '2580')).toBeNull();
    expect(checkNewPin('0718', '0718')).toBeNull();
  });

  it.each(['123', '12345', '12a4', ' 1234', ''])('refuse le format « %s »', (pin) => {
    expect(checkNewPin(pin, pin)).toBe('format');
  });

  it.each(['0000', '7777', '1234', '6789', '9876', '3210'])('refuse le code trop simple %s', (pin) => {
    expect(isTrivialPin(pin)).toBe(true);
    expect(checkNewPin(pin, pin)).toBe('trivial');
  });

  it('refuse une confirmation différente', () => {
    expect(checkNewPin('2580', '2581')).toBe('mismatch');
  });
});

describe('hachage du code PIN', () => {
  it('vérifie le bon code et refuse les autres', async () => {
    const stored = await hashPin('2580', PEPPER);
    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(stored).not.toContain('2580');
    await expect(verifyPinHash('2580', stored, PEPPER)).resolves.toBe(true);
    await expect(verifyPinHash('2581', stored, PEPPER)).resolves.toBe(false);
  });

  it('ne valide rien sans le bon secret serveur', async () => {
    const stored = await hashPin('2580', PEPPER);
    await expect(verifyPinHash('2580', stored, 'other-pepper-'.padEnd(44, 'y'))).resolves.toBe(false);
  });

  it('sale chaque code : deux hachages du même code diffèrent', async () => {
    expect(await hashPin('2580', PEPPER)).not.toBe(await hashPin('2580', PEPPER));
  });

  it('refuse de hacher sans secret serveur', async () => {
    await expect(hashPin('2580', '')).rejects.toThrow(/pepper/);
  });

  it('refuse un hachage mal formé', async () => {
    await expect(verifyPinHash('2580', 'plain$2580', PEPPER)).resolves.toBe(false);
  });
});
