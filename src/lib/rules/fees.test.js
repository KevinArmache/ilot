import { describe, expect, it } from 'vitest';
import { percentOf } from './money.js';
import { maxWithdrawal, quoteDeposit, quoteEmergencyUnlock, quoteWithdrawal } from './fees.js';

// Exemples de la section 4.1 du cahier des charges (francs congolais).
const DEPOSIT_BPS = 200;
const WITHDRAWAL_BPS = 200;
const EMERGENCY_BPS = 500;

describe('frais déduits (exemples du cahier des charges)', () => {
  it('dépôt de 100 000 FC → 2 000 FC de frais, 98 000 FC crédités', () => {
    expect(quoteDeposit({ amount: 100_000n, rateBps: DEPOSIT_BPS, mode: 'deducted' })).toMatchObject({
      fee: 2_000n,
      credited: 98_000n,
      paid: 100_000n,
    });
  });

  it('retrait de 50 000 FC → 1 000 FC de frais, 49 000 FC envoyés', () => {
    expect(quoteWithdrawal({ amount: 50_000n, rateBps: WITHDRAWAL_BPS, mode: 'deducted' })).toMatchObject({
      fee: 1_000n,
      debited: 50_000n,
      sent: 49_000n,
    });
  });
});

describe('frais ajoutés (mode de départ choisi par le porteur)', () => {
  it('100 000 FC crédités → 2 000 FC de frais, 102 000 FC payés', () => {
    expect(quoteDeposit({ amount: 100_000n, rateBps: DEPOSIT_BPS, mode: 'added' })).toMatchObject({
      fee: 2_000n,
      credited: 100_000n,
      paid: 102_000n,
    });
  });

  it('50 000 FC envoyés → 1 000 FC de frais, 51 000 FC débités', () => {
    expect(quoteWithdrawal({ amount: 50_000n, rateBps: WITHDRAWAL_BPS, mode: 'added' })).toMatchObject({
      fee: 1_000n,
      debited: 51_000n,
      sent: 50_000n,
    });
  });

  it('garde le taux et le mode appliqués dans le devis', () => {
    expect(quoteDeposit({ amount: 1_000n, rateBps: DEPOSIT_BPS, mode: 'added' })).toMatchObject({
      rateBps: 200,
      mode: 'added',
    });
  });
});

describe('déblocage d’urgence', () => {
  it('100 000 FC débloqués → 5 000 FC de frais, 95 000 FC rendus au disponible', () => {
    expect(quoteEmergencyUnlock({ amount: 100_000n, rateBps: EMERGENCY_BPS })).toMatchObject({
      fee: 5_000n,
      released: 95_000n,
    });
  });
});

describe('montants refusés', () => {
  it.each([0n, -1n])('refuse un dépôt ou un retrait de %s', (amount) => {
    expect(() => quoteDeposit({ amount, rateBps: DEPOSIT_BPS, mode: 'added' })).toThrow();
    expect(() => quoteWithdrawal({ amount, rateBps: WITHDRAWAL_BPS, mode: 'added' })).toThrow();
  });

  it('refuse un mode inconnu', () => {
    expect(() => quoteDeposit({ amount: 1_000n, rateBps: DEPOSIT_BPS, mode: /** @type {any} */ ('free') })).toThrow(
      /unknown fee mode/,
    );
  });
});

describe('maxWithdrawal (« tout retirer »)', () => {
  it('rend tout le solde en mode déduit', () => {
    expect(maxWithdrawal(51_000n, WITHDRAWAL_BPS, 'deducted')).toBe(51_000n);
  });

  it('laisse la place des frais en mode ajouté', () => {
    expect(maxWithdrawal(51_000n, WITHDRAWAL_BPS, 'added')).toBe(50_000n);
    expect(maxWithdrawal(0n, WITHDRAWAL_BPS, 'added')).toBe(0n);
  });

  it('donne toujours le plus grand montant possible, malgré l’arrondi des frais', () => {
    for (let available = 0n; available <= 3_000n; available += 7n) {
      const max = maxWithdrawal(available, WITHDRAWAL_BPS, 'added');
      expect(max + percentOf(max, WITHDRAWAL_BPS)).toBeLessThanOrEqual(available);
      expect(max + 1n + percentOf(max + 1n, WITHDRAWAL_BPS)).toBeGreaterThan(available);
    }
  });
});

describe('aller-retour dépôt puis retrait (anti-triche des classements)', () => {
  it.each(/** @type {const} */ (['added', 'deducted']))('coûte environ 4 %% (mode %s)', (mode) => {
    const deposit = quoteDeposit({ amount: 100_000n, rateBps: DEPOSIT_BPS, mode });
    const amount = maxWithdrawal(deposit.credited, WITHDRAWAL_BPS, mode);
    const withdrawal = quoteWithdrawal({ amount, rateBps: WITHDRAWAL_BPS, mode });
    const lostBps = ((deposit.paid - withdrawal.sent) * 10_000n) / deposit.paid;
    expect(lostBps).toBeGreaterThanOrEqual(380n);
    expect(lostBps).toBeLessThanOrEqual(400n);
  });
});
