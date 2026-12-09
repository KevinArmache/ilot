// Envoi des e-mails de compte (confirmation de l'adresse, nouveau mot de passe).
// - Avec RESEND_API_KEY et EMAIL_FROM : envoi par Resend (API HTTP, offre gratuite).
// - Sinon, hors production : message écrit dans la console et gardé dans une boîte d'envoi
//   en mémoire (utilisée par les tests).
// - Sinon, en production : l'envoi échoue. On ne fait jamais semblant d'envoyer.
// Les tests (NODE_ENV=test) n'envoient jamais de vrai e-mail.
// Pas de 'server-only' ni d'alias '@/' : module chargé par src/lib/auth.js (CLI Better Auth).

const OUTBOX_LIMIT = 50;

/** @typedef {{ to: string, subject: string, text: string, sentAt: Date }} EmailMessage */
/** @typedef {'verifyEmail' | 'resetPassword'} AccountEmailKind */

const globalForEmail = /** @type {typeof globalThis & { __ilotEmailOutbox?: EmailMessage[] }} */ (globalThis);

/** Boîte d'envoi de développement (partagée entre les rechargements à chaud). */
export const devOutbox = (globalForEmail.__ilotEmailOutbox ??= []);

/**
 * @param {{ to: string, subject: string, text: string }} message
 * @param {{ apiKey: string, from: string }} config
 * @returns {Promise<void>}
 */
async function sendWithResend({ to, subject, text }, { apiKey, from }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Email provider error: HTTP ${response.status}`);
}

/**
 * @param {{ to: string, subject: string, text: string }} message
 * @returns {Promise<void>}
 */
export async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (apiKey && from && process.env.NODE_ENV !== 'test') {
    return sendWithResend({ to, subject, text }, { apiKey, from });
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Email provider is not configured');
  }
  devOutbox.push({ to, subject, text, sentAt: new Date() });
  if (devOutbox.length > OUTBOX_LIMIT) devOutbox.shift();
  console.info(`[email:dev] ${to} <- ${subject}\n${text}`);
}

/**
 * Dernier message envoyé à une adresse (développement et tests uniquement).
 *
 * @param {string} to
 * @returns {EmailMessage | undefined}
 */
export function lastEmailTo(to) {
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
 * Langue de l'e-mail : celle de l'interface (cookie) quand l'envoi part d'une requête du site,
 * sinon la langue par défaut (CLI, tests).
 *
 * @returns {Promise<import('../i18n/config.js').Locale>}
 */
async function emailLocale() {
  const { LOCALE_COOKIE, resolveLocale } = await import('../i18n/config.js');
  try {
    const { cookies } = await import('next/headers');
    return resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  } catch {
    return resolveLocale(undefined);
  }
}

/**
 * Envoie un e-mail de compte contenant un lien à usage unique, dans la langue de l'interface.
 *
 * @param {AccountEmailKind} kind
 * @param {string} to
 * @param {string} url
 * @returns {Promise<void>}
 */
export async function sendAccountEmail(kind, to, url) {
  // Import dynamique : ce module est aussi lu par le CLI Better Auth, qui n'a pas besoin des traductions.
  const { loadTranslations } = await import('../i18n/translations.js');
  const t = (await loadTranslations(await emailLocale())).email[kind];
  await sendEmail({ to, subject: t.subject, text: fillTemplate(t.text, { url }) });
}
