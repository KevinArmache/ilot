import { describe, expect, it } from 'vitest';
import { auth, AUTH_COOKIE_PREFIX } from './auth.js';

// Configuration de Better Auth (sans base de données : on lit les options).
const { options } = auth;

describe('configuration Better Auth', () => {
  it('ouvre l’inscription par e-mail et mot de passe, avec adresse confirmée', () => {
    expect(options.emailAndPassword).toMatchObject({
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 10,
    });
    expect(options.emailAndPassword).not.toHaveProperty('disableSignUp', true);
    expect(options.disabledPaths ?? []).not.toContain('/sign-up/email');
  });

  it('ferme les sessions ouvertes quand le mot de passe est réinitialisé', () => {
    expect(options.emailAndPassword?.revokeSessionsOnPasswordReset).toBe(true);
  });

  it('envoie le lien de confirmation à l’inscription', () => {
    expect(options.emailVerification).toMatchObject({ sendOnSignUp: true, autoSignInAfterVerification: true });
    expect(options.emailVerification?.sendVerificationEmail).toBeTypeOf('function');
  });

  it('ne charge plus la connexion par téléphone', () => {
    const ids = (options.plugins ?? []).map((plugin) => plugin.id);
    expect(ids).not.toContain('phone-number');
    expect(ids).toEqual(expect.arrayContaining(['two-factor', 'admin']));
    // nextCookies doit rester le dernier plugin
    expect(ids.at(-1)).toBe('next-cookies');
  });

  it('utilise un préfixe de cookie propre à Îlot', () => {
    expect(options.advanced?.cookiePrefix).toBe(AUTH_COOKIE_PREFIX);
  });

  it('limite les inscriptions, connexions et envois d’e-mails', () => {
    const rules = options.rateLimit?.customRules ?? {};
    expect(rules['/sign-up/email']).toMatchObject({ max: 5 });
    expect(rules['/sign-in/email']).toMatchObject({ max: 5 });
    expect(rules['/request-password-reset']).toMatchObject({ max: 3 });
    expect(rules['/send-verification-email']).toMatchObject({ max: 3 });
  });
});
