import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { createTestProvider } from '../payments/test-provider.js';
import { applyProviderEvent, createDeposit, createWithdrawal } from '../payments/service.js';
import { deliverNotifications, drainNotifications, MAX_ATTEMPTS } from './deliver.js';
import { queueNotification } from './queue.js';
import { hasPushSubscription, isDeviceSubscribed, savePushSubscription, subscriptionSchema } from './subscriptions.js';

// File des notifications et envoi (`pnpm test:db` sur PGlite), avec un faux service d'envoi.
// Chaque test tourne dans une transaction ANNULÉE.

const provider = createTestProvider('push-integration-test-secret-0123456789');

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @template T
 * @param {(tx: Tx, userId: string) => Promise<T>} run
 * @param {{ locale?: import('@/i18n/config').Locale }} [options]
 * @returns {Promise<T>}
 */
async function withPlayer(run, { locale = 'fr' } = {}) {
  /** @type {T | undefined} */
  let result;
  try {
    await prisma.$transaction(
      async (tx) => {
        // Une file vide au départ : seules les notifications du test comptent.
        await tx.$executeRaw`UPDATE "notification" SET "status" = 'SKIPPED' WHERE "status" = 'PENDING'`;
        const userId = `test-${randomUUID()}`;
        await tx.user.create({
          data: { id: userId, name: '', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() },
        });
        await saveOnboarding(
          tx,
          userId,
          {
            countryCode: 'CD',
            currencyCode: 'CDF',
            locale,
            legalName: 'Awa Mbuyi',
            mobileMoneyNumber: '+243812345678',
            pin: '2580',
          },
          await hashPin('2580', process.env.PIN_PEPPER ?? ''),
        );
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

/** Abonnement d'un faux appareil. */
function device() {
  return subscriptionSchema.parse({
    endpoint: `https://push.example.test/${randomUUID()}`,
    keys: { p256dh: `B${'p'.repeat(86)}`, auth: 'a'.repeat(22) },
  });
}

/**
 * Faux service d'envoi : réponse choisie par adresse, messages gardés.
 *
 * @param {Record<string, 'ok' | 'gone' | 'error'>} [behaviour]
 */
function fakeSender(behaviour = {}) {
  /** @type {{ endpoint: string, payload: any }[]} */
  const sent = [];
  return {
    sent,
    /** @type {import('./web-push.js').PushSender['send']} */
    async send(target, payload) {
      const mode = behaviour[target.endpoint] ?? 'ok';
      if (mode === 'ok') {
        sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
        return { ok: true };
      }
      return { ok: false, gone: mode === 'gone', status: mode === 'gone' ? 410 : 500, message: mode };
    },
  };
}

/**
 * Dépôt réussi par le fournisseur de test.
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {bigint} amount
 */
async function deposit(tx, userId, amount) {
  const payment = await createDeposit({ userId, amount, idempotencyKey: randomUUID(), provider }, { db: tx });
  await applyProviderEvent(
    'test',
    {
      eventId: randomUUID(),
      providerRef: payment.providerRef ?? '',
      status: 'succeeded',
      amount: payment.providerAmount,
      currency: payment.currency,
      payload: { test: true },
    },
    { db: tx },
  );
  return payment;
}

describe('abonnements', () => {
  it('un appareil, un abonnement ; il suit le joueur connecté', async () => {
    await withPlayer(async (tx, userId) => {
      const phone = device();
      expect(await hasPushSubscription(userId, { db: tx })).toBe(false);
      await savePushSubscription(userId, phone, { db: tx, userAgent: 'test' });
      await savePushSubscription(userId, phone, { db: tx });
      expect(await tx.pushSubscription.count({ where: { userId } })).toBe(1);
      expect(await isDeviceSubscribed(userId, phone.endpoint, { db: tx })).toBe(true);

      const otherId = `test-${randomUUID()}`;
      await tx.user.create({
        data: { id: otherId, name: '', email: `${otherId}@test.ilot.invalid`, updatedAt: new Date() },
      });
      await savePushSubscription(otherId, phone, { db: tx });
      expect(await hasPushSubscription(userId, { db: tx })).toBe(false);
      expect(await isDeviceSubscribed(otherId, phone.endpoint, { db: tx })).toBe(true);
    });
  });

  it('refuse une adresse non https et des clés mal formées', () => {
    expect(subscriptionSchema.safeParse({ endpoint: 'http://push.example.test/x', keys: device().keys }).success).toBe(
      false,
    );
    expect(
      subscriptionSchema.safeParse({ endpoint: device().endpoint, keys: { p256dh: 'court', auth: 'a'.repeat(22) } })
        .success,
    ).toBe(false);
  });
});

describe('envoi', () => {
  it('un dépôt réussi part vers tous les appareils, dans la langue du joueur', async () => {
    await withPlayer(async (tx, userId) => {
      const [phone, tablet] = [device(), device()];
      await savePushSubscription(userId, phone, { db: tx });
      await savePushSubscription(userId, tablet, { db: tx });
      const payment = await deposit(tx, userId, 10_000n);

      const sender = fakeSender();
      expect(await deliverNotifications({ db: tx, sender })).toMatchObject({ sent: 1, skipped: 0 });
      expect(sender.sent).toHaveLength(2);
      expect(sender.sent[0].payload).toMatchObject({
        title: 'Îlot',
        url: `/payments/${payment.id}`,
        tag: payment.id,
      });
      expect(sender.sent[0].payload.body).toMatch(/^Dépôt reçu : 10\s000\sFC sont arrivés sur ton île\.$/);
      const notification = await tx.notification.findFirstOrThrow({ where: { userId } });
      expect(notification).toMatchObject({ kind: 'deposit.succeeded', status: 'SENT', delivered: 2, attempts: 1 });

      // Rien de plus à envoyer.
      expect(await deliverNotifications({ db: tx, sender })).toMatchObject({ sent: 0 });
      expect(sender.sent).toHaveLength(2);
    });
  });

  it('en anglais pour un joueur anglophone', async () => {
    await withPlayer(
      async (tx, userId) => {
        await savePushSubscription(userId, device(), { db: tx });
        await deposit(tx, userId, 10_000n);
        const sender = fakeSender();
        await deliverNotifications({ db: tx, sender });
        expect(sender.sent[0].payload.body).toMatch(/^Deposit received: 10,000\sFC reached your island\.$/);
      },
      { locale: 'en' },
    );
  });

  it('la tâche de nuit vide la file par lots', async () => {
    await withPlayer(async (tx, userId) => {
      await savePushSubscription(userId, device(), { db: tx });
      for (let index = 0; index < 5; index += 1) {
        await queueNotification(tx, { userId, kind: 'vault.released', data: { amount: 1_000n, currency: 'CDF' } });
      }
      const sender = fakeSender();
      expect(await drainNotifications({ db: tx, sender, limit: 2 })).toMatchObject({ sent: 5, disabled: false });
      expect(sender.sent).toHaveLength(5);
      expect(await drainNotifications({ db: tx, sender: null })).toMatchObject({ sent: 0, disabled: true });
    });
  });

  it('sans appareil : la notification est classée sans envoi', async () => {
    await withPlayer(async (tx, userId) => {
      await deposit(tx, userId, 10_000n);
      expect(await deliverNotifications({ db: tx, sender: fakeSender() })).toMatchObject({ skipped: 1 });
      expect(await tx.notification.findFirstOrThrow({ where: { userId } })).toMatchObject({ status: 'SKIPPED' });
    });
  });

  it('supprime un abonnement disparu, réessaie une erreur passagère puis abandonne', async () => {
    await withPlayer(async (tx, userId) => {
      const [gone, flaky] = [device(), device()];
      await savePushSubscription(userId, gone, { db: tx });
      await savePushSubscription(userId, flaky, { db: tx });
      await queueNotification(tx, { userId, kind: 'vault.released', data: { amount: 5_000n, currency: 'CDF' } });
      const sender = fakeSender({ [gone.endpoint]: 'gone', [flaky.endpoint]: 'error' });

      let now = new Date('2026-12-09T10:00:00Z');
      expect(await deliverNotifications({ db: tx, sender, now })).toMatchObject({ retry: 1 });
      expect(await isDeviceSubscribed(userId, gone.endpoint, { db: tx })).toBe(false);
      expect(await tx.pushSubscription.findUniqueOrThrow({ where: { endpoint: flaky.endpoint } })).toMatchObject({
        failures: 1,
      });

      // Réservée pendant 5 minutes : une autre passe ne la reprend pas.
      expect(await deliverNotifications({ db: tx, sender, now: new Date(now.getTime() + 60_000) })).toMatchObject({
        retry: 0,
      });
      for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt += 1) {
        now = new Date(now.getTime() + 6 * 60_000);
        await deliverNotifications({ db: tx, sender, now });
      }
      const notification = await tx.notification.findFirstOrThrow({ where: { userId } });
      expect(notification).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS, delivered: 0 });
      expect(notification.error).toMatch(/500/);
    });
  });

  it('un retrait échoué et une fin de blocage sont annoncés', async () => {
    await withPlayer(async (tx, userId) => {
      await savePushSubscription(userId, device(), { db: tx });
      await deposit(tx, userId, 20_000n);
      const withdrawal = await createWithdrawal(
        { userId, amount: 5_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      await applyProviderEvent(
        'test',
        {
          eventId: randomUUID(),
          providerRef: withdrawal.providerRef ?? '',
          status: 'failed',
          amount: withdrawal.providerAmount,
          currency: withdrawal.currency,
          payload: { test: true },
        },
        { db: tx },
      );
      const sender = fakeSender();
      await deliverNotifications({ db: tx, sender });
      const bodies = sender.sent.map((message) => message.payload.body);
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toMatch(/^Ton retrait n’a pas abouti : 5\s100\sFC sont revenus sur ton solde\.$/);
    });
  });

  it('sans clés VAPID, rien ne part et la file reste intacte', async () => {
    await withPlayer(async (tx, userId) => {
      await savePushSubscription(userId, device(), { db: tx });
      await deposit(tx, userId, 10_000n);
      expect(await deliverNotifications({ db: tx, sender: null })).toMatchObject({ disabled: true, sent: 0 });
      expect(await tx.notification.findFirstOrThrow({ where: { userId } })).toMatchObject({
        status: 'PENDING',
        attempts: 0,
      });
    });
  });
});
