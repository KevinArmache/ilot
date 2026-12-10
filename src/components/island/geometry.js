import {
  BoxGeometry,
  BufferAttribute,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Modèles de l'île, construits en code (aucun fichier à télécharger) : chaque modèle est fusionné
// en une seule géométrie à couleurs de sommets, dessinée en une fois pour tous les exemplaires.
// Parties : `base` (matière mate), `glow` (fenêtres et lampes, allumées la nuit), `water`
// (piscine). Unité : une case de l'île ; le modèle est posé sur y = 0.

/**
 * @typedef {{ base: import('three').BufferGeometry, glow?: import('three').BufferGeometry, water?: import('three').BufferGeometry }} ModelParts
 * @typedef {{ position?: [number, number, number], rotation?: [number, number, number], scale?: [number, number, number] }} Placement
 */

/**
 * @param {import('three').BufferGeometry} geometry
 * @param {string} color
 * @param {Placement} [placement]
 */
export function piece(geometry, color, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;
  if (shape !== geometry) geometry.dispose();
  if (shape.getAttribute('uv')) shape.deleteAttribute('uv');
  shape.applyMatrix4(
    new Matrix4().compose(
      new Vector3(...position),
      new Quaternion().setFromEuler(new Euler(...rotation)),
      new Vector3(...scale),
    ),
  );
  const tint = new Color(color);
  const count = shape.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) colors.set([tint.r, tint.g, tint.b], index * 3);
  shape.setAttribute('color', new BufferAttribute(colors, 3));
  return shape;
}

/** @param {import('three').BufferGeometry[]} pieces */
export function merge(pieces) {
  const merged = mergeGeometries(pieces);
  for (const part of pieces) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** @param {number} width @param {number} height @param {number} depth */
export const box = (width, height, depth) => new BoxGeometry(width, height, depth);

// ---------------------------------------------------------------------------------------------
// Éléments des petits paliers
// ---------------------------------------------------------------------------------------------

/** @returns {ModelParts} */
function palm() {
  const pieces = [];
  let x = 0;
  for (let index = 0; index < 6; index += 1) {
    const bend = 0.018 * index * index;
    pieces.push(
      piece(
        new CylinderGeometry(0.05 - index * 0.003, 0.058 - index * 0.003, 0.2, 7),
        index % 2 ? '#8a6a48' : '#7a5b3c',
        {
          position: [bend, 0.1 + index * 0.19, 0],
          rotation: [0, 0, -0.05 * index],
        },
      ),
    );
    x = bend;
  }
  const top = 1.2;
  for (let index = 0; index < 7; index += 1) {
    const angle = (index / 7) * Math.PI * 2;
    pieces.push(
      piece(box(0.55, 0.025, 0.13), index % 2 ? '#3f8c3a' : '#52a346', {
        position: [x + Math.cos(angle) * 0.24, top - 0.06, Math.sin(angle) * 0.24],
        rotation: [0, -angle, -0.42],
      }),
    );
  }
  for (let index = 0; index < 3; index += 1) {
    const angle = (index / 3) * Math.PI * 2 + 0.4;
    pieces.push(
      piece(new IcosahedronGeometry(0.055, 0), '#5a3a1d', {
        position: [x + Math.cos(angle) * 0.06, top - 0.1, Math.sin(angle) * 0.06],
      }),
    );
  }
  return { base: merge(pieces) };
}

/** @returns {ModelParts} */
function tree() {
  return {
    base: merge([
      piece(new CylinderGeometry(0.06, 0.09, 0.5, 7), '#76543a', { position: [0, 0.25, 0] }),
      piece(new IcosahedronGeometry(0.34, 0), '#3d7d32', { position: [0, 0.68, 0] }),
      piece(new IcosahedronGeometry(0.26, 0), '#4b9140', { position: [0.16, 0.86, 0.08] }),
      piece(new IcosahedronGeometry(0.22, 0), '#367029', { position: [-0.14, 0.9, -0.1] }),
    ]),
  };
}

/** @returns {ModelParts} */
function bush() {
  return {
    base: merge([
      piece(new IcosahedronGeometry(0.24, 0), '#4c9a3e', { position: [0, 0.18, 0], scale: [1, 0.8, 1] }),
      piece(new IcosahedronGeometry(0.19, 0), '#3f8a34', { position: [0.2, 0.14, 0.1], scale: [1, 0.8, 1] }),
      piece(new IcosahedronGeometry(0.17, 0), '#58a848', { position: [-0.18, 0.13, -0.08], scale: [1, 0.8, 1] }),
      piece(new IcosahedronGeometry(0.05, 0), '#e2574c', { position: [0.05, 0.36, 0.1] }),
      piece(new IcosahedronGeometry(0.05, 0), '#f2c94c', { position: [-0.12, 0.3, 0.12] }),
    ]),
  };
}

/** @returns {ModelParts} */
function cottage() {
  return {
    base: merge([
      piece(box(0.62, 0.42, 0.5), '#f1e4c8', { position: [0, 0.21, 0] }),
      piece(new ConeGeometry(0.52, 0.34, 4), '#c0583a', { position: [0, 0.59, 0], rotation: [0, Math.PI / 4, 0] }),
      piece(box(0.14, 0.24, 0.02), '#6b4a2b', { position: [0, 0.12, 0.26] }),
      piece(box(0.7, 0.04, 0.58), '#b8a988', { position: [0, 0.02, 0] }),
    ]),
    glow: merge([
      piece(box(0.12, 0.11, 0.02), '#ffd98a', { position: [-0.19, 0.24, 0.26] }),
      piece(box(0.12, 0.11, 0.02), '#ffd98a', { position: [0.19, 0.24, 0.26] }),
    ]),
  };
}

/** @returns {ModelParts} */
function lamp() {
  return {
    base: merge([
      piece(new CylinderGeometry(0.07, 0.09, 0.06, 8), '#2f3b40', { position: [0, 0.03, 0] }),
      piece(new CylinderGeometry(0.025, 0.03, 0.9, 6), '#36454c', { position: [0, 0.48, 0] }),
      piece(new ConeGeometry(0.1, 0.08, 8), '#2f3b40', { position: [0, 0.97, 0] }),
    ]),
    glow: piece(new SphereGeometry(0.065, 10, 8), '#ffe7a3', { position: [0, 0.9, 0] }),
  };
}

/** @returns {ModelParts} */
function pirogue() {
  return {
    base: merge([
      piece(new CapsuleGeometry(0.13, 0.62, 4, 10), '#7b4f2c', {
        position: [0, 0.1, 0],
        rotation: [0, 0, Math.PI / 2],
        scale: [0.7, 1, 1],
      }),
      piece(box(0.6, 0.03, 0.17), '#4a2f1a', { position: [0, 0.17, 0] }),
      piece(box(0.05, 0.03, 0.2), '#8f6238', { position: [0.12, 0.19, 0] }),
      piece(box(0.6, 0.02, 0.06), '#c79a5b', { position: [0.05, 0.22, 0.2], rotation: [0, 0.3, 0.15] }),
      piece(box(0.12, 0.08, 0.04), '#7a5b3c', { position: [-0.3, 0.04, 0] }),
      piece(box(0.12, 0.08, 0.04), '#7a5b3c', { position: [0.3, 0.04, 0] }),
    ]),
  };
}

/** @returns {ModelParts} */
function pontoon() {
  const pieces = [];
  for (let index = 0; index < 5; index += 1) {
    pieces.push(
      piece(box(0.86, 0.04, 0.15), index % 2 ? '#a77b4f' : '#94683f', { position: [0, 0.14, -0.34 + index * 0.17] }),
    );
  }
  for (const [x, z] of [
    [-0.38, -0.36],
    [0.38, -0.36],
    [-0.38, 0.36],
    [0.38, 0.36],
  ]) {
    pieces.push(piece(new CylinderGeometry(0.035, 0.035, 0.24, 6), '#6b4a2b', { position: [x, 0.08, z] }));
  }
  pieces.push(piece(new CylinderGeometry(0.03, 0.03, 0.34, 6), '#6b4a2b', { position: [0.38, 0.3, 0.36] }));
  return { base: merge(pieces) };
}

/** @returns {ModelParts} */
function path() {
  const stones = [
    [-0.28, -0.25, '#b8b2a6'],
    [0.08, -0.3, '#a8a194'],
    [-0.12, 0.05, '#c2bcb0'],
    [0.26, 0.08, '#aea79b'],
    [0.02, 0.34, '#b5aea2'],
  ];
  return {
    base: merge(
      stones.map(([x, z, color], index) =>
        piece(new CylinderGeometry(0.16, 0.18, 0.04, 7), /** @type {string} */ (color), {
          position: [/** @type {number} */ (x), 0.02, /** @type {number} */ (z)],
          rotation: [0, index, 0],
        }),
      ),
    ),
  };
}

/** @returns {ModelParts} */
function flowers() {
  const colors = ['#e2574c', '#f2c94c', '#f28cb1', '#ffffff', '#b07ae0', '#ff9f43', '#e2574c'];
  const pieces = [];
  colors.forEach((color, index) => {
    const angle = index * 2.4;
    const distance = 0.08 + (index % 3) * 0.11;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const height = 0.18 + (index % 2) * 0.08;
    pieces.push(piece(new CylinderGeometry(0.012, 0.012, height, 4), '#3f7f35', { position: [x, height / 2, z] }));
    pieces.push(piece(new IcosahedronGeometry(0.055, 0), color, { position: [x, height + 0.03, z] }));
  });
  pieces.push(piece(new IcosahedronGeometry(0.16, 0), '#4c9a3e', { position: [0, 0.05, 0], scale: [1.6, 0.4, 1.6] }));
  return { base: merge(pieces) };
}

const ITEM_BUILDERS = { palm, tree, bush, cottage, lamp, pirogue, pontoon, path, flowers };

/** @type {Record<string, () => ModelParts>} */
const extraBuilders = {};

/**
 * Modèles ajoutés par d'autres modules (objets de la boutique, living-models.js).
 *
 * @param {Record<string, () => ModelParts>} builders
 */
export function registerItemModels(builders) {
  Object.assign(extraBuilders, builders);
}

/** @type {Map<string, ModelParts>} */
const itemCache = new Map();

/**
 * Modèle d'un élément (construit une fois, partagé par tous ses exemplaires).
 *
 * @param {string} kind
 * @returns {ModelParts}
 */
export function itemModel(kind) {
  let model = itemCache.get(kind);
  if (!model) {
    const build = ITEM_BUILDERS[/** @type {keyof typeof ITEM_BUILDERS} */ (kind)] ?? extraBuilders[kind] ?? bush;
    model = build();
    itemCache.set(kind, model);
  }
  return model;
}

// ---------------------------------------------------------------------------------------------
// Maison (un niveau par grand palier) et coffre-fort
// ---------------------------------------------------------------------------------------------

/**
 * Rangées de fenêtres sur les quatre faces d'un bloc.
 *
 * @param {{ x: number, z: number, width: number, depth: number, floors: number, floorHeight: number, base: number, color?: string }} block
 */
function windowBands({ x, z, width, depth, floors, floorHeight, base, color = '#ffd98a' }) {
  const pieces = [];
  for (let floor = 0; floor < floors; floor += 1) {
    const y = base + floor * floorHeight + floorHeight * 0.55;
    const height = floorHeight * 0.42;
    pieces.push(piece(box(width * 0.84, height, 0.02), color, { position: [x, y, z + depth / 2 + 0.006] }));
    pieces.push(piece(box(width * 0.84, height, 0.02), color, { position: [x, y, z - depth / 2 - 0.006] }));
    pieces.push(piece(box(0.02, height, depth * 0.84), color, { position: [x + width / 2 + 0.006, y, z] }));
    pieces.push(piece(box(0.02, height, depth * 0.84), color, { position: [x - width / 2 - 0.006, y, z] }));
  }
  return pieces;
}

/** Une tour de `floors` étages, avec ses fenêtres. @param {{ x: number, z: number, width: number, depth: number, floors: number, color: string, floorHeight?: number }} tower */
function towerPieces({ x, z, width, depth, floors, color, floorHeight = 0.36 }) {
  const height = floors * floorHeight;
  const base = [
    piece(box(width, height, depth), color, { position: [x, height / 2 + 0.06, z] }),
    piece(box(width + 0.12, 0.08, depth + 0.12), '#9aa3a8', { position: [x, height + 0.1, z] }),
  ];
  for (let floor = 4; floor < floors; floor += 4) {
    base.push(
      piece(box(width + 0.04, 0.03, depth + 0.04), '#c9d1d5', { position: [x, 0.06 + floor * floorHeight, z] }),
    );
  }
  return { base, glow: windowBands({ x, z, width, depth, floors, floorHeight, base: 0.06 }), height: height + 0.14 };
}

/** Socle commun : dalle de pierre sous la maison. */
const plinth = () => piece(box(2.9, 0.06, 2.9), '#c9bfa9', { position: [0, 0.03, 0] });

/** Au-delà de ce nombre d'étages, les étages suivants vont à des tours voisines. */
const MAX_FLOORS_PER_TOWER = 48;

/**
 * Maison au niveau atteint (section 3.2).
 *
 * @param {string} level cabin, house, villa, building, tower, skyscraper
 * @param {number} extraFloors étages ajoutés au gratte-ciel
 * @returns {ModelParts & { height: number }}
 */
export function houseModel(level, extraFloors = 0) {
  if (level === 'cabin') {
    return {
      base: merge([
        piece(box(1.5, 0.1, 1.3), '#8f6a43', { position: [0, 0.05, 0] }),
        piece(box(1.3, 0.75, 1.1), '#a0703f', { position: [0, 0.47, 0] }),
        piece(new ConeGeometry(1.15, 0.7, 4), '#d6b26b', { position: [0, 1.19, 0], rotation: [0, Math.PI / 4, 0] }),
        piece(box(0.26, 0.48, 0.03), '#5a3a1d', { position: [0, 0.34, 0.56] }),
      ]),
      glow: piece(box(0.24, 0.2, 0.03), '#ffd98a', { position: [0.42, 0.52, 0.56] }),
      height: 1.55,
    };
  }
  if (level === 'house') {
    return {
      base: merge([
        plinth(),
        piece(box(2, 1, 1.6), '#f4ead6', { position: [0, 0.56, 0] }),
        piece(new CylinderGeometry(0.95, 0.95, 2.2, 3), '#b5482f', {
          position: [0, 1.22, 0],
          rotation: [0, 0, Math.PI / 2],
          scale: [0.62, 1, 1.05],
        }),
        piece(box(0.3, 0.62, 0.03), '#6b4a2b', { position: [0, 0.37, 0.81] }),
        piece(box(0.2, 0.5, 0.2), '#a08a6c', { position: [0.6, 1.7, -0.3] }),
      ]),
      glow: merge([
        piece(box(0.34, 0.3, 0.03), '#ffd98a', { position: [-0.6, 0.62, 0.81] }),
        piece(box(0.34, 0.3, 0.03), '#ffd98a', { position: [0.6, 0.62, 0.81] }),
        piece(box(0.03, 0.3, 0.34), '#ffd98a', { position: [1.01, 0.62, 0.3] }),
      ]),
      height: 1.95,
    };
  }
  if (level === 'villa') {
    return {
      base: merge([
        plinth(),
        piece(box(2.2, 0.9, 1.3), '#fbf7ef', { position: [-0.25, 0.51, -0.55] }),
        piece(box(1.1, 0.7, 1.0), '#f3ece0', { position: [0.75, 0.41, -0.7] }),
        piece(box(2.35, 0.08, 1.45), '#d9d2c3', { position: [-0.25, 1.0, -0.55] }),
        piece(box(1.2, 0.08, 1.1), '#d9d2c3', { position: [0.75, 0.8, -0.7] }),
        piece(box(1.3, 0.1, 0.9), '#e8dcc2', { position: [0.55, 0.09, 0.85] }),
        piece(new CylinderGeometry(0.03, 0.03, 0.7, 6), '#8a6a48', { position: [-1.2, 0.41, 0.4] }),
        piece(box(0.6, 0.04, 0.6), '#e2574c', { position: [-1.2, 0.78, 0.4] }),
      ]),
      glow: merge([
        piece(box(1.6, 0.38, 0.03), '#ffe2a8', { position: [-0.25, 0.55, 0.11] }),
        piece(box(0.6, 0.3, 0.03), '#ffe2a8', { position: [0.75, 0.45, -0.19] }),
      ]),
      water: piece(box(1.1, 0.06, 0.7), '#38c5d0', { position: [0.55, 0.13, 0.85] }),
      height: 1.1,
    };
  }
  if (level === 'building') {
    const tower = towerPieces({ x: 0, z: 0, width: 2.2, depth: 2.0, floors: 4, color: '#e9e2d4', floorHeight: 0.45 });
    return { base: merge([plinth(), ...tower.base]), glow: merge(tower.glow), height: tower.height };
  }
  if (level === 'tower') {
    const tower = towerPieces({ x: 0, z: 0, width: 1.7, depth: 1.7, floors: 8, color: '#d7dee2', floorHeight: 0.42 });
    return { base: merge([plinth(), ...tower.base]), glow: merge(tower.glow), height: tower.height };
  }
  // Gratte-ciel : 12 étages, puis un étage par grand palier, sans fin. Les étages au-delà de
  // MAX_FLOORS_PER_TOWER montent dans des tours voisines, pour rester lisible et léger.
  let floors = 12 + Math.max(0, Math.floor(extraFloors));
  const base = [plinth()];
  const glow = [];
  const spots = [
    { x: -0.45, z: -0.45, width: 1.5, depth: 1.5 },
    { x: 0.8, z: 0.75, width: 0.9, depth: 0.9 },
    { x: 0.85, z: -0.85, width: 0.8, depth: 0.8 },
    { x: -0.85, z: 0.85, width: 0.8, depth: 0.8 },
  ];
  let height = 0;
  for (const [index, spot] of spots.entries()) {
    if (floors <= 0) break;
    const count = index === spots.length - 1 ? floors : Math.min(floors, MAX_FLOORS_PER_TOWER);
    const tower = towerPieces({ ...spot, floors: Math.min(count, MAX_FLOORS_PER_TOWER), color: '#8fb7c9' });
    base.push(...tower.base);
    glow.push(...tower.glow);
    height = Math.max(height, tower.height);
    floors -= count;
  }
  base.push(piece(new CylinderGeometry(0.02, 0.03, 0.8, 5), '#c9d1d5', { position: [-0.45, height + 0.4, -0.45] }));
  glow.push(piece(new SphereGeometry(0.06, 8, 6), '#ff6b5a', { position: [-0.45, height + 0.82, -0.45] }));
  return { base: merge(base), glow: merge(glow), height: height + 0.9 };
}

/** Coffre-fort doré (argent bloqué, section 3.4). @returns {ModelParts} */
export function vaultModel() {
  return {
    base: merge([
      piece(box(0.62, 0.36, 0.44), '#d4a62a', { position: [0, 0.2, 0] }),
      piece(new CylinderGeometry(0.22, 0.22, 0.62, 12, 1, false, 0, Math.PI), '#e5b93a', {
        position: [0, 0.38, 0],
        rotation: [0, 0, Math.PI / 2],
      }),
      piece(box(0.66, 0.05, 0.48), '#a87f1c', { position: [0, 0.03, 0] }),
      piece(box(0.05, 0.4, 0.46), '#a87f1c', { position: [-0.22, 0.32, 0] }),
      piece(box(0.05, 0.4, 0.46), '#a87f1c', { position: [0.22, 0.32, 0] }),
      piece(box(0.12, 0.14, 0.03), '#5a4310', { position: [0, 0.32, 0.23] }),
    ]),
  };
}
