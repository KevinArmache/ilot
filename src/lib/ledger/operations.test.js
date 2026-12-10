import { describe, expect, it } from 'vitest';
import { maxWithdrawal, quoteDeposit, quoteEmergencyUnlock, quoteWithdrawal } from '../rules/fees.js';
import { allowsNegative } from './accounts.js';
import {
  depositJournal,
  emergencyUnlockJournal,
  lockJournal,
  purchaseJournal,
  reversalJournal,
  unlockJournal,
  withdrawalHoldJournal,
  withdrawalJournal,
  withdrawalSettleJournal,
} from './operations.js';

const USER = 'user-1';
const base = { userId: USER, currency: 'CDF' };
const RATES = { deposit: 200, withdrawal: 200, emergency: 500 };

/**
 * Lignes d'un journal sous forme { clé: montant }.
 *
 * @param {import('./journal.js').Journal} journal
 */
const linesOf = (journal) => Object.fromEntries(journal.lines.map((line) => [line.key, line.amount]));

describe('journaux des opérations (exemples du cahier des charges)', () => {
  it('dépôt, frais ajoutés : 102 000 payés, 100 000 crédités, 2 000 de frais', () => {
    const quote = quoteDeposit({ amount: 100_000n, rateBps: RATES.deposit, mode: 'added' });
    const journal = depositJournal({ ...base, idempotencyKey: 'dep-1', quote });
    expect(linesOf(journal)).toEqual({
      'partner_float:CDF': -102_000n,
      'user_available:CDF:user-1': 100_000n,
      'fees_deposit:CDF': 2_000n,
    });
    expect(journal.metadata).toMatchObject({ rateBps: 200, mode: 'added', fee: '2000' });
  });

  it('dépôt, frais déduits : 100 000 payés, 98 000 crédités', () => {
    const quote = quoteDeposit({ amount: 100_000n, rateBps: RATES.deposit, mode: 'deducted' });
    expect(linesOf(depositJournal({ ...base, idempotencyKey: 'dep-2', quote }))).toEqual({
      'partner_float:CDF': -100_000n,
      'user_available:CDF:user-1': 98_000n,
      'fees_deposit:CDF': 2_000n,
    });
  });

  it('retrait, frais ajoutés : 51 000 débités, 50 000 envoyés', () => {
    const quote = quoteWithdrawal({ amount: 50_000n, rateBps: RATES.withdrawal, mode: 'added' });
    expect(linesOf(withdrawalJournal({ ...base, idempotencyKey: 'wd-1', quote }))).toEqual({
      'user_available:CDF:user-1': -51_000n,
      'fees_withdrawal:CDF': 1_000n,
      'partner_float:CDF': 50_000n,
    });
  });

  it('retrait, frais déduits : 50 000 débités, 49 000 envoyés', () => {
    const quote = quoteWithdrawal({ amount: 50_000n, rateBps: RATES.withdrawal, mode: 'deducted' });
    expect(linesOf(withdrawalJournal({ ...base, idempotencyKey: 'wd-2', quote }))).toEqual({
      'user_available:CDF:user-1': -50_000n,
      'fees_withdrawal:CDF': 1_000n,
      'partner_float:CDF': 49_000n,
    });
  });

  it('blocage puis fin du blocage, sans frais', () => {
    expect(linesOf(lockJournal({ ...base, idempotencyKey: 'lock-1', amount: 100_000n }))).toEqual({
      'user_available:CDF:user-1': -100_000n,
      'user_locked:CDF:user-1': 100_000n,
    });
    expect(linesOf(unlockJournal({ ...base, idempotencyKey: 'unlock-1', amount: 100_000n }))).toEqual({
      'user_locked:CDF:user-1': -100_000n,
      'user_available:CDF:user-1': 100_000n,
    });
  });

  it('déblocage d’urgence de 100 000 : 5 000 de frais, 95 000 rendus au disponible', () => {
    const quote = quoteEmergencyUnlock({ amount: 100_000n, rateBps: RATES.emergency });
    expect(linesOf(emergencyUnlockJournal({ ...base, idempotencyKey: 'urg-1', quote }))).toEqual({
      'user_locked:CDF:user-1': -100_000n,
      'fees_emergency:CDF': 5_000n,
      'user_available:CDF:user-1': 95_000n,
    });
  });

  it('achat du chien : 1 000 FC du disponible vers shop_revenue', () => {
    expect(linesOf(purchaseJournal({ ...base, idempotencyKey: 'shop-1', price: 1_000n }))).toEqual({
      'user_available:CDF:user-1': -1_000n,
      'shop_revenue:CDF': 1_000n,
    });
  });

  it('omet la ligne de frais quand les frais sont nuls', () => {
    const quote = quoteDeposit({ amount: 24n, rateBps: RATES.deposit, mode: 'added' });
    expect(depositJournal({ ...base, idempotencyKey: 'dep-3', quote }).lines).toHaveLength(2);
  });

  it('l’écriture inverse annule exactement le journal d’origine', () => {
    const original = purchaseJournal({ ...base, idempotencyKey: 'shop-2', price: 1_500n });
    const reversal = reversalJournal({ id: 'journal-42', lines: original.lines }, { idempotencyKey: 'rev-1' });
    expect(reversal).toMatchObject({ kind: 'REVERSAL', reversesId: 'journal-42' });
    for (const line of reversal.lines) {
      expect(line.amount).toBe(-(linesOf(original)[line.key] ?? 0n));
    }
  });
});

describe('aucune opération ne déséquilibre le ledger', () => {
  /**
   * Générateur pseudo-aléatoire déterministe (mulberry32) : la suite est rejouable.
   *
   * @param {number} seed
   */
  function random(seed) {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('500 opérations au hasard : sommes nulles, joueurs jamais négatifs, rapprochement juste', () => {
    const next = random(20261209);
    const amount = () => BigInt(1 + Math.floor(next() * 200_000));
    /** @type {Map<string, bigint>} */
    const balances = new Map();
    const balance = (/** @type {string} */ key) => balances.get(key) ?? 0n;
    const users = ['u1', 'u2', 'u3'];
    let posted = 0;

    for (let step = 0; step < 500; step += 1) {
      const userId = users[Math.floor(next() * users.length)];
      const mode = next() < 0.5 ? 'added' : 'deducted';
      const ctx = { userId, currency: 'CDF', idempotencyKey: `op-${step}` };
      const available = balance(`user_available:CDF:${userId}`);
      const locked = balance(`user_locked:CDF:${userId}`);
      const choice = Math.floor(next() * 6);
      let journal = null;
      if (choice === 0) {
        journal = depositJournal({ ...ctx, quote: quoteDeposit({ amount: amount(), rateBps: 200, mode }) });
      } else if (choice === 1) {
        const max = maxWithdrawal(available, 200, mode);
        if (max > 0n) {
          const wanted = BigInt(1 + Math.floor(next() * Number(max)));
          journal = withdrawalJournal({ ...ctx, quote: quoteWithdrawal({ amount: wanted, rateBps: 200, mode }) });
        }
      } else if (choice === 2 && available > 0n) {
        journal = lockJournal({ ...ctx, amount: available / 2n || available });
      } else if (choice === 3 && locked > 0n) {
        journal = unlockJournal({ ...ctx, amount: locked });
      } else if (choice === 4 && locked > 0n) {
        journal = emergencyUnlockJournal({ ...ctx, quote: quoteEmergencyUnlock({ amount: locked, rateBps: 500 }) });
      } else if (choice === 5 && available >= 1_000n) {
        journal = purchaseJournal({ ...ctx, price: 1_000n });
      }
      if (!journal) continue;

      expect(journal.lines.reduce((sum, line) => sum + line.amount, 0n)).toBe(0n);
      for (const line of journal.lines) balances.set(line.key, balance(line.key) + line.amount);
      posted += 1;

      for (const [key, value] of balances) {
        const kind = /** @type {string} */ (key.split(':')[0]).toUpperCase();
        if (!allowsNegative(kind)) expect(value, key).toBeGreaterThanOrEqual(0n);
      }
      const total = [...balances.values()].reduce((sum, value) => sum + value, 0n);
      expect(total).toBe(0n);
    }

    // Rapprochement : l'argent chez le partenaire = soldes des joueurs + revenus d'Îlot
    const held = -balance('partner_float:CDF');
    const others = [...balances].filter(([key]) => key !== 'partner_float:CDF');
    expect(held).toBe(others.reduce((sum, [, value]) => sum + value, 0n));
    expect(posted).toBeGreaterThan(200);
  });
});

describe('retrait en deux temps', () => {
  it('mise de côté puis règlement valent un retrait direct', () => {
    for (const mode of /** @type {const} */ (['added', 'deducted'])) {
      const quote = quoteWithdrawal({ amount: 50_000n, rateBps: RATES.withdrawal, mode });
      const hold = withdrawalHoldJournal({ ...base, idempotencyKey: `hold-${mode}`, quote });
      const settle = withdrawalSettleJournal({ ...base, idempotencyKey: `settle-${mode}`, quote });
      /** @type {Record<string, bigint>} */
      const combined = {};
      for (const line of [...hold.lines, ...settle.lines]) {
        combined[line.key] = (combined[line.key] ?? 0n) + line.amount;
      }
      const direct = linesOf(withdrawalJournal({ ...base, idempotencyKey: `direct-${mode}`, quote }));
      expect(Object.fromEntries(Object.entries(combined).filter(([, amount]) => amount !== 0n))).toEqual(direct);
      expect(hold.metadata).toMatchObject({ step: 'hold' });
      expect(settle.metadata).toMatchObject({ step: 'settle' });
    }
  });

  it('la mise de côté retire le montant débité du disponible', () => {
    const quote = quoteWithdrawal({ amount: 50_000n, rateBps: RATES.withdrawal, mode: 'added' });
    expect(linesOf(withdrawalHoldJournal({ ...base, idempotencyKey: 'hold', quote }))).toEqual({
      'user_available:CDF:user-1': -51_000n,
      'in_transit:CDF': 51_000n,
    });
  });
});

describe('compte en dollars payé en francs (position de change)', () => {
  const usd = { userId: USER, currency: 'USD' };

  it('dépôt de 10 $ payé 29 070 FC : chaque monnaie reste à zéro', () => {
    const quote = quoteDeposit({ amount: 1_000n, rateBps: RATES.deposit, mode: 'added' });
    const journal = depositJournal({
      ...usd,
      idempotencyKey: 'dep-fx',
      quote,
      exchange: { currency: 'CDF', amount: 29_070n },
    });
    expect(linesOf(journal)).toEqual({
      'partner_float:CDF': -29_070n,
      'fx_position:CDF': 29_070n,
      'fx_position:USD': -1_020n,
      'user_available:USD:user-1': 1_000n,
      'fees_deposit:USD': 20n,
    });
    expect(journal.metadata).toMatchObject({ payCurrency: 'CDF', payAmount: '29070' });
    expect(allowsNegative('FX_POSITION')).toBe(true);
  });

  it('retrait de 50 $ envoyé en francs : la position de change fournit les francs', () => {
    const quote = quoteWithdrawal({ amount: 5_000n, rateBps: RATES.withdrawal, mode: 'added' });
    const journal = withdrawalSettleJournal({
      ...usd,
      idempotencyKey: 'settle-fx',
      quote,
      exchange: { currency: 'CDF', amount: 142_500n },
    });
    expect(linesOf(journal)).toEqual({
      'in_transit:USD': -5_100n,
      'fees_withdrawal:USD': 100n,
      'fx_position:USD': 5_000n,
      'fx_position:CDF': -142_500n,
      'partner_float:CDF': 142_500n,
    });
  });

  it('sans conversion (même monnaie), rien ne passe par la position de change', () => {
    const quote = quoteDeposit({ amount: 1_000n, rateBps: RATES.deposit, mode: 'added' });
    const journal = depositJournal({
      ...usd,
      idempotencyKey: 'dep-usd',
      quote,
      exchange: { currency: 'USD', amount: 1_020n },
    });
    expect(Object.keys(linesOf(journal))).not.toContain('fx_position:USD');
  });
});
