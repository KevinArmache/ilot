'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { APIError } from 'better-auth/api';
import { auth } from '@/lib/auth';
import { consumeRateLimit } from '@/lib/rate-limit';
import { clientIp } from '@/lib/request';
import { safeReturnPath } from '@/lib/return-path';
import { fillTemplate } from '@/lib/email';
import { getTranslations } from '@/i18n/server';

// Comptes joueurs : inscription, connexion, mot de passe oublié, déconnexion.
// Les limites de Better Auth ne s'appliquent pas aux appels serveur `auth.api.*` :
// chaque action limite donc elle-même les essais (Upstash) avant d'appeler Better Auth.

/**
 * `hint` : ligne mise en avant sous le message (où chercher l'e-mail qui vient de partir).
 *
 * @typedef {{ error?: string, done?: string, hint?: string, values?: Record<string, string> }} AccountFormState
 */

// Mêmes bornes que `emailAndPassword` dans src/lib/auth.js.
const PASSWORD_MIN = 10;
const PASSWORD_MAX = 128;

const email = z.email().max(254);
const password = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

/**
 * @param {FormData} formData
 * @param {string} name
 */
function text(formData, name) {
  return String(formData.get(name) ?? '');
}

/** @param {FormData} formData */
function emailOf(formData) {
  return text(formData, 'email').trim().toLowerCase();
}

/**
 * @param {unknown} error
 * @returns {string | undefined}
 */
function apiErrorCode(error) {
  if (!(error instanceof APIError)) return undefined;
  const body = /** @type {{ code?: unknown } | undefined} */ (error.body);
  return typeof body?.code === 'string' ? body.code : 'UNKNOWN';
}

/**
 * Inscription. La réponse est la même que l'adresse soit libre ou déjà prise (Better Auth,
 * `requireEmailVerification`) : on ne révèle jamais quelles adresses ont un compte.
 *
 * @param {AccountFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<AccountFormState>}
 */
export async function signUpAction(_previousState, formData) {
  const t = (await getTranslations()).account;
  const values = { email: emailOf(formData) };
  if (!email.safeParse(values.email).success) return { error: t.errors.invalidEmail, values };
  if (!password.safeParse(text(formData, 'password')).success) return { error: t.errors.passwordLength, values };
  if (text(formData, 'password') !== text(formData, 'passwordConfirmation')) {
    return { error: t.errors.passwordMismatch, values };
  }

  const requestHeaders = await headers();
  if (!(await consumeRateLimit('signUpIp', clientIp(requestHeaders)))) {
    return { error: t.errors.tooManyAttempts, values };
  }
  try {
    // Le nom complet est demandé au premier réglage (/onboarding), après la confirmation de l'adresse.
    await auth.api.signUpEmail({
      body: { name: '', email: values.email, password: text(formData, 'password'), callbackURL: '/onboarding' },
      headers: requestHeaders,
    });
  } catch (error) {
    const code = apiErrorCode(error);
    if (code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG')
      return { error: t.errors.passwordLength, values };
    if (code === 'INVALID_EMAIL') return { error: t.errors.invalidEmail, values };
    if (code) return { error: t.errors.unavailable, values };
    throw error;
  }
  return { done: fillTemplate(t.signUp.done, { email: values.email }), hint: t.spamHint };
}

/**
 * Connexion. Une adresse non confirmée reçoit un nouveau lien (`sendOnSignIn`).
 *
 * @param {AccountFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<AccountFormState>}
 */
export async function signInAction(_previousState, formData) {
  const t = (await getTranslations()).account;
  const values = { email: emailOf(formData) };
  const secret = text(formData, 'password');
  if (!email.safeParse(values.email).success || !secret || secret.length > PASSWORD_MAX) {
    return { error: t.errors.invalidCredentials, values };
  }

  const requestHeaders = await headers();
  const allowed =
    (await consumeRateLimit('signInIp', clientIp(requestHeaders))) &&
    (await consumeRateLimit('signInEmail', values.email));
  if (!allowed) return { error: t.errors.tooManyAttempts, values };

  let result;
  try {
    result = await auth.api.signInEmail({ body: { email: values.email, password: secret }, headers: requestHeaders });
  } catch (error) {
    const code = apiErrorCode(error);
    if (code === 'EMAIL_NOT_VERIFIED') return { error: t.errors.notVerified, hint: t.spamHint, values };
    if (code === 'BANNED_USER') return { error: t.errors.banned, values };
    if (code) return { error: t.errors.invalidCredentials, values };
    throw error;
  }
  // La double authentification n'est proposée qu'aux administrateurs (J9), sur leur propre écran.
  if (result && 'twoFactorRedirect' in result && result.twoFactorRedirect) {
    return { error: t.errors.twoFactor, values };
  }
  // Retour vers un lien d'ami ouvert avant la connexion, sinon vers l'île.
  redirect(safeReturnPath(text(formData, 'next')) ?? '/island');
}

/**
 * Mot de passe oublié : même message que l'adresse ait un compte ou non.
 *
 * @param {AccountFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<AccountFormState>}
 */
export async function forgotPasswordAction(_previousState, formData) {
  const t = (await getTranslations()).account;
  const values = { email: emailOf(formData) };
  if (!email.safeParse(values.email).success) return { error: t.errors.invalidEmail, values };

  const requestHeaders = await headers();
  const allowed =
    (await consumeRateLimit('passwordResetIp', clientIp(requestHeaders))) &&
    (await consumeRateLimit('passwordResetEmail', values.email));
  if (!allowed) return { error: t.errors.tooManyAttempts, values };

  try {
    await auth.api.requestPasswordReset({
      body: { email: values.email, redirectTo: '/reset-password' },
      headers: requestHeaders,
    });
  } catch (error) {
    if (apiErrorCode(error)) return { error: t.errors.unavailable, values };
    throw error;
  }
  return { done: t.forgotPassword.done, hint: t.spamHint };
}

/**
 * Nouveau mot de passe (lien reçu par e-mail). Better Auth ferme alors toutes les sessions.
 *
 * @param {AccountFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<AccountFormState>}
 */
export async function resetPasswordAction(_previousState, formData) {
  const t = (await getTranslations()).account;
  const token = text(formData, 'token');
  const newPassword = text(formData, 'password');
  if (!token || token.length > 256) return { error: t.resetPassword.invalidLink };
  if (!password.safeParse(newPassword).success) return { error: t.errors.passwordLength };
  if (newPassword !== text(formData, 'passwordConfirmation')) return { error: t.errors.passwordMismatch };

  const requestHeaders = await headers();
  if (!(await consumeRateLimit('passwordResetIp', clientIp(requestHeaders)))) {
    return { error: t.errors.tooManyAttempts };
  }
  try {
    await auth.api.resetPassword({ body: { token, newPassword }, headers: requestHeaders });
  } catch (error) {
    const code = apiErrorCode(error);
    if (code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG') return { error: t.errors.passwordLength };
    if (code) return { error: t.resetPassword.invalidLink };
    throw error;
  }
  redirect('/sign-in?reset=1');
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect('/');
}
