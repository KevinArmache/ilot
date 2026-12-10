import { describe, expect, it } from 'vitest';
import {
  buildableCells,
  coastline,
  createIsland,
  isBuildable,
  isReserved,
  islandRadius,
  PLATEAU_HEIGHT,
  seededRandom,
  terrainHeight,
} from './terrain.js';

const SEEDS = [0, 1, 42, 123456, 987654321, 2147483646];

describe('forme de l’île', () => {
  it('la même graine donne toujours la même côte, deux graines des côtes différentes', () => {
    expect(coastline(42)).toEqual(coastline(42));
    expect(coastline(42)).not.toEqual(coastline(43));
    const random = seededRandom(7);
    const values = Array.from({ length: 1000 }, random);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });

  it('la surface croît à peu près linéairement avec les grands paliers', () => {
    const area = (/** @type {number} */ n) => Math.PI * islandRadius(n) ** 2;
    const step = area(1) - area(0);
    for (const n of [5, 20, 100]) expect(area(n + 1) - area(n)).toBeCloseTo(step, 6);
  });

  it('ne rétrécit jamais : une case constructible le reste après chaque grand palier', () => {
    for (const seed of SEEDS) {
      let previous = buildableCells(createIsland(seed, 0));
      for (let n = 1; n <= 30; n += 1) {
        const island = createIsland(seed, n);
        for (const { x, z } of previous) expect(isBuildable(island, x, z)).toBe(true);
        previous = buildableCells(island);
      }
    }
  }, 20_000); // des milliers de cases : laisse de la marge sur une machine chargée

  it('assez de place pour chaque élément gagné (10 petits paliers par grand palier)', () => {
    for (const seed of SEEDS) {
      for (const n of [0, 1, 2, 5, 10, 25, 50, 100]) {
        expect(buildableCells(createIsland(seed, n)).length).toBeGreaterThanOrEqual(10 * (n + 1) + 5);
      }
    }
  }, 20_000);

  it('la maison et le coffre-fort gardent leurs cases, l’eau n’est pas constructible', () => {
    const island = createIsland(42, 3);
    expect(isReserved(0, 0)).toBe(true);
    expect(isReserved(1, -1)).toBe(true);
    expect(isReserved(2, 0)).toBe(true);
    expect(isBuildable(island, 0, 0)).toBe(false);
    expect(isBuildable(island, 2, 0)).toBe(false);
    expect(isBuildable(island, 0, 2)).toBe(true);
    expect(isBuildable(island, 40, 0)).toBe(false);
    expect(isBuildable(island, 0.5, 2)).toBe(false);
    expect(isBuildable(island, 5000, 0)).toBe(false);
  });

  it('plateau, falaise, plage puis fond de la mer', () => {
    expect(terrainHeight(0, 6)).toBe(PLATEAU_HEIGHT);
    expect(terrainHeight(4.4, 6)).toBeCloseTo(PLATEAU_HEIGHT, 5);
    expect(terrainHeight(4.7, 6)).toBeLessThan(PLATEAU_HEIGHT);
    expect(terrainHeight(5.5, 6)).toBeGreaterThan(0);
    expect(terrainHeight(6.5, 6)).toBeLessThan(0);
    expect(terrainHeight(20, 6)).toBeCloseTo(-0.94, 2);
  });
});
