// Fournisseurs de paiement mobile money (module pur) : une interface commune pour changer ou
// ajouter un prestataire sans toucher au reste (section 10 du cahier des charges).
//
// SasPay : pas encore branché. Sa documentation et ses clés de test sont attendues (point
// ouvert n° 1) ; on n'invente pas son API. Pour l'ajouter : un module qui respecte
// PaymentProvider (comme test-provider.js), déclaré dans getPaymentProvider, avec ses clés en
// variables d'environnement et une route /api/payments/saspay/webhook (déjà générique).

/** @typedef {'pending' | 'succeeded' | 'failed'} ProviderStatus */

/**
 * Notification d'un fournisseur, vérifiée et normalisée.
 *
 * @typedef {object} ProviderEvent
 * @property {string} eventId identifiant unique de la notification chez le fournisseur
 * @property {string} providerRef référence du paiement chez le fournisseur
 * @property {ProviderStatus} status
 * @property {bigint} amount montant payé ou envoyé, en plus petite unité
 * @property {string} currency
 * @property {string} [reason] motif d'un échec
 * @property {unknown} payload notification brute, gardée telle quelle
 */

/**
 * @typedef {object} PaymentRequest
 * @property {string} paymentId identifiant Îlot, renvoyé par le fournisseur
 * @property {bigint} amount à encaisser ou à envoyer
 * @property {string} currency
 * @property {string} phoneNumber numéro mobile money (E.164)
 */

/**
 * @typedef {object} PaymentProvider
 * @property {string} id
 * @property {boolean} supportsPayouts retraits possibles par ce fournisseur
 * @property {boolean} isTest aucun argent réel : l'écran le dit clairement
 * @property {boolean} [needsNetwork] l'opérateur mobile money doit être choisi (SasPay)
 * @property {(request: PaymentRequest) => Promise<{ providerRef: string }>} createCollection dépôt
 * @property {(request: PaymentRequest) => Promise<{ providerRef: string }>} createPayout retrait
 * @property {(providerRef: string) => Promise<{ status: ProviderStatus, amount: bigint, currency: string } | null>} getStatus null : inconnu
 * @property {(request: { headers: Pick<Headers, 'get'>, body: string, now?: Date }) => ProviderEvent} parseWebhook lève WebhookSignatureError
 */

export class WebhookSignatureError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'WebhookSignatureError';
  }
}

export class ProviderUnavailableError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ProviderUnavailableError';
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
 * Identifiant du fournisseur actif, ou null si les paiements sont fermés.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {'test' | null}
 */
export function activeProviderId(env) {
  if (isTestProviderAllowed(env)) return 'test';
  return null;
}
