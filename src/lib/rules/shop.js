import { assertAmount } from './money.js';

// Boutique (module pur). Un objet se débloque quand le record atteint son seuil ; il se paie
// avec le solde disponible uniquement, jamais avec l'argent bloqué.

/**
 * @param {bigint} record
 * @param {bigint} unlockAt
 * @returns {boolean}
 */
export function isUnlocked(record, unlockAt) {
  assertAmount(record, 'record');
  assertAmount(unlockAt, 'unlockAt');
  return record >= unlockAt;
}

/**
 * Ce qu'il manque au record pour débloquer l'objet (0 s'il est débloqué).
 *
 * @param {bigint} record
 * @param {bigint} unlockAt
 * @returns {bigint}
 */
export function remainingToUnlock(record, unlockAt) {
  return isUnlocked(record, unlockAt) ? 0n : unlockAt - record;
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
