import { assertAmount } from './money.js';

// Niveau de la maison (module pur). Un niveau par grand palier, sans fin : la liste des
// niveaux vient des réglages (par défaut cabane, maison, villa, immeuble, tour, gratte-ciel).
// Une fois le dernier niveau atteint, chaque grand palier ajoute un étage.

/**
 * @param {bigint} bigMilestones nombre de grands paliers atteints
 * @param {readonly string[]} levels identifiants des niveaux, du plus petit au plus grand
 * @returns {{ level: string, extraFloors: bigint }}
 */
export function houseLevel(bigMilestones, levels) {
  assertAmount(bigMilestones, 'bigMilestones');
  if (levels.length === 0) throw new RangeError('levels must not be empty');
  const lastIndex = BigInt(levels.length - 1);
  if (bigMilestones <= lastIndex) return { level: levels[Number(bigMilestones)], extraFloors: 0n };
  return { level: levels[levels.length - 1], extraFloors: bigMilestones - lastIndex };
}
