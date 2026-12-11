// Mise en page des e-mails d'Îlot (module pur) : mêmes couleurs, même bouton corail en pilule
// et mêmes cartes arrondies que le site. HTML en tableaux et styles en ligne, seuls compris par
// toutes les messageries (Gmail, Outlook, Apple Mail) ; version texte jointe à chaque envoi.
// Pas d'alias '@/' : module chargé par src/lib/email.js, lui-même lu par le CLI Better Auth.

/** Couleurs du design system (src/app/globals.css). */
const COLORS = {
  lagoon: '#0b6e75',
  lagoonDeep: '#073b4c',
  foam: '#f3fbf9',
  sand: '#f6e7c8',
  coral: '#ff7a59',
  ink: '#0d2a33',
  mist: '#4f6b74',
  line: '#cfe3e1',
  alert: '#c0392b',
};

// Geist n'existe pas dans les messageries : police système la plus proche.
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * @typedef {object} EmailContent
 * @property {string} lang code de langue (fr, en)
 * @property {string} siteUrl adresse du site, sans slash final
 * @property {string} preheader aperçu affiché par la messagerie après l'objet
 * @property {string} title
 * @property {string[]} paragraphs
 * @property {{ label: string, value: string, tone?: 'default' | 'alert' } | null} [highlight] montant mis en avant
 * @property {{ label: string, url: string } | null} [action] bouton principal
 * @property {string | null} [note] petite ligne sous le bouton (délai d'un lien, « ignore ce message »)
 * @property {{ linkHelp: string, spamHint: string, footer: string }} layout textes communs
 */

/**
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Lien absolu en http(s) seulement, jamais javascript: ou autre.
 *
 * @param {string} url
 * @returns {string}
 */
function safeUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new RangeError('email links must be http(s)');
  return parsed.toString();
}

/**
 * @param {EmailContent} content
 * @returns {{ html: string, text: string }}
 */
export function renderEmail(content) {
  const { lang, siteUrl, preheader, title, paragraphs, highlight = null, action = null, note = null, layout } = content;
  const home = safeUrl(`${siteUrl}/`);
  const actionUrl = action ? safeUrl(action.url) : null;
  const text = (/** @type {string} */ value) => escapeHtml(value).replaceAll('\n', '<br>');

  const highlightHtml = highlight
    ? `<tr><td style="padding:8px 0 4px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.sand};border-radius:12px;">
          <tr><td style="padding:16px 20px;">
            <div style="font-size:13px;line-height:1.4;color:${COLORS.mist};">${text(highlight.label)}</div>
            <div style="margin-top:4px;font-size:26px;line-height:1.2;font-weight:700;color:${highlight.tone === 'alert' ? COLORS.alert : COLORS.lagoonDeep};">${text(highlight.value)}</div>
          </td></tr>
        </table>
      </td></tr>`
    : '';

  const actionHtml =
    action && actionUrl
      ? `<tr><td style="padding:24px 0 8px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="border-radius:999px;background:${COLORS.coral};">
            <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:15px 32px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:999px;">${text(action.label)}</a>
          </td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:8px 0 0;font-size:12px;line-height:1.6;color:${COLORS.mist};">
        ${text(layout.linkHelp)}<br>
        <a href="${escapeHtml(actionUrl)}" style="color:${COLORS.lagoon};word-break:break-all;">${escapeHtml(actionUrl)}</a>
      </td></tr>`
      : '';

  const noteHtml = note
    ? `<tr><td style="padding:16px 0 0;font-size:13px;line-height:1.6;color:${COLORS.mist};">${text(note)}</td></tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.foam};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${COLORS.foam};">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.foam};font-family:${FONT};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;">
        <a href="${escapeHtml(home)}" style="text-decoration:none;">
          <img src="${escapeHtml(safeUrl(`${siteUrl}/email-logo.png`))}" width="48" height="48" alt="" style="display:inline-block;vertical-align:middle;border:0;outline:none;">
          <span style="vertical-align:middle;margin-left:8px;font-size:26px;line-height:48px;font-weight:700;letter-spacing:-0.3px;color:${COLORS.lagoonDeep};">Îlot</span>
        </a>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid ${COLORS.line};border-radius:20px;padding:32px 28px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="color:${COLORS.ink};font-size:16px;line-height:1.6;">
          <tr><td style="padding:0 0 12px;font-size:22px;line-height:1.3;font-weight:700;color:${COLORS.lagoonDeep};">${text(title)}</td></tr>
          ${paragraphs.map((paragraph) => `<tr><td style="padding:0 0 12px;">${text(paragraph)}</td></tr>`).join('\n          ')}
          ${highlightHtml}
          ${actionHtml}
          ${noteHtml}
        </table>
      </td></tr>
      <tr><td style="padding:20px 8px 0;font-size:12px;line-height:1.6;color:${COLORS.mist};text-align:center;">
        <p style="margin:0 0 12px;">${text(layout.spamHint)}</p>
        ${text(layout.footer)}<br>
        <a href="${escapeHtml(home)}" style="color:${COLORS.lagoon};">${escapeHtml(new URL(home).host)}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  // Version texte : le lien d'action vient en premier, avant le site en pied de message.
  const colon = lang === 'fr' ? ' : ' : ': ';
  const plain = [
    title,
    ...paragraphs,
    highlight ? `${highlight.label}${colon}${highlight.value}` : null,
    action && actionUrl ? `${action.label}${colon}\n${actionUrl}` : null,
    note,
    layout.spamHint,
    `${layout.footer}\n${home}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { html, text: plain };
}
