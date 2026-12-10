'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { requireProfile } from '@/lib/dal';
import { AccountCurrencyError, changeAccountCurrency } from '@/lib/account-currency';
import { fillTemplate } from '@/lib/email';
import { parseLegalName, parseMobileNumber } from '@/lib/onboarding';
import { ProfileDetailsError, updateProfileDetails } from '@/lib/player';
import { checkUserPin } from '@/lib/player-pin';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Réglages du profil changés par le joueur lui-même dans « Mon compte ». Nom, numéro mobile
// money et monnaie du compte touchent à l'argent : le code PIN les confirme.

/**
 * @typedef {object} ProfileFormState
 * @property {string} [error]
 * @property {string} [notice]
 * @property {Partial<Record<'legalName' | 'localNumber' | 'pin' | 'currency', string>>} [fieldErrors]
 * @property {Record<string, string>} [values] champs à remettre dans le formulaire (jamais le code PIN)
 */

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const PIN_PATTERN = /^\d{4}$/;

/**
 * Vérifie le code PIN ; renvoie le message d'erreur à afficher, ou null s'il est bon.
 *
 * @param {string} userId
 * @param {string} pin
 * @param {Awaited<ReturnType<typeof loadTranslations>>['myAccount']['pin']} copy
 * @returns {Promise<string | null>}
 */
async function pinProblem(userId, pin, copy) {
  if (!PIN_PATTERN.test(pin)) return copy.format;
  const check = await checkUserPin(userId, pin, { headers: await headers() });
  if (check.ok) return null;
  if (check.reason === 'wrong') return fillTemplate(copy.wrong, { count: check.attemptsLeft });
  return check.reason === 'locked' ? copy.locked : copy.missing;
}

/**
 * Nom complet et numéro mobile money (saisi dans le pays du joueur, sans l'indicatif).
 *
 * @param {ProfileFormState | null} _previousState
 * @param {FormData} formData `legalName`, `localNumber`, `pin`
 * @returns {Promise<ProfileFormState>}
 */
export async function saveProfileDetailsAction(_previousState, formData) {
  const { session, profile } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).myAccount;
  const field = (/** @type {string} */ name) => String(formData.get(name) ?? '').slice(0, 200);
  const values = { legalName: field('legalName'), localNumber: field('localNumber') };

  /** @type {ProfileFormState['fieldErrors']} */
  const fieldErrors = {};
  const legalName = parseLegalName(values.legalName);
  if (!legalName) fieldErrors.legalName = t.profile.errors.name;
  const mobileMoneyNumber = parseMobileNumber(values.localNumber, profile.country);
  if (!mobileMoneyNumber) fieldErrors.localNumber = t.profile.errors.number;
  if (!legalName || !mobileMoneyNumber) return { error: t.profile.errors.check, fieldErrors, values };

  // Le hachage du code PIN est volontairement lent : on limite les envois.
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany, values };
  const pinError = await pinProblem(session.user.id, field('pin'), t.pin);
  if (pinError) return { error: pinError, fieldErrors: { pin: pinError }, values };

  try {
    const { changed } = await updateProfileDetails({
      userId: session.user.id,
      legalName,
      mobileMoneyNumber,
      headers: await headers(),
    });
    refresh();
    return { notice: changed.length ? t.profile.saved : t.profile.unchanged };
  } catch (error) {
    if (error instanceof ProfileDetailsError && error.code === 'name_locked') {
      return { error: t.profile.errors.nameLocked, fieldErrors: { legalName: t.profile.errors.nameLocked }, values };
    }
    throw error;
  }
}

/**
 * Monnaie du compte : celle du pays ou le dollar. Le solde est converti au taux du jour.
 *
 * @param {ProfileFormState | null} _previousState
 * @param {FormData} formData `currency`, `pin`
 * @returns {Promise<ProfileFormState>}
 */
export async function changeAccountCurrencyAction(_previousState, formData) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).myAccount;
  const code = String(formData.get('currency') ?? '');
  const values = { currency: code };
  if (!CURRENCY_PATTERN.test(code)) return { error: t.currency.errors.not_allowed, values };

  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany, values };
  const pinError = await pinProblem(session.user.id, String(formData.get('pin') ?? ''), t.pin);
  if (pinError) return { error: pinError, fieldErrors: { pin: pinError }, values };

  try {
    const result = await changeAccountCurrency({ userId: session.user.id, code, headers: await headers() });
    refresh();
    return { notice: result.changed ? t.currency.saved : t.currency.unchanged };
  } catch (error) {
    if (error instanceof AccountCurrencyError) {
      const messages = /** @type {Record<string, string>} */ (t.currency.errors);
      return { error: messages[error.code] ?? t.currency.errors.not_allowed, values };
    }
    throw error;
  }
}
