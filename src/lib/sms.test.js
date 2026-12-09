import { afterEach, describe, expect, it, vi } from 'vitest';
import { devOutbox, fillTemplate, lastSmsTo, sendOtpSms, sendSms } from './sms.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  devOutbox.length = 0;
});

describe('sendSms', () => {
  it('garde le message dans la boîte d’envoi hors production', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await sendSms({ to: '+243812345678', body: 'Bonjour' });
    expect(lastSmsTo('+243812345678')?.body).toBe('Bonjour');
  });

  it('refuse d’envoyer en production tant qu’aucun fournisseur n’est branché', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(sendSms({ to: '+243812345678', body: 'Bonjour' })).rejects.toThrow(/not configured/);
    expect(devOutbox).toHaveLength(0);
  });
});

describe('sendOtpSms', () => {
  it('envoie le code dans le texte traduit', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await sendOtpSms('+2250701020304', '482913');
    const message = lastSmsTo('+2250701020304');
    expect(message?.body).toContain('482913');
    expect(message?.body).not.toContain('{code}');
  });
});

describe('fillTemplate', () => {
  it('remplace les variables connues et laisse les autres', () => {
    expect(fillTemplate('Code {code}, {unknown}', { code: 12 })).toBe('Code 12, {unknown}');
  });
});
