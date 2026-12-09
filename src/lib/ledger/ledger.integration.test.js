import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { maxWithdrawal, quoteDeposit, quoteEmergencyUnlock, quoteWithdrawal } from '../rules/fees.js';
import { addSetting, getFeeConfig, getHouseLevels, getSetting } from '../settings.js';
import { ACCOUNT_KINDS, platformAccount, userAccount } from './accounts.js';
import { buildJournal, hashJournal, JOURNAL_KINDS } from './journal.js';
import {
  depositJournal,
  emergencyUnlockJournal,
  lockJournal,
  purchaseJournal,
  withdrawalJournal,
} from './operations.js';
import { IdempotencyConflictError, InsufficientFundsError, postJournal, reverseJournal } from './post.js';
import { getBalances, verifyLedger } from './balances.js';

// Ledger contre la base Neon du .env (`pnpm test:integration`).
// Les écritures ne s'effacent jamais : chaque test tourne dans une transaction ANNULÉE à la fin,
// rien n'est enregistré. Monnaie XTS : code ISO 4217 réservé aux tests.

const CURRENCY = 'XTS';
const KEY_PREFIX = `test:${randomUUID()}`;

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * Exécute `run` dans une transaction toujours annulée, avec un joueur de test créé dedans.
 *
 * @template T
 * @param {(tx: Tx, userId: string) => Promise<T>} run
 * @returns {Promise<T>}
 */
async function inRollback(run) {
  /** @type {T | undefined} */
  let result;
  try {
    await prisma.$transaction(
      async (tx) => {
        const userId = `test-${randomUUID()}`;
        await tx.user.create({
          data: { id: userId, name: 'Joueur test', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() },
        });
        result = await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return /** @type {T} */ (result);
}

let sequence = 0;
const key = (/** @type {string} */ name) => `${KEY_PREFIX}:${name}:${(sequence += 1)}`;

afterAll(async () => {
  // Rien ne doit rester : toutes les transactions ont été annulées.
  const left = await prisma.ledgerJournal.count({ where: { idempotencyKey: { startsWith: KEY_PREFIX } } });
  await prisma.$disconnect();
  expect(left).toBe(0);
});

describe('réglages', () => {
  it('donne les frais de départ : 2 %, 2 %, 5 %, frais ajoutés', async () => {
    expect(await getFeeConfig()).toEqual({ depositBps: 200, withdrawalBps: 200, emergencyBps: 500, mode: 'added' });
    expect(await getHouseLevels()).toEqual(['cabin', 'house', 'villa', 'building', 'tower', 'skyscraper']);
  });

  it('garde l’historique : une nouvelle valeur ne s’applique qu’à partir de sa date', async () => {
    await inRollback(async (tx) => {
      const now = new Date();
      const later = new Date(now.getTime() + 24 * 3600 * 1000);
      await addSetting(tx, { key: 'fees.deposit.rateBps', value: 150, validFrom: later, note: 'test' });
      expect(await getSetting('fees.deposit.rateBps', { db: tx, at: now })).toBe(200);
      expect(await getSetting('fees.deposit.rateBps', { db: tx, at: new Date(later.getTime() + 1) })).toBe(150);
    });
  });

  it('refuse de modifier un réglage enregistré', async () => {
    await expect(
      inRollback((tx) => tx.$executeRaw`UPDATE "setting" SET "value" = '300' WHERE "key" = 'fees.deposit.rateBps'`),
    ).rejects.toThrow(/immutable/);
  });
});

describe('dépôt et idempotence', () => {
  it('crédite le joueur, garde les frais et le taux appliqué', async () => {
    await inRollback(async (tx, userId) => {
      const fees = await getFeeConfig({ db: tx });
      const quote = quoteDeposit({ amount: 100_000n, rateBps: fees.depositBps, mode: fees.mode });
      const journal = depositJournal({ userId, currency: CURRENCY, idempotencyKey: key('dep'), quote });
      const { journalId, replayed } = await postJournal(tx, journal);
      expect(replayed).toBe(false);

      expect(await getBalances(tx, userId, CURRENCY)).toEqual({ available: 100_000n, locked: 0n, total: 100_000n });
      const stored = await tx.ledgerJournal.findUniqueOrThrow({ where: { id: journalId } });
      expect(stored.metadata).toMatchObject({ rateBps: 200, mode: 'added', fee: '2000' });
      const float = await tx.ledgerAccount.findUniqueOrThrow({ where: { key: `partner_float:${CURRENCY}` } });
      expect(float.balance).toBe(-102_000n);
    });
  });

  it('le même dépôt reçu deux fois ne crédite qu’une fois', async () => {
    await inRollback(async (tx, userId) => {
      const quote = quoteDeposit({ amount: 50_000n, rateBps: 200, mode: 'added' });
      const journal = depositJournal({ userId, currency: CURRENCY, idempotencyKey: key('webhook'), quote });
      const first = await postJournal(tx, journal);
      const second = await postJournal(tx, journal);
      expect(second).toEqual({ journalId: first.journalId, replayed: true });
      expect((await getBalances(tx, userId, CURRENCY)).available).toBe(50_000n);
    });
  });

  it('refuse une clé déjà utilisée pour un autre montant', async () => {
    await expect(
      inRollback(async (tx, userId) => {
        const idempotencyKey = key('webhook');
        const first = quoteDeposit({ amount: 50_000n, rateBps: 200, mode: 'added' });
        const second = quoteDeposit({ amount: 60_000n, rateBps: 200, mode: 'added' });
        await postJournal(tx, depositJournal({ userId, currency: CURRENCY, idempotencyKey, quote: first }));
        await postJournal(tx, depositJournal({ userId, currency: CURRENCY, idempotencyKey, quote: second }));
      }),
    ).rejects.toThrow(IdempotencyConflictError);
  });
});

describe('soldes', () => {
  it('refuse un retrait plus grand que le disponible', async () => {
    await expect(
      inRollback(async (tx, userId) => {
        const deposit = quoteDeposit({ amount: 10_000n, rateBps: 200, mode: 'added' });
        await postJournal(
          tx,
          depositJournal({ userId, currency: CURRENCY, idempotencyKey: key('dep'), quote: deposit }),
        );
        // 10 000 envoyés + 200 de frais = 10 200 > 10 000
        const withdrawal = quoteWithdrawal({ amount: 10_000n, rateBps: 200, mode: 'added' });
        await postJournal(
          tx,
          withdrawalJournal({ userId, currency: CURRENCY, idempotencyKey: key('wd'), quote: withdrawal }),
        );
      }),
    ).rejects.toThrow(InsufficientFundsError);
  });

  it('parcours complet : dépôt, blocage, urgence, achat, retrait total, ledger juste', async () => {
    await inRollback(async (tx, userId) => {
      const ctx = { userId, currency: CURRENCY };
      const post = (/** @type {import('./journal.js').Journal} */ journal) => postJournal(tx, journal);

      await post(
        depositJournal({
          ...ctx,
          idempotencyKey: key('dep'),
          quote: quoteDeposit({ amount: 200_000n, rateBps: 200, mode: 'added' }),
        }),
      );
      await post(lockJournal({ ...ctx, idempotencyKey: key('lock'), amount: 100_000n }));
      expect(await getBalances(tx, userId, CURRENCY)).toEqual({
        available: 100_000n,
        locked: 100_000n,
        total: 200_000n,
      });

      await post(
        emergencyUnlockJournal({
          ...ctx,
          idempotencyKey: key('urgent'),
          quote: quoteEmergencyUnlock({ amount: 100_000n, rateBps: 500 }),
        }),
      );
      expect(await getBalances(tx, userId, CURRENCY)).toEqual({ available: 195_000n, locked: 0n, total: 195_000n });

      await post(purchaseJournal({ ...ctx, idempotencyKey: key('shop'), price: 1_000n }));
      const available = (await getBalances(tx, userId, CURRENCY)).available;
      const amount = maxWithdrawal(available, 200, 'added');
      await post(
        withdrawalJournal({
          ...ctx,
          idempotencyKey: key('wd'),
          quote: quoteWithdrawal({ amount, rateBps: 200, mode: 'added' }),
        }),
      );
      const after = await getBalances(tx, userId, CURRENCY);
      expect(after.available).toBeGreaterThanOrEqual(0n);
      expect(after.available).toBeLessThan(3n);

      const fees = await tx.ledgerAccount.findMany({
        where: { currency: CURRENCY, userId: null },
        select: { key: true, balance: true },
      });
      const balanceOf = (/** @type {string} */ k) => fees.find((row) => row.key === k)?.balance;
      expect(balanceOf(`fees_deposit:${CURRENCY}`)).toBe(4_000n);
      expect(balanceOf(`fees_emergency:${CURRENCY}`)).toBe(5_000n);
      expect(balanceOf(`shop_revenue:${CURRENCY}`)).toBe(1_000n);
      expect(await verifyLedger(tx)).toEqual({ ok: true, drift: [], unbalanced: [] });
    });
  });
});

describe('écritures inverses', () => {
  it('annule un achat une seule fois, et jamais une annulation', async () => {
    await inRollback(async (tx, userId) => {
      const ctx = { userId, currency: CURRENCY };
      await postJournal(
        tx,
        depositJournal({
          ...ctx,
          idempotencyKey: key('dep'),
          quote: quoteDeposit({ amount: 5_000n, rateBps: 200, mode: 'added' }),
        }),
      );
      const purchase = await postJournal(tx, purchaseJournal({ ...ctx, idempotencyKey: key('shop'), price: 1_000n }));
      const reversal = await reverseJournal(tx, purchase.journalId, { idempotencyKey: key('refund') });
      expect((await getBalances(tx, userId, CURRENCY)).available).toBe(5_000n);

      await expect(reverseJournal(tx, reversal.journalId, { idempotencyKey: key('refund') })).rejects.toThrow(
        /cannot be reversed/,
      );
    });
    await expect(
      inRollback(async (tx, userId) => {
        const ctx = { userId, currency: CURRENCY };
        await postJournal(
          tx,
          depositJournal({
            ...ctx,
            idempotencyKey: key('dep'),
            quote: quoteDeposit({ amount: 5_000n, rateBps: 200, mode: 'added' }),
          }),
        );
        const purchase = await postJournal(tx, purchaseJournal({ ...ctx, idempotencyKey: key('shop'), price: 1_000n }));
        await reverseJournal(tx, purchase.journalId, { idempotencyKey: key('refund') });
        await reverseJournal(tx, purchase.journalId, { idempotencyKey: key('refund') });
      }),
    ).rejects.toThrow(/already been reversed/);
  });
});

describe('garde-fous de la base (même si le code se trompe)', () => {
  it('refuse un journal déséquilibré qui aurait échappé au contrôle du code', async () => {
    await expect(
      inRollback(async (tx, userId) => {
        const valid = buildJournal({
          kind: JOURNAL_KINDS.ADJUSTMENT,
          idempotencyKey: key('adj'),
          lines: [
            { account: platformAccount(ACCOUNT_KINDS.PARTNER_FLOAT, CURRENCY), amount: -100n },
            { account: userAccount(ACCOUNT_KINDS.USER_AVAILABLE, CURRENCY, userId), amount: 100n },
          ],
        });
        // Journal forgé : une ligne modifiée à la main, sans repasser par buildJournal
        const lines = [valid.lines[0], { ...valid.lines[1], amount: valid.lines[1].amount + 1n }];
        const forged = { ...valid, lines, payloadHash: hashJournal({ ...valid, lines }) };
        await postJournal(tx, forged);
      }),
    ).rejects.toThrow(/unbalanced/);
  });

  it('refuse de modifier ou d’effacer une écriture, et d’écrire un solde à la main', async () => {
    /** @param {(tx: Tx, userId: string, journalId: string) => Promise<unknown>} attack */
    const afterDeposit = (attack) =>
      inRollback(async (tx, userId) => {
        const { journalId } = await postJournal(
          tx,
          depositJournal({
            userId,
            currency: CURRENCY,
            idempotencyKey: key('dep'),
            quote: quoteDeposit({ amount: 1_000n, rateBps: 200, mode: 'added' }),
          }),
        );
        return attack(tx, userId, journalId);
      });

    await expect(
      afterDeposit(
        (tx, _userId, journalId) =>
          tx.$executeRaw`UPDATE "ledgerEntry" SET "amount" = "amount" * 2 WHERE "journalId" = ${journalId}`,
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      afterDeposit((tx, _userId, journalId) => tx.$executeRaw`DELETE FROM "ledgerJournal" WHERE "id" = ${journalId}`),
    ).rejects.toThrow(/immutable/);
    await expect(
      afterDeposit(
        (tx, userId) => tx.$executeRaw`UPDATE "ledgerAccount" SET "balance" = 1000000 WHERE "userId" = ${userId}`,
      ),
    ).rejects.toThrow(/only changes through ledger entries/);
  });
});
