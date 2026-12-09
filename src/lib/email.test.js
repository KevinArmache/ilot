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

  it('refuse d’envoyer en production tant qu’aucun fournisseur n’est branché', async () => {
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
