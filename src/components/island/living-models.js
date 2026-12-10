import { ConeGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, TorusGeometry } from 'three';
import { box, merge, piece, registerItemModels } from './geometry';

// Modèles des objets de la boutique (section 5.1), construits en code comme le reste de l'île.
// Les parties fixes (niche, bassin, caisse de lancement, tronc) passent par itemModel() ; les
// parties animées (chien, feuillage, oiseaux, voilier, pièces) sont des géométries séparées.

/** @typedef {import('./geometry').ModelParts} ModelParts */

/** Manguier : tronc et feuillage séparés (le feuillage bouge au vent). */
export function mangoTrunk() {
  return merge([
    piece(new CylinderGeometry(0.07, 0.11, 0.62, 7), '#6f4e33', { position: [0, 0.31, 0] }),
    piece(box(0.05, 0.28, 0.05), '#6f4e33', { position: [0.1, 0.58, 0], rotation: [0, 0, -0.6] }),
    piece(box(0.05, 0.26, 0.05), '#6f4e33', { position: [-0.09, 0.6, 0.03], rotation: [0.2, 0, 0.6] }),
  ]);
}

/** Feuillage, centré sur son point d'attache (y = 0 : haut du tronc). */
export function mangoCanopy() {
  return merge([
    piece(new IcosahedronGeometry(0.42, 1), '#2f6f2a', { position: [0, 0.3, 0], scale: [1.15, 0.85, 1.15] }),
    piece(new IcosahedronGeometry(0.28, 0), '#3b8233', { position: [0.28, 0.36, 0.12] }),
    piece(new IcosahedronGeometry(0.26, 0), '#28612a', { position: [-0.26, 0.32, -0.14] }),
    piece(new IcosahedronGeometry(0.24, 0), '#3f8a35', { position: [0.02, 0.56, -0.05] }),
  ]);
}

/** Hauteur du haut du tronc du manguier. */
export const MANGO_TRUNK_TOP = 0.62;

/** Mangue (couleur donnée par sa matière, qui change en mûrissant). */
export const mangoFruit = () => new SphereGeometry(0.055, 10, 8).scale(0.85, 1.15, 0.85);

/** Niche du chien. */
function doghouse() {
  return {
    base: merge([
      piece(box(0.5, 0.34, 0.44), '#c98f55', { position: [0, 0.17, 0] }),
      piece(box(0.32, 0.04, 0.5), '#b8453a', { position: [-0.14, 0.42, 0], rotation: [0, 0, 0.62] }),
      piece(box(0.32, 0.04, 0.5), '#a83d33', { position: [0.14, 0.42, 0], rotation: [0, 0, -0.62] }),
      piece(box(0.2, 0.22, 0.02), '#3b2614', { position: [0, 0.12, 0.225] }),
      piece(new CylinderGeometry(0.07, 0.06, 0.04, 10), '#3c7fb3', { position: [0.22, 0.02, 0.32] }),
    ]),
  };
}

/** Fontaine : bassin de pierre, colonne, vasque ; l'eau du bassin et de la vasque à part. */
function fountain() {
  return {
    base: merge([
      piece(new CylinderGeometry(0.42, 0.45, 0.16, 18), '#c9c2b4', { position: [0, 0.08, 0] }),
      piece(new CylinderGeometry(0.07, 0.09, 0.42, 10), '#b9b1a2', { position: [0, 0.3, 0] }),
      piece(new CylinderGeometry(0.17, 0.1, 0.06, 14), '#c9c2b4', { position: [0, 0.53, 0] }),
      piece(new SphereGeometry(0.035, 8, 6), '#b9b1a2', { position: [0, 0.6, 0] }),
    ]),
    water: merge([
      piece(new CylinderGeometry(0.37, 0.37, 0.02, 18), '#38c5d0', { position: [0, 0.14, 0] }),
      piece(new CylinderGeometry(0.14, 0.14, 0.02, 14), '#38c5d0', { position: [0, 0.555, 0] }),
    ]),
  };
}

/** Caisse de lancement des feux d'artifice. */
function fireworks() {
  const tubes = [
    [-0.09, -0.07, '#c0392b'],
    [0.09, -0.06, '#2f6fb3'],
    [0, 0.09, '#e1a92c'],
  ];
  return {
    base: merge([
      piece(box(0.4, 0.2, 0.36), '#8a5a33', { position: [0, 0.1, 0] }),
      piece(box(0.42, 0.03, 0.38), '#6b4426', { position: [0, 0.21, 0] }),
      ...tubes.map(([x, z, color]) =>
        piece(new CylinderGeometry(0.045, 0.045, 0.22, 8), /** @type {string} */ (color), {
          position: [/** @type {number} */ (x), 0.32, /** @type {number} */ (z)],
        }),
      ),
    ]),
  };
}

registerItemModels({
  mango: () => ({
    base: merge([
      mangoTrunk(),
      (() => {
        const canopy = mangoCanopy();
        canopy.translate(0, MANGO_TRUNK_TOP, 0);
        return canopy;
      })(),
    ]),
  }),
  dog: doghouse,
  fountain,
  fireworks,
});

/** Chien : corps, tête, queue et pattes séparés (animés). Hauteur au garrot : 0,2. */
export function dogParts() {
  const fur = '#b5793f';
  const dark = '#5a3a1d';
  const leg = piece(box(0.05, 0.12, 0.05), fur, { position: [0, -0.06, 0] });
  return {
    body: merge([
      piece(box(0.17, 0.13, 0.32), fur, { position: [0, 0, 0] }),
      piece(box(0.12, 0.06, 0.2), '#f0d9b5', { position: [0, -0.05, 0.02] }),
    ]),
    head: merge([
      piece(box(0.14, 0.13, 0.13), fur, { position: [0, 0, 0] }),
      piece(box(0.08, 0.06, 0.08), '#e8cfa6', { position: [0, -0.03, 0.09] }),
      piece(box(0.035, 0.03, 0.02), '#1d1d1d', { position: [0, -0.005, 0.135] }),
      piece(box(0.04, 0.08, 0.03), dark, { position: [-0.07, 0.07, -0.01], rotation: [0, 0, 0.35] }),
      piece(box(0.04, 0.08, 0.03), dark, { position: [0.07, 0.07, -0.01], rotation: [0, 0, -0.35] }),
      piece(box(0.02, 0.02, 0.01), '#1d1d1d', { position: [-0.035, 0.025, 0.066] }),
      piece(box(0.02, 0.02, 0.01), '#1d1d1d', { position: [0.035, 0.025, 0.066] }),
    ]),
    tail: piece(box(0.03, 0.03, 0.13), dark, { position: [0, 0, -0.06] }),
    leg,
  };
}

/** Oiseau : corps et ailes séparés (les ailes battent). */
export function birdParts() {
  return {
    body: merge([
      piece(new SphereGeometry(0.06, 8, 6), '#f4f1e8', { scale: [0.8, 0.8, 1.4] }),
      piece(new SphereGeometry(0.04, 8, 6), '#f4f1e8', { position: [0, 0.03, 0.07] }),
      piece(new ConeGeometry(0.015, 0.05, 4), '#f2a33a', {
        position: [0, 0.025, 0.12],
        rotation: [Math.PI / 2, 0, 0],
      }),
      piece(box(0.06, 0.012, 0.06), '#2f6fb3', { position: [0, 0.01, -0.1] }),
    ]),
    wing: piece(box(0.14, 0.01, 0.07), '#2f6fb3', { position: [0.07, 0, 0] }),
  };
}

/** Voilier : coque et mât ensemble, voile à part (elle se gonfle au vent). */
export function sailboatParts() {
  return {
    hull: merge([
      piece(new SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#f4f1e8', {
        position: [0, 0.12, 0],
        scale: [0.55, 0.5, 1.6],
      }),
      piece(box(0.2, 0.025, 0.56), '#a77b4f', { position: [0, 0.12, 0] }),
      piece(box(0.05, 0.05, 0.12), '#2f6fb3', { position: [0, 0.16, -0.22] }),
      piece(new CylinderGeometry(0.012, 0.014, 0.9, 6), '#6b4a2b', { position: [0, 0.57, 0.05] }),
    ]),
    // Triangle mince, centré sur le mât : visible des deux côtés.
    sail: piece(new ConeGeometry(0.32, 0.76, 3, 1), '#ffffff', {
      position: [0, 0.58, -0.08],
      scale: [0.06, 1, 1],
    }),
  };
}

/** Pièce d'or de la pluie de pièces après un dépôt. */
export const coinGeometry = () =>
  merge([
    piece(new CylinderGeometry(0.11, 0.11, 0.025, 16), '#e5b93a', { rotation: [Math.PI / 2, 0, 0] }),
    piece(new TorusGeometry(0.1, 0.012, 6, 16), '#c9971f'),
  ]);
