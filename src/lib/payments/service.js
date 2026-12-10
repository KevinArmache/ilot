import 'server-only';
import { randomInt, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { getDepositExpiryMinutes, getFeeConfig, getPaymentLimits } from '../settings.js';
import { depositJournal, withdrawalHoldJournal, withdrawalSettleJournal } from '../ledger/operations.js';
import { InsufficientFundsError, postJournal, reverseJournal } from '../ledger/post.js';
import { getBalances } from '../ledger/balances.js';
import { checkPaymentLimit, payAmountOf, paymentQuote, storedQuote } from './quote.js';
import { queueNotification } from '../push/queue.js';
import { getRatedCurrency } from '../rates/service.js';

// Paiements mobile money : machine à états, notifications des fournisseurs, écritures au ledger.
//
// Règles (section 4.2 du cahier des charges) :
// - un dépôt ne crédite le joueur qu'au statut « réussi » confirmé par le fournisseur ;
// - une même notification ne s'applique qu'une fois (table paymentEvent + verrou du paiement
//   + clé d'idempotence du journal) ;
// - un montant ou une monnaie qui ne correspond pas n'est jamais crédité : le paiement est
//   signalé pour vérification (needsReview) ;
// - un retrait met son montant de côté dès la demande ; il n'est rendu que sur un échec
//   confirmé, jamais sur un simple silence du fournisseur (l'argent est peut-être parti).

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('@prisma/client').PrismaClient | Tx} Db */
/** @typedef {import('./provider.js').PaymentProvider} PaymentProvider */
/** @typedef {import('./provider.js').ProviderEvent} ProviderEvent */
/** @typedef {Awaited<ReturnType<typeof prisma.payment.findUniqueOrThrow>>} Payment */
/** @typedef {'applied' | 'ignored' | 'review' | 'duplicate'} EventOutcome */

export class PaymentError extends Error {
  /**
   * @param {'no_profile' | 'limit_min' | 'limit_max' | 'insufficient_funds' | 'provider_unavailable' | 'payouts_unavailable' | 'network_unavailable' | 'conflict'} code
   * @param {{ bound?: bigint }} [details]
   */
  constructor(code, details = {}) {
    super(`payment refused: ${code}`);
    this.name = 'PaymentError';
    this.code = code;
    this.bound = details.bound;
  }
}

/**
 * Paiement déjà créé avec cette clé de formulaire (double envoi).
 *
 * @param {Db} db
 * @param {string} userId
 * @param {string} idempotencyKey
 */
async function findByIdempotencyKey(db, userId, idempotencyKey) {
  const existing = await db.payment.findUnique({ where: { idempotencyKey } });
  if (existing && existing.userId !== userId) throw new PaymentError('conflict');
  return existing;
}

/**
 * Opérateur mobile money d'un paiement : celui choisi, sinon celui du profil. Il doit être de
 * son pays, ouvert pour ce sens (dépôt ou retrait), et payer dans la monnaie du compte ou dans
 * celle du pays (un compte en dollars peut payer en francs, pas l'inverse).
 *
 * @param {Db} db
 * @param {{ kind: 'DEPOSIT' | 'WITHDRAWAL', networkCode: string | null, profile: { countryCode: string, currencyCode: string, networkCode: string | null, country: { currencyCode: string } } }} input
 */
async function findNetwork(db, { kind, networkCode, profile }) {
  const code = networkCode ?? profile.networkCode;
  if (!code) return null;
  const network = await db.paymentNetwork.findUnique({
    where: { code },
    select: {
      code: true,
      countryCode: true,
      currencyCode: true,
      providerCountry: true,
      payinAvailable: true,
      payoutAvailable: true,
      otpRequired: true,
    },
  });
  const usable =
    network &&
    network.countryCode === profile.countryCode &&
    (kind === 'DEPOSIT' ? network.payinAvailable : network.payoutAvailable) &&
    (network.currencyCode === profile.currencyCode || network.currencyCode === profile.country.currencyCode);
  if (usable) return network;
  // Un opérateur choisi à l'instant doit convenir ; celui du profil peut avoir fermé depuis.
  if (networkCode) throw new PaymentError('network_unavailable');
  return null;
}

/**
 * Devis d'un paiement au moment de sa création : frais en vigueur, plafonds, numéro du joueur,
 * opérateur, et montant réellement payé ou envoyé par le mobile money, dans sa monnaie, au taux
 * du jour (un compte en dollars en RDC peut payer en francs : 10,20 $ → 29 070 FC).
 *
 * @param {Db} db
 * @param {{ userId: string, kind: 'DEPOSIT' | 'WITHDRAWAL', amount: bigint, now: Date, networkCode?: string | null, needsNetwork?: boolean }} input
 */
async function prepare(db, { userId, kind, amount, now, networkCode = null, needsNetwork = false }) {
  const profile = await db.playerProfile.findUnique({
    where: { userId },
    select: {
      currencyCode: true,
      countryCode: true,
      mobileMoneyNumber: true,
      networkCode: true,
      legalName: true,
      country: { select: { currencyCode: true } },
      user: { select: { email: true } },
    },
  });
  if (!profile) throw new PaymentError('no_profile');
  const network = await findNetwork(db, { kind, networkCode, profile });
  if (needsNetwork && !network) throw new PaymentError('network_unavailable');
  const payCode = network?.currencyCode ?? profile.country.currencyCode;
  const [fees, limits, account, payUnit] = await Promise.all([
    getFeeConfig({ at: now, db }),
    getPaymentLimits(profile.currencyCode, { at: now, db }),
    getRatedCurrency(profile.currencyCode, { db }),
    payCode === profile.currencyCode ? null : getRatedCurrency(payCode, { db }),
  ]);
  const limit = checkPaymentLimit(kind, amount, limits);
  if (limit) throw new PaymentError(limit.problem === 'min' ? 'limit_min' : 'limit_max', { bound: limit.bound });
  const quote = paymentQuote(kind, amount, fees);
  if (quote.ledgerAmount <= 0n || quote.providerAmount <= 0n) throw new PaymentError('limit_min');
  // Montant réellement demandé au fournisseur, figé avec les taux du jour.
  const payTo = payUnit ?? account;
  const pay = {
    payCurrency: payTo.code,
    payAmount: payAmountOf(quote.providerAmount, account, payTo),
    accountRate: account.rate,
    payRate: payTo.rate,
    network: network?.code ?? null,
  };
  return { profile, quote, pay, network };
}

/**
 * Devis affiché avant la confirmation (mêmes règles que la création, sans rien écrire).
 *
 * @param {{ userId: string, kind: 'DEPOSIT' | 'WITHDRAWAL', amount: bigint, now?: Date, networkCode?: string | null }} input
 * @param {{ db?: Db }} [options]
 */
export async function previewPayment(
  { userId, kind, amount, now = new Date(), networkCode = null },
  { db = prisma } = {},
) {
  const { quote, pay } = await prepare(db, { userId, kind, amount, now, networkCode });
  return { ...quote, ...pay };
}

/**
 * Crée un dépôt et demande l'encaissement au fournisseur. Le joueur valide ensuite sur son
 * téléphone ; le solde ne change qu'à la notification de réussite.
 *
 * @param {{ userId: string, amount: bigint, idempotencyKey: string, provider: PaymentProvider, networkCode?: string | null, now?: Date }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<Payment>}
 */
export async function createDeposit(
  { userId, amount, idempotencyKey, provider, networkCode = null, now = new Date() },
  { db = prisma } = {},
) {
  const existing = await findByIdempotencyKey(db, userId, idempotencyKey);
  if (existing) return existing;
  const { profile, quote, pay } = await prepare(db, {
    userId,
    kind: 'DEPOSIT',
    amount,
    now,
    networkCode,
    needsNetwork: provider.needsNetwork === true,
  });
  const expiresAt = new Date(now.getTime() + (await getDepositExpiryMinutes({ at: now, db })) * 60_000);
  let payment;
  try {
    payment = await db.payment.create({
      data: {
        id: randomUUID(),
        userId,
        kind: 'DEPOSIT',
        provider: provider.id,
        currency: profile.currencyCode,
        amount: quote.amount,
        fee: quote.fee,
        providerAmount: quote.providerAmount,
        ledgerAmount: quote.ledgerAmount,
        feeRateBps: quote.rateBps,
        feeMode: quote.mode,
        mobileMoneyNumber: profile.mobileMoneyNumber,
        ...pay,
        idempotencyKey,
        expiresAt,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await findByIdempotencyKey(db, userId, idempotencyKey);
      if (raced) return raced;
    }
    throw error;
  }
  return startWithProvider(db, payment, provider);
}

/**
 * Crée un retrait : met le montant débité de côté, puis demande l'envoi au fournisseur.
 * Le code PIN doit avoir été vérifié avant (checkUserPin, dans sa propre transaction).
 *
 * @param {{ userId: string, amount: bigint, idempotencyKey: string, provider: PaymentProvider, networkCode?: string | null, now?: Date }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<Payment>}
 */
export async function createWithdrawal(
  { userId, amount, idempotencyKey, provider, networkCode = null, now = new Date() },
  { db = prisma } = {},
) {
  if (!provider.supportsPayouts) throw new PaymentError('payouts_unavailable');
  const existing = await findByIdempotencyKey(db, userId, idempotencyKey);
  if (existing) return existing;
  const expiryMinutes = await getDepositExpiryMinutes({ at: now, db });
  const payment = await inTransaction(db, async (tx) => {
    const { profile, quote, pay } = await prepare(tx, {
      userId,
      kind: 'WITHDRAWAL',
      amount,
      now,
      networkCode,
      needsNetwork: provider.needsNetwork === true,
    });
    const id = randomUUID();
    const hold = withdrawalHoldJournal({
      userId,
      currency: profile.currencyCode,
      idempotencyKey: `payment:${id}:hold`,
      metadata: { paymentId: id },
      quote: {
        amount: quote.amount,
        fee: quote.fee,
        debited: quote.ledgerAmount,
        sent: quote.providerAmount,
        rateBps: quote.rateBps,
        mode: quote.mode,
      },
    });
    let journalId;
    try {
      ({ journalId } = await postJournal(tx, hold, { createdById: userId }));
    } catch (error) {
      if (error instanceof InsufficientFundsError) throw new PaymentError('insufficient_funds');
      throw error;
    }
    return tx.payment.create({
      data: {
        id,
        userId,
        kind: 'WITHDRAWAL',
        provider: provider.id,
        currency: profile.currencyCode,
        amount: quote.amount,
        fee: quote.fee,
        providerAmount: quote.providerAmount,
        ledgerAmount: quote.ledgerAmount,
        feeRateBps: quote.rateBps,
        feeMode: quote.mode,
        mobileMoneyNumber: profile.mobileMoneyNumber,
        ...pay,
        idempotencyKey,
        holdJournalId: journalId,
        expiresAt: new Date(now.getTime() + expiryMinutes * 60_000),
      },
    });
  });
  return startWithProvider(db, payment, provider);
}

/**
 * Demande l'encaissement ou l'envoi au fournisseur. Une erreur à cette étape (avant toute
 * référence chez le fournisseur) fait échouer le paiement ; un retrait récupère alors son montant.
 *
 * @param {Db} db
 * @param {Payment} payment
 * @param {PaymentProvider} provider
 * @returns {Promise<Payment>}
 */
async function startWithProvider(db, payment, provider) {
  const request = {
    paymentId: payment.id,
    amount: payment.payAmount,
    currency: payment.payCurrency,
    phoneNumber: payment.mobileMoneyNumber,
  };
  let providerRef;
  try {
    ({ providerRef } =
      payment.kind === 'DEPOSIT' ? await provider.createCollection(request) : await provider.createPayout(request));
  } catch (error) {
    console.error(`[payments] ${provider.id} refused ${payment.id}: ${error instanceof Error ? error.message : error}`);
    await inTransaction(db, (tx) => failPayment(tx, payment, 'provider_error'));
    throw new PaymentError('provider_unavailable');
  }
  return db.payment.update({ where: { id: payment.id }, data: { status: 'PENDING', providerRef } });
}

/**
 * Échec : un dépôt se ferme, un retrait récupère le montant mis de côté (écriture inverse).
 *
 * @param {Tx} tx
 * @param {Payment} payment
 * @param {string} reason
 */
async function failPayment(tx, payment, reason) {
  /** @type {string | null} */
  let settleJournalId = null;
  if (payment.kind === 'WITHDRAWAL' && payment.holdJournalId) {
    ({ journalId: settleJournalId } = await reverseJournal(tx, payment.holdJournalId, {
      idempotencyKey: `payment:${payment.id}:release`,
      metadata: { paymentId: payment.id, reason },
    }));
    await queueNotification(tx, {
      userId: payment.userId,
      kind: 'withdrawal.failed',
      data: { paymentId: payment.id, amount: payment.ledgerAmount, currency: payment.currency },
    });
  }
  return tx.payment.update({
    where: { id: payment.id },
    data: { status: 'FAILED', failureReason: reason.slice(0, 200), settleJournalId, completedAt: new Date() },
  });
}

/**
 * Réussite : crédit du dépôt (et record de l'île) ou règlement du retrait.
 *
 * @param {Tx} tx
 * @param {Payment} payment
 */
async function succeedPayment(tx, payment) {
  const quotes = storedQuote(payment);
  const base = {
    userId: payment.userId,
    currency: payment.currency,
    idempotencyKey: `payment:${payment.id}:settle`,
    metadata: { paymentId: payment.id, provider: payment.provider, providerRef: payment.providerRef },
  };
  const journal =
    payment.kind === 'DEPOSIT'
      ? depositJournal({ ...base, quote: quotes.deposit, exchange: quotes.exchange })
      : withdrawalSettleJournal({ ...base, quote: quotes.withdrawal, exchange: quotes.exchange });
  const { journalId } = await postJournal(tx, journal);
  if (payment.kind === 'DEPOSIT') await raiseRecord(tx, payment.userId, payment.currency);
  await queueNotification(tx, {
    userId: payment.userId,
    kind: payment.kind === 'DEPOSIT' ? 'deposit.succeeded' : 'withdrawal.succeeded',
    data: {
      paymentId: payment.id,
      amount: payment.kind === 'DEPOSIT' ? payment.ledgerAmount : payment.providerAmount,
      currency: payment.currency,
    },
  });
  return tx.payment.update({
    where: { id: payment.id },
    data: { status: 'SUCCEEDED', settleJournalId: journalId, completedAt: new Date() },
  });
}

/**
 * Record d'épargne = max(record, disponible + bloqué), après chaque dépôt réussi (D3).
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {string} currency
 */
export async function raiseRecord(tx, userId, currency) {
  const { total } = await getBalances(tx, userId, currency);
  await tx.$executeRaw`
    INSERT INTO "island" ("userId", "currencyCode", "seed", "record", "updatedAt")
    VALUES (${userId}, ${currency}, ${randomInt(0, 2 ** 31 - 1)}, ${total}, CURRENT_TIMESTAMP)
    ON CONFLICT ("userId") DO UPDATE
      SET "record" = GREATEST("island"."record", EXCLUDED."record"), "updatedAt" = CURRENT_TIMESTAMP
      WHERE "island"."currencyCode" = EXCLUDED."currencyCode"`;
}

/**
 * Applique une notification vérifiée d'un fournisseur. Sans effet si elle a déjà été reçue.
 *
 * @param {string} providerId
 * @param {ProviderEvent} event
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ outcome: EventOutcome, paymentId: string | null }>}
 */
export async function applyProviderEvent(providerId, event, { db = prisma } = {}) {
  try {
    return await inTransaction(db, async (tx) => {
      const seen = await tx.paymentEvent.findUnique({
        where: { provider_eventId: { provider: providerId, eventId: event.eventId } },
        select: { paymentId: true },
      });
      if (seen) return { outcome: /** @type {EventOutcome} */ ('duplicate'), paymentId: seen.paymentId };

      // Verrou du paiement : deux notifications simultanées sont traitées l'une après l'autre.
      /** @type {{ id: string }[]} */
      const rows = await tx.$queryRaw`
        SELECT "id" FROM "payment" WHERE "provider" = ${providerId} AND "providerRef" = ${event.providerRef} FOR UPDATE`;
      const payment = rows[0] ? await tx.payment.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
      const outcome = payment ? await transition(tx, payment, event) : 'review';
      await tx.paymentEvent.create({
        data: {
          provider: providerId,
          eventId: event.eventId,
          paymentId: payment?.id ?? null,
          status: event.status,
          outcome,
          payload: /** @type {Prisma.InputJsonValue} */ (event.payload ?? {}),
        },
      });
      if (!payment)
        console.warn(`[payments] ${providerId} event ${event.eventId} for unknown ref ${event.providerRef}`);
      return { outcome, paymentId: payment?.id ?? null };
    });
  } catch (error) {
    // La même notification traitée en même temps par une autre requête.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { outcome: 'duplicate', paymentId: null };
    }
    throw error;
  }
}

/**
 * @param {Tx} tx
 * @param {Payment} payment
 * @param {ProviderEvent} event
 * @returns {Promise<Exclude<EventOutcome, 'duplicate'>>}
 */
async function transition(tx, payment, event) {
  const flag = async () => {
    if (!payment.needsReview) await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true } });
    return /** @type {const} */ ('review');
  };

  if (event.status === 'pending') return 'ignored';

  if (event.status === 'succeeded') {
    // Le fournisseur parle dans la monnaie du mobile money : le montant réellement payé ou envoyé.
    if (event.amount !== payment.payAmount || event.currency !== payment.payCurrency) return flag();
    if (payment.status === 'SUCCEEDED') return 'ignored';
    // Confirmation tardive d'un dépôt expiré chez nous : l'argent a bien été payé, on crédite.
    if (payment.status === 'PENDING' || (payment.status === 'EXPIRED' && payment.kind === 'DEPOSIT')) {
      await succeedPayment(tx, payment);
      return 'applied';
    }
    // Réussite annoncée après un échec : jamais de crédit ni d'envoi automatique.
    return flag();
  }

  // Échec annoncé
  if (payment.status === 'PENDING') {
    await failPayment(tx, payment, event.reason ?? 'provider_failed');
    return 'applied';
  }
  if (payment.status === 'FAILED' || payment.status === 'EXPIRED') return 'ignored';
  // Échec annoncé après une réussite (annulation chez l'opérateur) : un administrateur décide.
  return flag();
}

/**
 * Demande le statut d'un paiement en attente au fournisseur et le ferme s'il a expiré.
 * Un dépôt sans réponse expire ; un retrait sans réponse est signalé, jamais rendu.
 *
 * @param {string} paymentId
 * @param {{ provider: PaymentProvider, db?: Db, now?: Date }} options
 * @returns {Promise<'applied' | 'expired' | 'review' | 'unchanged'>}
 */
export async function refreshPayment(paymentId, { provider, db = prisma, now = new Date() }) {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.provider !== provider.id) return 'unchanged';

  if (payment.status === 'PENDING' && payment.providerRef) {
    const status = await provider.getStatus(payment.providerRef);
    if (status && status.status !== 'pending') {
      const { outcome } = await applyProviderEvent(
        provider.id,
        {
          eventId: `poll:${status.status}:${payment.providerRef}`,
          providerRef: payment.providerRef,
          status: status.status,
          amount: status.amount,
          currency: status.currency,
          payload: { source: 'getStatus', status: status.status, amount: status.amount.toString() },
        },
        { db },
      );
      if (outcome === 'applied') return 'applied';
      if (outcome === 'review') return 'review';
    }
  }

  if (payment.expiresAt > now || !['CREATED', 'PENDING'].includes(payment.status)) return 'unchanged';
  if (payment.kind === 'DEPOSIT') {
    if (payment.status === 'CREATED') {
      await inTransaction(db, (tx) => failPayment(tx, payment, 'not_started'));
    } else {
      await db.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'EXPIRED', completedAt: now },
      });
    }
    return 'expired';
  }
  if (!payment.needsReview) await db.payment.update({ where: { id: payment.id }, data: { needsReview: true } });
  return 'review';
}

/**
 * Passe en revue les paiements en attente dont le délai est dépassé (rapprochement quotidien).
 *
 * @param {{ provider: PaymentProvider, db?: Db, now?: Date, limit?: number }} options
 * @returns {Promise<Record<'applied' | 'expired' | 'review' | 'unchanged', number>>}
 */
export async function refreshStalePayments({ provider, db = prisma, now = new Date(), limit = 200 }) {
  const stale = await db.payment.findMany({
    where: { provider: provider.id, status: { in: ['CREATED', 'PENDING'] }, expiresAt: { lte: now } },
    select: { id: true },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
  const counts = { applied: 0, expired: 0, review: 0, unchanged: 0 };
  for (const { id } of stale) counts[await refreshPayment(id, { provider, db, now })] += 1;
  return counts;
}
