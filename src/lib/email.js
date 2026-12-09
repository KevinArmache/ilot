// Envoi des e-mails de compte (confirmation de l'adresse, nouveau mot de passe).
// Le fournisseur d'e-mails n'est pas encore choisi. Hors production, chaque message est
// écrit dans la console et gardé dans une boîte d'envoi en mémoire (utilisée par les tests).
// En production, l'envoi échoue tant qu'aucun fournisseur n'est branché : on ne fait
// jamais semblant d'envoyer.
// Pas de 'server-only' ni d'alias '@/' : module chargé par src/lib/auth.js (CLI Better Auth).

const OUTBOX_LIMIT = 50;

/** @typedef {{ to: string, subject: string, text: string, sentAt: Date }} EmailMessage */
/** @typedef {'verifyEmail' | 'resetPassword'} AccountEmailKind */

const globalForEmail = /** @type {typeof globalThis & { __ilotEmailOutbox?: EmailMessage[] }} */ (globalThis);

/** Boîte d'envoi de développement (partagée entre les rechargements à chaud). */
export const devOutbox = (globalForEmail.__ilotEmailOutbox ??= []);

/**
 * @param {{ to: string, subject: string, text: string }} message
 * @returns {Promise<void>}
 */
export async function sendEmail({ to, subject, text }) {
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
 * Envoie un e-mail de compte contenant un lien à usage unique.
 * La langue du compte n'est pas encore enregistrée : langue par défaut.
 *
 * @param {AccountEmailKind} kind
 * @param {string} to
 * @param {string} url
 * @returns {Promise<void>}
 */
export async function sendAccountEmail(kind, to, url) {
  // Import dynamique : ce module est aussi lu par le CLI Better Auth, qui n'a pas besoin des traductions.
  const { loadTranslations } = await import('../i18n/translations.js');
  const { defaultLocale } = await import('../i18n/config.js');
  const t = (await loadTranslations(defaultLocale)).email[kind];
  await sendEmail({ to, subject: t.subject, text: fillTemplate(t.text, { url }) });
}
