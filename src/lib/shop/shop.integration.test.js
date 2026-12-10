import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPlayer, deposit, rejects, withPlayer } from '@/test/players';
import { getBalances, verifyLedger } from '../ledger/balances.js';
import { purchaseJournal } from '../ledger/operations.js';
import { postJournal } from '../ledger/post.js';
import { getIslandScene, IslandError, moveItem, placeItem, placeShopItem } from '../island/service.js';
import { buildableCells, createIsland } from '../island/terrain.js';
import { createLock } from '../vault/service.js';
import { buyItem, getShop, ShopError } from './service.js';

// Boutique (`pnpm test:db` sur PGlite), catalogue de départ de la migration *_shop, en RDC :
// manguier dès 50 000 FC pour 500 FC, chien dès 100 000 FC pour 1 000 FC, oiseaux dès
// 300 000 FC pour 2 000 FC (3 au plus). Chaque test tourne dans une transaction ANNULÉE.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {Promise<unknown>} promise
 * @param {string} code
 */
async function expectShopError(promise, code) {
  await expect(promise).rejects.toBeInstanceOf(ShopError);
  await expect(promise).rejects.toMatchObject({ code });
}

/** @param {Tx} tx */
async function shopRevenue(tx) {
  const account = await tx.ledgerAccount.findUnique({ where: { key: 'shop_revenue:CDF' }, select: { balance: true } });
  return account?.balance ?? 0n;
}

/** @param {Tx} tx @param {string} userId */
async function islandRecord(tx, userId) {
  return (await tx.island.findUniqueOrThrow({ where: { userId }, select: { record: true } })).record;
}

/** Cases libres d'une île sans grand palier. @param {Tx} tx @param {string} userId */
async function cells(tx, userId) {
  const island = await tx.island.findUniqueOrThrow({ where: { userId }, select: { seed: true } });
  return buildableCells(createIsland(island.seed, 0));
}

/** @param {Tx} tx @param {string} userId @param {string} shopItemId */
function buy(tx, userId, shopItemId, idempotencyKey = randomUUID()) {
  return buyItem({ userId, shopItemId, idempotencyKey }, { db: tx });
}

describe('acheter dans la boutique', () => {
  it('paie avec le disponible, vers shop_revenue, sans toucher au record', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      const shop = await getShop(userId, { db: tx });
      const mango = shop?.entries.find((entry) => entry.kind === 'mango');
      const dog = shop?.entries.find((entry) => entry.kind === 'dog');
      expect(mango).toMatchObject({ unlocked: true, price: 500n, owned: 0, affordable: true });
      expect(dog).toMatchObject({ unlocked: false, missing: 40_000n, progress: 0.6 });

      const revenueBefore = await shopRevenue(tx);
      const purchase = await buy(tx, userId, 'shop-mango');
      expect(purchase).toMatchObject({ kind: 'mango', placement: 'CELL', price: 500n });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 59_500n, locked: 0n });
      expect((await shopRevenue(tx)) - revenueBefore).toBe(500n);
      // Un achat ne fait jamais reculer l'île.
      expect(await islandRecord(tx, userId)).toBe(60_000n);
      expect(await verifyLedger(tx)).toMatchObject({ ok: true });

      const shopAfter = await getShop(userId, { db: tx });
      expect(shopAfter?.entries.find((entry) => entry.kind === 'mango')?.owned).toBe(1);
    });
  });

  it('pose l’objet acheté une seule fois, puis le déplace gratuitement', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      const purchase = await buy(tx, userId, 'shop-mango');
      expect((await getIslandScene(userId, { db: tx }))?.shopToPlace).toEqual([
        { purchaseId: purchase.id, kind: 'mango' },
      ]);
      const [first, second] = await cells(tx, userId);
      const tree = await placeShopItem({ userId, purchaseId: purchase.id, ...first }, { db: tx });
      expect(tree).toMatchObject({ kind: 'mango', ...first });
      await expect(placeShopItem({ userId, purchaseId: purchase.id, ...second }, { db: tx })).rejects.toMatchObject({
        code: 'already_placed',
      });
      const scene = await getIslandScene(userId, { db: tx });
      expect(scene?.shopToPlace).toEqual([]);
      expect(scene?.items.map((item) => item.kind)).toEqual(['mango']);
      // Les éléments gratuits restent à poser à part (6 petits paliers).
      expect(scene?.toPlace).toBe(6);

      const moved = await moveItem({ userId, itemId: tree.id, ...second, rotation: 2 }, { db: tx });
      expect(moved).toMatchObject({ kind: 'mango', ...second, rotation: 2 });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 59_500n });
    });
  });

  it('les oiseaux et le voilier vivent autour de l’île, sans case à choisir', async () => {
    await withPlayer(310_000n, async (tx, userId) => {
      const birds = await buy(tx, userId, 'shop-birds');
      expect(birds.placement).toBe('ROAMING');
      const scene = await getIslandScene(userId, { db: tx });
      expect(scene?.roaming).toEqual([{ id: birds.id, kind: 'birds' }]);
      expect(scene?.shopToPlace).toEqual([]);
      const [cell] = await cells(tx, userId);
      await expect(placeShopItem({ userId, purchaseId: birds.id, ...cell }, { db: tx })).rejects.toBeInstanceOf(
        IslandError,
      );
    });
  });

  it('refuse un objet verrouillé, un solde insuffisant et l’argent bloqué', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      await expectShopError(buy(tx, userId, 'shop-dog'), 'locked');
      await expectShopError(buy(tx, userId, 'shop-unknown'), 'not_found');
    });
    await withPlayer(300_000n, async (tx, userId) => {
      const unlockDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      await createLock({ userId, amount: 299_000n, unlockDate, idempotencyKey: randomUUID() }, { db: tx });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 1_000n, locked: 299_000n });
      // 2 000 FC : le bloqué ne sert jamais à acheter.
      await expectShopError(buy(tx, userId, 'shop-birds'), 'insufficient_funds');
      const shop = await getShop(userId, { db: tx });
      expect(shop?.entries.find((entry) => entry.kind === 'birds')).toMatchObject({
        unlocked: true,
        affordable: false,
      });
      // 1 000 FC : tout le disponible, pas un franc de plus.
      await buy(tx, userId, 'shop-dog');
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 0n, locked: 299_000n });
      await expectShopError(buy(tx, userId, 'shop-mango'), 'insufficient_funds');
      expect(await islandRecord(tx, userId)).toBe(300_000n);
    });
  });

  it('limite par joueur, et un même formulaire envoyé deux fois n’achète qu’une fois', async () => {
    await withPlayer(320_000n, async (tx, userId) => {
      const key = randomUUID();
      const first = await buy(tx, userId, 'shop-birds', key);
      const again = await buy(tx, userId, 'shop-birds', key);
      expect(again.id).toBe(first.id);
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 318_000n });

      await buy(tx, userId, 'shop-birds');
      await buy(tx, userId, 'shop-birds');
      await expectShopError(buy(tx, userId, 'shop-birds'), 'limit_reached');
      const shop = await getShop(userId, { db: tx });
      expect(shop?.entries.find((entry) => entry.kind === 'birds')).toMatchObject({ owned: 3, full: true });

      // La clé d'un autre joueur ne donne jamais son achat.
      const other = await createPlayer(tx);
      await deposit(tx, other, 320_000n);
      await expectShopError(buy(tx, other, 'shop-birds', key), 'conflict');
    });
  });

  it('n’affiche ni ne vend un objet retiré, pas encore en vente ou réservé à un autre pays', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      const now = new Date();
      const specs = [
        { id: 'test-retired', retiredAt: new Date(now.getTime() - 1000) },
        { id: 'test-future', availableFrom: new Date(now.getTime() + 86_400_000) },
        { id: 'test-ivory', countries: ['CI'] },
      ];
      for (const { id, ...spec } of specs) {
        await tx.shopItem.create({
          data: {
            id,
            kind: 'mango',
            name: { fr: id, en: id },
            description: { fr: '', en: '' },
            unlockAtUsd: 0n,
            priceUsd: 5n,
            ...spec,
            prices: { create: { currencyCode: 'CDF', unlockAt: 0n, price: 100n } },
          },
        });
      }
      const shop = await getShop(userId, { db: tx, now });
      expect(shop?.entries.map((entry) => entry.id)).not.toEqual(
        expect.arrayContaining(['test-retired', 'test-future', 'test-ivory']),
      );
      for (const { id } of specs) await expectShopError(buy(tx, userId, id), 'not_found');
    });
  });
});

describe('garde-fous de la base', () => {
  it('refuse un achat sans écriture au ledger, au mauvais prix ou verrouillé', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      const base = { userId, currencyCode: 'CDF', kind: 'mango', placement: /** @type {const} */ ('CELL') };
      // Journal d'un autre montant : 400 FC retirés pour un manguier à 500 FC.
      const cheap = purchaseJournal({ userId, currency: 'CDF', idempotencyKey: `test:${randomUUID()}`, price: 400n });
      const { journalId: cheapId } = await postJournal(tx, cheap);
      expect(
        await rejects(tx, () =>
          tx.purchase.create({
            data: {
              ...base,
              id: randomUUID(),
              shopItemId: 'shop-mango',
              price: 500n,
              idempotencyKey: randomUUID(),
              journalId: cheapId,
            },
          }),
        ),
      ).toContain('ledger entry');
      expect(
        await rejects(tx, () =>
          tx.purchase.create({
            data: {
              ...base,
              id: randomUUID(),
              shopItemId: 'shop-mango',
              price: 400n,
              idempotencyKey: randomUUID(),
              journalId: cheapId,
            },
          }),
        ),
      ).toContain('listed price');

      // Le chien n'est pas débloqué à 60 000 FC, même avec la bonne écriture.
      const dog = purchaseJournal({ userId, currency: 'CDF', idempotencyKey: `test:${randomUUID()}`, price: 1_000n });
      const { journalId: dogId } = await postJournal(tx, dog);
      expect(
        await rejects(tx, () =>
          tx.purchase.create({
            data: {
              ...base,
              kind: 'dog',
              id: randomUUID(),
              shopItemId: 'shop-dog',
              price: 1_000n,
              idempotencyKey: randomUUID(),
              journalId: dogId,
            },
          }),
        ),
      ).toContain('still locked');
    });
  });

  it('un achat ne se modifie ni ne s’efface ; un objet se pose avec son propre achat', async () => {
    await withPlayer(60_000n, async (tx, userId) => {
      const purchase = await buy(tx, userId, 'shop-mango');
      expect(
        await rejects(tx, () => tx.$executeRaw`UPDATE "purchase" SET "price" = 1 WHERE "id" = ${purchase.id}`),
      ).toContain('immutable');
      expect(await rejects(tx, () => tx.$executeRaw`DELETE FROM "purchase" WHERE "id" = ${purchase.id}`)).toContain(
        'immutable',
      );

      const [first, second, third] = await cells(tx, userId);
      const shopItem = (/** @type {Record<string, unknown>} */ data) =>
        tx.placedItem.create({
          data: { id: randomUUID(), userId, source: 'SHOP', x: first.x, z: first.z, kind: 'mango', ...data },
        });
      expect(await rejects(tx, () => shopItem({}))).toContain('own purchase');
      expect(await rejects(tx, () => shopItem({ purchaseId: purchase.id, kind: 'dog' }))).toContain('own purchase');

      const other = await createPlayer(tx);
      expect(
        await rejects(tx, () =>
          tx.placedItem.create({
            data: {
              id: randomUUID(),
              userId: other,
              source: 'SHOP',
              purchaseId: purchase.id,
              kind: 'mango',
              x: 0,
              z: 3,
            },
          }),
        ),
      ).toContain('own purchase');

      // Un élément gratuit n'a pas d'achat ; un objet posé garde son achat.
      expect(
        await rejects(tx, () =>
          tx.placedItem.create({
            data: { id: randomUUID(), userId, source: 'MILESTONE', purchaseId: purchase.id, kind: 'palm', ...second },
          }),
        ),
      ).toContain('no purchase');
      const tree = await placeShopItem({ userId, purchaseId: purchase.id, ...third }, { db: tx });
      const palm = await placeItem({ userId, kind: 'palm', ...second }, { db: tx });
      expect(
        await rejects(tx, () => tx.placedItem.update({ where: { id: palm.id }, data: { purchaseId: purchase.id } })),
      ).toContain('only the cell');
      expect(
        await rejects(tx, () =>
          tx.placedItem.create({
            data: { id: randomUUID(), userId, source: 'SHOP', purchaseId: purchase.id, kind: 'mango', ...first },
          }),
        ),
      ).toMatch(/purchaseId|Unique/);
      expect(tree.kind).toBe('mango');
    });
  });
});
