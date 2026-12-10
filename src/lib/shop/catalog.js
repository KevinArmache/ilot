import { canAfford, isUnlocked, remainingToUnlock } from '../rules/shop.js';

// Vue de la boutique pour un joueur (module pur) : ce qu'on affiche. Le serveur décide seul
// au moment de l'achat (service.js et garde-fous de la base).

/**
 * @typedef {object} ShopRow objet en vente, avec son seuil et son prix dans la monnaie du joueur
 * @property {string} id
 * @property {string} kind
 * @property {unknown} name texte par langue
 * @property {unknown} description texte par langue
 * @property {'CELL' | 'ROAMING'} placement
 * @property {number | null} maxPerPlayer
 * @property {bigint} unlockAt
 * @property {bigint} unlockAtUsd seuil de référence, en cents de dollar
 * @property {bigint} price
 *
 * @typedef {ShopRow & {
 *   owned: number,
 *   unlocked: boolean,
 *   full: boolean,
 *   affordable: boolean,
 *   missing: bigint,
 *   progress: number,
 * }} ShopEntry
 */

/**
 * Texte dans la langue du joueur, sinon en français, sinon en anglais.
 *
 * @param {unknown} text { fr: string, en: string }
 * @param {string} locale
 * @returns {string}
 */
export function localized(text, locale) {
  if (!text || typeof text !== 'object') return '';
  const values = /** @type {Record<string, unknown>} */ (text);
  for (const key of [locale, 'fr', 'en']) {
    if (typeof values[key] === 'string' && values[key]) return /** @type {string} */ (values[key]);
  }
  return '';
}

/**
 * @param {{ items: ShopRow[], record: bigint, earnedUsd?: bigint, available: bigint, owned: Map<string, number> }} input
 *   earnedUsd : petits paliers gagnés, en cents de dollar
 * @returns {ShopEntry[]}
 */
export function shopEntries({ items, record, earnedUsd = 0n, available, owned }) {
  return items.map((item) => {
    const count = owned.get(item.id) ?? 0;
    const earned = { earnedUsd, unlockAtUsd: item.unlockAtUsd };
    const unlocked = isUnlocked(record, item.unlockAt, earned);
    return {
      ...item,
      owned: count,
      unlocked,
      full: item.maxPerPlayer !== null && count >= item.maxPerPlayer,
      affordable: canAfford(available, item.price),
      missing: remainingToUnlock(record, item.unlockAt, earned),
      // Progression vers le seuil, au millième (affichage seulement).
      progress: unlocked ? 1 : Number((record * 1000n) / item.unlockAt) / 1000,
    };
  });
}
