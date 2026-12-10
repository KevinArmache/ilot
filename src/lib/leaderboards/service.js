import 'server-only';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { recordAudit } from '../audit.js';
import { houseLevel } from '../rules/house.js';
import { getBlockedWords, getHouseLevels, getUsdAmounts } from '../settings.js';
import { checkPseudonym } from './pseudonym.js';

// Classements (section 3.6, D14). Les scores se calculent dans la base, à la demande :
// - streak : semaines d'affilée avec au moins un dépôt du joueur lui-même, au-dessus du minimum
//   de sa monnaie ; la série tient tant que la semaine en cours ou la précédente compte ;
// - month : petits paliers franchis depuis le 1er du mois à 00:00 (nouveaux records seulement) ;
// - island : grands paliers atteints (niveau de l'île).
// Semaines (du lundi 00:00) et mois suivent l'heure du pays de chaque joueur. Égalité : le
// premier arrivé au score passe devant.
// Un classement public ne montre que les joueurs qui ont donné leur accord, sans exclusion ni
// suspension. Aucune réponse ne contient de montant, de nom réel ni de numéro : rang, pseudonyme
// (ou prénom entre amis), ville si le joueur l'accepte, score et de quoi dessiner l'île.

/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {'streak' | 'month' | 'island'} Board */
/**
 * @typedef {{ kind: 'africa' } | { kind: 'country', code: string } | { kind: 'city', id: string }
 *   | { kind: 'friends' }} Scope
 */
/**
 * @typedef {object} LeaderboardRow
 * @property {number} rank
 * @property {string} name pseudonyme, ou prénom dans le classement entre amis
 * @property {string | null} city
 * @property {number} score semaines, petits paliers du mois ou grands paliers
 * @property {{ seed: number, bigCount: number, level: string, extraFloors: number }} island
 * @property {boolean} me
 *
 * @typedef {object} Leaderboard
 * @property {Board} board
 * @property {Scope['kind']} scope
 * @property {LeaderboardRow[]} rows
 * @property {{ rank: number | null, listed: boolean, score: number } | null} viewer
 *   rank : place du joueur, ou place qu'il aurait avec son accord (« Tu serais 12ᵉ ») ;
 *   null tant que son score est nul
 */

export const BOARDS = /** @type {const} */ (['streak', 'month', 'island']);
/** Plafond des grands paliers dessinés sur une miniature (comme sur l'île elle-même). */
const MAX_DRAWN = 100_000;

export class LeaderboardError extends Error {
  /** @param {'no_profile' | 'taken' | import('./pseudonym.js').PseudonymProblem | 'city'} code */
  constructor(code) {
    super(code);
    this.name = 'LeaderboardError';
    this.code = code;
  }
}

/**
 * @param {Scope} scope
 * @param {string} viewerId
 */
function audience(scope, viewerId) {
  if (scope.kind === 'friends') {
    return Prisma.sql`(p."userId" = ${viewerId} OR p."userId" IN (
      SELECT "userBId" FROM "friendship" WHERE "userAId" = ${viewerId}
      UNION SELECT "userAId" FROM "friendship" WHERE "userBId" = ${viewerId}))`;
  }
  if (scope.kind === 'country') return Prisma.sql`(p."countryCode" = ${scope.code})`;
  if (scope.kind === 'city') return Prisma.sql`(p."cityId" = ${scope.id})`;
  return Prisma.sql`true`;
}

/**
 * Joueur visible : son accord, ni exclusion ni suspension. Entre amis, l'amitié vaut accord.
 *
 * @param {Scope} scope
 */
function listed(scope) {
  if (scope.kind === 'friends') return Prisma.sql`true`;
  return Prisma.sql`(p."leaderboardPublic"
    AND coalesce(u."banned", false) = false
    AND NOT EXISTS (SELECT 1 FROM "leaderboardExclusion" x WHERE x."userId" = p."userId" AND x."liftedAt" IS NULL))`;
}

/**
 * Le joueur lui-même est toujours calculé (pour sa place), même hors du périmètre ou sans accord.
 *
 * @param {Scope} scope
 * @param {string} viewerId
 * @param {string} nowIso
 */
function players(scope, viewerId, nowIso) {
  const inScope = audience(scope, viewerId);
  return Prisma.sql`
    SELECT p."userId", p."pseudonym", p."legalName", p."leaderboardShowCity", ci."name" AS "cityName",
           co."timeZone", cu."decimals", i."bigCount", i."record", i."seed",
           (${listed(scope)}) AS "listed",
           (${inScope}) AS "inScope",
           (${nowIso}::timestamptz AT TIME ZONE co."timeZone") AS "localNow"
    FROM "playerProfile" p
    JOIN "user" u ON u."id" = p."userId"
    JOIN "island" i ON i."userId" = p."userId"
    JOIN "country" co ON co."code" = p."countryCode"
    JOIN "currency" cu ON cu."code" = i."currencyCode"
    LEFT JOIN "city" ci ON ci."id" = p."cityId"
    WHERE ${inScope} OR p."userId" = ${viewerId}`;
}

/**
 * Score et date à laquelle il a été atteint, pour chaque joueur de `players`.
 *
 * @param {Board} board
 * @param {string} nowIso
 * @param {bigint} streakMinUsd dépôt minimum de la série, en cents de dollar
 */
function scores(board, nowIso, streakMinUsd) {
  const nowUtc = Prisma.sql`(${nowIso}::timestamptz AT TIME ZONE 'UTC')`;
  if (board === 'island') {
    return Prisma.sql`
      SELECT pl.*, pl."bigCount"::bigint AS "score",
             (SELECT min(e."createdAt") FROM "islandRecordEvent" e
               WHERE e."userId" = pl."userId" AND e."bigAfter" >= pl."bigCount"
                 AND e."createdAt" <= ${nowUtc}) AS "reachedAt"
      FROM players pl`;
  }
  if (board === 'month') {
    return Prisma.sql`
      SELECT pl.*, coalesce(m."score", 0)::bigint AS "score", m."reachedAt"
      FROM players pl
      LEFT JOIN LATERAL (
        SELECT sum(e."smallCrossed") AS "score", max(e."createdAt") AS "reachedAt"
        FROM "islandRecordEvent" e
        WHERE e."userId" = pl."userId" AND e."smallCrossed" > 0
          AND e."createdAt" <= ${nowUtc} AND e."createdAt" > ${nowUtc} - interval '32 days'
          AND ((e."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE pl."timeZone") >= date_trunc('month', pl."localNow")
      ) m ON true`;
  }
  // Semaines (locales) avec un dépôt du joueur lui-même ; on remonte depuis la plus récente,
  // qui doit être la semaine en cours ou la précédente, tant que les semaines se suivent.
  // Un dépôt compte s'il vaut le minimum en dollars au taux du jour où il a été fait
  // (payment.accountRate), à 0,5 % près : l'arrondi à 3 chiffres du minimum affiché.
  return Prisma.sql`
    SELECT pl.*, coalesce(st."score", 0) AS "score", st."reachedAt"
    FROM players pl
    LEFT JOIN (
      SELECT wk."userId", count(*) AS "score", min(wk."firstAt") FILTER (WHERE wk."rn" = 1) AS "reachedAt"
      FROM (
        SELECT d."userId", d."week", min(d."completedAt") AS "firstAt",
               row_number() OVER w AS "rn", first_value(d."week") OVER w AS "top"
        FROM (
          SELECT pay."userId", pay."completedAt",
                 date_trunc('week', (pay."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE pl2."timeZone") AS "week"
          FROM "payment" pay
          JOIN players pl2 ON pl2."userId" = pay."userId"
          WHERE pay."kind" = 'DEPOSIT' AND pay."status" = 'SUCCEEDED'
            AND pay."completedAt" <= ${nowUtc}
            AND pay."ledgerAmount"::numeric * 100000000000
                >= ${streakMinUsd.toString()}::numeric * 995 * power(10::numeric, pl2."decimals") * pay."accountRate"
        ) d
        GROUP BY d."userId", d."week"
        WINDOW w AS (PARTITION BY d."userId" ORDER BY d."week" DESC)
      ) wk
      JOIN players pl3 ON pl3."userId" = wk."userId"
      WHERE wk."week" = wk."top" - (wk."rn" - 1) * interval '1 week'
        AND wk."top" >= date_trunc('week', pl3."localNow") - interval '1 week'
      GROUP BY wk."userId"
    ) st ON st."userId" = pl."userId"`;
}

/**
 * Classement vu par un joueur : les premiers, sa place, ceux juste devant et juste derrière.
 *
 * @param {{ viewerId: string, board: Board, scope: Scope, now?: Date, limit?: number }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<Leaderboard>}
 */
export async function getLeaderboard({ viewerId, board, scope, now = new Date(), limit = 50 }, { db = prisma } = {}) {
  if (!BOARDS.includes(board)) throw new TypeError(`unknown board ${board}`);
  const nowIso = now.toISOString();
  const [usd, levels] = await Promise.all([getUsdAmounts({ db }), getHouseLevels({ db })]);
  /** @type {{ kind: string, rank: bigint, pseudonym: string, legalName: string, cityName: string | null, leaderboardShowCity: boolean, score: bigint, seed: number, record: bigint, bigCount: number, listed: boolean, isViewer: boolean }[]} */
  const rows = await db.$queryRaw`
    WITH players AS (${players(scope, viewerId, nowIso)}),
    scores AS (${scores(board, nowIso, usd.streakMinDeposit)}),
    ranked AS (
      SELECT s.*, row_number() OVER (ORDER BY s."score" DESC, s."reachedAt" ASC NULLS LAST, s."userId") AS "rank"
      FROM scores s WHERE s."listed" AND s."inScope" AND s."score" > 0
    ),
    viewer AS (
      SELECT s.*,
             (SELECT r."rank" FROM ranked r WHERE r."userId" = s."userId") AS "ownRank",
             1 + (SELECT count(*) FROM ranked r WHERE r."userId" <> s."userId"
                    AND (r."score" > s."score" OR (r."score" = s."score" AND r."reachedAt" < s."reachedAt"))) AS "wouldBe"
      FROM scores s WHERE s."userId" = ${viewerId} AND s."inScope"
    )
    SELECT 'row' AS "kind", r."rank", r."pseudonym", r."legalName", r."cityName", r."leaderboardShowCity",
           r."score", r."seed", r."record", r."bigCount", r."listed", (r."userId" = ${viewerId}) AS "isViewer"
    FROM ranked r LEFT JOIN viewer v ON true
    WHERE r."rank" <= ${limit}
       OR (v."score" > 0 AND r."rank" BETWEEN coalesce(v."ownRank", v."wouldBe") - 1
                                       AND coalesce(v."ownRank", v."wouldBe") + (CASE WHEN v."ownRank" IS NULL THEN 0 ELSE 1 END))
    UNION ALL
    SELECT 'viewer', CASE WHEN v."score" > 0 THEN coalesce(v."ownRank", v."wouldBe") END, v."pseudonym", v."legalName",
           v."cityName", v."leaderboardShowCity", v."score", v."seed", v."record", v."bigCount", v."listed", true
    FROM viewer v
    ORDER BY "kind", "rank"`;

  const friends = scope.kind === 'friends';
  /** @param {(typeof rows)[number]} row */
  const islandOf = (row) => {
    const big = BigInt(row.bigCount);
    const house = houseLevel(big, levels);
    return {
      seed: row.seed,
      bigCount: big > BigInt(MAX_DRAWN) ? MAX_DRAWN : Number(big),
      level: house.level,
      extraFloors: house.extraFloors > BigInt(MAX_DRAWN) ? MAX_DRAWN : Number(house.extraFloors),
    };
  };
  const viewerRow = rows.find((row) => row.kind === 'viewer') ?? null;
  return {
    board,
    scope: scope.kind,
    rows: rows
      .filter((row) => row.kind === 'row')
      .map((row) => ({
        rank: Number(row.rank),
        name: friends ? firstName(row.legalName) : row.pseudonym,
        city: !friends && row.leaderboardShowCity ? row.cityName : null,
        score: Number(row.score),
        island: islandOf(row),
        me: row.isViewer,
      })),
    viewer: viewerRow
      ? {
          rank: viewerRow.rank === null ? null : Number(viewerRow.rank),
          listed: viewerRow.listed,
          score: Number(viewerRow.score),
        }
      : null,
  };
}

/**
 * Prénom affiché entre amis : le premier mot du nom complet.
 *
 * @param {string} legalName
 */
export function firstName(legalName) {
  return legalName.trim().split(/\s+/)[0] ?? '';
}

/**
 * Accord (ou retrait) pour les classements publics, choisi par le joueur lui-même : une ligne
 * ajoutée à l'historique ; la base met le profil à jour. Sans effet si rien ne change.
 *
 * @param {{ userId: string, grant: boolean, showCity?: boolean, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 */
export async function setLeaderboardConsent({ userId, grant, showCity = false, headers }, { db = prisma } = {}) {
  const profile = await db.playerProfile.findUnique({
    where: { userId },
    select: { leaderboardPublic: true, leaderboardShowCity: true },
  });
  if (!profile) throw new LeaderboardError('no_profile');
  const wantedCity = grant && showCity;
  if (profile.leaderboardPublic === grant && profile.leaderboardShowCity === wantedCity) return { changed: false };
  const action = grant ? 'GRANTED' : 'REVOKED';
  await db.leaderboardConsent.create({ data: { id: randomUUID(), userId, action, showCity: wantedCity } });
  await recordAudit(db, {
    actorId: userId,
    action: grant ? 'leaderboard.consent.granted' : 'leaderboard.consent.revoked',
    targetType: 'user',
    targetId: userId,
    data: { showCity: wantedCity },
    headers,
  });
  return { changed: true };
}

/**
 * Nouveau pseudonyme choisi par le joueur.
 *
 * @param {{ userId: string, pseudonym: string, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 */
export async function setPseudonym({ userId, pseudonym, headers }, { db = prisma } = {}) {
  const checked = checkPseudonym(pseudonym, await getBlockedWords({ db }));
  if (!checked.ok) throw new LeaderboardError(checked.problem);
  const owner = await db.playerProfile.findUnique({ where: { pseudonymKey: checked.key }, select: { userId: true } });
  if (owner && owner.userId !== userId) throw new LeaderboardError('taken');
  try {
    const previous = await db.playerProfile.findUnique({ where: { userId }, select: { pseudonym: true } });
    if (!previous) throw new LeaderboardError('no_profile');
    if (previous.pseudonym === checked.pseudonym) return { pseudonym: checked.pseudonym };
    await db.playerProfile.update({
      where: { userId },
      data: { pseudonym: checked.pseudonym, pseudonymKey: checked.key },
      select: { userId: true },
    });
    await recordAudit(db, {
      actorId: userId,
      action: 'leaderboard.pseudonym.changed',
      targetType: 'user',
      targetId: userId,
      data: { from: previous.pseudonym, to: checked.pseudonym },
      headers,
    });
    return { pseudonym: checked.pseudonym };
  } catch (error) {
    // Deux joueurs prennent le même pseudonyme au même moment.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new LeaderboardError('taken');
    }
    throw error;
  }
}

/**
 * Ville du joueur (facultative), dans son pays.
 *
 * @param {{ userId: string, cityId: string | null }} input
 * @param {{ db?: Db }} [options]
 */
export async function setCity({ userId, cityId }, { db = prisma } = {}) {
  const profile = await db.playerProfile.findUnique({ where: { userId }, select: { countryCode: true } });
  if (!profile) throw new LeaderboardError('no_profile');
  if (cityId) {
    const city = await db.city.findUnique({ where: { id: cityId }, select: { countryCode: true } });
    if (city?.countryCode !== profile.countryCode) throw new LeaderboardError('city');
  }
  await db.playerProfile.update({ where: { userId }, data: { cityId }, select: { userId: true } });
}
