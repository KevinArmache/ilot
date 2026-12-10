'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';
import { requireProfile } from '@/lib/dal';
import { consumeRateLimit } from '@/lib/rate-limit';
import { IslandError, moveItem, placeItem, placeShopItem } from '@/lib/island/service';

// Placer et déplacer les éléments de l'île : le seul passage de la scène 3D vers le serveur
// (section 11.6). Le serveur vérifie la case, l'élément et le nombre d'éléments gagnés.

const cell = z.number().int().min(-2000).max(2000);
const rotation = z.number().int().min(0).max(3);
const placeSchema = z.object({ kind: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/), x: cell, z: cell, rotation });
const moveSchema = z.object({ itemId: z.uuid(), x: cell, z: cell, rotation });
const placeShopSchema = z.object({ purchaseId: z.uuid(), x: cell, z: cell, rotation });

/**
 * @typedef {{ ok: true } | { ok: false, error: import('@/lib/island/service').IslandErrorCode | 'invalid' | 'rate_limited' }} IslandActionResult
 */

/**
 * @param {() => Promise<unknown>} run
 * @returns {Promise<IslandActionResult>}
 */
async function attempt(run) {
  try {
    await run();
  } catch (error) {
    if (error instanceof IslandError) return { ok: false, error: error.code };
    throw error;
  }
  refresh();
  return { ok: true };
}

/**
 * Pose un élément gagné à un petit palier.
 *
 * @param {unknown} input `{ kind, x, z, rotation }`
 * @returns {Promise<IslandActionResult>}
 */
export async function placeItemAction(input) {
  const { session } = await requireProfile();
  const parsed = placeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!(await consumeRateLimit('islandUser', session.user.id))) return { ok: false, error: 'rate_limited' };
  return attempt(() => placeItem({ userId: session.user.id, ...parsed.data }));
}

/**
 * Pose un objet acheté dans la boutique (une seule fois).
 *
 * @param {unknown} input `{ purchaseId, x, z, rotation }`
 * @returns {Promise<IslandActionResult>}
 */
export async function placeShopItemAction(input) {
  const { session } = await requireProfile();
  const parsed = placeShopSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!(await consumeRateLimit('islandUser', session.user.id))) return { ok: false, error: 'rate_limited' };
  return attempt(() => placeShopItem({ userId: session.user.id, ...parsed.data }));
}

/**
 * Déplace ou tourne un élément posé.
 *
 * @param {unknown} input `{ itemId, x, z, rotation }`
 * @returns {Promise<IslandActionResult>}
 */
export async function moveItemAction(input) {
  const { session } = await requireProfile();
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!(await consumeRateLimit('islandUser', session.user.id))) return { ok: false, error: 'rate_limited' };
  return attempt(() => moveItem({ userId: session.user.id, ...parsed.data }));
}
