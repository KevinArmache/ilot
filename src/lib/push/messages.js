import { fillTemplate } from '../email.js';
import { formatMoney } from '../money-format.js';

// Texte d'une notification (appareils et e-mail), dans la langue du joueur, au moment de l'envoi.

/**
 * Valeurs d'une notification : montants mis en forme, lien vers l'écran concerné.
 *
 * @param {{ kind: string, data: unknown }} notification
 * @param {(amount: bigint) => string} money
 */
function notificationValues({ kind, data }, money) {
  const values = /** @type {Record<string, unknown>} */ (data && typeof data === 'object' ? data : {});
  const paymentId = typeof values.paymentId === 'string' ? values.paymentId : null;
  const lockId = typeof values.lockId === 'string' ? values.lockId : null;
  return {
    amount: typeof values.amount === 'string' ? money(BigInt(values.amount)) : '',
    fee: typeof values.fee === 'string' ? money(BigInt(values.fee)) : '',
    path: paymentId ? `/payments/${paymentId}` : kind.startsWith('vault.') ? '/vault' : '/island',
    tag: paymentId ?? lockId ?? kind,
  };
}

/**
 * @param {{ kind: string, data: unknown }} notification
 * @param {{ title: string, messages: Record<string, string> }} copy traductions `push`
 * @param {(amount: bigint) => string} money
 * @returns {{ title: string, body: string, url: string, tag: string }}
 */
export function notificationMessage({ kind, data }, copy, money) {
  const template = copy.messages[kind];
  if (!template) throw new Error(`no push message for ${kind}`);
  const { amount, fee, path, tag } = notificationValues({ kind, data }, money);
  return {
    title: copy.title,
    body: fillTemplate(template, { amount, fee }),
    url: path,
    // Même étiquette : une nouvelle notification du même paiement remplace l'ancienne.
    tag,
  };
}

/**
 * @typedef {object} NotificationEmailCopy une entrée de `email.notifications`
 * @property {string} subject
 * @property {string} title
 * @property {string} intro
 * @property {string} label
 * @property {string} button
 */

/**
 * Contenu de l'e-mail d'une notification, ou null si le type n'a pas d'e-mail.
 *
 * @param {{ kind: string, data: unknown }} notification
 * @param {Record<string, NotificationEmailCopy>} copy traductions `email.notifications`
 * @param {(amount: bigint) => string} money
 * @returns {{ subject: string, preheader: string, title: string, paragraphs: string[],
 *   highlight: { label: string, value: string } | null, button: string, path: string } | null}
 */
export function notificationEmail({ kind, data }, copy, money) {
  const t = Object.hasOwn(copy, kind) ? copy[kind] : null;
  if (!t) return null;
  const { amount, fee, path } = notificationValues({ kind, data }, money);
  const intro = fillTemplate(t.intro, { amount, fee });
  return {
    subject: fillTemplate(t.subject, { amount, fee }),
    preheader: intro,
    title: t.title,
    paragraphs: [intro],
    highlight: amount ? { label: t.label, value: amount } : null,
    button: t.button,
    path,
  };
}

/**
 * Fabrique `money` pour une monnaie et une langue.
 *
 * @param {import('../money-format.js').CurrencyDisplay} currency
 * @param {import('../../i18n/config.js').Locale} locale
 */
export function moneyFormatter(currency, locale) {
  return (/** @type {bigint} */ amount) => formatMoney(amount, currency, locale);
}
