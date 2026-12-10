import 'server-only';
import { createSaspayClient } from './client.js';

// Client SasPay d'après les variables d'environnement (src/lib/env.js).

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {import('./client.js').SaspayClient | null} null : pas de clé
 */
export function getSaspayClient(env = process.env) {
  const apiKey = env.SASPAY_API_KEY ?? '';
  if (!apiKey) return null;
  return createSaspayClient({ env: env.SASPAY_ENV === 'sandbox' ? 'sandbox' : 'live', apiKey });
}
