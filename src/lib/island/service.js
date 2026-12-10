import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { getFreeItems } from '../settings.js';
import { milestoneCount } from '../rules/milestones.js';
import { cellKey, checkPlacement, itemsToPlace } from './placement.js';
import { createIsland } from './terrain.js';

// L'île d'un joueur : forme (graine et grands paliers), éléments posés, éléments à poser.
// Le serveur décide seul : la scène 3D propose une case, ce module la vérifie.
// Verrou : la ligne de l'île (FOR UPDATE), comme les dépôts qui mettent le record à jour.

/** @typedef {import('../transaction.js').Tx} Tx */
/** @typedef {import('../transaction.js').Db} Db */

/** Taille d'île maximale dessinée (au-delà, l'île ne grandit plus à l'écran). */
const MAX_DRAWN_BIG_MILESTONES = 100_000;

/** @typedef {'no_island' | 'unknown_kind' | 'nothing_to_place' | 'not_buildable' | 'occupied' | 'not_found' | 'already_placed'} IslandErrorCode */

export class IslandError extends Error {
  /** @param {IslandErrorCode} code */
  constructor(code) {
    super(code);
    this.name = 'IslandError';
    this.code = code;
  }
}

/**
 * @param {bigint} record
 * @param {bigint} bigMilestone
 */
export function drawnBigCount(record, bigMilestone) {
  const count = milestoneCount(record, bigMilestone);
  return count > BigInt(MAX_DRAWN_BIG_MILESTONES) ? MAX_DRAWN_BIG_MILESTONES : Number(count);
}

/**
 * Ligne de l'île verrouillée, avec les seuils de paliers de sa monnaie.
 *
 * @param {Tx} tx
 * @param {string} userId
 */
export async function lockIsland(tx, userId) {
  /** @type {{ seed: number, record: bigint, currencyCode: string, smallMilestone: bigint, bigMilestone: bigint }[]} */
  const rows = await tx.$queryRaw`
    SELECT i."seed", i."record", i."currencyCode", c."smallMilestone", c."bigMilestone"
    FROM "island" i JOIN "currency" c ON c."code" = i."currencyCode"
    WHERE i."userId" = ${userId}
    FOR UPDATE OF i`;
  if (!rows.length) throw new IslandError('no_island');
  return rows[0];
}

/**
 * @param {number} rotation
 */
function normalizeRotation(rotation) {
  return Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
}

/**
 * Pose un élément gagné à un petit palier.
 *
 * @param {{ userId: string, kind: string, x: number, z: number, rotation?: number }} input
 * @param {{ db?: Db }} [options]
 */
export async function placeItem({ userId, kind, x, z, rotation = 0 }, { db = prisma } = {}) {
  return inTransaction(db, async (tx) => {
    const island = await lockIsland(tx, userId);
    const freeItems = /** @type {readonly string[]} */ (await getFreeItems({ db: tx }));
    if (!freeItems.includes(kind)) throw new IslandError('unknown_kind');

    const placed = await tx.placedItem.findMany({ where: { userId }, select: { x: true, z: true, source: true } });
    const placedFree = placed.filter((item) => item.source === 'MILESTONE').length;
    if (itemsToPlace(island.record, island.smallMilestone, placedFree) <= 0) throw new IslandError('nothing_to_place');

    const shape = createIsland(island.seed, drawnBigCount(island.record, island.bigMilestone));
    const occupied = new Set(placed.map((item) => cellKey(item.x, item.z)));
    const refused = checkPlacement({ island: shape, x, z, occupied });
    if (refused) throw new IslandError(refused);

    return tx.placedItem.create({
      data: { id: randomUUID(), userId, kind, source: 'MILESTONE', x, z, rotation: normalizeRotation(rotation) },
      select: { id: true, kind: true, x: true, z: true, rotation: true },
    });
  });
}

/**
 * Pose un objet acheté dans la boutique (une seule fois ; ensuite, il se déplace gratuitement).
 *
 * @param {{ userId: string, purchaseId: string, x: number, z: number, rotation?: number }} input
 * @param {{ db?: Db }} [options]
 */
export async function placeShopItem({ userId, purchaseId, x, z, rotation = 0 }, { db = prisma } = {}) {
  return inTransaction(db, async (tx) => {
    const island = await lockIsland(tx, userId);
    const purchase = await tx.purchase.findFirst({
      where: { id: purchaseId, userId, placement: 'CELL' },
      select: { kind: true, placedItem: { select: { id: true } } },
    });
    if (!purchase) throw new IslandError('not_found');
    if (purchase.placedItem) throw new IslandError('already_placed');

    const placed = await tx.placedItem.findMany({ where: { userId }, select: { x: true, z: true } });
    const shape = createIsland(island.seed, drawnBigCount(island.record, island.bigMilestone));
    const occupied = new Set(placed.map((item) => cellKey(item.x, item.z)));
    const refused = checkPlacement({ island: shape, x, z, occupied });
    if (refused) throw new IslandError(refused);

    return tx.placedItem.create({
      data: {
        id: randomUUID(),
        userId,
        kind: purchase.kind,
        source: 'SHOP',
        purchaseId,
        x,
        z,
        rotation: normalizeRotation(rotation),
      },
      select: { id: true, kind: true, x: true, z: true, rotation: true },
    });
  });
}

/**
 * Déplace (ou tourne) un élément déjà posé.
 *
 * @param {{ userId: string, itemId: string, x: number, z: number, rotation?: number }} input
 * @param {{ db?: Db }} [options]
 */
export async function moveItem({ userId, itemId, x, z, rotation = 0 }, { db = prisma } = {}) {
  return inTransaction(db, async (tx) => {
    const island = await lockIsland(tx, userId);
    const placed = await tx.placedItem.findMany({ where: { userId }, select: { id: true, x: true, z: true } });
    const item = placed.find((candidate) => candidate.id === itemId);
    if (!item) throw new IslandError('not_found');

    const shape = createIsland(island.seed, drawnBigCount(island.record, island.bigMilestone));
    const occupied = new Set(placed.filter((other) => other.id !== itemId).map((other) => cellKey(other.x, other.z)));
    const refused = checkPlacement({ island: shape, x, z, occupied });
    if (refused) throw new IslandError(refused);

    return tx.placedItem.update({
      where: { id: itemId },
      data: { x, z, rotation: normalizeRotation(rotation) },
      select: { id: true, kind: true, x: true, z: true, rotation: true },
    });
  });
}

/**
 * Ce que la scène 3D doit dessiner, sans aucun montant : forme, niveau, éléments posés,
 * éléments gagnés à poser, objets achetés encore à poser, objets qui vivent autour de l'île.
 *
 * @param {string} userId
 * @param {{ db?: Db }} [options]
 */
export async function getIslandScene(userId, { db = prisma } = {}) {
  const island = await db.island.findUnique({
    where: { userId },
    select: {
      seed: true,
      record: true,
      currency: { select: { smallMilestone: true, bigMilestone: true } },
      items: {
        select: { id: true, kind: true, source: true, x: true, z: true, rotation: true },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!island) return null;
  const purchases = await db.purchase.findMany({
    where: { userId, OR: [{ placement: 'ROAMING' }, { placedItem: null }] },
    select: { id: true, kind: true, placement: true },
    orderBy: { createdAt: 'asc' },
  });
  const placedFree = island.items.filter((item) => item.source === 'MILESTONE').length;
  return {
    seed: island.seed,
    record: island.record,
    bigCount: drawnBigCount(island.record, island.currency.bigMilestone),
    toPlace: itemsToPlace(island.record, island.currency.smallMilestone, placedFree),
    items: island.items.map(({ id, kind, x, z, rotation }) => ({ id, kind, x, z, rotation })),
    shopToPlace: purchases
      .filter((purchase) => purchase.placement === 'CELL')
      .map(({ id, kind }) => ({ purchaseId: id, kind })),
    roaming: purchases.filter((purchase) => purchase.placement === 'ROAMING').map(({ id, kind }) => ({ id, kind })),
  };
}
