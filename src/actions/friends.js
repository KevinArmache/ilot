'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { requireProfile } from '@/lib/dal';
import { fillTemplate } from '@/lib/email';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getSiteUrl } from '@/lib/site';
import { acceptFriendInvite, createFriendInvite, FriendError, removeFriend } from '@/lib/friends/service';
import { intlLocales } from '@/i18n/config';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Amis (classement « Entre amis ») : un lien à usage unique, accepté par celui qui le reçoit ;
// chacun peut retirer l'amitié en un geste.

/**
 * @typedef {{ error?: string, link?: string, expires?: string }} InviteFormState
 * @typedef {{ error?: import('@/lib/friends/service').FriendErrorCode | 'too_many', done?: boolean }} AcceptFormState
 * @typedef {{ error?: string }} RemoveFormState
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USER_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Nouveau lien d'ami, montré une seule fois.
 *
 * @param {InviteFormState | null} _previousState
 * @returns {Promise<InviteFormState>}
 */
export async function createFriendInviteAction(_previousState) {
  const { session, profile } = await requireProfile();
  const locale = await getLocale();
  const t = (await loadTranslations(locale)).myAccount;
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany };
  const { token, expiresAt } = await createFriendInvite({ userId: session.user.id });
  const date = new Intl.DateTimeFormat(intlLocales[locale], {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: profile.country.timeZone,
  }).format(expiresAt);
  return { link: `${getSiteUrl()}/friends/${token}`, expires: fillTemplate(t.friends.inviteReady, { date }) };
}

/**
 * Accepte un lien d'ami. Renvoie un code : la page connaît déjà le prénom de celui qui invite.
 *
 * @param {AcceptFormState | null} _previousState
 * @param {FormData} formData `token`
 * @returns {Promise<AcceptFormState>}
 */
export async function acceptFriendInviteAction(_previousState, formData) {
  const { session } = await requireProfile();
  const token = String(formData.get('token') ?? '');
  if (!TOKEN_PATTERN.test(token)) return { error: 'not_found' };
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: 'too_many' };
  try {
    await acceptFriendInvite({ userId: session.user.id, token, headers: await headers() });
  } catch (error) {
    if (error instanceof FriendError) return { error: error.code };
    throw error;
  }
  return { done: true };
}

/**
 * Retire une amitié.
 *
 * @param {RemoveFormState | null} _previousState
 * @param {FormData} formData `friendId`
 * @returns {Promise<RemoveFormState>}
 */
export async function removeFriendAction(_previousState, formData) {
  const { session } = await requireProfile();
  const t = (await loadTranslations(await getLocale())).myAccount;
  const friendId = String(formData.get('friendId') ?? '');
  if (!USER_PATTERN.test(friendId)) return { error: t.errors.expiredForm };
  if (!(await consumeRateLimit('accountUser', session.user.id))) return { error: t.errors.tooMany };
  try {
    await removeFriend({ userId: session.user.id, friendId, headers: await headers() });
  } catch (error) {
    if (error instanceof FriendError) return { error: t.errors.not_found };
    throw error;
  }
  refresh();
  return {};
}
