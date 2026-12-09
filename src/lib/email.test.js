import { afterEach, describe, expect, it, vi } from 'vitest';
import { devOutbox, fillTemplate, lastEmailTo, sendAccountEmail, sendEmail } from './email.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  devOutbox.length = 0;
});

describe('sendEmail', () => {
  it('garde le message dans la boîte d’envoi hors production', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    expect(lastEmailTo('awa@example.com')).toMatchObject({ subject: 'Bonjour', text: 'Texte' });
  });

  it('envoie par Resend en production quand la clé est fournie', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'Îlot <bonjour@example.com>');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer re_test' });
    expect(JSON.parse(String(init?.body))).toEqual({
      from: 'Îlot <bonjour@example.com>',
      to: ['awa@example.com'],
      subject: 'Bonjour',
      text: 'Texte',
    });
    expect(devOutbox).toHaveLength(0);
  });

  it('signale une erreur du fournisseur', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'bonjour@example.com');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 422 }));
    await expect(sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' })).rejects.toThrow(/HTTP 422/);
  });

  it('n’envoie jamais de vrai e-mail pendant les tests', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'bonjour@example.com');
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lastEmailTo('awa@example.com')).toBeTruthy();
  });

  it('refuse d’envoyer en production tant qu’aucun fournisseur n’est branché', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(sendEmail({ to: 'awa@example.com', subject: 'Bonjour', text: 'Texte' })).rejects.toThrow(
      /not configured/,
    );
    expect(devOutbox).toHaveLength(0);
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
    expect(message?.text).not.toContain('{url}');
  });
});

describe('fillTemplate', () => {
  it('remplace les variables connues et laisse les autres', () => {
    expect(fillTemplate('Lien : {url} ({inconnu})', { url: 'https://ilot.app' })).toBe(
      'Lien : https://ilot.app ({inconnu})',
    );
  });
});
