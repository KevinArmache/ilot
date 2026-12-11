import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  devOutbox,
  emailConfigured,
  fillTemplate,
  lastEmailTo,
  sendAccountEmail,
  sendEmail,
  smtpOptions,
} from './email.js';

// Nodemailer simulé : aucun test ne se connecte à un vrai serveur SMTP.
const sendMail = vi.fn();
const createTransport = vi.fn(() => ({ sendMail }));
vi.mock('nodemailer', () => ({ createTransport }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  sendMail.mockReset();
  createTransport.mockClear();
  delete (/** @type {any} */ (globalThis).__ilotSmtp);
  devOutbox.length = 0;
});

/** Production avec un serveur SMTP configuré. */
function stubSmtp() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('SMTP_HOST', 'smtp.example.com');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_USER', 'bonjour@example.com');
  vi.stubEnv('SMTP_PASSWORD', 'mot-de-passe-smtp');
  vi.stubEnv('EMAIL_FROM', 'Îlot <bonjour@example.com>');
}

describe('sendEmail', () => {
  it('garde le message dans la boîte d’envoi hors production', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    expect(lastEmailTo('awa@example.com')).toMatchObject({ subject: 'Bonjour', text: 'Texte' });
  });

  it('envoie par SMTP (Nodemailer) en production quand le serveur est configuré', async () => {
    stubSmtp();
    sendMail.mockResolvedValue({ messageId: '<1@example.com>' });
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: 'bonjour@example.com', pass: 'mot-de-passe-smtp' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith({
      from: 'Îlot <bonjour@example.com>',
      to: 'awa@example.com',
      subject: 'Bonjour',
      text: 'Texte',
    });
    expect(devOutbox).toHaveLength(0);
  });

  it('réutilise la même connexion SMTP d’un envoi à l’autre', async () => {
    stubSmtp();
    sendMail.mockResolvedValue({});
    await sendEmail({ to: 'awa@example.com', subject: 'Un', text: 'Texte' });
    await sendEmail({ to: 'koffi@example.com', subject: 'Deux', text: 'Texte' });
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('signale une erreur du serveur SMTP sans en recopier le détail', async () => {
    stubSmtp();
    sendMail.mockRejectedValue(Object.assign(new Error('535 auth failed for mot-de-passe-smtp'), { code: 'EAUTH' }));
    const failure = sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    await expect(failure).rejects.toThrow('Email provider error: EAUTH');
    await expect(failure).rejects.not.toThrow(/mot-de-passe/);
  });

  it('n’envoie jamais de vrai e-mail pendant les tests', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('EMAIL_FROM', 'bonjour@example.com');
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    expect(createTransport).not.toHaveBeenCalled();
    expect(lastEmailTo('awa@example.com')).toBeTruthy();
  });

  it('refuse d’envoyer en production tant qu’aucun serveur n’est branché', async () => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' })).rejects.toThrow(
      /not configured/,
    );
    expect(devOutbox).toHaveLength(0);
  });
});

describe('smtpOptions', () => {
  it('chiffre dès la connexion sur le port 465, exige STARTTLS sinon', () => {
    expect(smtpOptions({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465' })).toMatchObject({
      port: 465,
      secure: true,
      requireTLS: false,
      auth: undefined,
    });
    expect(smtpOptions({ SMTP_HOST: 'smtp.example.com' })).toMatchObject({
      port: 587,
      secure: false,
      requireTLS: true,
    });
  });

  it('retire les espaces du mot de passe d’application Gmail, pas des autres serveurs', () => {
    const gmail = smtpOptions({
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '465',
      SMTP_USER: 'ilot.app@gmail.com',
      SMTP_PASSWORD: 'abcd efgh ijkl mnop',
    });
    expect(gmail.auth).toEqual({ user: 'ilot.app@gmail.com', pass: 'abcdefghijklmnop' });
    const other = smtpOptions({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u', SMTP_PASSWORD: 'a b' });
    expect(other.auth).toEqual({ user: 'u', pass: 'a b' });
  });
});

describe('sendAccountEmail', () => {
  it.each(['verifyEmail', 'resetPassword'])('met le lien dans le texte traduit (%s)', async (kind) => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const url = 'http://localhost:3000/api/auth/verify-email?token=abc';
    await sendAccountEmail(/** @type {import('./email.js').AccountEmailKind} */ (kind), 'koffi@example.com', url);
    const message = lastEmailTo('koffi@example.com');
    expect(message?.subject).toBeTruthy();
    expect(message?.text).toContain(url);
    expect(message?.text).not.toMatch(/{w+}/);
    // Version mise en page : le lien est dans le bouton corail, avec l'esperluette échappée.
    expect(message?.html).toContain(`href="${url}"`);
    expect(message?.html).toContain('#ff7a59');
  });

  it('joint la version mise en page à l’envoi SMTP', async () => {
    stubSmtp();
    sendMail.mockResolvedValue({});
    await sendAccountEmail('resetPassword', 'koffi@example.com', 'https://ilot.example/reset-password?token=x');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'koffi@example.com', html: expect.stringContaining('<!DOCTYPE html>') }),
    );
  });
});

describe('emailConfigured', () => {
  it('exige un serveur SMTP en production, jamais ailleurs', () => {
    expect(emailConfigured({ NODE_ENV: 'production' })).toBe(false);
    expect(emailConfigured({ NODE_ENV: 'production', SMTP_HOST: 'smtp.gmail.com', EMAIL_FROM: 'a@b.c' })).toBe(true);
    expect(emailConfigured({ NODE_ENV: 'development' })).toBe(true);
  });
});

describe('fillTemplate', () => {
  it('remplace les variables connues et laisse les autres', () => {
    expect(fillTemplate('Lien : {url} ({inconnu})', { url: 'https://ilot.app' })).toBe(
      'Lien : https://ilot.app ({inconnu})',
    );
  });
});
