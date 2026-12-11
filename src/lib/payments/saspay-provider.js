import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { toDecimalString } from '../money-format.js';
import { SaspayError } from '../saspay/client.js';
import { ProviderRequestError, WebhookNotConfiguredError, WebhookSignatureError } from './provider.js';

// Fournisseur SasPay (https://docs.saspay.me), argent réel.
// - Dépôt : page de paiement hébergée par SasPay, POST /checkout-sessions/ : le joueur y choisit
//   son opérateur et y valide avec son numéro, puis revient sur la page du paiement d'Îlot.
//   SasPay exige l'opérateur dans tout autre dépôt et ne le déduit pas du numéro : un mauvais
//   choix était refusé (no_route_available). Avec un opérateur donné, POST /payments/softpay/
//   reste possible (demande sur le téléphone, ou page de l'opérateur pour Wave et Orange).
// - Retrait : POST /payouts/initialize/ (adresse IP du serveur sur la liste blanche de SasPay).
// - Statut : GET /payments/{id}/verify/ et /payouts/{id}/verify/.
// - Notifications : HMAC-SHA256 de « horodatage.corps » avec le secret du webhook, en hexadécimal
//   dans X-Webhook-Signature ; X-Webhook-Timestamp à 5 minutes près.
// L'identifiant Îlot du paiement sert de clé d'idempotence : redemander la même opération
// après une coupure ne crée jamais un second paiement. Les sessions de paiement ne la prennent
// pas : une session en double reste impayée et expire, aucun argent ne bouge sans le joueur.

export const SASPAY_SIGNATURE_HEADER = 'x-webhook-signature';
export const SASPAY_TIMESTAMP_HEADER = 'x-webhook-timestamp';
const TOLERANCE_SECONDS = 5 * 60;

/** @type {Record<string, import('./provider.js').ProviderStatus>} */
const STATUSES = { PENDING: 'pending', SUCCESS: 'succeeded', FAILED: 'failed', CANCELLED: 'failed' };

/** @type {Record<string, import('./provider.js').ProviderStatus>} */
const CHECKOUT_STATUSES = { PENDING: 'pending', PAID: 'succeeded', EXPIRED: 'failed', CANCELLED: 'failed' };

/** Référence Îlot d'une session de paiement hébergée (et non d'une transaction). */
const CHECKOUT_PREFIX = 'checkout:';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @type {Record<string, import('./provider.js').ProviderStatus>} */
const TRANSACTION_EVENTS = {
  'transaction.created': 'pending',
  'transaction.success': 'succeeded',
  'transaction.failed': 'failed',
  'transaction.cancelled': 'failed',
};

const envelopeSchema = z.object({ event: z.string().min(1).max(80), data: z.unknown() });
const transactionSchema = z
  .object({
    id: z.string().min(1).max(200),
    amount: z.union([z.string().max(40), z.number()]),
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .passthrough();

/**
 * Montant en texte décimal, au moins deux décimales comme dans la documentation (« 2500.00 »).
 *
 * @param {bigint} amount
 * @param {number} decimals
 */
export function saspayAmount(amount, decimals) {
  const shown = Math.max(decimals, 2);
  return toDecimalString(amount * 10n ** BigInt(shown - decimals), shown);
}

/**
 * Prénom et nom attendus par SasPay, d'après le nom complet du joueur.
 *
 * @param {string} legalName
 */
function splitName(legalName) {
  const [first = '', ...rest] = legalName.trim().split(/\s+/);
  return { first_name: first.slice(0, 100), last_name: (rest.join(' ') || first).slice(0, 100) };
}

/**
 * Page de l'opérateur, seulement en https.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function checkoutUrlOf(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && value.length <= 2000 ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Erreur de SasPay traduite pour le service des paiements. Une demande identique encore en
 * cours (409) ou une limite de débit (429) n'est pas un refus : on redemandera.
 *
 * @param {unknown} error
 * @param {string} action
 */
function requestError(error, action) {
  if (!(error instanceof SaspayError)) return error;
  const ambiguous = error.ambiguous || error.status === 409 || error.status === 429;
  return new ProviderRequestError(`SasPay ${action}: ${error.message}`, { code: error.code, ambiguous });
}

/**
 * @param {unknown} data
 * @param {string} action
 * @returns {string}
 */
function idOf(data, action) {
  const id = /** @type {any} */ (data)?.id;
  if (typeof id === 'string' && id.length > 0 && id.length <= 200) return id;
  // Réponse acceptée mais illisible : l'opération a peut-être eu lieu.
  throw new ProviderRequestError(`SasPay ${action}: no transaction id`, { code: 'invalid_response', ambiguous: true });
}

/**
 * @param {import('./provider.js').PaymentRequest} request
 */
function commonBody(request) {
  if (!request.network) throw new ProviderRequestError('SasPay: network required', { code: 'network_required' });
  return {
    amount: saspayAmount(request.amount, request.decimals),
    currency: request.currency,
    country: request.network.providerCountry,
    customer: { email: request.customer.email, ...splitName(request.customer.legalName), phone: request.phoneNumber },
    description: 'Îlot',
    metadata: { paymentId: request.paymentId },
  };
}

/**
 * Session de paiement hébergée : montant, client (numéro proposé d'office), pays présélectionné,
 * retour vers la page du paiement d'Îlot.
 *
 * @param {import('../saspay/client.js').SaspayClient} client
 * @param {import('./provider.js').PaymentRequest} request
 * @param {string} returnUrl
 * @returns {Promise<import('./provider.js').ProviderStart>}
 */
async function createCheckout(client, request, returnUrl) {
  const body = {
    amount: saspayAmount(request.amount, request.decimals),
    currency: request.currency,
    country: request.countryCode,
    customer_email: request.customer.email,
    customer_name: request.customer.legalName.slice(0, 100),
    customer_phone: request.phoneNumber,
    description: 'Îlot',
    return_url: returnUrl,
    metadata: { paymentId: request.paymentId },
    // Les frais de l'opérateur s'ajoutent au montant payé, comme pour les autres dépôts.
    fee_charge_mode: 'ADD_ON',
    ...(request.expiresAt ? { expires_at: request.expiresAt.toISOString() } : {}),
  };
  let data;
  try {
    data = await client.post('/checkout-sessions/', body);
  } catch (error) {
    throw requestError(error, 'checkout');
  }
  const checkoutUrl = checkoutUrlOf(data?.checkout_url);
  // Session créée sans page lisible : on en redemandera une (celle-ci expirera impayée).
  if (!checkoutUrl) {
    throw new ProviderRequestError('SasPay checkout: no checkout_url', { code: 'invalid_response', ambiguous: true });
  }
  return { providerRef: `${CHECKOUT_PREFIX}${idOf(data, 'checkout')}`, checkoutUrl };
}

/**
 * @param {{
 *   client: import('../saspay/client.js').SaspayClient,
 *   webhookSecret?: string,
 *   payouts?: boolean,
 *   returnUrl?: (paymentId: string) => string,
 * }} options
 *   returnUrl : page du paiement d'Îlot où SasPay renvoie le joueur ; sans elle, les dépôts
 *   passent par softpay avec l'opérateur choisi dans Îlot
 * @returns {import('./provider.js').PaymentProvider}
 */
export function createSaspayProvider({ client, webhookSecret = '', payouts = false, returnUrl }) {
  return {
    id: 'saspay',
    supportsPayouts: payouts,
    // Le bac à sable de SasPay ne déplace aucun argent réel : l'écran le dit.
    isTest: client.env === 'sandbox',
    needsNetwork: true,
    hostedCollection: Boolean(returnUrl),

    async createCollection(request) {
      if (!request.network && returnUrl) return createCheckout(client, request, returnUrl(request.paymentId));
      const body = {
        ...commonBody(request),
        network: request.network?.code,
        // Les frais de l'opérateur s'ajoutent au montant payé (annoncés avant la validation).
        fee_charge_mode: 'ADD_ON',
        ...(request.otp ? { otp: request.otp } : {}),
      };
      let data;
      try {
        data = await client.post('/payments/softpay/', body, { idempotencyKey: request.paymentId });
      } catch (error) {
        throw requestError(error, 'softpay');
      }
      return { providerRef: idOf(data, 'softpay'), checkoutUrl: checkoutUrlOf(data?.checkout_url) };
    },

    async createPayout(request) {
      const body = {
        ...commonBody(request),
        method: request.network?.code,
        recipient: { msisdn: request.phoneNumber },
      };
      let data;
      try {
        data = await client.post('/payouts/initialize/', body, { idempotencyKey: request.paymentId });
      } catch (error) {
        throw requestError(error, 'payout');
      }
      return { providerRef: idOf(data, 'payout') };
    },

    async getStatus({ providerRef, kind }) {
      if (providerRef.startsWith(CHECKOUT_PREFIX)) {
        const id = providerRef.slice(CHECKOUT_PREFIX.length);
        let session;
        try {
          session = await client.get(`/checkout-sessions/${encodeURIComponent(id)}/`);
        } catch (error) {
          console.warn(`[payments] saspay checkout ${id}: ${error instanceof Error ? error.message : error}`);
          return null;
        }
        const status = CHECKOUT_STATUSES[String(session?.status ?? '').toUpperCase()];
        const amount = session?.amount;
        if (!status || (typeof amount !== 'string' && typeof amount !== 'number')) return null;
        return { status, amount: String(amount), currency: String(session?.currency ?? '') };
      }
      const path = `/${kind === 'DEPOSIT' ? 'payments' : 'payouts'}/${encodeURIComponent(providerRef)}/verify/`;
      let data;
      try {
        data = await client.get(path);
      } catch (error) {
        // Pas de réponse claire : on garde le statut, la notification ou le prochain essai dira.
        console.warn(`[payments] saspay verify ${providerRef}: ${error instanceof Error ? error.message : error}`);
        return null;
      }
      const status = STATUSES[String(data?.status ?? '').toUpperCase()];
      const amount = data?.requested_amount ?? data?.amount;
      if (!status || (typeof amount !== 'string' && typeof amount !== 'number')) return null;
      return { status, amount: String(amount), currency: String(data?.currency ?? '') };
    },

    parseWebhook({ headers, body, now = new Date() }) {
      // Sans secret, aucune notification ne peut être vérifiée : aucune n'est appliquée.
      if (webhookSecret.length < 16) throw new WebhookNotConfiguredError();
      const signature = headers.get(SASPAY_SIGNATURE_HEADER) ?? '';
      const timestamp = headers.get(SASPAY_TIMESTAMP_HEADER) ?? '';
      if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(signature)) {
        throw new WebhookSignatureError('missing or malformed signature');
      }
      if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
        throw new WebhookSignatureError('signature timestamp outside tolerance');
      }
      const expected = createHmac('sha256', webhookSecret).update(`${timestamp}.${body}`).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
        throw new WebhookSignatureError('signature mismatch');
      }

      const envelope = envelopeSchema.parse(JSON.parse(body));
      const status = TRANSACTION_EVENTS[envelope.event];
      // Règlements, transferts entre portefeuilles, essai depuis le tableau de bord : rien à faire.
      if (!status) return null;
      const data = transactionSchema.parse(envelope.data);
      const paymentId = /** @type {any} */ (data).metadata?.paymentId;
      return {
        ...(typeof paymentId === 'string' && UUID_PATTERN.test(paymentId) ? { paymentId } : {}),
        eventId: `${data.id}:${envelope.event}`,
        providerRef: data.id,
        status,
        amount: String(data.amount),
        currency: data.currency,
        reason: status === 'failed' ? envelope.event.replace('transaction.', 'saspay_') : undefined,
        payload: envelope,
      };
    },
  };
}
