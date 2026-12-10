import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { recordAudit } from '../audit.js';
import { getBalances } from '../ledger/balances.js';
import { purchaseJournal } from '../ledger/operations.js';
import { InsufficientFundsError, postJournal } from '../ledger/post.js';
import { drawnBigCount, IslandError, lockIsland } from '../island/service.js';
import { buildableCells, createIsland } from '../island/terrain.js';
import { canAfford, isUnlocked } from '../rules/shop.js';
import { shopEntries } from './catalog.js';
import { getUsdAmounts } from '../settings.js';

// Boutique d'objets vivants (section 5) : objets en vente pour un joueur et achat.
// Un achat retire le prix du disponible (jamais du bloqué) vers shop_revenue, dans la même
// transaction que la ligne `purchase` ; la base vérifie à nouveau prix, seuil, limite et pays.
// Le record ne bouge pas : seul un dépôt le met à jour.

/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {import('../transaction.js').Tx} Tx */

/**
 * @typedef {'no_island' | 'not_found' | 'locked' | 'limit_reached' | 'no_room' | 'insufficient_funds' | 'conflict'} ShopErrorCode
 */

export class ShopError extends Error {
  /** @param {ShopErrorCode} code */
  constructor(code) {
    super(code);
    this.name = 'ShopError';
    this.code = code;
  }
}

/**
 * Objets en vente aujourd'hui dans le pays et la monnaie du joueur.
 *
 * @param {Db} db
 * @param {{ countryCode: string, currencyCode: string, now: Date, shopItemId?: string }} filter
 */
async function itemsOnSale(db, { countryCode, currencyCode, now, shopItemId }) {
  const rows = await db.shopItem.findMany({
    where: {
      ...(shopItemId ? { id: shopItemId } : {}),
      availableFrom: { lte: now },
      OR: [{ retiredAt: null }, { retiredAt: { gt: now } }],
      prices: { some: { currencyCode } },
    },
    select: {
      id: true,
      kind: true,
      name: true,
      description: true,
      placement: true,
      maxPerPlayer: true,
      countries: true,
      unlockAtUsd: true,
      prices: { where: { currencyCode }, select: { unlockAt: true, price: true } },
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows
    .filter((row) => row.countries.length === 0 || row.countries.includes(countryCode))
    .map(({ prices, countries: _countries, ...row }) => ({ ...row, ...prices[0] }));
}

/**
 * Boutique d'un joueur : objets en vente, verrouillés ou non, avec ce qu'il possède déjà.
 *
 * @param {string} userId
 * @param {{ db?: Db, now?: Date }} [options]
 */
export async function getShop(userId, { db = prisma, now = new Date() } = {}) {
  const profile = await db.playerProfile.findUnique({
    where: { userId },
    select: {
      countryCode: true,
      currencyCode: true,
      user: { select: { island: { select: { record: true, smallCount: true } } } },
    },
  });
  const island = profile?.user.island;
  if (!profile || !island) return null;
  const { countryCode, currencyCode } = profile;
  const [items, balances, purchases, usd] = await Promise.all([
    itemsOnSale(db, { countryCode, currencyCode, now }),
    getBalances(db, userId, currencyCode),
    db.purchase.groupBy({ by: ['shopItemId'], where: { userId }, _count: { _all: true } }),
    getUsdAmounts({ db }),
  ]);
  const owned = new Map(purchases.map((row) => [row.shopItemId, row._count._all]));
  return {
    available: balances.available,
    entries: shopEntries({
      items,
      record: island.record,
      earnedUsd: BigInt(island.smallCount) * usd.smallMilestone,
      available: balances.available,
      owned,
    }),
  };
}

/**
 * Achète un objet avec le solde disponible. Même clé de formulaire : même achat, jamais deux.
 *
 * @param {{
 *   userId: string,
 *   shopItemId: string,
 *   idempotencyKey: string,
 *   now?: Date,
 *   headers?: Pick<Headers, 'get'>,
 * }} input
 * @param {{ db?: Db }} [options]
 */
export async function buyItem({ userId, shopItemId, idempotencyKey, now = new Date(), headers }, { db = prisma } = {}) {
  const existing = await findPurchase(db, userId, idempotencyKey);
  if (existing) return existing;
  try {
    return await inTransaction(db, async (tx) => {
      // Verrou de l'île : deux achats simultanés du même joueur passent l'un après l'autre.
      const island = await lockIsland(tx, userId).catch((error) => {
        throw error instanceof IslandError ? new ShopError('no_island') : error;
      });
      const profile = await tx.playerProfile.findUnique({ where: { userId }, select: { countryCode: true } });
      if (!profile) throw new ShopError('no_island');
      const [item] = await itemsOnSale(tx, {
        countryCode: profile.countryCode,
        currencyCode: island.currencyCode,
        now,
        shopItemId,
      });
      if (!item) throw new ShopError('not_found');
      const usd = await getUsdAmounts({ db: tx });
      const earned = { earnedUsd: BigInt(island.smallCount) * usd.smallMilestone, unlockAtUsd: item.unlockAtUsd };
      if (!isUnlocked(island.record, item.unlockAt, earned)) throw new ShopError('locked');
      if (item.maxPerPlayer !== null) {
        const bought = await tx.purchase.count({ where: { userId, shopItemId } });
        if (bought >= item.maxPerPlayer) throw new ShopError('limit_reached');
      }
      if (item.placement === 'CELL' && !(await hasRoom(tx, userId, island))) throw new ShopError('no_room');
      const { available } = await getBalances(tx, userId, island.currencyCode);
      if (!canAfford(available, item.price)) throw new ShopError('insufficient_funds');

      const id = randomUUID();
      const journal = purchaseJournal({
        userId,
        currency: island.currencyCode,
        idempotencyKey: `purchase:${id}`,
        metadata: { purchaseId: id, shopItemId, kind: item.kind },
        price: item.price,
      });
      let journalId;
      try {
        ({ journalId } = await postJournal(tx, journal, { createdById: userId }));
      } catch (error) {
        if (error instanceof InsufficientFundsError) throw new ShopError('insufficient_funds');
        throw error;
      }
      const purchase = await tx.purchase.create({
        data: {
          id,
          userId,
          shopItemId,
          kind: item.kind,
          placement: item.placement,
          currencyCode: island.currencyCode,
          price: item.price,
          idempotencyKey,
          journalId,
        },
        select: purchaseFields,
      });
      await recordAudit(tx, {
        actorId: userId,
        action: 'shop.purchased',
        targetType: 'purchase',
        targetId: id,
        data: { shopItemId, kind: item.kind, price: item.price, currency: island.currencyCode },
        headers,
      });
      return purchase;
    });
  } catch (error) {
    // Double envoi du même formulaire : l'autre requête a gagné, on rend son achat.
    if (!(error instanceof ShopError)) {
      const winner = await findPurchase(db, userId, idempotencyKey).catch(() => null);
      if (winner) return winner;
    }
    throw error;
  }
}

const purchaseFields = { id: true, userId: true, kind: true, placement: true, price: true, createdAt: true };

/**
 * @param {Db} db
 * @param {string} userId
 * @param {string} idempotencyKey
 */
async function findPurchase(db, userId, idempotencyKey) {
  const purchase = await db.purchase.findUnique({ where: { idempotencyKey }, select: purchaseFields });
  if (purchase && purchase.userId !== userId) throw new ShopError('conflict');
  return purchase;
}

/**
 * Reste-t-il une case libre pour un objet de plus (objets achetés pas encore posés compris) ?
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {{ seed: number, bigCount: number }} island
 */
async function hasRoom(tx, userId, island) {
  const [placed, waiting] = await Promise.all([
    tx.placedItem.count({ where: { userId } }),
    tx.purchase.count({ where: { userId, placement: 'CELL', placedItem: null } }),
  ]);
  const cells = buildableCells(createIsland(island.seed, drawnBigCount(island.bigCount))).length;
  return placed + waiting + 1 <= cells;
}
