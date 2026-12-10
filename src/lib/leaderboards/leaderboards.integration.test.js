import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPlayer, deposit, rejects, withPlayer } from '@/test/players';
import { addSetting, getSetting } from '../settings.js';
import {
  acceptFriendInvite,
  createFriendInvite,
  FriendError,
  listFriends,
  readFriendInvite,
  removeFriend,
} from '../friends/service.js';
import { getLeaderboard, LeaderboardError, setCity, setLeaderboardConsent, setPseudonym } from './service.js';

// Classements et amis (`pnpm test:db` sur PGlite). Joueurs en RDC (francs congolais, fuseau de
// Kinshasa) : petit palier 10 000 FC, grand palier 100 000 FC. Chaque test tourne dans une
// transaction ANNULÉE à la fin.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('./service.js').Board} Board */

const BOARDS = /** @type {Board[]} */ (['streak', 'month', 'island']);
const AFRICA = /** @type {const} */ ({ kind: 'africa' });

/** @param {Tx} tx @param {string} userId */
const grant = (tx, userId, showCity = false) => setLeaderboardConsent({ userId, grant: true, showCity }, { db: tx });

/**
 * Noms visibles dans un classement.
 *
 * @param {Tx} tx
 * @param {string} viewerId
 * @param {Board} board
 * @param {import('./service.js').Scope} [scope]
 * @param {Date} [now]
 */
async function names(tx, viewerId, board, scope = AFRICA, now) {
  const result = await getLeaderboard({ viewerId, board, scope, now }, { db: tx });
  return result.rows.map((row) => row.name);
}

/** @param {Tx} tx @param {string} userId */
async function pseudonymOf(tx, userId) {
  return (await tx.playerProfile.findUniqueOrThrow({ where: { userId }, select: { pseudonym: true } })).pseudonym;
}

/**
 * Événement de record daté à la main (voyage dans le temps, dans la transaction du test
 * seulement) : la base n'accepte d'ordinaire que ceux écrits par son trigger.
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {{ oldRecord: bigint, newRecord: bigint, at: string }} event
 */
async function recordEventAt(tx, userId, { oldRecord, newRecord, at }) {
  await tx.$executeRawUnsafe('ALTER TABLE "islandRecordEvent" DISABLE TRIGGER "islandRecordEvent_insert_guard"');
  await tx.$executeRaw`
    INSERT INTO "islandRecordEvent" ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter", "createdAt")
    VALUES (${userId}, 'CDF', ${oldRecord}, ${newRecord}, ${newRecord / 10_000n - oldRecord / 10_000n},
            ${newRecord / 100_000n}, ${at}::timestamp)`;
  await tx.$executeRawUnsafe('ALTER TABLE "islandRecordEvent" ENABLE TRIGGER "islandRecordEvent_insert_guard"');
}

/**
 * Dépôts réussis datés à la main (même voyage dans le temps).
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {string[]} dates ISO, du plus ancien au plus récent
 * @param {bigint} [amount]
 */
async function depositsAt(tx, userId, dates, amount = 2_000n) {
  for (const at of dates) {
    await deposit(tx, userId, amount);
    await tx.$executeRawUnsafe('ALTER TABLE "payment" DISABLE TRIGGER "payment_completed_guard"');
    await tx.$executeRaw`
      UPDATE "payment" SET "completedAt" = ${at}::timestamp
      WHERE "id" = (SELECT "id" FROM "payment" WHERE "userId" = ${userId} AND "kind" = 'DEPOSIT'
                    ORDER BY "createdAt" DESC, "completedAt" DESC LIMIT 1)`;
    await tx.$executeRawUnsafe('ALTER TABLE "payment" ENABLE TRIGGER "payment_completed_guard"');
  }
}

/**
 * Toutes les valeurs d'une réponse (clés et feuilles).
 *
 * @param {unknown} value
 * @param {{ keys: string[], leaves: unknown[] }} [found]
 */
function walk(value, found = { keys: [], leaves: [] }) {
  if (Array.isArray(value)) value.forEach((item) => walk(item, found));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      found.keys.push(key);
      walk(item, found);
    }
  } else found.leaves.push(value);
  return found;
}

describe('accord pour les classements publics (D14)', () => {
  it('un nouveau compte n’apparaît dans aucun classement public, même après des dépôts', async () => {
    await withPlayer(250_000n, async (tx, userId) => {
      const other = await createPlayer(tx);
      await deposit(tx, other, 120_000n);
      await grant(tx, other);
      const profile = await tx.playerProfile.findUniqueOrThrow({
        where: { userId },
        select: { leaderboardPublic: true, leaderboardShowCity: true, pseudonym: true },
      });
      expect(profile).toMatchObject({ leaderboardPublic: false, leaderboardShowCity: false });
      for (const board of BOARDS) {
        const scopes = [AFRICA, { kind: 'country', code: 'CD' }];
        for (const scope of /** @type {import('./service.js').Scope[]} */ (scopes)) {
          const seenByOther = await getLeaderboard({ viewerId: other, board, scope }, { db: tx });
          expect(seenByOther.rows.map((row) => row.name)).not.toContain(profile.pseudonym);
          // Lui voit sa place, pour lui seul : « Tu serais… ».
          const seenBySelf = await getLeaderboard({ viewerId: userId, board, scope }, { db: tx });
          expect(seenBySelf.rows.some((row) => row.me)).toBe(false);
          expect(seenBySelf.viewer).toMatchObject({ listed: false });
        }
      }
      const island = await getLeaderboard({ viewerId: userId, board: 'island', scope: AFRICA }, { db: tx });
      expect(island.viewer).toEqual({ rank: 1, listed: false, score: 2 });
      expect(island.rows.map((row) => row.rank)).toEqual([1]);
    });
  });

  it('l’accord le fait apparaître, le retrait le fait disparaître aussitôt ; chaque geste est daté', async () => {
    await withPlayer(120_000n, async (tx, userId) => {
      const viewer = await createPlayer(tx);
      const pseudonym = await pseudonymOf(tx, userId);
      await grant(tx, userId);
      for (const board of BOARDS) expect(await names(tx, viewer, board)).toContain(pseudonym);
      const mine = await getLeaderboard({ viewerId: userId, board: 'island', scope: AFRICA }, { db: tx });
      expect(mine.viewer).toEqual({ rank: 1, listed: true, score: 1 });
      expect(mine.rows.find((row) => row.me)?.name).toBe(pseudonym);

      await setLeaderboardConsent({ userId, grant: false }, { db: tx });
      for (const board of BOARDS) expect(await names(tx, viewer, board)).not.toContain(pseudonym);
      const history = await tx.leaderboardConsent.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { action: true, createdAt: true },
      });
      expect(history.map((row) => row.action)).toEqual(['GRANTED', 'REVOKED']);
      expect(history.every((row) => row.createdAt instanceof Date)).toBe(true);
      const audit = await tx.auditLog.findMany({
        where: { targetId: userId, action: { startsWith: 'leaderboard.consent' } },
      });
      expect(audit).toHaveLength(2);
      // Rien ne change sans changement : pas de ligne en double.
      expect(await setLeaderboardConsent({ userId, grant: false }, { db: tx })).toEqual({ changed: false });
    });
  });

  it('la base refuse tout autre chemin vers les classements publics', async () => {
    await withPlayer(0n, async (tx, userId) => {
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "playerProfile" SET "leaderboardPublic" = true WHERE "userId" = ${userId}`,
        ),
      ).toMatch(/only through leaderboardConsent/);
      await grant(tx, userId);
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "playerProfile" SET "leaderboardShowCity" = true WHERE "userId" = ${userId}`,
        ),
      ).toMatch(/only through leaderboardConsent/);
      expect(
        await rejects(tx, () => tx.$executeRaw`DELETE FROM "leaderboardConsent" WHERE "userId" = ${userId}`),
      ).toMatch(/immutable/);
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "leaderboardConsent" SET "action" = 'GRANTED' WHERE "userId" = ${userId}`,
        ),
      ).toMatch(/immutable/);
    });
  });
});

describe('aucun montant dans les classements publics', () => {
  it('ni montant, ni record, ni nom réel, ni numéro, ni identifiant dans les réponses', async () => {
    await withPlayer(137_913n, async (tx, userId) => {
      const other = await createPlayer(tx);
      await deposit(tx, other, 254_681n);
      await grant(tx, userId, true);
      await grant(tx, other);
      const amounts = new Set(['137913', '254681', '140671', '259775', '137 913', '254 681']);
      const forbiddenKeys = [
        'record',
        'amount',
        'balance',
        'available',
        'locked',
        'total',
        'price',
        'fee',
        'legalName',
      ];
      for (const board of BOARDS) {
        for (const scope of /** @type {import('./service.js').Scope[]} */ ([AFRICA, { kind: 'country', code: 'CD' }])) {
          const result = await getLeaderboard({ viewerId: userId, board, scope }, { db: tx });
          const { keys, leaves } = walk(JSON.parse(JSON.stringify(result)));
          expect(keys.filter((key) => forbiddenKeys.includes(key) || /mobile|phone|email|userId/i.test(key))).toEqual(
            [],
          );
          for (const leaf of leaves) {
            expect(amounts.has(String(leaf).replace(/\s/g, ' '))).toBe(false);
            expect(String(leaf)).not.toMatch(/Mbuyi|\+243|test-/);
          }
        }
      }
    });
  });
});

describe('scores', () => {
  it('« Le mois » repart à zéro le 1er à 00:00, heure de Kinshasa', async () => {
    await withPlayer(0n, async (tx, userId) => {
      // 30 novembre 23:59:59 à Kinshasa (UTC+1), puis 1er décembre 00:00.
      await recordEventAt(tx, userId, { oldRecord: 0n, newRecord: 30_000n, at: '2026-11-30T22:59:59' });
      await recordEventAt(tx, userId, { oldRecord: 30_000n, newRecord: 50_000n, at: '2026-11-30T23:00:00' });
      const score = async (/** @type {string} */ now) =>
        (await getLeaderboard({ viewerId: userId, board: 'month', scope: AFRICA, now: new Date(now) }, { db: tx }))
          .viewer?.score;
      expect(await score('2026-11-30T22:59:59.500Z')).toBe(3);
      expect(await score('2026-11-30T23:00:00.000Z')).toBe(2);
      expect(await score('2026-12-31T22:59:00.000Z')).toBe(2);
      expect(await score('2026-12-31T23:00:00.000Z')).toBe(0);
    });
  });

  it('chaque dépôt qui bat le record compte ses petits paliers ; un retrait ne retire rien', async () => {
    await withPlayer(25_000n, async (tx, userId) => {
      await deposit(tx, userId, 20_000n);
      const events = await tx.islandRecordEvent.findMany({
        where: { userId },
        orderBy: { id: 'asc' },
        select: { oldRecord: true, newRecord: true, smallCrossed: true, bigAfter: true },
      });
      expect(events).toEqual([
        { oldRecord: 0n, newRecord: 25_000n, smallCrossed: 2n, bigAfter: 0n },
        { oldRecord: 25_000n, newRecord: 45_000n, smallCrossed: 2n, bigAfter: 0n },
      ]);
      const month = await getLeaderboard({ viewerId: userId, board: 'month', scope: AFRICA }, { db: tx });
      expect(month.viewer?.score).toBe(4);
      // Le code ne peut pas écrire d'événement lui-même.
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            INSERT INTO "islandRecordEvent" ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter")
            VALUES (${userId}, 'CDF', 45000, 900000, 85, 9)`,
        ),
      ).toMatch(/island trigger only/);
    });
  });

  it('« Régularité » compte les semaines d’affilée (du lundi, heure du pays) avec un dépôt suffisant', async () => {
    await withPlayer(0n, async (tx, regular) => {
      const broken = await createPlayer(tx);
      const lapsed = await createPlayer(tx);
      const lastWeek = await createPlayer(tx);
      // Mercredi 9 décembre 2026. Semaine en cours : depuis le lundi 7 à 00:00 à Kinshasa (6 à 23:00 UTC).
      const now = new Date('2026-12-09T12:00:00Z');
      await depositsAt(tx, regular, ['2026-11-23T10:00:00', '2026-11-30T09:00:00', '2026-12-06T23:30:00']);
      await depositsAt(tx, broken, ['2026-11-23T10:00:00', '2026-12-08T10:00:00']);
      await depositsAt(tx, lapsed, ['2026-11-25T10:00:00']);
      // Dimanche 6 décembre 23:30 UTC = lundi 7 à 00:30 à Kinshasa ; 22:30 UTC = dimanche 23:30.
      await depositsAt(tx, lastWeek, ['2026-12-06T22:30:00']);
      const streak = async (/** @type {string} */ userId, at = now) =>
        (await getLeaderboard({ viewerId: userId, board: 'streak', scope: AFRICA, now: at }, { db: tx })).viewer?.score;
      expect(await streak(regular)).toBe(3);
      expect(await streak(broken)).toBe(1);
      expect(await streak(lapsed)).toBe(0);
      // La semaine passée compte encore tant que la semaine en cours n'est pas finie…
      expect(await streak(lastWeek)).toBe(1);
      // … et la série tombe à zéro une fois une semaine entière manquée.
      expect(await streak(lastWeek, new Date('2026-12-13T22:59:00Z'))).toBe(1);
      expect(await streak(lastWeek, new Date('2026-12-13T23:00:00Z'))).toBe(0);

      // Un dépôt sous le minimum de la série ne compte pas (2 000 FC = 1 $ < 2,50 $).
      const usd = /** @type {Record<string, unknown>} */ (await getSetting('amounts.usd', { db: tx }));
      await addSetting(tx, { key: 'amounts.usd', value: { ...usd, streakMinDeposit: '250' } });
      expect(await streak(regular)).toBe(0);
    });
  });

  it('égalité : le premier arrivé au score passe devant', async () => {
    await withPlayer(0n, async (tx, early) => {
      const late = await createPlayer(tx);
      const viewer = await createPlayer(tx);
      await recordEventAt(tx, late, { oldRecord: 0n, newRecord: 20_000n, at: '2026-12-03T10:00:00' });
      await recordEventAt(tx, early, { oldRecord: 0n, newRecord: 20_000n, at: '2026-12-02T10:00:00' });
      await grant(tx, early);
      await grant(tx, late);
      const now = new Date('2026-12-09T12:00:00Z');
      expect(await names(tx, viewer, 'month', AFRICA, now)).toEqual([
        await pseudonymOf(tx, early),
        await pseudonymOf(tx, late),
      ]);
      // Sans accord, le spectateur voit la place qu'il aurait : derrière les deux, à égalité arrivée plus tard.
      await recordEventAt(tx, viewer, { oldRecord: 0n, newRecord: 20_000n, at: '2026-12-04T10:00:00' });
      const seen = await getLeaderboard({ viewerId: viewer, board: 'month', scope: AFRICA, now }, { db: tx });
      expect(seen.viewer).toEqual({ rank: 3, listed: false, score: 2 });
    });
  });

  it('« Les plus grands îlots » : niveau de la maison, jamais le montant', async () => {
    await withPlayer(320_000n, async (tx, userId) => {
      await grant(tx, userId);
      const result = await getLeaderboard({ viewerId: userId, board: 'island', scope: AFRICA }, { db: tx });
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({ rank: 1, score: 3, me: true, city: null });
      expect(result.rows[0].island).toMatchObject({ bigCount: 3, level: 'building', extraFloors: 0 });
    });
  });
});

describe('périmètres', () => {
  it('par pays et par ville ; la ville n’est montrée qu’avec l’accord du joueur', async () => {
    await withPlayer(220_000n, async (tx, kinshasa) => {
      const goma = await createPlayer(tx);
      await deposit(tx, goma, 110_000n);
      await setCity({ userId: kinshasa, cityId: 'CD-kinshasa' }, { db: tx });
      await setCity({ userId: goma, cityId: 'CD-goma' }, { db: tx });
      await grant(tx, kinshasa, true);
      await grant(tx, goma, false);
      const city = await getLeaderboard(
        { viewerId: goma, board: 'island', scope: { kind: 'city', id: 'CD-kinshasa' } },
        { db: tx },
      );
      expect(city.rows.map((row) => [row.name, row.city])).toEqual([[await pseudonymOf(tx, kinshasa), 'Kinshasa']]);
      const country = await getLeaderboard(
        { viewerId: goma, board: 'island', scope: { kind: 'country', code: 'CD' } },
        { db: tx },
      );
      expect(country.rows.map((row) => row.city)).toEqual(['Kinshasa', null]);
      // Hors de sa ville, le joueur n'est ni classé ni placé.
      expect(city.viewer).toBeNull();
      expect(await names(tx, goma, 'island', { kind: 'country', code: 'CI' })).toEqual([]);
      await expect(setCity({ userId: goma, cityId: 'CI-abidjan' }, { db: tx })).rejects.toMatchObject({ code: 'city' });
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "playerProfile" SET "cityId" = 'SN-dakar' WHERE "userId" = ${goma}`,
        ),
      ).toMatch(/not in country/);
    });
  });

  it('un compte exclu par un administrateur disparaît des classements publics', async () => {
    await withPlayer(120_000n, async (tx, userId) => {
      const viewer = await createPlayer(tx);
      await grant(tx, userId);
      const pseudonym = await pseudonymOf(tx, userId);
      expect(await names(tx, viewer, 'island')).toContain(pseudonym);
      await tx.leaderboardExclusion.create({ data: { id: randomUUID(), userId, reason: 'Multi-comptes' } });
      expect(await names(tx, viewer, 'island')).not.toContain(pseudonym);
    });
  });
});

describe('pseudonyme', () => {
  it('se change, reste unique (sans tenir compte des accents ni des majuscules) et refuse les mots interdits', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const other = await createPlayer(tx);
      expect(await pseudonymOf(tx, userId)).toMatch(/^[A-Za-zÀ-ÿ]+-\d{2,4}$/);
      await setPseudonym({ userId, pseudonym: 'Zèbre-Rieur' }, { db: tx });
      expect(await pseudonymOf(tx, userId)).toBe('Zèbre-Rieur');
      await expect(setPseudonym({ userId: other, pseudonym: 'ZEBRE-rieur' }, { db: tx })).rejects.toMatchObject({
        code: 'taken',
      });
      await expect(setPseudonym({ userId: other, pseudonym: 'Super_Admin' }, { db: tx })).rejects.toBeInstanceOf(
        LeaderboardError,
      );
      await expect(setPseudonym({ userId: other, pseudonym: '0812345678' }, { db: tx })).rejects.toMatchObject({
        code: 'digits',
      });
      expect(
        await rejects(
          tx,
          () =>
            tx.$executeRaw`UPDATE "playerProfile" SET "pseudonym" = 'Awa 0812345678', "pseudonymKey" = 'awa 0812345678' WHERE "userId" = ${other}`,
        ),
      ).toMatch(/pseudonym_check/);
    });
  });
});

describe('amis', () => {
  it('un lien à usage unique : les deux deviennent amis et se voient par leur prénom', async () => {
    await withPlayer(120_000n, async (tx, awa) => {
      const ben = await createPlayer(tx);
      await tx.playerProfile.update({ where: { userId: ben }, data: { legalName: 'Ben Kasongo' } });
      await deposit(tx, ben, 30_000n);
      const stranger = await createPlayer(tx);
      const { token } = await createFriendInvite({ userId: awa }, { db: tx });
      expect(await readFriendInvite({ token, viewerId: ben }, { db: tx })).toEqual({ inviter: 'Awa', state: 'open' });
      await expect(acceptFriendInvite({ userId: awa, token }, { db: tx })).rejects.toMatchObject({ code: 'self' });
      expect(await acceptFriendInvite({ userId: ben, token }, { db: tx })).toEqual({ friendId: awa });
      await expect(acceptFriendInvite({ userId: stranger, token }, { db: tx })).rejects.toMatchObject({ code: 'used' });
      expect(await readFriendInvite({ token, viewerId: stranger }, { db: tx })).toMatchObject({ state: 'used' });
      expect((await listFriends(awa, { db: tx })).map((friend) => friend.name)).toEqual(['Ben']);

      // Entre amis : prénoms, même sans accord public ; un inconnu n'y est pas.
      const board = await getLeaderboard({ viewerId: ben, board: 'island', scope: { kind: 'friends' } }, { db: tx });
      expect(board.rows.map((row) => [row.name, row.me])).toEqual([['Awa', false]]);
      expect(board.viewer).toEqual({ rank: null, listed: true, score: 0 });
      const month = await getLeaderboard({ viewerId: ben, board: 'month', scope: { kind: 'friends' } }, { db: tx });
      expect(month.rows.map((row) => row.name)).toEqual(['Awa', 'Ben']);
      const strangerView = await getLeaderboard(
        { viewerId: stranger, board: 'month', scope: { kind: 'friends' } },
        { db: tx },
      );
      expect(strangerView.rows).toEqual([]);

      await removeFriend({ userId: ben, friendId: awa }, { db: tx });
      expect(await listFriends(awa, { db: tx })).toEqual([]);
      await expect(removeFriend({ userId: ben, friendId: awa }, { db: tx })).rejects.toBeInstanceOf(FriendError);
    });
  });

  it('un lien expiré ne sert plus, et la base refuse de réutiliser un lien', async () => {
    await withPlayer(0n, async (tx, awa) => {
      const ben = await createPlayer(tx);
      const { token } = await createFriendInvite(
        { userId: awa, now: new Date(Date.now() - 8 * 86_400_000) },
        { db: tx },
      );
      await expect(acceptFriendInvite({ userId: ben, token }, { db: tx })).rejects.toMatchObject({ code: 'expired' });
      await expect(acceptFriendInvite({ userId: ben, token: 'pas-un-lien' }, { db: tx })).rejects.toMatchObject({
        code: 'not_found',
      });
      const fresh = await createFriendInvite({ userId: awa }, { db: tx });
      await acceptFriendInvite({ userId: ben, token: fresh.token }, { db: tx });
      expect(
        await rejects(
          tx,
          () =>
            tx.$executeRaw`UPDATE "friendInvite" SET "usedAt" = now() WHERE "userId" = ${awa} AND "usedAt" IS NOT NULL`,
        ),
      ).toMatch(/used only once/);
    });
  });
});

describe('date de réussite des dépôts', () => {
  it('ne change plus une fois le dépôt réussi', async () => {
    await withPlayer(10_000n, async (tx, userId) => {
      expect(
        await rejects(
          tx,
          () =>
            tx.$executeRaw`UPDATE "payment" SET "completedAt" = '2020-01-01' WHERE "userId" = ${userId} AND "status" = 'SUCCEEDED'`,
        ),
      ).toMatch(/completedAt is fixed/);
    });
  });
});
