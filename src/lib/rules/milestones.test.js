import { describe, expect, it } from 'vitest';
import { crossedMilestones, milestoneCount, milestoneProgress, nextRecord, remainingToNext } from './milestones.js';

// Seuils de départ de la section 3.1 (réglables par monnaie dans le panel).
// USD en centimes : 5 $ = 500, 50 $ = 5 000.
const THRESHOLDS = {
  CDF: { small: 10_000n, big: 100_000n },
  XOF: { small: 3_000n, big: 30_000n },
  USD: { small: 500n, big: 5_000n },
};

describe('paliers : floor(record / seuil)', () => {
  it.each([
    ['CDF', 0n, 0n, 0n],
    ['CDF', 9_999n, 0n, 0n],
    ['CDF', 10_000n, 1n, 0n],
    ['CDF', 25_000n, 2n, 0n],
    ['CDF', 100_000n, 10n, 1n],
    ['CDF', 1_500_000n, 150n, 15n],
    ['XOF', 3_000n, 1n, 0n],
    ['XOF', 31_000n, 10n, 1n],
    ['USD', 499n, 0n, 0n],
    ['USD', 4_999n, 9n, 0n],
    ['USD', 5_000n, 10n, 1n],
  ])('%s, record %s → %s petits et %s grands paliers', (currency, record, small, big) => {
    const thresholds = THRESHOLDS[/** @type {keyof typeof THRESHOLDS} */ (currency)];
    expect(milestoneCount(record, thresholds.small)).toBe(small);
    expect(milestoneCount(record, thresholds.big)).toBe(big);
  });

  it('refuse un seuil nul', () => {
    expect(() => milestoneCount(10n, 0n)).toThrow(RangeError);
  });
});

describe('record d’épargne : max(record, solde total)', () => {
  it('monte avec un dépôt', () => {
    expect(nextRecord(50_000n, 150_000n)).toBe(150_000n);
  });

  it('ne baisse jamais après un retrait ou un achat', () => {
    expect(nextRecord(150_000n, 99_000n)).toBe(150_000n);
  });

  it('compte l’argent bloqué (le solde total comprend le bloqué)', () => {
    const available = 20_000n;
    const locked = 100_000n;
    expect(nextRecord(100_000n, available + locked)).toBe(120_000n);
  });
});

describe('paliers franchis', () => {
  it('compte chaque petit palier dépassé par le nouveau record', () => {
    // 95 000 → 125 000 : 100 000, 110 000 et 120 000
    expect(crossedMilestones(95_000n, 125_000n, THRESHOLDS.CDF.small)).toBe(3n);
  });

  it('ne compte rien quand le record ne monte pas (anti-triche : dépôt puis retrait)', () => {
    expect(crossedMilestones(125_000n, 125_000n, THRESHOLDS.CDF.small)).toBe(0n);
    expect(crossedMilestones(125_000n, 0n, THRESHOLDS.CDF.small)).toBe(0n);
  });
});

describe('« Plus que X » pour le prochain palier', () => {
  it('Plus que 5 000 FC !', () => {
    expect(remainingToNext(5_000n, 5_000n, THRESHOLDS.CDF.small)).toBe(5_000n);
  });

  it('pile sur un palier, vise le suivant', () => {
    expect(remainingToNext(10_000n, 10_000n, THRESHOLDS.CDF.small)).toBe(10_000n);
  });

  it('après un retrait, compte aussi l’écart avec le record', () => {
    // record 95 000, solde retombé à 40 000 : le prochain palier est 100 000
    expect(remainingToNext(95_000n, 40_000n, THRESHOLDS.CDF.small)).toBe(60_000n);
  });

  it('après une baisse de la monnaie, vise le palier qui suit ceux déjà gagnés', () => {
    // 25 petits paliers gagnés à 10 000 FC ; le seuil passe à 20 000 FC, record 350 000 :
    // le 26e palier arrive à 520 000 FC.
    expect(remainingToNext(350_000n, 350_000n, 20_000n, 25n)).toBe(170_000n);
    expect(remainingToNext(350_000n, 350_000n, 20_000n, 3n)).toBe(10_000n);
  });
});

describe('milestoneProgress', () => {
  it('donne la part du seuil déjà parcourue, de 0 à 100', () => {
    expect(milestoneProgress(10_000n, 10_000n)).toBe(0);
    expect(milestoneProgress(7_500n, 10_000n)).toBe(25);
    expect(milestoneProgress(1n, 10_000n)).toBe(99);
    expect(milestoneProgress(0n, 10_000n)).toBe(100);
    // Après un retrait, il manque plus d'un seuil : la barre est vide, jamais négative.
    expect(milestoneProgress(25_000n, 10_000n)).toBe(0);
    expect(milestoneProgress(5n, 0n)).toBe(0);
  });
});
