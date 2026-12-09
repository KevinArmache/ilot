import { describe, expect, it } from 'vitest';
import { milestoneCount } from './milestones.js';
import { houseLevel } from './house.js';

// Table de la section 3.2 (grand palier de 100 000 FC). La liste des niveaux est un réglage.
const LEVELS = ['cabin', 'house', 'villa', 'building', 'tower', 'skyscraper'];
const BIG_CDF = 100_000n;

describe('niveau de la maison selon le record', () => {
  it.each([
    [0n, 'cabin', 0n],
    [99_999n, 'cabin', 0n],
    [100_000n, 'house', 0n],
    [199_999n, 'house', 0n],
    [200_000n, 'villa', 0n],
    [300_000n, 'building', 0n],
    [400_000n, 'tower', 0n],
    [500_000n, 'skyscraper', 0n],
    [600_000n, 'skyscraper', 1n],
    [1_000_000n, 'skyscraper', 5n],
    [1_500_000n, 'skyscraper', 10n],
  ])('record %s FC → %s, +%s étages', (record, level, extraFloors) => {
    expect(houseLevel(milestoneCount(record, BIG_CDF), LEVELS)).toEqual({ level, extraFloors });
  });

  it('monte sans fin', () => {
    expect(houseLevel(10_005n, LEVELS)).toEqual({ level: 'skyscraper', extraFloors: 10_000n });
  });

  it('suit la liste réglée dans le panel', () => {
    expect(houseLevel(3n, ['hut', 'tower'])).toEqual({ level: 'tower', extraFloors: 2n });
    expect(() => houseLevel(1n, [])).toThrow(RangeError);
  });
});
