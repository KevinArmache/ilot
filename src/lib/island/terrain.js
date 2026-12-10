// Forme de l'île (module pur, section 3.3) : utilisée par le serveur, qui décide où un élément
// peut être posé, et par la scène 3D, qui dessine le terrain.
// - Déterministe : la même graine donne toujours la même côte.
// - Un grand palier agrandit la même forme (rayon² = départ² + K × paliers) : l'île ne
//   rétrécit jamais, et une case constructible le reste pour toujours.
// - Coordonnées : une case = 1 unité ; la case (x, z) est centrée sur (x, z). La maison occupe
//   les 3 × 3 cases du centre, le coffre-fort la case (2, 0).

/** Rayon de départ (avant tout grand palier). */
export const BASE_RADIUS = 5.2;
/** Surface gagnée à chaque grand palier : rayon² augmente de K. */
export const GROWTH = 8;
/** Largeur de la bande de côte (falaise et plage) entre l'herbe et l'eau. */
export const COAST_WIDTH = 1.5;
/** Hauteur du plateau d'herbe au-dessus de l'eau. */
export const PLATEAU_HEIGHT = 0.6;
/** Coordonnée maximale d'une case (garde-fou de la base). */
export const MAX_COORDINATE = 2000;

const HARMONICS = [2, 3, 4, 5, 7];

/**
 * Générateur pseudo-aléatoire déterministe (mulberry32).
 *
 * @param {number} seed
 * @returns {() => number} nombres dans [0, 1)
 */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @typedef {{ amplitude: number, frequency: number, phase: number }[]} Coastline
 */

/**
 * Ondulations de la côte propres à une graine.
 *
 * @param {number} seed
 * @returns {Coastline}
 */
export function coastline(seed) {
  const random = seededRandom(seed);
  return HARMONICS.map((frequency, index) => ({
    frequency,
    amplitude: (0.03 + random() * 0.05) / (index + 1),
    phase: random() * Math.PI * 2,
  }));
}

/**
 * Rayon moyen de l'île après `bigCount` grands paliers.
 *
 * @param {number} bigCount
 */
export function islandRadius(bigCount) {
  return Math.sqrt(BASE_RADIUS * BASE_RADIUS + GROWTH * Math.max(0, bigCount));
}

/**
 * Distance du centre au bord de l'eau dans une direction.
 *
 * @param {Coastline} shape
 * @param {number} radius
 * @param {number} angle en radians
 */
export function shoreDistance(shape, radius, angle) {
  let factor = 1;
  for (const { amplitude, frequency, phase } of shape) factor += amplitude * Math.sin(frequency * angle + phase);
  return radius * factor;
}

/** @param {number} x @param {number} z */
export function isReserved(x, z) {
  return (Math.abs(x) <= 1 && Math.abs(z) <= 1) || (x === 2 && z === 0);
}

/**
 * Hauteur du terrain à une distance du centre, selon le bord de l'eau dans cette direction :
 * plateau d'herbe, falaise de terre, plage, puis fond de la mer.
 *
 * @param {number} distance
 * @param {number} shore
 */
export function terrainHeight(distance, shore) {
  const fromShore = shore - distance;
  if (fromShore >= COAST_WIDTH) return PLATEAU_HEIGHT;
  // Falaise : de l'herbe à la plage sur 0,35 unité.
  if (fromShore >= 1.15) return 0.14 + (PLATEAU_HEIGHT - 0.14) * smoothstep(1.15, COAST_WIDTH, fromShore);
  // Plage : douce pente jusqu'à l'eau.
  if (fromShore >= 0) return -0.04 + 0.18 * (fromShore / 1.15);
  // Sous l'eau : le fond descend vers le large.
  return -0.04 - 0.9 * smoothstep(0, 2.5, -fromShore);
}

/**
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} value
 */
function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Île d'un joueur : forme et taille.
 *
 * @param {number} seed
 * @param {number} bigCount
 */
export function createIsland(seed, bigCount) {
  const shape = coastline(seed);
  const radius = islandRadius(bigCount);
  return {
    seed,
    bigCount,
    shape,
    radius,
    /** @param {number} angle */
    shoreAt: (angle) => shoreDistance(shape, radius, angle),
  };
}

/** @typedef {ReturnType<typeof createIsland>} Island */

/**
 * Une case est constructible si son centre est sur le plateau d'herbe et qu'elle n'est ni à
 * la maison ni au coffre-fort.
 *
 * @param {Island} island
 * @param {number} x
 * @param {number} z
 */
export function isBuildable(island, x, z) {
  if (!Number.isInteger(x) || !Number.isInteger(z)) return false;
  if (Math.abs(x) > MAX_COORDINATE || Math.abs(z) > MAX_COORDINATE) return false;
  if (isReserved(x, z)) return false;
  const distance = Math.hypot(x, z);
  if (distance === 0) return false;
  // Marge d'une demi-case : l'élément entier tient sur l'herbe.
  return distance + 0.5 <= island.shoreAt(Math.atan2(z, x)) - COAST_WIDTH;
}

/**
 * Toutes les cases constructibles, de la plus proche de la maison à la plus lointaine.
 *
 * @param {Island} island
 * @returns {{ x: number, z: number }[]}
 */
export function buildableCells(island) {
  const limit = Math.ceil(island.radius * 1.4);
  /** @type {{ x: number, z: number, distance: number }[]} */
  const cells = [];
  for (let x = -limit; x <= limit; x += 1) {
    for (let z = -limit; z <= limit; z += 1) {
      if (isBuildable(island, x, z)) cells.push({ x, z, distance: Math.hypot(x, z) });
    }
  }
  cells.sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);
  return cells.map(({ x, z }) => ({ x, z }));
}
