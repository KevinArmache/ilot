import { describe, expect, it } from 'vitest';
import { localized, shopEntries } from './catalog.js';

/** @param {Partial<import('./catalog.js').ShopRow>} row @returns {import('./catalog.js').ShopRow} */
const item = (row) => ({
  id: 'shop-dog',
  kind: 'dog',
  name: { fr: 'Petit chien', en: 'Little dog' },
  description: { fr: '', en: '' },
  placement: 'CELL',
  maxPerPlayer: null,
  unlockAt: 100_000n,
  unlockAtUsd: 5_000n,
  price: 1_000n,
  ...row,
});

describe('vue de la boutique', () => {
  it('« Dès 100 000 FC » et la progression tant que le record n’y est pas', () => {
    const [dog] = shopEntries({ items: [item({})], record: 25_000n, available: 25_000n, owned: new Map() });
    expect(dog).toMatchObject({ unlocked: false, missing: 75_000n, progress: 0.25, owned: 0, full: false });
  });

  it('débloqué dès que le record atteint le seuil, même si le solde a baissé depuis', () => {
    const [dog] = shopEntries({ items: [item({})], record: 100_000n, available: 500n, owned: new Map() });
    expect(dog).toMatchObject({ unlocked: true, missing: 0n, progress: 1, affordable: false });
  });

  it('reste débloqué après une baisse de la monnaie : 10 petits paliers de 5 $ valent 50 $', () => {
    const [dog] = shopEntries({
      items: [item({ unlockAt: 120_000n })],
      record: 100_000n,
      earnedUsd: 10n * 500n,
      available: 500n,
      owned: new Map(),
    });
    expect(dog).toMatchObject({ unlocked: true, missing: 0n, progress: 1 });
  });

  it('compte les exemplaires et la limite par joueur', () => {
    const [birds] = shopEntries({
      items: [item({ id: 'shop-birds', kind: 'birds', maxPerPlayer: 3, placement: 'ROAMING' })],
      record: 300_000n,
      available: 10_000n,
      owned: new Map([['shop-birds', 3]]),
    });
    expect(birds).toMatchObject({ owned: 3, full: true, affordable: true });
  });

  it('texte dans la langue du joueur, sinon en français', () => {
    expect(localized({ fr: 'Manguier', en: 'Mango tree' }, 'en')).toBe('Mango tree');
    expect(localized({ fr: 'Manguier' }, 'en')).toBe('Manguier');
    expect(localized(null, 'fr')).toBe('');
  });
});
