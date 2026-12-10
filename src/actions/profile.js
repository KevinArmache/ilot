'use server';

import { refresh } from 'next/cache';
import { requireProfile } from '@/lib/dal';
import { DisplayCurrencyError, setDisplayCurrency } from '@/lib/display-currency';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Réglages du profil choisis par le joueur lui-même dans « Mon compte ».

/** @typedef {{ error?: string, notice?: string }} ProfileFormState */

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

/**
 * Monnaie d'affichage : une monnaie d'Îlot, ou vide pour suivre celle du pays.
 *
 * @param {ProfileFormState | null} _previousState
 * @param {FormData} formData `currency` (vide : automatique)
 * @returns {Promise<ProfileFormState>}
 */
export async function saveDisplayCurrencyAction(_previousState, formData) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).myAccount;
  const value = String(formData.get('currency') ?? '');
  if (value && !CURRENCY_PATTERN.test(value)) return { error: t.country.display.invalid };
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany };
  try {
    await setDisplayCurrency({ userId: session.user.id, code: value || null });
  } catch (error) {
    if (error instanceof DisplayCurrencyError) return { error: t.country.display.invalid };
    throw error;
  }
  refresh();
  return { notice: t.country.display.saved };
}
