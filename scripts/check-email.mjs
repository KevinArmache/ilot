// Vérifie les réglages SMTP du fichier .env : connexion et identifiants, puis, si une adresse
// est donnée, envoi d'un e-mail de test à cette adresse.
// Usage : pnpm email:check            (connexion seulement, rien n'est envoyé)
//         pnpm email:check moi@exemple.com
// Le mot de passe SMTP n'est jamais affiché.
import { existsSync, readFileSync } from 'node:fs';
import { createTransport } from 'nodemailer';
import { smtpOptions } from '../src/lib/email.js';
import { renderEmail } from '../src/lib/email-template.js';
import { getSiteUrl } from '../src/lib/site.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM } = process.env;
const missing = Object.entries({ SMTP_HOST, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM })
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length > 0) {
  console.error(`À renseigner dans .env : ${missing.join(', ')}`);
  process.exit(1);
}

const to = process.argv[2];
if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  console.error(`Adresse de test invalide : ${to}`);
  process.exit(1);
}

const options = smtpOptions(process.env);
const transport = createTransport(options);

const HINTS = {
  EAUTH:
    'identifiant ou mot de passe refusé. Avec Gmail : SMTP_USER est l’adresse Gmail complète et SMTP_PASSWORD un mot de passe d’application (validation en deux étapes activée), pas le mot de passe du compte.',
  ECONNREFUSED: 'connexion refusée : vérifie SMTP_HOST et SMTP_PORT (465 ou 587).',
  ECONNECTION: 'connexion impossible : vérifie SMTP_HOST et SMTP_PORT (465 ou 587).',
  ENOTFOUND: 'serveur introuvable : vérifie SMTP_HOST.',
  EDNS: 'serveur introuvable : vérifie SMTP_HOST.',
  ETIMEDOUT: 'pas de réponse du serveur : vérifie SMTP_HOST, SMTP_PORT et le pare-feu.',
  ESOCKET: 'échec du chiffrement : avec le port 465 le TLS commence dès la connexion, avec 587 après (STARTTLS).',
};

/**
 * Code d'erreur le plus parlant : Nodemailer range les refus de connexion sous ESOCKET,
 * la cause réseau (ECONNREFUSED…) est dans le message ou dans les tentatives (IPv4 et IPv6).
 *
 * @param {any} error
 */
function explain(error) {
  const network = error?.errors?.[0]?.code ?? String(error?.message ?? '').match(/\bE[A-Z]{4,}\b/)?.[0];
  const code = network in HINTS ? network : (error?.code ?? 'inconnu');
  return `${code} : ${HINTS[/** @type {keyof typeof HINTS} */ (code)] ?? 'voir la documentation du fournisseur.'}`;
}

try {
  await transport.verify();
  console.info(`Connexion SMTP réussie (${options.host}:${options.port}, compte ${SMTP_USER}).`);
} catch (error) {
  console.error(`Connexion SMTP refusée, ${explain(error)}`);
  process.exit(1);
}

if (to) {
  try {
    // Même mise en page que les vrais e-mails : on voit le rendu dans la messagerie.
    const { html, text } = renderEmail({
      lang: 'fr',
      siteUrl: getSiteUrl(),
      preheader: 'L’envoi depuis Îlot fonctionne.',
      title: 'E-mail de test',
      paragraphs: ['Cet e-mail confirme que l’envoi depuis Îlot fonctionne. Aucune action n’est demandée.'],
      highlight: { label: 'Exemple de montant', value: '10 000 FC' },
      action: { label: 'Ouvrir Îlot', url: `${getSiteUrl()}/` },
      // Textes communs des vrais e-mails (lien de secours, spams, pied de message).
      layout: JSON.parse(readFileSync('src/i18n/translations/fr.json', 'utf8')).email.layout,
    });
    const info = await transport.sendMail({ from: EMAIL_FROM, to, subject: 'Îlot : e-mail de test', text, html });
    console.info(`E-mail de test envoyé à ${to} (${info.messageId}).`);
  } catch (error) {
    console.error(`Envoi refusé, ${explain(error)}`);
    process.exit(1);
  }
}

transport.close();
