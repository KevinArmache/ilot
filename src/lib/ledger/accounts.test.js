import { describe, expect, it } from 'vitest';
import { accountKey, ACCOUNT_KINDS, allowsNegative, platformAccount, userAccount } from './accounts.js';

describe('comptes du ledger', () => {
  it('donne une clé lisible et unique', () => {
    expect(accountKey(userAccount(ACCOUNT_KINDS.USER_AVAILABLE, 'CDF', 'u1'))).toBe('user_available:CDF:u1');
    expect(accountKey(platformAccount(ACCOUNT_KINDS.FEES_DEPOSIT, 'XOF'))).toBe('fees_deposit:XOF');
  });

  it('exige un joueur pour les comptes disponible et bloqué, et l’interdit ailleurs', () => {
    expect(() => accountKey({ kind: ACCOUNT_KINDS.USER_LOCKED, currency: 'CDF' })).toThrow(/needs a userId/);
    expect(() => accountKey({ kind: ACCOUNT_KINDS.SHOP_REVENUE, currency: 'CDF', userId: 'u1' })).toThrow(
      /must not have a userId/,
    );
  });

  it('refuse une monnaie qui n’est pas un code ISO 4217 et un type inconnu', () => {
    expect(() => platformAccount(ACCOUNT_KINDS.FEES_DEPOSIT, 'cdf')).toThrow(/currency/);
    expect(() => accountKey({ kind: 'CASH', currency: 'CDF' })).toThrow(/unknown account kind/);
  });

  it('n’autorise le négatif que pour les contreparties', () => {
    const negative = Object.values(ACCOUNT_KINDS).filter(allowsNegative);
    expect(negative.sort()).toEqual(['FX_POSITION', 'IN_TRANSIT', 'PARTNER_FLOAT']);
  });
});
