import { describe, expect, it } from 'vitest';
import { cellKey, checkPlacement, itemsToPlace } from './placement.js';
import { createIsland } from './terrain.js';

describe('éléments gratuits', () => {
  it('un élément par petit palier du record, moins ceux déjà posés', () => {
    expect(itemsToPlace(0, 0)).toBe(0);
    expect(itemsToPlace(1, 0)).toBe(1);
    expect(itemsToPlace(12, 4)).toBe(8);
    expect(itemsToPlace(3, 3)).toBe(0);
    // Plus d'éléments posés que gagnés (palier relevé dans le panel) : rien à poser.
    expect(itemsToPlace(3, 5)).toBe(0);
    expect(itemsToPlace(2_000_000_000, 0)).toBe(1_000_000);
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
