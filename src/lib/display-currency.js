import 'server-only';
import { prisma } from './prisma.js';

// Monnaie d'affichage choisie par le joueur dans « Mon compte ». Seul l'affichage change : le
// compte garde sa monnaie (D12).

/** @typedef {import('./transaction.js').Db} Db */

export class DisplayCurrencyError extends Error {
  constructor() {
    super('unknown display currency');
    this.name = 'DisplayCurrencyError';
  }
}

/**
 * @param {{ userId: string, code: string | null }} input code : monnaie connue avec un taux, ou
 *   null pour suivre celle du pays
 * @param {{ db?: Db }} [options]
 */
export async function setDisplayCurrency({ userId, code }, { db = prisma } = {}) {
  if (code !== null) {
    const currency = await db.currency.findUnique({
      where: { code },
      select: { rates: { take: 1, select: { id: true } } },
    });
    if (!currency?.rates.length) throw new DisplayCurrencyError();
  }
  await db.playerProfile.update({ where: { userId }, data: { displayCurrencyCode: code }, select: { userId: true } });
}
