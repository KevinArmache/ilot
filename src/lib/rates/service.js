import 'server-only';
import { prisma } from '../prisma.js';

// Taux de change en vigueur : la dernière ligne de exchangeRate pour chaque monnaie (la table
// garde tout l'historique, rien n'y est jamais modifié). Un taux dit combien d'unités de la
// monnaie valent 1 $, en millionièmes (voir rules/exchange.js).

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('@prisma/client').PrismaClient | Tx} Db */
/**
 * @typedef {{ code: string, symbol: string, decimals: number, rate: bigint, observedAt: Date, source: string }} RatedCurrency
 */

/**
 * Toutes les monnaies avec leur taux en vigueur.
 *
 * @param {{ db?: Db }} [options]
 * @returns {Promise<Map<string, RatedCurrency>>}
 */
export async function getRatedCurrencies({ db = prisma } = {}) {
  const currencies = await db.currency.findMany({
    select: {
      code: true,
      symbol: true,
      decimals: true,
      rates: { orderBy: { id: 'desc' }, take: 1, select: { unitsPerUsd: true, observedAt: true, source: true } },
    },
    orderBy: { code: 'asc' },
  });
  /** @type {Map<string, RatedCurrency>} */
  const rated = new Map();
  for (const currency of currencies) {
    const [latest] = currency.rates;
    if (!latest) throw new Error(`no exchange rate for ${currency.code}`);
    rated.set(currency.code, {
      code: currency.code,
      symbol: currency.symbol,
      decimals: currency.decimals,
      rate: latest.unitsPerUsd,
      observedAt: latest.observedAt,
      source: latest.source,
    });
  }
  return rated;
}

/**
 * Une monnaie avec son taux en vigueur.
 *
 * @param {string} code
 * @param {{ db?: Db }} [options]
 * @returns {Promise<RatedCurrency>}
 */
export async function getRatedCurrency(code, { db = prisma } = {}) {
  const currency = await db.currency.findUniqueOrThrow({
    where: { code },
    select: {
      code: true,
      symbol: true,
      decimals: true,
      rates: { orderBy: { id: 'desc' }, take: 1, select: { unitsPerUsd: true, observedAt: true, source: true } },
    },
  });
  const [latest] = currency.rates;
  if (!latest) throw new Error(`no exchange rate for ${code}`);
  return {
    code: currency.code,
    symbol: currency.symbol,
    decimals: currency.decimals,
    rate: latest.unitsPerUsd,
    observedAt: latest.observedAt,
    source: latest.source,
  };
}
