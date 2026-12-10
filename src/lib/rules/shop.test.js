import { describe, expect, it } from 'vitest';
import { canAfford, isUnlocked, remainingToUnlock } from './shop.js';
import { nextRecord } from './milestones.js';

// Catalogue de départ de la section 5.1 (francs congolais, réglable dans le panel).
const CATALOGUE = [
  { item: 'mango-tree', unlockAt: 50_000n, price: 500n },
  { item: 'dog', unlockAt: 100_000n, price: 1_000n },
  { item: 'fountain', unlockAt: 200_000n, price: 1_500n },
  { item: 'birds', unlockAt: 300_000n, price: 2_000n },
  { item: 'sailboat', unlockAt: 500_000n, price: 2_500n },
  { item: 'fireworks', unlockAt: 1_000_000n, price: 5_000n },
];

describe('déblocage des objets par le record', () => {
  it.each(CATALOGUE)('$item : verrouillé juste avant $unlockAt FC, débloqué à $unlockAt FC', ({ unlockAt }) => {
    expect(isUnlocked(unlockAt - 1n, unlockAt)).toBe(false);
    expect(remainingToUnlock(unlockAt - 1n, unlockAt)).toBe(1n);
    expect(isUnlocked(unlockAt, unlockAt)).toBe(true);
    expect(remainingToUnlock(unlockAt, unlockAt)).toBe(0n);
  });

  it('« Dès 100 000 FC » : un record de 60 000 FC voit le chien verrouillé, à 40 000 FC près', () => {
    expect(remainingToUnlock(60_000n, 100_000n)).toBe(40_000n);
  });

  it('reste débloqué quand la monnaie baisse, grâce aux paliers déjà gagnés', () => {
    // Manguier à 25 $ : seuil passé de 50 000 à 60 000 FC, record 50 000 FC, 5 petits paliers de 5 $.
    const earned = { earnedUsd: 5n * 500n, unlockAtUsd: 2_500n };
    expect(isUnlocked(50_000n, 60_000n)).toBe(false);
    expect(isUnlocked(50_000n, 60_000n, earned)).toBe(true);
    expect(remainingToUnlock(50_000n, 60_000n, earned)).toBe(0n);
    expect(isUnlocked(40_000n, 60_000n, { earnedUsd: 4n * 500n, unlockAtUsd: 2_500n })).toBe(false);
  });
});

describe('achat', () => {
  it('le chien coûte 1 000 FC, payés avec le disponible', () => {
    const dog = CATALOGUE[1];
    expect(canAfford(1_000n, dog.price)).toBe(true);
    expect(canAfford(999n, dog.price)).toBe(false);
  });

  it('ne fait jamais reculer l’îlot : le record reste le même après l’achat', () => {
    const record = 120_000n;
    const totalAfterPurchase = 120_000n - 1_000n;
    expect(nextRecord(record, totalAfterPurchase)).toBe(record);
  });
});
