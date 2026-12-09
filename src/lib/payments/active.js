import 'server-only';
import { activeProviderId } from './provider.js';
import { createTestProvider } from './test-provider.js';

// Fournisseur de paiement actif, d'après les variables d'environnement.

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {import('./provider.js').PaymentProvider | null} null : paiements fermés
 */
export function getActiveProvider(env = process.env) {
  const id = activeProviderId(env);
  if (id === 'test') return createTestProvider(env.PAYMENTS_TEST_SECRET ?? '');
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
