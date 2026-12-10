import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deposit, rejects, withPlayer } from '@/test/players';
import { AccountCurrencyError, changeAccountCurrency } from './account-currency.js';
import { getBalances, verifyLedger } from './ledger/balances.js';
import { createDeposit } from './payments/service.js';
import { createTestProvider } from './payments/test-provider.js';
import { createLock } from './vault/service.js';

// Changement de monnaie du compte (`pnpm test:db` sur PGlite), dans une transaction annulée.
// Taux de test : 2 000 FC pour 1 $ ; petit palier 10 000 FC = 5 $, grand 100 000 FC = 50 $.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {Tx} tx
 * @param {string} userId
 */
async function state(tx, userId) {
  const [profile, island, events] = await Promise.all([
    tx.playerProfile.findUniqueOrThrow({ where: { userId }, select: { currencyCode: true } }),
    tx.island.findUniqueOrThrow({
      where: { userId },
      select: { currencyCode: true, record: true, smallCount: true, bigCount: true },
    }),
    tx.islandRecordEvent.count({ where: { userId } }),
  ]);
  return { profile: profile.currencyCode, island, events };
}

describe('monnaie du compte', () => {
  it('convertit le solde et le record au taux du jour, dans les deux sens, sans nouvel événement', async () => {
    await withPlayer(30_000n, async (tx, userId) => {
      const before = await state(tx, userId);
      expect(before).toMatchObject({
        profile: 'CDF',
        island: { currencyCode: 'CDF', record: 30_000n, smallCount: 3, bigCount: 0 },
      });

      const toUsd = await changeAccountCurrency({ userId, code: 'USD' }, { db: tx });
      expect(toUsd).toEqual({ changed: true, from: 'CDF', to: 'USD', available: 30_000n, received: 1_500n });
      expect(await getBalances(tx, userId, 'CDF')).toEqual({ available: 0n, locked: 0n, total: 0n });
      expect(await getBalances(tx, userId, 'USD')).toEqual({ available: 1_500n, locked: 0n, total: 1_500n });
      // L'île garde ses paliers ; le changement n'est pas un record (classements du mois).
      expect(await state(tx, userId)).toEqual({
        profile: 'USD',
        island: { currencyCode: 'USD', record: 1_500n, smallCount: 3, bigCount: 0 },
        events: before.events,
      });

      expect(await changeAccountCurrency({ userId, code: 'USD' }, { db: tx })).toEqual({ changed: false });
      await changeAccountCurrency({ userId, code: 'CDF' }, { db: tx });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 30_000n });
      expect(await state(tx, userId)).toMatchObject({
        profile: 'CDF',
        island: { currencyCode: 'CDF', record: 30_000n, smallCount: 3 },
        events: before.events,
      });

      // Chaque monnaie reste à zéro, par la position de change.
      expect(await verifyLedger(tx)).toMatchObject({ ok: true });
      const audits = await tx.auditLog.findMany({
        where: { actorId: userId, action: 'profile.currency.changed' },
        select: { data: true },
      });
      expect(audits).toHaveLength(2);

      // Un nouveau dépôt après le changement relève le record dans la monnaie du compte.
      await deposit(tx, userId, 10_000n);
      expect(await state(tx, userId)).toMatchObject({ island: { record: 40_000n, smallCount: 4 } });
    });
  });

  it('refuse une monnaie qui n’est ni celle du pays ni le dollar', async () => {
    await withPlayer(0n, async (tx, userId) => {
      await expect(changeAccountCurrency({ userId, code: 'XOF' }, { db: tx })).rejects.toMatchObject({
        code: 'not_allowed',
      });
    });
  });

  it('attend la fin d’un blocage du coffre-fort et des paiements en cours', async () => {
    await withPlayer(30_000n, async (tx, userId) => {
      const unlockDate = new Date(Date.now() + 40 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      await createLock({ userId, amount: 10_000n, unlockDate, idempotencyKey: randomUUID() }, { db: tx });
      await expect(changeAccountCurrency({ userId, code: 'USD' }, { db: tx })).rejects.toBeInstanceOf(
        AccountCurrencyError,
      );
      await expect(changeAccountCurrency({ userId, code: 'USD' }, { db: tx })).rejects.toMatchObject({
        code: 'vault',
      });
    });

    await withPlayer(0n, async (tx, userId) => {
      const provider = createTestProvider('account-currency-test-secret-0123456789');
      await createDeposit({ userId, amount: 10_000n, idempotencyKey: randomUUID(), provider }, { db: tx });
      await expect(changeAccountCurrency({ userId, code: 'USD' }, { db: tx })).rejects.toMatchObject({
        code: 'payment',
      });
    });
  });

  it('la base garde le profil et l’île dans la même monnaie, et le record ne baisse que si elle change', async () => {
    await withPlayer(30_000n, async (tx, userId) => {
      await tx.$executeRawUnsafe('SET CONSTRAINTS "island_profile_currency" IMMEDIATE');
      expect(
        await rejects(tx, () => tx.island.update({ where: { userId }, data: { currencyCode: 'USD', record: 1_500n } })),
      ).toMatch(/differs from island currency/);
      expect(await rejects(tx, () => tx.island.update({ where: { userId }, data: { record: 1n } }))).toMatch(
        /never decreases/,
      );
    });
  });
});
