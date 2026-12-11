import { assertAmount, assertPositiveAmount } from './money.js';

// Record d'épargne et paliers (module pur).
// Le record est le plus haut solde total jamais atteint, argent bloqué compris. Il ne baisse
// jamais : retirer ou acheter ne fait pas reculer l'îlot. Les seuils des petits et grands
// paliers sont réglés par monnaie dans le panel et arrivent ici en paramètre.

/**
 * Nouveau record après un dépôt réussi : max(record, solde total).
 *
 * @param {bigint} record
 * @param {bigint} total solde disponible + bloqué
 * @returns {bigint}
 */
export function nextRecord(record, total) {
  assertAmount(record, 'record');
  assertAmount(total, 'total');
  return total > record ? total : record;
}

/**
 * Nombre de paliers atteints : floor(record / seuil).
 *
 * @param {bigint} record
 * @param {bigint} threshold
 * @returns {bigint}
 */
export function milestoneCount(record, threshold) {
  assertAmount(record, 'record');
  assertPositiveAmount(threshold, 'threshold');
  return record / threshold;
}

/**
 * Paliers franchis en passant d'un record à un autre (0 si le record n'a pas augmenté).
 *
 * @param {bigint} previousRecord
 * @param {bigint} newRecord
 * @param {bigint} threshold
 * @returns {bigint}
 */
export function crossedMilestones(previousRecord, newRecord, threshold) {
  const before = milestoneCount(previousRecord, threshold);
  const after = milestoneCount(newRecord, threshold);
  return after > before ? after - before : 0n;
}

/**
 * Ce qu'il manque au solde total pour franchir le prochain palier (« Plus que 5 000 FC ! »).
 * Le prochain palier est le premier seuil au-dessus du record ; après un retrait, il faut
 * donc aussi regagner l'écart entre le solde et le record. Les paliers déjà gagnés (earned)
 * ne se perdent pas : si la monnaie a baissé et que le seuil a monté, le prochain palier est
 * le suivant de ceux-là.
 *
 * @param {bigint} record
 * @param {bigint} total solde disponible + bloqué
 * @param {bigint} threshold
 * @param {bigint} [earned] paliers déjà gagnés (island.smallCount)
 * @returns {bigint}
 */
export function remainingToNext(record, total, threshold, earned = 0n) {
  const best = nextRecord(record, total);
  const reached = milestoneCount(best, threshold);
  const next = ((earned > reached ? earned : reached) + 1n) * threshold;
  return next - total;
}

/**
 * Avancée vers le prochain palier, de 0 à 100 (barre de l'écran de l'île) : la part du dernier
 * seuil déjà parcourue. Après un retrait, s'il manque plus d'un seuil, la barre est vide.
 *
 * @param {bigint} remaining résultat de remainingToNext
 * @param {bigint} threshold
 * @returns {number}
 */
export function milestoneProgress(remaining, threshold) {
  if (threshold <= 0n || remaining >= threshold) return 0;
  if (remaining <= 0n) return 100;
  return Number(((threshold - remaining) * 100n) / threshold);
}
