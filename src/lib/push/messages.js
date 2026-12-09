import { fillTemplate } from '../email.js';
import { formatMoney } from '../money-format.js';

// Texte d'une notification, dans la langue du joueur, au moment de l'envoi.

/**
 * @param {{ kind: string, data: unknown }} notification
 * @param {{ title: string, messages: Record<string, string> }} copy traductions `push`
 * @param {(amount: bigint) => string} money
 * @returns {{ title: string, body: string, url: string, tag: string }}
 */
export function notificationMessage({ kind, data }, copy, money) {
  const values = /** @type {Record<string, unknown>} */ (data && typeof data === 'object' ? data : {});
  const amount = typeof values.amount === 'string' ? money(BigInt(values.amount)) : '';
  const fee = typeof values.fee === 'string' ? money(BigInt(values.fee)) : '';
  const template = copy.messages[kind];
  if (!template) throw new Error(`no push message for ${kind}`);
  const paymentId = typeof values.paymentId === 'string' ? values.paymentId : null;
  const lockId = typeof values.lockId === 'string' ? values.lockId : null;
  return {
    title: copy.title,
    body: fillTemplate(template, { amount, fee }),
    url: paymentId ? `/payments/${paymentId}` : kind.startsWith('vault.') ? '/vault' : '/island',
    // Même étiquette : une nouvelle notification du même paiement remplace l'ancienne.
    tag: paymentId ?? lockId ?? kind,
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
