import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deposit, rejects, withPlayer } from '@/test/players';
import { buyItem, getShop } from '../shop/service.js';
import { setManualRate } from './refresh.js';

// Taux de change, réseaux et compteurs de l'île (`pnpm test:db` sur PGlite, taux de test :
// 2 000 FC pour 1 $, petit palier 10 000 FC, grand palier 100 000 FC). Chaque test tourne
// dans une transaction ANNULÉE.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {Tx} tx
 * @param {string} userId
 */
function island(tx, userId) {
  return tx.island.findUniqueOrThrow({
    where: { userId },
    select: { record: true, smallCount: true, bigCount: true },
  });
}

/**
 * @param {Tx} tx
 * @param {bigint} smallMilestone
 * @param {bigint} bigMilestone
 */
function setCdfMilestones(tx, smallMilestone, bigMilestone) {
  return tx.currency.update({ where: { code: 'CDF' }, data: { smallMilestone, bigMilestone } });
}

describe("compteurs de l'île", () => {
  it('ne baissent jamais quand le franc baisse, montent quand il remonte', async () => {
    await withPlayer(250_000n, async (tx, userId) => {
      expect(await island(tx, userId)).toEqual({ record: 250_000n, smallCount: 25, bigCount: 2 });

      // Le franc perd la moitié de sa valeur : paliers doublés, l'île ne rétrécit pas.
      await setCdfMilestones(tx, 20_000n, 200_000n);
      expect(await island(tx, userId)).toMatchObject({ smallCount: 25, bigCount: 2 });
      await deposit(tx, userId, 100_000n);
      expect(await island(tx, userId)).toEqual({ record: 350_000n, smallCount: 25, bigCount: 2 });
      await deposit(tx, userId, 200_000n);
      expect(await island(tx, userId)).toEqual({ record: 550_000n, smallCount: 27, bigCount: 2 });

      // Il remonte : seuils plus bas, les compteurs suivent tout de suite.
      await setCdfMilestones(tx, 5_000n, 50_000n);
      expect(await island(tx, userId)).toMatchObject({ smallCount: 110, bigCount: 11 });
    });
  });

  it('les événements de record comptent les paliers réellement gagnés', async () => {
    await withPlayer(25_000n, async (tx, userId) => {
      await setCdfMilestones(tx, 20_000n, 200_000n);
      await deposit(tx, userId, 20_000n);
      const events = await tx.islandRecordEvent.findMany({
        where: { userId },
        orderBy: { id: 'asc' },
        select: { oldRecord: true, newRecord: true, smallCrossed: true, bigAfter: true },
      });
      expect(events).toEqual([
        { oldRecord: 0n, newRecord: 25_000n, smallCrossed: 2n, bigAfter: 0n },
        { oldRecord: 25_000n, newRecord: 45_000n, smallCrossed: 0n, bigAfter: 0n },
      ]);
    });
  });

  it('la base refuse des compteurs qui reculent', async () => {
    await withPlayer(30_000n, async (tx, userId) => {
      await tx.island.update({ where: { userId }, data: { smallCount: 1, bigCount: 0 } });
      expect(await island(tx, userId)).toMatchObject({ smallCount: 3 });
    });
  });
});

describe('taux de change', () => {
  it("s'ajoutent sans jamais se modifier, le dollar vaut toujours 1", async () => {
    await withPlayer(0n, async (tx) => {
      const latest = await tx.exchangeRate.findFirstOrThrow({
        where: { currencyCode: 'CDF' },
        orderBy: { id: 'desc' },
      });
      expect(latest.unitsPerUsd).toBe(2_000_000_000n);
      expect(
        await rejects(tx, () => tx.$executeRaw`UPDATE "exchangeRate" SET "unitsPerUsd" = 1 WHERE "id" = ${latest.id}`),
      ).toMatch(/immutable/);
      expect(await rejects(tx, () => tx.$executeRaw`DELETE FROM "exchangeRate" WHERE "id" = ${latest.id}`)).toMatch(
        /immutable/,
      );
      expect(
        await rejects(tx, () =>
          tx.exchangeRate.create({
            data: {
              currencyCode: 'USD',
              unitsPerUsd: 990_000n,
              source: 'manual',
              sourceRate: '0.99',
              observedAt: new Date(),
            },
          }),
        ),
      ).toMatch(/exchangeRate_values_check/);
      expect(
        await rejects(tx, () =>
          tx.exchangeRate.create({
            data: {
              currencyCode: 'CDF',
              unitsPerUsd: 2_100_000_000n,
              source: 'bank',
              sourceRate: '2100',
              observedAt: new Date(),
            },
          }),
        ),
      ).toMatch(/exchangeRate_values_check/);
    });
  });
});

describe('pays et réseaux', () => {
  it("un pays sans réseau de dépôt ne s'ouvre pas", async () => {
    await withPlayer(0n, async (tx) => {
      expect(await tx.paymentNetwork.count({ where: { countryCode: 'NG', payinAvailable: true } })).toBe(0);
      expect(await rejects(tx, () => tx.$executeRaw`UPDATE "country" SET "isOpen" = true WHERE "code" = 'NG'`)).toMatch(
        /no payment network/,
      );
      // Fermé puis rouvert : un pays avec un opérateur de dépôt s'ouvre.
      await tx.country.update({ where: { code: 'GH' }, data: { isOpen: false } });
      await tx.country.update({ where: { code: 'GH' }, data: { isOpen: true } });
    });
  });

  it("un réseau est dans la monnaie de son pays ou en dollars, l'opérateur du joueur est de son pays", async () => {
    await withPlayer(0n, async (tx, userId) => {
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            INSERT INTO "paymentNetwork" ("code", "countryCode", "currencyCode", "providerCountry", "name",
                                          "payinAvailable", "payoutAvailable", "updatedAt")
            VALUES ('test_cd_xof', 'CD', 'XOF', 'CD', 'Test', true, true, now())`,
        ),
      ).toMatch(/not the currency of CD/);
      const congolese = await tx.paymentNetwork.findFirstOrThrow({
        where: { countryCode: 'CD' },
        select: { code: true },
      });
      const ivorian = await tx.paymentNetwork.findFirstOrThrow({
        where: { countryCode: 'CI' },
        select: { code: true },
      });
      await tx.playerProfile.update({ where: { userId }, data: { networkCode: congolese.code } });
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "playerProfile" SET "networkCode" = ${ivorian.code} WHERE "userId" = ${userId}`,
        ),
      ).toMatch(/is not a network of CD/);
    });
  });
});

describe('boutique et baisse de la monnaie', () => {
  it('un objet débloqué reste achetable quand son seuil en francs monte', async () => {
    await withPlayer(50_000n, async (tx, userId) => {
      // Le franc baisse : 2 400 FC pour 1 $, le manguier (25 $) passe de 50 000 à 60 000 FC.
      await setManualRate({ code: 'CDF', unitsPerUsd: 2_400_000_000n, actorId: userId, db: tx });
      const shop = await getShop(userId, { db: tx });
      expect(shop?.entries.find((entry) => entry.id === 'shop-mango')).toMatchObject({
        unlockAt: 60_000n,
        price: 600n,
        unlocked: true,
      });
      // Le chien (50 $ = 10 petits paliers) reste verrouillé : 5 paliers seulement.
      expect(shop?.entries.find((entry) => entry.id === 'shop-dog')).toMatchObject({ unlocked: false });
      await expect(
        buyItem({ userId, shopItemId: 'shop-mango', idempotencyKey: randomUUID() }, { db: tx }),
      ).resolves.toMatchObject({ kind: 'mango', price: 600n });
      await expect(
        buyItem({ userId, shopItemId: 'shop-dog', idempotencyKey: randomUUID() }, { db: tx }),
      ).rejects.toMatchObject({ code: 'locked' });
    });
  });
});
