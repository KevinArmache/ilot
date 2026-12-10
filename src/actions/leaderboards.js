'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { requireProfile } from '@/lib/dal';
import { consumeRateLimit } from '@/lib/rate-limit';
import { LeaderboardError, setLeaderboardConsent, setPseudonym } from '@/lib/leaderboards/service';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Classements (section 3.6) : accord pour apparaître et pseudonyme, choisis par le joueur
// lui-même. Aucun administrateur ne passe par ici.

/** @typedef {{ error?: string, notice?: string, value?: string }} LeaderboardFormState */

/**
 * Accord pour les classements publics (une action explicite, jamais par défaut).
 *
 * @param {LeaderboardFormState | null} _previousState
 * @returns {Promise<LeaderboardFormState>}
 */
export async function grantConsentAction(_previousState) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).consent;
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany };
  await setLeaderboardConsent({ userId: session.user.id, grant: true, headers: await headers() });
  refresh();
  return {};
}

/**
 * Retrait de l'accord : le joueur disparaît aussitôt des classements publics.
 *
 * @param {LeaderboardFormState | null} _previousState
 * @returns {Promise<LeaderboardFormState>}
 */
export async function revokeConsentAction(_previousState) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).consent;
  // Retirer son accord ne doit jamais être bloqué : pas de limite de débit ici.
  await setLeaderboardConsent({ userId: session.user.id, grant: false, headers: await headers() });
  refresh();
  return { notice: t.revoked };
}

/**
 * Pseudonyme choisi par le joueur.
 *
 * @param {LeaderboardFormState | null} _previousState
 * @param {FormData} formData `pseudonym`
 * @returns {Promise<LeaderboardFormState>}
 */
export async function savePseudonymAction(_previousState, formData) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).myAccount;
  // La saisie revient avec l'erreur : le champ la garde au lieu de reprendre l'ancien pseudonyme.
  const value = String(formData.get('pseudonym') ?? '').slice(0, 100);
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany, value };
  try {
    await setPseudonym({ userId: session.user.id, pseudonym: value, headers: await headers() });
  } catch (error) {
    if (!(error instanceof LeaderboardError)) throw error;
    const message = /** @type {Record<string, string>} */ (t.pseudonym.errors)[error.code];
    return { error: message ?? t.errors.expiredForm, value };
  }
  refresh();
  return { notice: t.pseudonym.saved };
}

