import { assertAmount } from './money.js';

// Boutique (module pur). Un objet se débloque quand le record atteint son seuil du jour, ou
// quand les petits paliers déjà gagnés valent son seuil en dollars : un objet débloqué ne se
// reverrouille pas si la monnaie baisse. Il se paie avec le solde disponible uniquement,
// jamais avec l'argent bloqué.

/**
 * @typedef {{ earnedUsd: bigint, unlockAtUsd: bigint }} EarnedUnlock
 *   earnedUsd : petits paliers gagnés × petit palier en cents de dollar
 */

/**
 * @param {bigint} record
 * @param {bigint} unlockAt seuil du jour dans la monnaie du joueur
 * @param {EarnedUnlock} [earned]
 * @returns {boolean}
 */
export function isUnlocked(record, unlockAt, earned) {
  assertAmount(record, 'record');
  assertAmount(unlockAt, 'unlockAt');
  if (record >= unlockAt) return true;
  return earned !== undefined && earned.earnedUsd >= earned.unlockAtUsd;
}

/**
 * Ce qu'il manque au record pour débloquer l'objet (0 s'il est débloqué).
 *
 * @param {bigint} record
 * @param {bigint} unlockAt
 * @param {EarnedUnlock} [earned]
 * @returns {bigint}
 */
export function remainingToUnlock(record, unlockAt, earned) {
  return isUnlocked(record, unlockAt, earned) ? 0n : unlockAt - record;
}

/**
 * @param {bigint} available solde disponible (hors argent bloqué)
 * @param {bigint} price
 * @returns {boolean}
 */
export function canAfford(available, price) {
  assertAmount(available, 'available');
  assertAmount(price, 'price');
  return available >= price;
}
