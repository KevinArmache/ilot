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
import { fromDecimalString } from '../money-format.js';
import { ProviderRequestError } from './provider.js';
import { CANCELLED_BY_PLAYER } from './status.js';

// Paiements mobile money : machine à états, notifications des fournisseurs, écritures au ledger.
//
// Règles (section 4.2 du cahier des charges) :
// - un dépôt ne crédite le joueur qu'au statut « réussi » confirmé par le fournisseur ;
// - une même notification ne s'applique qu'une fois (table paymentEvent + verrou du paiement
//   + clé d'idempotence du journal) ;
// - un montant ou une monnaie qui ne correspond pas n'est jamais crédité : le paiement est
//   signalé pour vérification (needsReview) ;
// - un retrait met son montant de côté dès la demande ; il n'est rendu que sur un échec
//   confirmé, jamais sur un simple silence du fournisseur (l'argent est peut-être parti) ;
// - le joueur peut annuler un dépôt pas encore payé, jamais un retrait.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('@prisma/client').PrismaClient | Tx} Db */
/** @typedef {import('./provider.js').PaymentProvider} PaymentProvider */
/** @typedef {import('./provider.js').ProviderEvent} ProviderEvent */
/** @typedef {Awaited<ReturnType<typeof prisma.payment.findUniqueOrThrow>>} Payment */
/** @typedef {'applied' | 'ignored' | 'review' | 'duplicate'} EventOutcome */

export class PaymentError extends Error {
  /**
   * @param {'no_profile' | 'limit_min' | 'limit_max' | 'insufficient_funds' | 'provider_unavailable' | 'provider_refused' | 'payouts_unavailable' | 'network_unavailable' | 'conflict'} code
   * @param {{ bound?: bigint, reason?: string }} [details] reason : code du refus chez le fournisseur
   */
  constructor(code, details = {}) {
    super(`payment refused: ${code}`);
    this.name = 'PaymentError';
    this.code = code;
    this.bound = details.bound;
    this.reason = details.reason ?? '';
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
 * @param {{ userId: string, kind: 'DEPOSIT' | 'WITHDRAWAL', amount: bigint, now: Date, networkCode?: string | null, needsNetwork?: boolean, withNetwork?: boolean }} input
 *   withNetwork : false quand le joueur choisit son opérateur sur la page du fournisseur ; le
 *   paiement se fait alors dans la monnaie du pays
 */
async function prepare(
  db,
  { userId, kind, amount, now, networkCode = null, needsNetwork = false, withNetwork = true },
) {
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
  const network = withNetwork ? await findNetwork(db, { kind, networkCode, profile }) : null;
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
 * @param {{ userId: string, amount: bigint, idempotencyKey: string, provider: PaymentProvider, networkCode?: string | null, otp?: string | null, now?: Date }} input
 *   otp : code à usage unique obtenu sur le téléphone, pour les opérateurs qui le demandent
 * @param {{ db?: Db }} [options]
 * @returns {Promise<Payment>}
 */
export async function createDeposit(
  { userId, amount, idempotencyKey, provider, networkCode = null, otp = null, now = new Date() },
  { db = prisma } = {},
) {
  const existing = await findByIdempotencyKey(db, userId, idempotencyKey);
  if (existing) return existing;
  // Page de paiement du fournisseur : le joueur y choisit son opérateur, Îlot n'en envoie pas.
  const hosted = provider.hostedCollection === true;
  const { profile, quote, pay, network } = await prepare(db, {
    userId,
    kind: 'DEPOSIT',
    amount,
    now,
    networkCode: hosted ? null : networkCode,
    needsNetwork: provider.needsNetwork === true && !hosted,
    withNetwork: !hosted,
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
  await rememberNetwork(db, userId, profile.networkCode, network);
  return startWithProvider(db, payment, provider, { otp });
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
    const { profile, quote, pay, network } = await prepare(tx, {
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
    await rememberNetwork(tx, userId, profile.networkCode, network);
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
 * Opérateur choisi, proposé la fois suivante.
 *
 * @param {Db} db
 * @param {string} userId
 * @param {string | null} current
 * @param {{ code: string } | null} network
 */
async function rememberNetwork(db, userId, current, network) {
  if (!network || network.code === current) return;
  await db.playerProfile.update({ where: { userId }, data: { networkCode: network.code }, select: { userId: true } });
}

/**
 * Données envoyées au fournisseur : montant réel dans la monnaie du mobile money, opérateur,
 * nom et e-mail du joueur.
 *
 * @param {Db} db
 * @param {Payment} payment
 * @param {string | null} otp
 * @returns {Promise<import('./provider.js').PaymentRequest>}
 */
async function providerRequest(db, payment, otp) {
  const [network, profile, currency] = await Promise.all([
    payment.network
      ? db.paymentNetwork.findUnique({
          where: { code: payment.network },
          select: { code: true, providerCountry: true },
        })
      : null,
    db.playerProfile.findUniqueOrThrow({
      where: { userId: payment.userId },
      select: { legalName: true, countryCode: true, user: { select: { email: true } } },
    }),
    db.currency.findUniqueOrThrow({ where: { code: payment.payCurrency }, select: { decimals: true } }),
  ]);
  return {
    paymentId: payment.id,
    amount: payment.payAmount,
    currency: payment.payCurrency,
    decimals: currency.decimals,
    phoneNumber: payment.mobileMoneyNumber,
    network,
    countryCode: profile.countryCode,
    expiresAt: payment.kind === 'DEPOSIT' ? payment.expiresAt : undefined,
    customer: { email: profile.user.email, legalName: profile.legalName },
    ...(otp ? { otp } : {}),
  };
}

/**
 * Ferme un paiement encore « en préparation » (verrou : une notification arrivée entre-temps
 * l'emporte).
 *
 * @param {Tx} tx
 * @param {string} paymentId
 * @param {string} reason
 */
async function failIfCreated(tx, paymentId, reason) {
  await tx.$queryRaw`SELECT "id" FROM "payment" WHERE "id" = ${paymentId} FOR UPDATE`;
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (payment.status === 'CREATED') await failPayment(tx, payment, reason);
}

/**
 * Demande l'encaissement ou l'envoi au fournisseur, avec l'identifiant du paiement pour clé
 * d'idempotence. Sans réponse claire (coupure, délai, demande identique en cours), le paiement
 * reste « en préparation » et la même demande sera refaite (refreshPayment) : jamais d'annulation
 * à l'aveugle, l'argent a peut-être bougé. Seul un refus clair fait échouer le paiement ; un
 * retrait récupère alors son montant.
 *
 * @param {Db} db
 * @param {Payment} payment
 * @param {PaymentProvider} provider
 * @param {{ otp?: string | null, retries?: number }} [options]
 * @returns {Promise<Payment>}
 */
async function startWithProvider(db, payment, provider, { otp = null, retries = 1 } = {}) {
  const request = await providerRequest(db, payment, otp);
  /** @type {import('./provider.js').ProviderStart | undefined} */
  let started;
  for (let attempt = 0; !started; attempt += 1) {
    try {
      started =
        payment.kind === 'DEPOSIT' ? await provider.createCollection(request) : await provider.createPayout(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ProviderRequestError && error.ambiguous) {
        if (attempt < retries) continue;
        console.warn(`[payments] ${provider.id} gave no clear answer for ${payment.id}: ${message}`);
        return payment;
      }
      console.error(`[payments] ${provider.id} refused ${payment.id}: ${message}`);
      const reason = error instanceof ProviderRequestError && error.code ? error.code : 'provider_error';
      await inTransaction(db, (tx) => failIfCreated(tx, payment.id, reason));
      throw error instanceof ProviderRequestError
        ? new PaymentError('provider_refused', { reason })
        : new PaymentError('provider_unavailable');
    }
  }
  await db.payment.updateMany({
    where: { id: payment.id, status: 'CREATED' },
    data: { status: 'PENDING', providerRef: started.providerRef, checkoutUrl: started.checkoutUrl ?? null },
  });
  return db.payment.findUniqueOrThrow({ where: { id: payment.id } });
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
      let rows = await tx.$queryRaw`
        SELECT "id" FROM "payment" WHERE "provider" = ${providerId} AND "providerRef" = ${event.providerRef} FOR UPDATE`;
      // Dépôt payé sur la page du fournisseur : la transaction a sa propre référence, le paiement
      // se retrouve par son identifiant Îlot (métadonnées de la session).
      if (!rows.length && event.paymentId) {
        rows = await tx.$queryRaw`
          SELECT "id" FROM "payment"
          WHERE "id" = ${event.paymentId} AND "provider" = ${providerId} AND "kind" = 'DEPOSIT'
            AND "providerRef" LIKE 'checkout:%'
          FOR UPDATE`;
      }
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
 * Montant annoncé par le fournisseur, en plus petites unités de la monnaie payée (SasPay écrit
 * « 20400.00 »). null : illisible ou plus précis que la monnaie, donc jamais égal.
 *
 * @param {Tx} tx
 * @param {ProviderEvent} event
 * @param {Payment} payment
 * @returns {Promise<bigint | null>}
 */
async function paidAmount(tx, event, payment) {
  if (typeof event.amount === 'bigint') return event.amount;
  const currency = await tx.currency.findUnique({ where: { code: payment.payCurrency }, select: { decimals: true } });
  return currency ? fromDecimalString(event.amount, currency.decimals) : null;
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
    if ((await paidAmount(tx, event, payment)) !== payment.payAmount || event.currency !== payment.payCurrency)
      return flag();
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
  let payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.provider !== provider.id) return 'unchanged';

  // Demande restée sans réponse claire : refaite à l'identique (même clé d'idempotence). Un
  // dépôt seulement avant son expiration ; un retrait toujours, son montant est déjà de côté.
  // Un code à usage unique n'est jamais gardé : ces dépôts attendent la notification.
  if (payment.status === 'CREATED' && !payment.providerRef) {
    const network = payment.network
      ? await db.paymentNetwork.findUnique({ where: { code: payment.network }, select: { otpRequired: true } })
      : null;
    const resumable = payment.kind === 'WITHDRAWAL' || (payment.expiresAt > now && !(network?.otpRequired ?? false));
    if (resumable) {
      try {
        payment = await startWithProvider(db, payment, provider, { retries: 0 });
      } catch (error) {
        if (!(error instanceof PaymentError)) throw error;
        return 'applied';
      }
    }
  }

  if (payment.status === 'PENDING' && payment.providerRef) {
    const outcome = await pollProvider(db, payment, provider);
    if (outcome === 'applied') return 'applied';
    if (outcome === 'review') return 'review';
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
 * Demande son statut au fournisseur pour un paiement en attente et applique une réponse
 * définitive comme une notification (même règles de montant et de monnaie).
 *
 * @param {Db} db
 * @param {Payment} payment
 * @param {PaymentProvider} provider
 * @returns {Promise<EventOutcome | null>} null : toujours en attente chez le fournisseur
 */
async function pollProvider(db, payment, provider) {
  if (!payment.providerRef) return null;
  const status = await provider.getStatus({ providerRef: payment.providerRef, kind: payment.kind });
  if (!status || status.status === 'pending') return null;
  const { outcome } = await applyProviderEvent(
    provider.id,
    {
      eventId: `poll:${status.status}:${payment.providerRef}`,
      providerRef: payment.providerRef,
      status: status.status,
      amount: status.amount,
      currency: status.currency,
      payload: { source: 'getStatus', status: status.status, amount: String(status.amount) },
    },
    { db },
  );
  return outcome;
}

/**
 * Annulation par le joueur d'un dépôt pas encore payé. Le fournisseur est d'abord interrogé : un
 * dépôt déjà payé est crédité, jamais annulé. Le dépôt annulé se ferme comme un dépôt expiré :
 * s'il est payé quand même plus tard (page de paiement restée ouverte), la confirmation le
 * crédite. Un retrait ne s'annule pas : sa demande est peut-être déjà chez l'opérateur.
 *
 * @param {string} paymentId
 * @param {{ userId: string, provider: PaymentProvider | null, db?: Db, now?: Date }} options
 * @returns {Promise<'cancelled' | 'settled' | 'refused'>} settled : le fournisseur a répondu avant
 */
export async function cancelDeposit(paymentId, { userId, provider, db = prisma, now = new Date() }) {
  const payment = await db.payment.findFirst({ where: { id: paymentId, userId } });
  if (!payment || payment.kind !== 'DEPOSIT' || payment.needsReview || !['CREATED', 'PENDING'].includes(payment.status))
    return 'refused';

  if (payment.status === 'PENDING' && provider?.id === payment.provider) {
    try {
      await pollProvider(db, payment, provider);
    } catch (error) {
      // Sans réponse, l'annulation reste sûre : une confirmation tardive crédite toujours.
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[payments] no status from ${provider.id} before cancelling ${payment.id}: ${message}`);
    }
  }

  return inTransaction(db, async (tx) => {
    // Verrou : une notification arrivée pendant l'annulation passe avant ou après, jamais en même temps.
    await tx.$queryRaw`SELECT "id" FROM "payment" WHERE "id" = ${payment.id} FOR UPDATE`;
    const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
    if (current.needsReview) return 'refused';
    if (current.status === 'CREATED') {
      await failPayment(tx, current, CANCELLED_BY_PLAYER);
      return 'cancelled';
    }
    if (current.status === 'PENDING') {
      await tx.payment.update({
        where: { id: current.id },
        data: { status: 'EXPIRED', failureReason: CANCELLED_BY_PLAYER, completedAt: now },
      });
      return 'cancelled';
    }
    return 'settled';
  });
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
