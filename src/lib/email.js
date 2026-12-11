// Envoi des e-mails (confirmation de l'adresse, nouveau mot de passe, dépôts, retraits,
// coffre-fort), mis en page par src/lib/email-template.js, avec leur version texte.
// - Avec SMTP_HOST et EMAIL_FROM : envoi par Nodemailer, sur le serveur SMTP de la boîte
//   d'envoi (port 465 chiffré dès la connexion, sinon STARTTLS obligatoire).
// - Sinon, hors production : message écrit dans la console et gardé dans une boîte d'envoi
//   en mémoire (utilisée par les tests).
// - Sinon, en production : l'envoi échoue. On ne fait jamais semblant d'envoyer.
// Les tests (NODE_ENV=test) n'envoient jamais de vrai e-mail.
// Pas de 'server-only' ni d'alias '@/' : module chargé par src/lib/auth.js (CLI Better Auth).

const OUTBOX_LIMIT = 50;

/** @typedef {{ to: string, subject: string, text: string, html?: string, sentAt: Date }} EmailMessage */
/** @typedef {'verifyEmail' | 'resetPassword'} AccountEmailKind */

const globalForEmail =
  /** @type {typeof globalThis & { __ilotEmailOutbox?: EmailMessage[], __ilotSmtp?: Promise<import('nodemailer').Transporter> }} */ (
    globalThis
  );

/** Boîte d'envoi de développement (partagée entre les rechargements à chaud). */
export const devOutbox = (globalForEmail.__ilotEmailOutbox ??= []);

/**
 * Réglages SMTP lus dans l'environnement.
 *
 * @param {Record<string, string | undefined>} env
 */
export function smtpOptions(env) {
  const port = Number(env.SMTP_PORT || 587);
  let pass = env.SMTP_PASSWORD ?? '';
  // Gmail affiche le mot de passe d'application en 4 groupes de 4 lettres : les espaces copiés
  // avec lui ne font pas partie du mot de passe.
  if (env.SMTP_HOST?.toLowerCase() === 'smtp.gmail.com') pass = pass.replace(/\s+/g, '');
  return {
    host: env.SMTP_HOST,
    port,
    // 465 : TLS dès la connexion ; 587 et les autres : STARTTLS exigé, jamais en clair.
    secure: port === 465,
    requireTLS: port !== 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  };
}

/**
 * Connexion SMTP, créée au premier envoi et réutilisée ensuite.
 *
 * @returns {Promise<import('nodemailer').Transporter>}
 */
function smtpTransport() {
  globalForEmail.__ilotSmtp ??= import('nodemailer').then(({ createTransport }) =>
    createTransport(smtpOptions(process.env)),
  );
  return globalForEmail.__ilotSmtp;
}

/**
 * Vrai si un envoi peut aboutir : serveur SMTP réglé, ou boîte d'envoi hors production.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function emailConfigured(env = process.env) {
  return Boolean(env.SMTP_HOST && env.EMAIL_FROM) || env.NODE_ENV !== 'production';
}

/**
 * @param {{ to: string, subject: string, text: string, html?: string }} message
 * @returns {Promise<void>}
 */
export async function sendEmail({ to, subject, text, html }) {
  const from = process.env.EMAIL_FROM;
  if (process.env.SMTP_HOST && from && process.env.NODE_ENV !== 'test') {
    const transport = await smtpTransport();
    try {
      await transport.sendMail({ from, to, subject, text, ...(html ? { html } : {}) });
    } catch (error) {
      // Message court : jamais le mot de passe SMTP ni le contenu de l'e-mail dans les journaux.
      throw new Error(
        `Email provider error: ${error instanceof Error && 'code' in error ? error.code : 'send failed'}`,
      );
    }
    return;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Email provider is not configured');
  }
  devOutbox.push({ to, subject, text, ...(html ? { html } : {}), sentAt: new Date() });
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
  const [{ loadTranslations }, { renderEmail }, { getSiteUrl }] = await Promise.all([
    import('../i18n/translations.js'),
    import('./email-template.js'),
    import('./site.js'),
  ]);
  const locale = await emailLocale();
  const { email } = await loadTranslations(locale);
  const t = email[kind];
  const { html, text } = renderEmail({
    lang: locale,
    siteUrl: getSiteUrl(),
    preheader: t.preheader,
    title: t.title,
    paragraphs: [t.intro],
    action: { label: t.button, url },
    note: t.note,
    layout: email.layout,
  });
  await sendEmail({ to, subject: t.subject, text, html });
}
