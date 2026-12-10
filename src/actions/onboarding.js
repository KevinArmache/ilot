'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requirePlayer } from '@/lib/dal';
import { canAccessAdmin } from '@/lib/access';
import { getCountries } from '@/lib/countries';
import { parseOnboarding } from '@/lib/onboarding';
import { completeOnboarding } from '@/lib/player';
import { consumeRateLimit } from '@/lib/rate-limit';
import { LOCALE_COOKIE } from '@/i18n/config';
import { getTranslations } from '@/i18n/server';

/**
 * @typedef {object} OnboardingFormState
 * @property {string} [error]
 * @property {Partial<Record<import('@/lib/onboarding').OnboardingField, string>>} [fieldErrors]
 * @property {Record<string, string>} [values] champs à remettre dans le formulaire (jamais le code PIN)
 */

const KEPT_FIELDS = ['countryCode', 'currencyCode', 'locale', 'legalName', 'localNumber'];

/**
 * Premier réglage après l'inscription : pays, monnaie, langue, nom, numéro mobile money, code PIN.
 *
 * @param {OnboardingFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<OnboardingFormState>}
 */
export async function completeOnboardingAction(_previousState, formData) {
  const session = await requirePlayer();
  const t = (await getTranslations()).onboarding;
  const raw = Object.fromEntries(
    ['countryCode', 'currencyCode', 'locale', 'legalName', 'localNumber', 'pin', 'pinConfirmation'].map((name) => [
      name,
      String(formData.get(name) ?? '').slice(0, 200),
    ]),
  );
  const values = Object.fromEntries(KEPT_FIELDS.map((name) => [name, raw[name]]));

  // Le hachage du code PIN est volontairement lent : on limite les envois.
  if (!(await consumeRateLimit('onboardingUser', session.user.id))) return { error: t.errors.tooManyAttempts, values };

  // Un administrateur peut s'inscrire dans un pays encore fermé, pour essayer le jeu.
  const parsed = parseOnboarding(raw, await getCountries(), { allowClosed: canAccessAdmin(session.user) });
  if (!parsed.ok) {
    /** @type {OnboardingFormState['fieldErrors']} */
    const fieldErrors = {};
    for (const [field, problem] of Object.entries(parsed.errors)) {
      const messages = /** @type {Record<string, string>} */ (t.errors[/** @type {keyof typeof t.errors} */ (field)]);
      fieldErrors[/** @type {import('@/lib/onboarding').OnboardingField} */ (field)] =
        messages?.[problem] ?? t.errors.generic;
    }
    return { error: t.errors.generic, fieldErrors, values };
  }

  await completeOnboarding(session.user.id, parsed.data, { headers: await headers() });
  (await cookies()).set(LOCALE_COOKIE, parsed.data.locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  redirect('/island');
}
