import { describe, expect, it } from 'vitest';
import { auth, AUTH_COOKIE_PREFIX } from './auth.js';

// Configuration de Better Auth (sans base de données : on lit les options).
const { options } = auth;

describe('configuration Better Auth', () => {
  it('ferme toute inscription par e-mail', () => {
    expect(options.emailAndPassword?.enabled).toBe(true);
    expect(options.emailAndPassword?.disableSignUp).toBe(true);
    expect(options.disabledPaths).toContain('/sign-up/email');
  });

  it('interdit la connexion par téléphone avec mot de passe (les joueurs n’en ont pas)', () => {
    expect(options.disabledPaths).toEqual(
      expect.arrayContaining([
        '/sign-in/phone-number',
        '/phone-number/request-password-reset',
        '/phone-number/reset-password',
      ]),
    );
  });

  it('charge les plugins téléphone, double authentification et admin', () => {
    const ids = (options.plugins ?? []).map((plugin) => plugin.id);
    expect(ids).toEqual(expect.arrayContaining(['phone-number', 'two-factor', 'admin']));
    // nextCookies doit rester le dernier plugin
    expect(ids.at(-1)).toBe('next-cookies');
  });

  it('utilise un préfixe de cookie propre à Îlot', () => {
    expect(options.advanced?.cookiePrefix).toBe(AUTH_COOKIE_PREFIX);
  });

  it('limite les envois et les vérifications de code', () => {
    const rules = options.rateLimit?.customRules ?? {};
    expect(rules['/phone-number/send-otp']).toMatchObject({ max: 3 });
    expect(rules['/phone-number/verify']).toMatchObject({ max: 5 });
    expect(rules['/sign-in/email']).toMatchObject({ max: 5 });
  });
});
