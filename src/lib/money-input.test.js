import { describe, expect, it } from 'vitest';
import { parseMoneyInput } from './money-input.js';

describe('parseMoneyInput', () => {
  it('lit les francs, avec ou sans espaces', () => {
    expect(parseMoneyInput('10000', 0)).toBe(10_000n);
    expect(parseMoneyInput('10 000', 0)).toBe(10_000n);
    expect(parseMoneyInput('10 000', 0)).toBe(10_000n);
    expect(parseMoneyInput(' 1 234 567 ', 0)).toBe(1_234_567n);
  });

  it('lit les dollars avec une virgule ou un point', () => {
    expect(parseMoneyInput('10,50', 2)).toBe(1050n);
    expect(parseMoneyInput('10.5', 2)).toBe(1050n);
    expect(parseMoneyInput('5', 2)).toBe(500n);
  });

  it('refuse trop de décimales plutôt que d’arrondir', () => {
    expect(parseMoneyInput('10,501', 2)).toBeNull();
    expect(parseMoneyInput('10,5', 0)).toBeNull();
    expect(parseMoneyInput('10.000', 0)).toBeNull();
  });

  it('refuse ce qui n’est pas un montant', () => {
    for (const value of ['', '   ', '-5', '1e3', 'abc', '10,', ',5', '12 34,5,6', null, undefined]) {
      expect(parseMoneyInput(value, 2)).toBeNull();
    }
    expect(parseMoneyInput('1234567890123456', 0)).toBeNull();
  });

  it('accepte zéro (le plafond minimum le refusera)', () => {
    expect(parseMoneyInput('0', 0)).toBe(0n);
  });
});
