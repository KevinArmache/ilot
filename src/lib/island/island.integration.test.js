import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { createTestProvider } from '../payments/test-provider.js';
import { applyProviderEvent, createDeposit } from '../payments/service.js';
import { buildableCells, createIsland } from './terrain.js';
import { getIslandScene, IslandError, moveItem, placeItem } from './service.js';

// Éléments posés sur l'île (`pnpm test:db` sur PGlite). Chaque test tourne dans une
// transaction ANNULÉE. En RDC : petit palier 10 000 FC, grand palier 100 000 FC.

const provider = createTestProvider('island-integration-test-secret-0123456789');

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {Tx} tx
 * @param {string} userId
 * @param {bigint} amount
 */
async function deposit(tx, userId, amount) {
  const payment = await createDeposit({ userId, amount, idempotencyKey: randomUUID(), provider }, { db: tx });
  await applyProviderEvent(
    'test',
    {
      eventId: randomUUID(),
      providerRef: payment.providerRef ?? '',
      status: 'succeeded',
      amount: payment.providerAmount,
      currency: payment.currency,
      payload: { test: true },
    },
    { db: tx },
  );
}

/**
 * Joueur de test en RDC qui a déjà déposé `amount`.
 *
 * @param {bigint} amount
 * @param {(tx: Tx, userId: string) => Promise<void>} run
 */
async function withPlayer(amount, run) {
  try {
    await prisma.$transaction(
      async (tx) => {
        const userId = await createPlayer(tx);
        if (amount > 0n) await deposit(tx, userId, amount);
        await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

/** @param {Tx} tx */
async function createPlayer(tx) {
  const userId = `test-${randomUUID()}`;
  await tx.user.create({ data: { id: userId, name: '', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() } });
  await saveOnboarding(
    tx,
    userId,
    {
      countryCode: 'CD',
      currencyCode: 'CDF',
      locale: 'fr',
      legalName: 'Awa Mbuyi',
      mobileMoneyNumber: '+243812345678',
      pin: '2580',
    },
    await hashPin('2580', process.env.PIN_PEPPER ?? ''),
  );
  return userId;
}

/**
 * @param {Tx} tx
 * @param {() => Promise<unknown>} statement
 */
async function rejects(tx, statement) {
  await tx.$executeRawUnsafe('SAVEPOINT guard');
  try {
    await statement();
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT guard');
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('statement should have been refused');
}

/**
 * @param {Promise<unknown>} promise
 * @param {string} code
 */
async function expectIslandError(promise, code) {
  await expect(promise).rejects.toBeInstanceOf(IslandError);
  await expect(promise).rejects.toMatchObject({ code });
}

/** Deux cases libres du plateau pour une île donnée. @param {Tx} tx @param {string} userId */
async function freeCells(tx, userId) {
  const island = await tx.island.findUniqueOrThrow({ where: { userId }, select: { seed: true } });
  return buildableCells(createIsland(island.seed, 0));
}

describe('poser les éléments gagnés', () => {
  it('un élément par petit palier, pas un de plus', async () => {
    await withPlayer(25_000n, async (tx, userId) => {
      const cells = await freeCells(tx, userId);
      expect(await getIslandScene(userId, { db: tx })).toMatchObject({ bigCount: 0, toPlace: 2, items: [] });

      const palm = await placeItem({ userId, kind: 'palm', ...cells[0], rotation: 1 }, { db: tx });
      expect(palm).toMatchObject({ kind: 'palm', ...cells[0], rotation: 1 });
      await placeItem({ userId, kind: 'lamp', ...cells[1] }, { db: tx });

      await expectIslandError(placeItem({ userId, kind: 'tree', ...cells[2] }, { db: tx }), 'nothing_to_place');
      const scene = await getIslandScene(userId, { db: tx });
      expect(scene?.toPlace).toBe(0);
      expect(scene?.items.map((item) => item.kind)).toEqual(['palm', 'lamp']);
      // Le record ne baisse pas : un retrait plus tard ne reprend aucun élément.
      expect(scene?.record).toBe(25_000n);
    });
  });

  it('refuse la maison, le coffre-fort, l’eau, une case prise et une sorte inconnue', async () => {
    await withPlayer(50_000n, async (tx, userId) => {
      const [first] = await freeCells(tx, userId);
      await placeItem({ userId, kind: 'bush', ...first }, { db: tx });
      await expectIslandError(placeItem({ userId, kind: 'tree', ...first }, { db: tx }), 'occupied');
      await expectIslandError(placeItem({ userId, kind: 'tree', x: 0, z: 0 }, { db: tx }), 'not_buildable');
      await expectIslandError(placeItem({ userId, kind: 'tree', x: 2, z: 0 }, { db: tx }), 'not_buildable');
      await expectIslandError(placeItem({ userId, kind: 'tree', x: 40, z: 0 }, { db: tx }), 'not_buildable');
      await expectIslandError(placeItem({ userId, kind: 'castle', x: 0, z: 3 }, { db: tx }), 'unknown_kind');
    });
  });

  it('sans dépôt, rien à poser ; un grand palier agrandit l’île', async () => {
    await withPlayer(0n, async (tx, userId) => {
      expect(await getIslandScene(userId, { db: tx })).toMatchObject({ bigCount: 0, toPlace: 0 });
      await expectIslandError(placeItem({ userId, kind: 'palm', x: 0, z: 2 }, { db: tx }), 'nothing_to_place');
      await deposit(tx, userId, 100_000n);
      expect(await getIslandScene(userId, { db: tx })).toMatchObject({ bigCount: 1, toPlace: 10 });
    });
  });
});

describe('déplacer', () => {
  it('change de case et de sens, jamais sur une case prise ni l’élément d’un autre', async () => {
    await withPlayer(20_000n, async (tx, userId) => {
      const cells = await freeCells(tx, userId);
      const palm = await placeItem({ userId, kind: 'palm', ...cells[0] }, { db: tx });
      const tree = await placeItem({ userId, kind: 'tree', ...cells[1] }, { db: tx });

      const moved = await moveItem({ userId, itemId: palm.id, ...cells[2], rotation: 3 }, { db: tx });
      expect(moved).toMatchObject({ id: palm.id, ...cells[2], rotation: 3 });
      // Sur place : seulement tourner.
      expect(await moveItem({ userId, itemId: palm.id, ...cells[2], rotation: 2 }, { db: tx })).toMatchObject({
        rotation: 2,
      });
      await expectIslandError(moveItem({ userId, itemId: palm.id, ...cells[1] }, { db: tx }), 'occupied');
      await expectIslandError(moveItem({ userId, itemId: palm.id, x: 0, z: 0 }, { db: tx }), 'not_buildable');

      const other = await createPlayer(tx);
      await expectIslandError(moveItem({ userId: other, itemId: tree.id, ...cells[3] }, { db: tx }), 'not_found');
    });
  });
});

describe('garde-fous de la base', () => {
  it('limite, cases réservées, champs figés et éléments de boutique', async () => {
    await withPlayer(10_000n, async (tx, userId) => {
      const cells = await freeCells(tx, userId);
      const insert = (/** @type {Record<string, unknown>} */ values) =>
        tx.placedItem.create({ data: { id: randomUUID(), userId, kind: 'palm', ...cells[0], ...values } });

      expect(await rejects(tx, () => insert({ x: 1, z: 1 }))).toMatch(/placedItem_reserved_check/);
      expect(await rejects(tx, () => insert({ x: 2, z: 0 }))).toMatch(/placedItem_reserved_check/);
      expect(await rejects(tx, () => insert({ kind: 'Palm tree' }))).toMatch(/placedItem_kind_check/);
      expect(await rejects(tx, () => insert({ rotation: 4 }))).toMatch(/placedItem_rotation_check/);
      // Un objet de la boutique ne se pose qu'avec son achat (migration *_shop).
      expect(await rejects(tx, () => insert({ source: 'SHOP' }))).toMatch(/own purchase/);

      const item = await insert({});
      // Un seul petit palier : le deuxième élément gratuit est refusé par la base elle-même.
      expect(await rejects(tx, () => insert({ ...cells[1] }))).toMatch(/no milestone item left/);
      expect(await rejects(tx, () => tx.placedItem.update({ where: { id: item.id }, data: { kind: 'tree' } }))).toMatch(
        /only the cell and the rotation/,
      );
      await tx.placedItem.update({ where: { id: item.id }, data: { ...cells[1], rotation: 2 } });
    });
  });
});
