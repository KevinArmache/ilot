import 'server-only';
import { prisma } from '../prisma.js';
import { loadTranslations } from '../../i18n/translations.js';
import { resolveLocale } from '../../i18n/config.js';
import { emailConfigured, sendEmail } from '../email.js';
import { renderEmail } from '../email-template.js';
import { getSiteUrl } from '../site.js';
import { moneyFormatter, notificationEmail } from './messages.js';

// Envoi par e-mail de la file des notifications (dépôt reçu, retrait envoyé ou revenu, coffre-fort
// ouvert), à l'adresse du compte. Indépendant des appareils : un joueur sans notifications sur
// son téléphone reçoit quand même l'e-mail. Même réservation que l'envoi aux appareils
// (emailClaimedAt) : deux envois simultanés ne prennent jamais la même notification.

/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {(message: { to: string, subject: string, text: string, html?: string }) => Promise<void>} Send */

export const MAX_EMAIL_ATTEMPTS = 5;
const CLAIM_MS = 5 * 60_000;
// Au-delà, l'e-mail n'a plus de sens (envoi bloqué longtemps, serveur SMTP réglé plus tard).
const MAX_AGE_MS = 48 * 60 * 60_000;

/**
 * @param {{ db?: Db, send?: Send | null, limit?: number, now?: Date, siteUrl?: string }} [options]
 * @returns {Promise<{ sent: number, skipped: number, failed: number, retry: number, disabled: boolean }>}
 */
export async function deliverNotificationEmails({
  db = prisma,
  send = emailConfigured() ? sendEmail : null,
  limit = 20,
  now = new Date(),
  siteUrl = getSiteUrl(),
} = {}) {
  const result = { sent: 0, skipped: 0, failed: 0, retry: 0, disabled: !send };
  if (!send) return result;
  const staleClaim = new Date(now.getTime() - CLAIM_MS);
  /** @type {{ id: bigint }[]} */
  const claimed = await db.$queryRaw`
    UPDATE "notification" SET "emailAttempts" = "emailAttempts" + 1, "emailClaimedAt" = ${now}
    WHERE "id" IN (
      SELECT "id" FROM "notification"
      WHERE "emailStatus" = 'PENDING' AND "emailAttempts" < ${MAX_EMAIL_ATTEMPTS}
        AND ("emailClaimedAt" IS NULL OR "emailClaimedAt" < ${staleClaim})
      ORDER BY "id" LIMIT ${limit}
      FOR UPDATE SKIP LOCKED)
    RETURNING "id"`;

  /** @type {Map<string, import('../money-format.js').CurrencyDisplay | null>} */
  const currencies = new Map();
  for (const { id } of claimed) {
    const notification = await db.notification.findUniqueOrThrow({
      where: { id },
      include: { user: { select: { email: true, emailVerified: true, profile: { select: { locale: true } } } } },
    });
    const { user } = notification;
    const locale = resolveLocale(user.profile?.locale);
    const data = /** @type {Record<string, unknown>} */ (notification.data ?? {});
    const code = typeof data.currency === 'string' ? data.currency : '';
    if (!currencies.has(code)) {
      currencies.set(
        code,
        await db.currency.findUnique({ where: { code }, select: { code: true, symbol: true, decimals: true } }),
      );
    }
    const currency = currencies.get(code) ?? { code, symbol: code, decimals: 0 };
    const { email: copy } = await loadTranslations(locale);
    const content = notificationEmail(notification, copy.notifications, moneyFormatter(currency, locale));

    // Adresse jamais confirmée, type sans e-mail ou nouvelle trop ancienne : rien n'est envoyé.
    const tooOld = now.getTime() - notification.createdAt.getTime() > MAX_AGE_MS;
    if (!content || !user.emailVerified || !user.email || tooOld) {
      await db.notification.update({ where: { id }, data: { emailStatus: 'SKIPPED', emailSentAt: now } });
      result.skipped += 1;
      continue;
    }

    const { html, text } = renderEmail({
      lang: locale,
      siteUrl,
      preheader: content.preheader,
      title: content.title,
      paragraphs: content.paragraphs,
      highlight: content.highlight,
      action: { label: content.button, url: `${siteUrl}${content.path}` },
      layout: copy.layout,
    });
    try {
      await send({ to: user.email, subject: content.subject, text, html });
      await db.notification.update({
        where: { id },
        data: { emailStatus: 'SENT', emailSentAt: now, emailError: null },
      });
      result.sent += 1;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      if (notification.emailAttempts >= MAX_EMAIL_ATTEMPTS) {
        await db.notification.update({ where: { id }, data: { emailStatus: 'FAILED', emailError: message } });
        result.failed += 1;
      } else {
        // Nouvel essai à la prochaine passe, une fois la réservation expirée.
        await db.notification.update({ where: { id }, data: { emailError: message } });
        result.retry += 1;
      }
    }
  }
  return result;
}

/**
 * Vide la file des e-mails par lots (tâches planifiées), dans la limite de `batches` lots.
 *
 * @param {{ db?: Db, send?: Send | null, limit?: number, batches?: number, now?: () => Date }} [options]
 */
export async function drainNotificationEmails({
  db = prisma,
  send = emailConfigured() ? sendEmail : null,
  limit = 20,
  batches = 10,
  now = () => new Date(),
} = {}) {
  const total = { sent: 0, skipped: 0, failed: 0, retry: 0, disabled: !send };
  for (let batch = 0; batch < batches && send; batch += 1) {
    const result = await deliverNotificationEmails({ db, send, limit, now: now() });
    total.sent += result.sent;
    total.skipped += result.skipped;
    total.failed += result.failed;
    total.retry += result.retry;
    if (result.sent + result.skipped + result.failed + result.retry < limit) break;
  }
  return total;
}
