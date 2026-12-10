import { describe, expect, it } from 'vitest';
import { cellKey, checkPlacement, itemsToPlace } from './placement.js';
import { createIsland } from './terrain.js';

describe('éléments gratuits', () => {
  it('un élément par petit palier du record, moins ceux déjà posés', () => {
    expect(itemsToPlace(0n, 10_000n, 0)).toBe(0);
    expect(itemsToPlace(9_999n, 10_000n, 0)).toBe(0);
    expect(itemsToPlace(10_000n, 10_000n, 0)).toBe(1);
    expect(itemsToPlace(125_000n, 10_000n, 4)).toBe(8);
    expect(itemsToPlace(30_000n, 10_000n, 3)).toBe(0);
    // Plus d'éléments posés que gagnés (palier relevé dans le panel) : rien à poser.
    expect(itemsToPlace(30_000n, 10_000n, 5)).toBe(0);
    expect(itemsToPlace(10n ** 18n, 1n, 0)).toBe(1_000_000);
  });

  it('une case libre du plateau seulement', () => {
    const island = createIsland(42, 0);
    const occupied = new Set([cellKey(0, 2)]);
    expect(checkPlacement({ island, x: -2, z: 0, occupied })).toBeNull();
    expect(checkPlacement({ island, x: 0, z: 2, occupied })).toBe('occupied');
    expect(checkPlacement({ island, x: 0, z: 0, occupied })).toBe('not_buildable');
    expect(checkPlacement({ island, x: 30, z: 0, occupied })).toBe('not_buildable');
  });
});
