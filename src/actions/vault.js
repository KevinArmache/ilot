'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/dal';
import { parseMoneyInput } from '@/lib/money-input';
import { fillTemplate } from '@/lib/email';
import { checkUserPin } from '@/lib/player-pin';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getVaultRules } from '@/lib/settings';
import { lockDateRange } from '@/lib/vault/dates';
import { formatCalendarDate } from '@/lib/vault/format';
import { cancelEmergencyUnlock, createLock, requestEmergencyUnlock, VaultError } from '@/lib/vault/service';
import { settlePlayerVault } from '@/lib/vault/settle';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

/** @typedef {{ error?: string, values?: Record<string, string> }} VaultFormState */

const KEY_PATTERN = /^[0-9a-f-]{36}$/;

/**
 * Code PIN du joueur : message d'erreur, ou null s'il est bon.
 *
 * @param {string} userId
 * @param {FormData} formData
 * @param {{ wrong: string, locked: string, missing: string }} copy
 * @returns {Promise<string | null>}
 */
async function pinError(userId, formData, copy) {
  const check = await checkUserPin(userId, String(formData.get('pin') ?? ''), { headers: await headers() });
  if (check.ok) return null;
  if (check.reason === 'wrong') return fillTemplate(copy.wrong, { count: check.attemptsLeft });
  if (check.reason === 'locked') return copy.locked;
  return copy.missing;
}

/**
 * Bloque une somme jusqu'à une date (code PIN demandé : l'argent sera immobilisé).
 *
 * @param {VaultFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<VaultFormState>}
 */
export async function createLockAction(_previousState, formData) {
  const { session, profile } = await requireProfile();
  const userId = session.user.id;
  const locale = await getLocale();
  const t = (await loadTranslations(locale)).vault;
  const values = {
    amount: String(formData.get('amount') ?? '').slice(0, 40),
    unlockDate: String(formData.get('unlockDate') ?? '').slice(0, 10),
  };
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '');
  if (!KEY_PATTERN.test(idempotencyKey)) return { error: t.errors.expiredForm, values };
  const amount = parseMoneyInput(values.amount, profile.currency.decimals);
  if (!amount) return { error: t.errors.amount, values };
  if (!(await consumeRateLimit('vaultUser', userId))) return { error: t.errors.tooManyAttempts, values };
  const pinProblem = await pinError(userId, formData, t.errors.pin);
  if (pinProblem) return { error: pinProblem, values };

  // Les blocages arrivés à leur date rendent d'abord leur argent au disponible.
  await settlePlayerVault(userId);
  try {
    await createLock({ userId, amount, unlockDate: values.unlockDate, idempotencyKey, headers: await headers() });
  } catch (error) {
    if (!(error instanceof VaultError)) throw error;
    if (error.code === 'date_too_soon' || error.code === 'date_too_far' || error.code === 'too_many_locks') {
      const rules = await getVaultRules();
      const range = lockDateRange(new Date(), profile.country.timeZone, rules);
      const date = formatCalendarDate(error.code === 'date_too_soon' ? range.min : range.max, locale);
      return { error: fillTemplate(t.errors[error.code], { date, count: rules.maxActiveLocks }), values };
    }
    if (error.code === 'date_invalid' || error.code === 'insufficient_funds') {
      return { error: t.errors[error.code], values };
    }
    return { error: t.errors.expiredForm, values };
  }
  redirect('/vault?locked=1');
}

/**
 * Demande un déblocage d'urgence (code PIN demandé). Exécuté après le délai, annulable.
 *
 * @param {VaultFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<VaultFormState>}
 */
export async function requestEmergencyUnlockAction(_previousState, formData) {
  const { session } = await requireProfile();
  const userId = session.user.id;
  const t = (await loadTranslations(await getLocale())).emergency;
  const lockId = String(formData.get('lockId') ?? '').slice(0, 64);
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '');
  if (!KEY_PATTERN.test(idempotencyKey)) return { error: t.errors.expiredForm };
  if (!(await consumeRateLimit('vaultUser', userId))) return { error: t.errors.tooManyAttempts };
  const pinProblem = await pinError(userId, formData, t.errors.pin);
  if (pinProblem) return { error: pinProblem };

  await settlePlayerVault(userId);
  try {
    await requestEmergencyUnlock({ userId, lockId, idempotencyKey, headers: await headers() });
  } catch (error) {
    if (!(error instanceof VaultError)) throw error;
    const { not_active, already_requested, ends_sooner } = t.errors;
    /** @type {Record<string, string>} */
    const messages = { not_active, already_requested, ends_sooner };
    return { error: messages[error.code] ?? t.errors.not_found };
  }
  redirect('/help/emergency-unlock?requested=1');
}

/**
 * Annule une demande de déblocage d'urgence en attente (sans frais, sans code PIN : annuler
 * ne fait que garder l'argent bloqué).
 *
 * @param {VaultFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<VaultFormState>}
 */
export async function cancelEmergencyUnlockAction(_previousState, formData) {
  const { session } = await requireProfile();
  const userId = session.user.id;
  const t = (await loadTranslations(await getLocale())).emergency;
  if (!(await consumeRateLimit('vaultUser', userId))) return { error: t.errors.tooManyAttempts };
  try {
    await cancelEmergencyUnlock({
      userId,
      requestId: String(formData.get('requestId') ?? '').slice(0, 64),
      headers: await headers(),
    });
  } catch (error) {
    if (!(error instanceof VaultError)) throw error;
    return { error: error.code === 'not_found' ? t.errors.not_found : t.errors.not_pending };
  }
  redirect('/help/emergency-unlock?cancelled=1');
}
