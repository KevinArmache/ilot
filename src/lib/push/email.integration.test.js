import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { createTestProvider } from '../payments/test-provider.js';
import { applyProviderEvent, createDeposit } from '../payments/service.js';
import { deliverNotificationEmails, drainNotificationEmails, MAX_EMAIL_ATTEMPTS } from './email.js';
import { queueNotification } from './queue.js';

// Notifications envoyées par e-mail (`pnpm test:db` sur PGlite), avec un faux envoi.
// Chaque test tourne dans une transaction ANNULÉE.

const provider = createTestProvider('email-integration-test-secret-0123456789');
const SITE = 'https://ilot.example.test';

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @template T
 * @param {(tx: Tx, userId: string, email: string) => Promise<T>} run
 * @param {{ locale?: import('@/i18n/config').Locale, verified?: boolean }} [options]
 * @returns {Promise<T>}
 */
async function withPlayer(run, { locale = 'fr', verified = true } = {}) {
  /** @type {T | undefined} */
  let result;
  try {
    await prisma.$transaction(
      async (tx) => {
        // Une file vide au départ : seules les notifications du test comptent.
        await tx.$executeRaw`UPDATE "notification" SET "emailStatus" = 'SKIPPED' WHERE "emailStatus" = 'PENDING'`;
        const userId = `test-${randomUUID()}`;
        const email = `${userId}@test.ilot.invalid`;
        await tx.user.create({
          data: { id: userId, name: '', email, emailVerified: verified, updatedAt: new Date() },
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
        result = await run(tx, userId, email);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return /** @type {T} */ (result);
}

/**
 * Faux envoi : messages gardés, ou échec choisi.
 *
 * @param {{ fail?: boolean }} [options]
 */
function fakeSend({ fail = false } = {}) {
  /** @type {{ to: string, subject: string, text: string, html?: string }[]} */
  const sent = [];
  /** @type {import('./email.js').Send} */
  const send = async (message) => {
    if (fail) throw new Error('Email provider error: ETIMEDOUT');
    sent.push(message);
  };
  return { sent, send };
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

describe('e-mails des notifications', () => {
  it('un dépôt reçu part une fois par e-mail, avec le montant et le lien du paiement', async () => {
    await withPlayer(async (tx, userId, email) => {
      const payment = await deposit(tx, userId, 10_000n);
      const { sent, send } = fakeSend();

      expect(await deliverNotificationEmails({ db: tx, send, siteUrl: SITE })).toMatchObject({ sent: 1 });
      expect(sent).toHaveLength(1);
      const [message] = sent;
      expect(message.to).toBe(email);
      expect(message.subject).toMatch(/^Dépôt reçu : 10\s000\sFC$/);
      expect(message.text).toContain(`${SITE}/payments/${payment.id}`);
      expect(message.html).toContain(`href="${SITE}/payments/${payment.id}"`);
      expect(message.html).toContain('#ff7a59');

      const notification = await tx.notification.findFirstOrThrow({ where: { userId } });
      expect(notification).toMatchObject({ emailStatus: 'SENT', emailAttempts: 1, emailError: null });
      // Les appareils ont leur propre état : l'e-mail ne les touche pas.
      expect(notification.status).toBe('PENDING');

      expect(await deliverNotificationEmails({ db: tx, send, siteUrl: SITE })).toMatchObject({ sent: 0 });
      expect(sent).toHaveLength(1);
    });
  });

  it('écrit dans la langue du joueur', async () => {
    await withPlayer(
      async (tx, userId) => {
        await queueNotification(tx, {
          userId,
          kind: 'vault.emergency_executed',
          data: { amount: '9000', fee: '1000', currency: 'CDF', lockId: randomUUID() },
        });
        const { sent, send } = fakeSend();
        await deliverNotificationEmails({ db: tx, send, siteUrl: SITE });
        expect(sent[0].subject).toBe('Emergency unlock done');
        expect(sent[0].text).toContain('A fee of');
        expect(sent[0].text).toContain(`${SITE}/vault`);
      },
      { locale: 'en' },
    );
  });

  it('n’écrit jamais à une adresse non confirmée', async () => {
    await withPlayer(
      async (tx, userId) => {
        await deposit(tx, userId, 10_000n);
        const { sent, send } = fakeSend();
        expect(await deliverNotificationEmails({ db: tx, send, siteUrl: SITE })).toMatchObject({ skipped: 1 });
        expect(sent).toHaveLength(0);
        expect(await tx.notification.findFirstOrThrow({ where: { userId } })).toMatchObject({
          emailStatus: 'SKIPPED',
        });
      },
      { verified: false },
    );
  });

  it('n’envoie pas une nouvelle de plus de 48 heures', async () => {
    await withPlayer(async (tx, userId) => {
      await deposit(tx, userId, 10_000n);
      const { sent, send } = fakeSend();
      const later = new Date(Date.now() + 49 * 60 * 60_000);
      expect(await deliverNotificationEmails({ db: tx, send, now: later, siteUrl: SITE })).toMatchObject({
        skipped: 1,
      });
      expect(sent).toHaveLength(0);
    });
  });

  it('réessaie après un échec, puis abandonne au bout de 5 essais', async () => {
    await withPlayer(async (tx, userId) => {
      await deposit(tx, userId, 10_000n);
      const { send } = fakeSend({ fail: true });
      const start = Date.now();
      for (let attempt = 1; attempt < MAX_EMAIL_ATTEMPTS; attempt += 1) {
        // Chaque passe a lieu après l'expiration de la réservation précédente.
        const now = new Date(start + attempt * 6 * 60_000);
        expect(await deliverNotificationEmails({ db: tx, send, now, siteUrl: SITE })).toMatchObject({ retry: 1 });
      }
      // Réservation encore valable : personne d'autre ne la reprend.
      const tooSoon = new Date(start + (MAX_EMAIL_ATTEMPTS - 1) * 6 * 60_000 + 60_000);
      expect(await deliverNotificationEmails({ db: tx, send, now: tooSoon, siteUrl: SITE })).toMatchObject({
        retry: 0,
        failed: 0,
      });
      const last = new Date(start + MAX_EMAIL_ATTEMPTS * 6 * 60_000);
      expect(await deliverNotificationEmails({ db: tx, send, now: last, siteUrl: SITE })).toMatchObject({ failed: 1 });
      expect(await tx.notification.findFirstOrThrow({ where: { userId } })).toMatchObject({
        emailStatus: 'FAILED',
        emailAttempts: MAX_EMAIL_ATTEMPTS,
        emailError: 'Email provider error: ETIMEDOUT',
      });
    });
  });

  it('vide la file par lots et ne fait rien sans envoi possible', async () => {
    await withPlayer(async (tx, userId) => {
      for (let index = 0; index < 5; index += 1) {
        await queueNotification(tx, {
          userId,
          kind: 'withdrawal.failed',
          data: { amount: '5000', currency: 'CDF', paymentId: randomUUID() },
        });
      }
      expect(await drainNotificationEmails({ db: tx, send: null })).toMatchObject({ sent: 0, disabled: true });
      const { sent, send } = fakeSend();
      expect(await drainNotificationEmails({ db: tx, send, limit: 2 })).toMatchObject({ sent: 5, disabled: false });
      expect(sent).toHaveLength(5);
    });
  });
});
