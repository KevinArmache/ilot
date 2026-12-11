// Fournisseurs de paiement mobile money (module pur) : une interface commune pour changer ou
// ajouter un prestataire sans toucher au reste (section 10 du cahier des charges).
//
// SasPay (saspay-provider.js) est le fournisseur réel ; le fournisseur de test (test-provider.js)
// ne sert qu'aux parcours automatiques. Les notifications arrivent sur
// /api/payments/<id du fournisseur>/webhook.

/** @typedef {'pending' | 'succeeded' | 'failed'} ProviderStatus */

/**
 * Notification d'un fournisseur, vérifiée et normalisée.
 *
 * @typedef {object} ProviderEvent
 * @property {string} eventId identifiant unique de la notification chez le fournisseur
 * @property {string} providerRef référence du paiement chez le fournisseur
 * @property {ProviderStatus} status
 * @property {bigint | string} amount montant payé ou envoyé : plus petites unités (bigint) ou
 *   texte décimal tel que le fournisseur l'écrit (« 2500.00 »), lu avec les décimales de la monnaie
 * @property {string} currency
 * @property {string} [reason] motif d'un échec
 * @property {string} [paymentId] identifiant Îlot lu dans la notification (métadonnées), pour
 *   retrouver un dépôt payé sur la page du fournisseur, dont la transaction porte une autre référence
 * @property {unknown} payload notification brute, gardée telle quelle
 */

/**
 * @typedef {object} PaymentRequest
 * @property {string} paymentId identifiant Îlot, aussi clé d'idempotence chez le fournisseur
 * @property {bigint} amount à encaisser ou à envoyer, en plus petites unités
 * @property {string} currency
 * @property {number} decimals décimales de la monnaie
 * @property {string} phoneNumber numéro mobile money (E.164)
 * @property {{ code: string, providerCountry: string } | null} network opérateur choisi (aucun :
 *   le joueur le choisit sur la page de paiement du fournisseur)
 * @property {string} countryCode pays du joueur (ISO 3166-1 alpha-2)
 * @property {Date} [expiresAt] fin du délai de paiement
 * @property {{ email: string, legalName: string }} customer
 * @property {string} [otp] code à usage unique obtenu sur le téléphone avant le dépôt
 */

/**
 * @typedef {object} ProviderStart
 * @property {string} providerRef
 * @property {string | null} [checkoutUrl] page de l'opérateur où le joueur valide (Wave…)
 */

/**
 * @typedef {object} PaymentProvider
 * @property {string} id
 * @property {boolean} supportsPayouts retraits possibles par ce fournisseur
 * @property {boolean} isTest aucun argent réel : l'écran le dit clairement
 * @property {boolean} [needsNetwork] l'opérateur mobile money doit être choisi (SasPay)
 * @property {boolean} [hostedCollection] dépôt sur la page de paiement du fournisseur : le joueur y
 *   choisit son opérateur et y valide, Îlot n'envoie pas d'opérateur
 * @property {(request: PaymentRequest) => Promise<ProviderStart>} createCollection dépôt
 * @property {(request: PaymentRequest) => Promise<ProviderStart>} createPayout retrait
 * @property {(payment: { providerRef: string, kind: 'DEPOSIT' | 'WITHDRAWAL' }) => Promise<{ status: ProviderStatus, amount: bigint | string, currency: string } | null>} getStatus null : inconnu
 * @property {(request: { headers: Pick<Headers, 'get'>, body: string, now?: Date }) => ProviderEvent | null} parseWebhook
 *   lève WebhookSignatureError (WebhookNotConfiguredError sans secret) ; null : notification valable
 *   qui ne concerne aucun paiement (test…)
 */

export class WebhookSignatureError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'WebhookSignatureError';
  }
}

/** Aucun secret réglé : la notification ne peut pas être vérifiée, elle n'est jamais appliquée. */
export class WebhookNotConfiguredError extends WebhookSignatureError {
  constructor() {
    super('webhook secret not configured');
    this.name = 'WebhookNotConfiguredError';
  }
}

/**
 * Le fournisseur n'a pas accepté la demande. `ambiguous` : pas de réponse claire (réseau, délai,
 * erreur du serveur, demande identique encore en cours) ; l'opération a peut-être eu lieu, on la
 * redemande donc avec la même clé d'idempotence au lieu de l'annuler.
 */
export class ProviderRequestError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, ambiguous?: boolean }} [details]
   */
  constructor(message, { code = '', ambiguous = false } = {}) {
    super(message);
    this.name = 'ProviderRequestError';
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

/**
 * Le fournisseur de test (aucun argent réel) ne sert qu'aux parcours automatiques
 * (`pnpm test:e2e:journey`, qui pose E2E_JOURNEY=1) : jamais en développement ni sur la
 * production Vercel, pour que personne ne puisse s'y créditer un solde fictif.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function isTestProviderAllowed(env) {
  return (
    env.PAYMENT_PROVIDER === 'test' &&
    env.E2E_JOURNEY === '1' &&
    env.VERCEL_ENV !== 'production' &&
    (env.PAYMENTS_TEST_SECRET ?? '').length >= 32
  );
}

/**
 * SasPay est le fournisseur dès que sa clé secrète est là (PAYMENT_PROVIDER vide ou `saspay`).
 * Sans le secret du webhook, les notifications sont refusées et le statut vient des
 * vérifications auprès de SasPay.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function isSaspayConfigured(env) {
  return (!env.PAYMENT_PROVIDER || env.PAYMENT_PROVIDER === 'saspay') && Boolean(env.SASPAY_API_KEY);
}

/**
 * Identifiant du fournisseur actif, ou null si les paiements sont fermés.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {'test' | 'saspay' | null}
 */
export function activeProviderId(env) {
  if (isTestProviderAllowed(env)) return 'test';
  if (isSaspayConfigured(env)) return 'saspay';
  return null;
}
