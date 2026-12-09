import 'server-only';
import { randomUUID } from 'node:crypto';
import { requireProfile } from '../dal.js';
import { getFeeConfig, getPaymentLimits } from '../settings.js';
import { getActiveProvider } from './active.js';
import { settleVault } from '../vault/service.js';

// Données communes des écrans Déposer et Retirer.

export async function loadPaymentScreen() {
  const { session, profile } = await requireProfile();
  // Un blocage arrivé à sa date rend d'abord son argent au disponible.
  await settleVault({ userId: session.user.id });
  const provider = getActiveProvider();
  if (!provider) return { session, profile, provider: null, fees: null, limits: null, idempotencyKey: '' };
  const [fees, limits] = await Promise.all([getFeeConfig(), getPaymentLimits(profile.currencyCode)]);
  // Clé du formulaire : un double envoi ne crée qu'un paiement.
  return { session, profile, provider, fees, limits, idempotencyKey: randomUUID() };
}
