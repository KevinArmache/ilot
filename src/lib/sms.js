// Envoi des SMS (codes de connexion).
// Le fournisseur SMS ou WhatsApp n'est pas encore choisi (point ouvert n° 4).
// Hors production, chaque message est écrit dans la console et gardé dans une
// boîte d'envoi en mémoire (utilisée par les tests). En production, l'envoi
// échoue tant qu'aucun fournisseur n'est branché : on ne fait jamais semblant d'envoyer.

const OUTBOX_LIMIT = 50;

/** @typedef {{ to: string, body: string, sentAt: Date }} SmsMessage */

const globalForSms = /** @type {typeof globalThis & { __ilotSmsOutbox?: SmsMessage[] }} */ (globalThis);

/** Boîte d'envoi de développement (partagée entre les rechargements à chaud). */
export const devOutbox = (globalForSms.__ilotSmsOutbox ??= []);

/**
 * @param {{ to: string, body: string }} message
 * @returns {Promise<void>}
 */
export async function sendSms({ to, body }) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SMS provider is not configured');
  }
  devOutbox.push({ to, body, sentAt: new Date() });
  if (devOutbox.length > OUTBOX_LIMIT) devOutbox.shift();
  console.info(`[sms:dev] ${to} <- ${body}`);
}

/**
 * Dernier message envoyé à un numéro (développement et tests uniquement).
 *
 * @param {string} to
 * @returns {SmsMessage | undefined}
 */
export function lastSmsTo(to) {
  return devOutbox.findLast((message) => message.to === to);
}

/**
 * Remplace les {variables} d'un texte de traduction.
 *
 * @param {string} template
 * @param {Record<string, string | number>} values
 * @returns {string}
 */
export function fillTemplate(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

/**
 * Envoie le code de connexion à usage unique.
 * La langue du compte n'est pas encore connue à l'inscription : langue par défaut.
 *
 * @param {string} phoneNumber
 * @param {string} code
 * @returns {Promise<void>}
 */
export async function sendOtpSms(phoneNumber, code) {
  // Import dynamique : ce module est aussi lu par le CLI Better Auth, qui n'a pas besoin des traductions.
  const { loadTranslations } = await import('../i18n/translations.js');
  const { defaultLocale } = await import('../i18n/config.js');
  const t = await loadTranslations(defaultLocale);
  await sendSms({ to: phoneNumber, body: fillTemplate(t.sms.otp, { code }) });
}
