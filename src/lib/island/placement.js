import { milestoneCount } from '../rules/milestones.js';
import { isBuildable } from './terrain.js';

// Éléments gratuits des petits paliers et règles de placement (module pur, section 3.1).

/** Liste de départ des éléments gratuits (réglage `island.freeItems`, modifiable dans le panel). */
export const DEFAULT_FREE_ITEMS = /** @type {const} */ ([
  'palm',
  'tree',
  'bush',
  'cottage',
  'lamp',
  'pirogue',
  'pontoon',
  'path',
  'flowers',
]);

/** Toutes les sortes d'éléments que la scène sait dessiner. */
export const ITEM_KINDS = DEFAULT_FREE_ITEMS;

/** @typedef {(typeof ITEM_KINDS)[number]} ItemKind */

/**
 * Éléments gagnés pas encore posés : floor(record / petit palier) − éléments gratuits posés.
 *
 * @param {bigint} record
 * @param {bigint} smallMilestone
 * @param {number} placed éléments gratuits déjà posés
 * @returns {number}
 */
export function itemsToPlace(record, smallMilestone, placed) {
  const earned = milestoneCount(record, smallMilestone);
  const left = earned - BigInt(placed);
  if (left <= 0n) return 0;
  // Affichage : au-delà d'un million d'éléments en attente, le nombre exact n'a plus d'intérêt.
  return left > 1_000_000n ? 1_000_000 : Number(left);
}

/**
 * Une case peut-elle recevoir un élément ?
 *
 * @param {{ island: import('./terrain.js').Island, x: number, z: number, occupied: Set<string> }} input
 * @returns {'not_buildable' | 'occupied' | null}
 */
export function checkPlacement({ island, x, z, occupied }) {
  if (!isBuildable(island, x, z)) return 'not_buildable';
  if (occupied.has(cellKey(x, z))) return 'occupied';
  return null;
}

/** @param {number} x @param {number} z */
export function cellKey(x, z) {
  return `${x}:${z}`;
}
