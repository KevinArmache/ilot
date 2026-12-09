import 'server-only';
import { prisma } from '../prisma.js';
import { loadTranslations } from '../../i18n/translations.js';
import { resolveLocale } from '../../i18n/config.js';
import { moneyFormatter, notificationMessage } from './messages.js';
import { createWebPushSender } from './web-push.js';

// Envoi de la file des notifications : chaque notification part vers tous les appareils du
// joueur. Une notification est réservée (claimedAt) avant l'envoi : deux envois simultanés ne
// la prennent jamais tous les deux. Abonnements disparus (404, 410) supprimés au passage.

/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {import('./web-push.js').PushSender} PushSender */

export const MAX_ATTEMPTS = 5;
const CLAIM_MS = 5 * 60_000;
const MAX_SUBSCRIPTION_FAILURES = 10;

/**
 * @param {{ db?: Db, sender?: PushSender | null, limit?: number, now?: Date }} [options]
 * @returns {Promise<{ sent: number, skipped: number, failed: number, retry: number, disabled: boolean }>}
 */
export async function deliverNotifications({
  db = prisma,
  sender = createWebPushSender(),
  limit = 50,
  now = new Date(),
} = {}) {
  const result = { sent: 0, skipped: 0, failed: 0, retry: 0, disabled: !sender };
  if (!sender) return result;
  const staleClaim = new Date(now.getTime() - CLAIM_MS);
  /** @type {{ id: bigint }[]} */
  const claimed = await db.$queryRaw`
    UPDATE "notification" SET "attempts" = "attempts" + 1, "claimedAt" = ${now}
    WHERE "id" IN (
      SELECT "id" FROM "notification"
      WHERE "status" = 'PENDING' AND "attempts" < ${MAX_ATTEMPTS}
        AND ("claimedAt" IS NULL OR "claimedAt" < ${staleClaim})
      ORDER BY "id" LIMIT ${limit}
      FOR UPDATE SKIP LOCKED)
    RETURNING "id"`;

  /** @type {Map<string, import('../money-format.js').CurrencyDisplay | null>} */
  const currencies = new Map();
  for (const { id } of claimed) {
    const notification = await db.notification.findUniqueOrThrow({
      where: { id },
      include: {
        user: { select: { profile: { select: { locale: true } }, pushSubscriptions: true } },
      },
    });
    const subscriptions = notification.user.pushSubscriptions;
    if (!subscriptions.length) {
      await db.notification.update({ where: { id }, data: { status: 'SKIPPED', sentAt: now } });
      result.skipped += 1;
      continue;
    }

    const locale = resolveLocale(notification.user.profile?.locale);
    const data = /** @type {Record<string, unknown>} */ (notification.data ?? {});
    const code = typeof data.currency === 'string' ? data.currency : '';
    if (!currencies.has(code)) {
      currencies.set(
        code,
        await db.currency.findUnique({ where: { code }, select: { code: true, symbol: true, decimals: true } }),
      );
    }
    const currency = currencies.get(code) ?? { code, symbol: code, decimals: 0 };
    const copy = (await loadTranslations(locale)).push;
    const payload = JSON.stringify(notificationMessage(notification, copy, moneyFormatter(currency, locale)));

    let delivered = 0;
    let gone = 0;
    /** @type {string[]} */
    const errors = [];
    for (const subscription of subscriptions) {
      const sent = await sender.send(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload,
      );
      if (sent.ok) {
        delivered += 1;
        await db.pushSubscription.update({
          where: { id: subscription.id },
          data: { lastSuccessAt: now, failures: 0 },
        });
      } else if (sent.gone || subscription.failures + 1 >= MAX_SUBSCRIPTION_FAILURES) {
        gone += 1;
        await db.pushSubscription.deleteMany({ where: { id: subscription.id } });
      } else {
        errors.push(`${sent.status ?? 'error'}: ${sent.message}`);
        await db.pushSubscription.update({ where: { id: subscription.id }, data: { failures: { increment: 1 } } });
      }
    }

    if (delivered > 0) {
      await db.notification.update({ where: { id }, data: { status: 'SENT', delivered, sentAt: now, error: null } });
      result.sent += 1;
    } else if (gone === subscriptions.length) {
      await db.notification.update({ where: { id }, data: { status: 'SKIPPED', sentAt: now } });
      result.skipped += 1;
    } else if (notification.attempts >= MAX_ATTEMPTS) {
      await db.notification.update({
        where: { id },
        data: { status: 'FAILED', error: errors.join('; ').slice(0, 500) },
      });
      result.failed += 1;
    } else {
      // Nouvel essai à la prochaine passe, une fois la réservation expirée.
      await db.notification.update({ where: { id }, data: { error: errors.join('; ').slice(0, 500) } });
      result.retry += 1;
    }
  }
  return result;
}

/**
 * Vide la file par lots (tâches planifiées), dans la limite de `batches` lots.
 *
 * @param {{ db?: Db, sender?: PushSender | null, limit?: number, batches?: number, now?: () => Date }} [options]
 */
export async function drainNotifications({
  db = prisma,
  sender = createWebPushSender(),
  limit = 50,
  batches = 10,
  now = () => new Date(),
} = {}) {
  const total = { sent: 0, skipped: 0, failed: 0, retry: 0, disabled: !sender };
  for (let batch = 0; batch < batches && sender; batch += 1) {
    const result = await deliverNotifications({ db, sender, limit, now: now() });
    total.sent += result.sent;
    total.skipped += result.skipped;
    total.failed += result.failed;
    total.retry += result.retry;
    if (result.sent + result.skipped + result.failed + result.retry < limit) break;
  }
  return total;
}
