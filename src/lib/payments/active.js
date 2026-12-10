import 'server-only';
import { activeProviderId } from './provider.js';
import { createTestProvider } from './test-provider.js';
import { createSaspayProvider } from './saspay-provider.js';
import { getSaspayClient } from '../saspay/config.js';

// Fournisseur de paiement actif, d'après les variables d'environnement.

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {import('./provider.js').PaymentProvider | null} null : paiements fermés
 */
export function getActiveProvider(env = process.env) {
  const id = activeProviderId(env);
  if (id === 'test') return createTestProvider(env.PAYMENTS_TEST_SECRET ?? '');
  if (id === 'saspay') {
    const client = getSaspayClient(env);
    if (!client) return null;
    // Retraits seulement quand l'adresse IP fixe du serveur est sur la liste blanche de SasPay.
    return createSaspayProvider({
      client,
      webhookSecret: env.SASPAY_WEBHOOK_SECRET ?? '',
      payouts: env.SASPAY_PAYOUTS === 'on',
    });
  }
  return null;
}

/**
 * Fournisseur d'une route de notification (/api/payments/<id>/webhook), s'il est actif.
 *
 * @param {string} id
 * @param {Record<string, string | undefined>} [env]
 */
export function getProviderById(id, env = process.env) {
  const provider = getActiveProvider(env);
  return provider && provider.id === id ? provider : null;
}
