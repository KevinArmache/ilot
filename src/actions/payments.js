'use server';

import { randomUUID } from 'node:crypto';
import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { parseMoneyInput } from '@/lib/money-input';
import { formatMoney } from '@/lib/money-format';
import { fillTemplate } from '@/lib/email';
import { checkUserPin } from '@/lib/player-pin';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getActiveProvider } from '@/lib/payments/active';
import { signTestEvent } from '@/lib/payments/test-provider';
import {
  applyProviderEvent,
  cancelDeposit,
  createDeposit,
  createWithdrawal,
  PaymentError,
  refreshPayment,
} from '@/lib/payments/service';
import { settlePlayerVault } from '@/lib/vault/settle';
import { deliverSoon } from '@/lib/push/soon';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

/** @typedef {{ error?: string, values?: Record<string, string> }} PaymentFormState */

const KEY_PATTERN = /^[0-9a-f-]{36}$/;
const NETWORK_PATTERN = /^[a-z][a-z0-9_]{1,47}$/;
const OTP_PATTERN = /^[0-9]{4,8}$/;
// Refus de l'opérateur que le joueur peut corriger (numéro, opérateur) ; les autres viennent de
// notre côté (clé, adresse IP, solde du marchand) : « service indisponible ».
const PLAYER_REFUSALS = new Set([
  'invalid_customer',
  'invalid_method',
  'invalid_country',
  'no_route_available',
  'currency_country_mismatch',
]);

/**
 * Message lisible pour un refus du service de paiement.
 *
 * @param {unknown} error
 * @param {import('@/i18n/translations').Translations['payments']['errors']} errors
 * @param {(amount: bigint) => string} money
 * @returns {string | null}
 */
function paymentErrorMessage(error, errors, money) {
  if (!(error instanceof PaymentError)) return null;
  if (error.code === 'limit_min' && error.bound !== undefined)
    return fillTemplate(errors.min, { amount: money(error.bound) });
  if (error.code === 'limit_max' && error.bound !== undefined)
    return fillTemplate(errors.max, { amount: money(error.bound) });
  if (error.code === 'insufficient_funds') return errors.insufficient;
  if (error.code === 'payouts_unavailable') return errors.payoutsUnavailable;
  if (error.code === 'network_unavailable') return errors.networkUnavailable;
  if (error.code === 'provider_refused' && error.reason.includes('otp')) return errors.otp;
  // Numéro refusé (invalid_phone_number) : le joueur le corrige lui-même dans « Mon compte ».
  if (error.code === 'provider_refused' && error.reason.includes('phone')) return errors.phone;
  if (error.code === 'provider_refused' && PLAYER_REFUSALS.has(error.reason)) return errors.refused;
  return errors.unavailable;
}

/**
 * Commun aux deux formulaires : joueur, fournisseur, montant, limite de débit.
 *
 * @param {FormData} formData
 * @param {'DEPOSIT' | 'WITHDRAWAL'} kind
 */
async function readPaymentForm(formData, kind) {
  const { session, profile } = await requireProfile();
  const locale = await getLocale();
  const t = (await loadTranslations(locale)).payments;
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, profile.currency, locale);
  const values = {
    amount: String(formData.get('amount') ?? '').slice(0, 40),
    network: String(formData.get('network') ?? '').slice(0, 48),
  };
  const networkCode = NETWORK_PATTERN.test(values.network) ? values.network : null;
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '');
  const provider = getActiveProvider();
  /** @type {string | null} */
  let error = null;
  if (!provider) error = t.errors.closed;
  else if (!KEY_PATTERN.test(idempotencyKey)) error = t.errors.expiredForm;
  const amount = parseMoneyInput(values.amount, profile.currency.decimals);
  if (!error && amount === null) error = t.errors.amount;
  if (!error && !(await consumeRateLimit('paymentUser', session.user.id))) error = t.errors.tooManyAttempts;
  // Dépôt sur la page de paiement du fournisseur : l'opérateur se choisit là-bas.
  const hosted = kind === 'DEPOSIT' && provider?.hostedCollection === true;
  if (!error && provider?.needsNetwork && !hosted && !networkCode) error = t.errors.networkUnavailable;
  return { session, profile, t, money, values, networkCode, idempotencyKey, provider, amount, error };
}

/**
 * Dépôt : crée l'encaissement puis ouvre la page du paiement (validation sur le téléphone).
 *
 * @param {PaymentFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<PaymentFormState>}
 */
export async function startDepositAction(_previousState, formData) {
  const form = await readPaymentForm(formData, 'DEPOSIT');
  if (form.error || !form.provider || form.amount === null)
    return { error: form.error ?? undefined, values: form.values };
  // Code à usage unique (Orange Côte d'Ivoire, Burkina…) : jamais renvoyé dans le formulaire.
  const otp = String(formData.get('otp') ?? '').trim();
  if (otp && !OTP_PATTERN.test(otp)) return { error: form.t.errors.otp, values: form.values };
  let payment;
  try {
    payment = await createDeposit({
      userId: form.session.user.id,
      amount: form.amount,
      idempotencyKey: form.idempotencyKey,
      provider: form.provider,
      networkCode: form.networkCode,
      otp: otp || null,
    });
  } catch (error) {
    const message = paymentErrorMessage(error, form.t.errors, form.money);
    if (message) return { error: message, values: form.values };
    throw error;
  }
  // Page de paiement de SasPay (opérateur et validation), qui renvoie ensuite sur le paiement.
  redirect(payment.status === 'PENDING' && payment.checkoutUrl ? payment.checkoutUrl : `/payments/${payment.id}`);
}

/**
 * Retrait : code PIN vérifié d'abord (dans sa propre transaction), puis mise de côté et envoi.
 *
 * @param {PaymentFormState | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<PaymentFormState>}
 */
export async function startWithdrawalAction(_previousState, formData) {
  const form = await readPaymentForm(formData, 'WITHDRAWAL');
  if (form.error || !form.provider || form.amount === null)
    return { error: form.error ?? undefined, values: form.values };

  const pin = String(formData.get('pin') ?? '');
  const pinCheck = await checkUserPin(form.session.user.id, pin, { headers: await headers() });
  if (!pinCheck.ok) {
    const { pin: pinErrors } = form.t.errors;
    if (pinCheck.reason === 'wrong') {
      return { error: fillTemplate(pinErrors.wrong, { count: pinCheck.attemptsLeft }), values: form.values };
    }
    if (pinCheck.reason === 'locked') return { error: pinErrors.locked, values: form.values };
    return { error: pinErrors.missing, values: form.values };
  }

  await settlePlayerVault(form.session.user.id);
  let paymentId;
  try {
    ({ id: paymentId } = await createWithdrawal({
      userId: form.session.user.id,
      amount: form.amount,
      idempotencyKey: form.idempotencyKey,
      provider: form.provider,
      networkCode: form.networkCode,
    }));
  } catch (error) {
    // Refus du fournisseur : le retrait est rendu et le joueur prévenu.
    deliverSoon();
    const message = paymentErrorMessage(error, form.t.errors, form.money);
    if (message) return { error: message, values: form.values };
    throw error;
  }
  redirect(`/payments/${paymentId}`);
}

/**
 * Fournisseur de TEST seulement : simule la réponse de l'opérateur (validation ou refus sur le
 * téléphone). La notification est signée puis vérifiée comme une vraie.
 *
 * @param {FormData} formData
 */
export async function simulateTestPaymentAction(formData) {
  const { session } = await requireProfile();
  const provider = getActiveProvider();
  const secret = process.env.PAYMENTS_TEST_SECRET ?? '';
  if (provider?.id !== 'test') return;
  const outcome = formData.get('outcome') === 'failed' ? 'failed' : 'succeeded';
  const payment = await prisma.payment.findFirst({
    where: {
      id: String(formData.get('paymentId') ?? ''),
      userId: session.user.id,
      provider: provider.id,
      status: 'PENDING',
    },
  });
  if (!payment?.providerRef) return;
  const { body, headers: signed } = signTestEvent(
    {
      eventId: randomUUID(),
      providerRef: payment.providerRef,
      status: outcome,
      amount: payment.payAmount.toString(),
      currency: payment.payCurrency,
      reason: outcome === 'failed' ? 'declined_on_phone' : undefined,
    },
    secret,
  );
  const event = provider.parseWebhook({ headers: signed, body });
  if (event && (await applyProviderEvent(provider.id, event)).outcome === 'applied') deliverSoon();
  refresh();
}

/**
 * Le joueur annule un dépôt pas encore payé (bouton de la page du paiement ou de la liste des
 * mouvements), puis revient où il était avec le résultat.
 *
 * @param {FormData} formData
 */
export async function cancelDepositAction(formData) {
  const { session } = await requireProfile();
  const paymentId = String(formData.get('paymentId') ?? '');
  const back = formData.get('back') === 'history' ? '/payments' : `/payments/${paymentId}`;
  if (!KEY_PATTERN.test(paymentId)) redirect('/payments');
  const result = await cancelDeposit(paymentId, { userId: session.user.id, provider: getActiveProvider() });
  // Payé juste avant l'annulation : le crédit et sa notification partent comme d'habitude.
  if (result === 'settled') deliverSoon();
  redirect(`${back}?cancel=${result}`);
}

/**
 * Page d'un paiement en attente : demande le statut au fournisseur et ferme un dépôt expiré.
 *
 * @param {string} paymentId
 */
export async function refreshPaymentAction(paymentId) {
  const { session } = await requireProfile();
  const provider = getActiveProvider();
  const payment = await prisma.payment.findFirst({
    where: { id: String(paymentId), userId: session.user.id },
    select: { id: true, status: true },
  });
  // Quelques questions par minute au fournisseur pour un même paiement (SasPay limite ses
  // appels) ; la notification signée reste le chemin principal.
  if (
    provider &&
    payment &&
    ['CREATED', 'PENDING'].includes(payment.status) &&
    (await consumeRateLimit('paymentCheck', payment.id))
  ) {
    if ((await refreshPayment(payment.id, { provider })) === 'applied') deliverSoon();
  }
  refresh();
}
