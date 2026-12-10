import { describe, expect, it } from 'vitest';
import { withPlayer } from '@/test/players';
import { DisplayCurrencyError, setDisplayCurrency } from './display-currency.js';

// Monnaie d'affichage (`pnpm test:db` sur PGlite), dans une transaction annulée à la fin.

describe('monnaie d’affichage', () => {
  it('suit le pays par défaut, prend toute monnaie qui a un taux, refuse les autres', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const read = () =>
        tx.playerProfile.findUniqueOrThrow({
          where: { userId },
          select: { currencyCode: true, displayCurrencyCode: true },
        });
      expect(await read()).toEqual({ currencyCode: 'CDF', displayCurrencyCode: null });

      await setDisplayCurrency({ userId, code: 'KES' }, { db: tx });
      // Le compte ne change pas de monnaie : seul l'affichage suit le choix.
      expect(await read()).toEqual({ currencyCode: 'CDF', displayCurrencyCode: 'KES' });

      await expect(setDisplayCurrency({ userId, code: 'EUR' }, { db: tx })).rejects.toBeInstanceOf(
        DisplayCurrencyError,
      );
      await setDisplayCurrency({ userId, code: null }, { db: tx });
      expect(await read()).toEqual({ currencyCode: 'CDF', displayCurrencyCode: null });
    });
  });
});
