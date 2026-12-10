'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { requireProfile } from '@/lib/dal';
import { fillTemplate } from '@/lib/email';
import { checkUserPin } from '@/lib/player-pin';
import { consumeRateLimit } from '@/lib/rate-limit';
import { buyItem, ShopError } from '@/lib/shop/service';
import { settlePlayerVault } from '@/lib/vault/settle';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Achat dans la boutique : confirmé par le code PIN (de l'argent réel quitte le solde).

/**
 * @typedef {{
 *   error?: string,
 *   purchase?: { id: string, kind: string, placement: 'CELL' | 'ROAMING' },
 * }} ShopFormState
 */

const KEY_PATTERN = /^[0-9a-f-]{36}$/;
const ITEM_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * @param {ShopFormState | null} _previousState
 * @param {FormData} formData `shopItemId`, `idempotencyKey`, `pin`
 * @returns {Promise<ShopFormState>}
 */
export async function buyItemAction(_previousState, formData) {
  const { session } = await requireProfile();
  const userId = session.user.id;
  const t = (await loadTranslations(await getLocale())).shop;
  const shopItemId = String(formData.get('shopItemId') ?? '');
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '');
  if (!ITEM_PATTERN.test(shopItemId) || !KEY_PATTERN.test(idempotencyKey)) return { error: t.errors.expiredForm };
  if (!(await consumeRateLimit('shopUser', userId))) return { error: t.errors.tooManyAttempts };

  const requestHeaders = await headers();
  const check = await checkUserPin(userId, String(formData.get('pin') ?? ''), { headers: requestHeaders });
  if (!check.ok) {
    if (check.reason === 'wrong') return { error: fillTemplate(t.errors.pin.wrong, { count: check.attemptsLeft }) };
    return { error: check.reason === 'locked' ? t.errors.pin.locked : t.errors.pin.missing };
  }

  // Les blocages arrivés à leur date rendent d'abord leur argent au disponible.
  await settlePlayerVault(userId);
  try {
    const purchase = await buyItem({ userId, shopItemId, idempotencyKey, headers: requestHeaders });
    refresh();
    return { purchase: { id: purchase.id, kind: purchase.kind, placement: purchase.placement } };
  } catch (error) {
    if (!(error instanceof ShopError)) throw error;
    const message = /** @type {Record<string, unknown>} */ (t.errors)[error.code];
    return { error: typeof message === 'string' ? message : t.errors.expiredForm };
  }
}
