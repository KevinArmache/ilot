'use client';

import { create } from 'zustand';

// État de la scène 3D uniquement (section 11.6) : caméra, sélection, placement en cours,
// panneau ouvert, pluie de pièces après un dépôt, qualité graphique. Jamais de montant, de record, de droit ni d'inventaire : ces données
// viennent du serveur en props et ne passent pas par ce store.

/**
 * @typedef {'high' | 'light'} Quality
 * @typedef {{ mode: 'place', kind: string }
 *   | { mode: 'move', itemId: string, kind: string }
 *   | { mode: 'shop', purchaseId: string, kind: string }} Placing
 * @typedef {'house' | 'vault' | 'shop' | 'leaderboards' | null} Panel
 *
 * @typedef {object} IslandSceneState
 * @property {number} turns quarts de tour de la caméra
 * @property {{ x: number, z: number }} target point visé au sol
 * @property {number} zoom pixels par unité (caméra orthographique)
 * @property {string | null} selectedId
 * @property {Panel} panel
 * @property {Placing | null} placing
 * @property {{ x: number, z: number } | null} cell case choisie pendant un placement
 * @property {number} rotation sens de l'élément en cours de placement (0 à 3)
 * @property {Quality | null} quality null tant que l’appareil n’est pas connu (pas de scène)
 * @property {boolean} unsupported pas de WebGL : un message remplace la scène
 * @property {boolean} partyPending pluie de pièces demandée, lancée à la première image de la scène
 * @property {number} partyAt début de la pluie de pièces (Date.now()), 0 sinon
 * @property {(turns: number) => void} turn
 * @property {(target: { x: number, z: number }, zoom?: number) => void} moveCamera
 * @property {(id: string | null) => void} select
 * @property {(panel: Panel) => void} openPanel
 * @property {(placing: Placing, cell?: { x: number, z: number } | null, rotation?: number) => void} startPlacing
 * @property {(cell: { x: number, z: number } | null) => void} chooseCell
 * @property {() => void} rotateItem
 * @property {() => void} stopPlacing
 * @property {(quality: Quality) => void} setQuality
 * @property {() => void} markUnsupported
 * @property {() => void} requestParty
 * @property {() => void} startParty
 */

export const useIslandStore = create(
  /** @returns {IslandSceneState} */
  (set) => ({
    turns: 0,
    target: { x: 0, z: 0 },
    zoom: 0,
    selectedId: null,
    panel: null,
    placing: null,
    cell: null,
    rotation: 0,
    quality: null,
    unsupported: false,
    partyPending: false,
    partyAt: 0,
    turn: (turns) => set((state) => ({ turns: state.turns + turns })),
    moveCamera: (target, zoom) => set((state) => ({ target, zoom: zoom ?? state.zoom })),
    select: (id) => set({ selectedId: id, panel: null }),
    openPanel: (panel) => set({ panel, selectedId: null }),
    startPlacing: (placing, cell = null, rotation = 0) =>
      set({ placing, cell, rotation, selectedId: null, panel: null }),
    chooseCell: (cell) => set({ cell }),
    rotateItem: () => set((state) => ({ rotation: (state.rotation + 1) % 4 })),
    stopPlacing: () => set({ placing: null, cell: null, rotation: 0 }),
    setQuality: (quality) => set({ quality }),
    markUnsupported: () => set({ unsupported: true, quality: null }),
    requestParty: () => set({ partyPending: true }),
    startParty: () => set({ partyPending: false, partyAt: Date.now() }),
  }),
);

// Qualité choisie par l'app seule (plus de bouton depuis le 2026-12-10) : nouvelle clé, pour
// qu'un ancien choix manuel ne la fige pas.
const QUALITY_KEY = 'ilot-quality-auto';

/**
 * Le navigateur sait-il dessiner en 3D avec la carte graphique ? Sans WebGL, ou avec un rendu
 * logiciel (aucune carte graphique utilisable), la scène bloquerait l'écran : on montre le
 * message de repli. Le contexte d'essai est rendu aussitôt.
 */
export function webglSupported() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|softpipe|software/i.test(renderer);
  } catch {
    return false;
  }
}

/**
 * Qualité déduite de l'appareil : « légère » pour les téléphones modestes (peu de mémoire ou de
 * cœurs) et en mode économie de données, ou après une île trop lente sur cet appareil.
 *
 * @returns {Quality}
 */
export function initialQuality() {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    if (saved === 'high' || saved === 'light') return saved;
  } catch {
    // Stockage indisponible : on devine.
  }
  const device = /** @type {Navigator & { deviceMemory?: number, connection?: { saveData?: boolean } }} */ (navigator);
  const weak = (device.deviceMemory ?? 4) <= 3 || (navigator.hardwareConcurrency ?? 4) <= 4;
  return weak || device.connection?.saveData ? 'light' : 'high';
}

/** @param {Quality} quality */
export function saveQuality(quality) {
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    // Choix gardé pour cette visite seulement.
  }
}
