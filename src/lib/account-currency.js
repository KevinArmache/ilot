import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { inTransaction } from './transaction.js';
import { recordAudit } from './audit.js';
import { getBalances } from './ledger/balances.js';
import { conversionJournal } from './ledger/operations.js';
import { postJournal } from './ledger/post.js';
import { lockIsland } from './island/service.js';
import { getRatedCurrency } from './rates/service.js';
import { accountCurrencyChoices, convertedRecord } from './rules/currency-change.js';
import { convertDown } from './rules/exchange.js';

// Changement de monnaie du compte, choisi par le joueur dans « Mon compte » : la monnaie de son
// pays ou le dollar (D12). Le disponible est converti au taux du jour, arrondi vers le bas, par
// la position de change d'Îlot ; le record de l'île passe dans la nouvelle monnaie sans que
// l'île perde ou gagne un palier.
// Refusé tant qu'un blocage du coffre-fort court ou qu'un paiement est en cours : ils restent
// dans la monnaie où ils ont commencé. Un dépôt expiré récent compte aussi comme en cours, car
// le fournisseur peut encore le confirmer.

/** @typedef {import('./transaction.js').Db} Db */
/** @typedef {'no_profile' | 'not_allowed' | 'vault' | 'payment'} AccountCurrencyProblem */

const LATE_DEPOSIT_DAYS = 7;

export class AccountCurrencyError extends Error {
  /** @param {AccountCurrencyProblem} code */
  constructor(code) {
    super(`account currency: ${code}`);
    this.name = 'AccountCurrencyError';
    this.code = code;
  }
}

/**
 * @param {{ userId: string, code: string, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db, now?: Date }} [options]
 * @returns {Promise<{ changed: false } | { changed: true, from: string, to: string, available: bigint, received: bigint }>}
 */
export function changeAccountCurrency({ userId, code, headers }, { db = prisma, now = new Date() } = {}) {
  return inTransaction(db, async (tx) => {
    // Verrou du profil, comme les blocages du coffre-fort : l'un attend l'autre.
    /** @type {{ currencyCode: string, countryCurrency: string }[]} */
    const rows = await tx.$queryRaw`
      SELECT p."currencyCode", c."currencyCode" AS "countryCurrency"
      FROM "playerProfile" p JOIN "country" c ON c."code" = p."countryCode"
      WHERE p."userId" = ${userId}
      FOR UPDATE OF p`;
    const profile = rows[0];
    if (!profile) throw new AccountCurrencyError('no_profile');
    if (!accountCurrencyChoices(profile.countryCurrency).includes(code)) throw new AccountCurrencyError('not_allowed');
    if (profile.currencyCode === code) return { changed: false };

    const lateSince = new Date(now.getTime() - LATE_DEPOSIT_DAYS * 24 * 60 * 60_000);
    const [locks, payments] = await Promise.all([
      tx.vaultLock.count({ where: { userId, status: 'ACTIVE' } }),
      tx.payment.count({
        where: {
          userId,
          OR: [
            { status: { in: ['CREATED', 'PENDING'] } },
            { kind: 'DEPOSIT', status: 'EXPIRED', completedAt: { gt: lateSince } },
          ],
        },
      }),
    ]);
    if (locks > 0) throw new AccountCurrencyError('vault');
    if (payments > 0) throw new AccountCurrencyError('payment');

    const island = await lockIsland(tx, userId);
    const [from, to, milestones, balances] = await Promise.all([
      getRatedCurrency(profile.currencyCode, { db: tx }),
      getRatedCurrency(code, { db: tx }),
      tx.currency.findUniqueOrThrow({ where: { code }, select: { smallMilestone: true, bigMilestone: true } }),
      getBalances(tx, userId, profile.currencyCode),
    ]);
    if (balances.locked > 0n) throw new AccountCurrencyError('vault');

    const received = convertDown(balances.available, from, to);
    if (balances.available > 0n) {
      await postJournal(
        tx,
        conversionJournal({
          userId,
          idempotencyKey: `currency:${userId}:${randomUUID()}`,
          metadata: { fromRate: from.rate, toRate: to.rate },
          from: { currency: from.code, amount: balances.available },
          to: { currency: to.code, amount: received },
        }),
      );
    }

    const record = convertedRecord({
      record: island.record,
      smallCount: BigInt(island.smallCount),
      bigCount: BigInt(island.bigCount),
      from,
      to: { ...to, ...milestones },
    });
    await tx.island.update({ where: { userId }, data: { currencyCode: code, record }, select: { userId: true } });
    await tx.playerProfile.update({ where: { userId }, data: { currencyCode: code }, select: { userId: true } });
    await recordAudit(tx, {
      actorId: userId,
      action: 'profile.currency.changed',
      targetType: 'user',
      targetId: userId,
      data: {
        from: from.code,
        to: to.code,
        fromRate: from.rate,
        toRate: to.rate,
        available: balances.available,
        received,
        recordBefore: island.record,
        recordAfter: record,
      },
      headers,
    });
    return { changed: true, from: from.code, to: to.code, available: balances.available, received };
  });
}
