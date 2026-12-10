import { describe, expect, it } from 'vitest';
import { checkPaymentLimit, payAmountOf, paymentQuote, storedQuote } from './quote.js';

const added = { depositBps: 200, withdrawalBps: 200, mode: /** @type {const} */ ('added') };
const deducted = { ...added, mode: /** @type {const} */ ('deducted') };

describe('paymentQuote', () => {
  it('dépôt, frais déduits : 100 000 FC payés → 98 000 FC crédités', () => {
    expect(paymentQuote('DEPOSIT', 100_000n, deducted)).toMatchObject({
      fee: 2_000n,
      providerAmount: 100_000n,
      ledgerAmount: 98_000n,
    });
  });

  it('dépôt, frais ajoutés : 100 000 FC crédités → 102 000 FC payés', () => {
    expect(paymentQuote('DEPOSIT', 100_000n, added)).toMatchObject({
      fee: 2_000n,
      providerAmount: 102_000n,
      ledgerAmount: 100_000n,
    });
  });

  it('retrait, frais déduits : 50 000 FC débités → 49 000 FC envoyés', () => {
    expect(paymentQuote('WITHDRAWAL', 50_000n, deducted)).toMatchObject({
      fee: 1_000n,
      providerAmount: 49_000n,
      ledgerAmount: 50_000n,
    });
  });

  it('retrait, frais ajoutés : 50 000 FC envoyés → 51 000 FC débités', () => {
    expect(paymentQuote('WITHDRAWAL', 50_000n, added)).toMatchObject({
      fee: 1_000n,
      providerAmount: 50_000n,
      ledgerAmount: 51_000n,
    });
  });

  it('les totaux respectent les contrôles de la base', () => {
    for (const fees of [added, deducted]) {
      for (const amount of [1n, 25n, 1_234n, 99_999n]) {
        const deposit = paymentQuote('DEPOSIT', amount, fees);
        expect(deposit.providerAmount).toBe(deposit.ledgerAmount + deposit.fee);
        const withdrawal = paymentQuote('WITHDRAWAL', amount, fees);
        expect(withdrawal.ledgerAmount).toBe(withdrawal.providerAmount + withdrawal.fee);
      }
    }
  });

  it('storedQuote rend les montants figés du paiement', () => {
    const payment = {
      amount: 100_000n,
      fee: 2_000n,
      providerAmount: 102_000n,
      ledgerAmount: 100_000n,
      feeRateBps: 200,
      feeMode: 'added',
      currency: 'CDF',
      payCurrency: 'CDF',
      payAmount: 102_000n,
    };
    expect(storedQuote(payment).exchange).toBeNull();
    expect(storedQuote({ ...payment, currency: 'USD', payCurrency: 'CDF', payAmount: 290_700n }).exchange).toEqual({
      currency: 'CDF',
      amount: 290_700n,
    });
    expect(storedQuote(payment).deposit).toEqual({
      amount: 100_000n,
      fee: 2_000n,
      credited: 100_000n,
      paid: 102_000n,
      rateBps: 200,
      mode: 'added',
    });
  });
});

describe('payAmountOf', () => {
  const USD = { code: 'USD', decimals: 2, rate: 1_000_000n };
  const CDF = { code: 'CDF', decimals: 0, rate: 2_850_000_000n };
  it('convertit au taux du jour, ou rend le montant tel quel', () => {
    expect(payAmountOf(1_020n, USD, CDF)).toBe(29_070n);
    expect(payAmountOf(29_070n, CDF, USD)).toBe(1_020n);
    expect(payAmountOf(1_020n, USD, USD)).toBe(1_020n);
  });
});

describe('checkPaymentLimit', () => {
  const limits = { minDeposit: 1_000n, maxDeposit: 1_000_000n, minWithdrawal: 2_000n, maxWithdrawal: 500_000n };

  it('accepte les bornes', () => {
    expect(checkPaymentLimit('DEPOSIT', 1_000n, limits)).toBeNull();
    expect(checkPaymentLimit('DEPOSIT', 1_000_000n, limits)).toBeNull();
  });

  it('refuse en dessous du minimum et au-dessus du maximum', () => {
    expect(checkPaymentLimit('DEPOSIT', 999n, limits)).toEqual({ problem: 'min', bound: 1_000n });
    expect(checkPaymentLimit('WITHDRAWAL', 500_001n, limits)).toEqual({ problem: 'max', bound: 500_000n });
    expect(checkPaymentLimit('WITHDRAWAL', 1_500n, limits)).toEqual({ problem: 'min', bound: 2_000n });
  });

  it('refuse zéro même sans minimum', () => {
    expect(checkPaymentLimit('DEPOSIT', 0n, { ...limits, minDeposit: 0n })).toMatchObject({ problem: 'min' });
  });
});
