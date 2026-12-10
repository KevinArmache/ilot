import 'server-only';
import { randomUUID } from 'node:crypto';
import { requireProfile } from '../dal.js';
import { getFeeConfig, getPaymentLimits } from '../settings.js';
import { getRatedCurrency } from '../rates/service.js';
import { getActiveProvider } from './active.js';
import { settlePlayerVault } from '../vault/settle.js';

// Données communes des écrans Déposer et Retirer.

/**
 * Monnaie du compte et monnaie du mobile money avec leurs taux du jour, quand elles diffèrent
 * (compte en dollars dans un pays qui paie en monnaie locale), pour afficher le montant réel.
 *
 * @param {{ currencyCode: string, country: { currencyCode: string } }} profile
 */
async function loadExchange(profile) {
  if (profile.currencyCode === profile.country.currencyCode) return null;
  const [account, pay] = await Promise.all([
    getRatedCurrency(profile.currencyCode),
    getRatedCurrency(profile.country.currencyCode),
  ]);
  const unit = (/** @type {typeof account} */ currency) => ({
    code: currency.code,
    symbol: currency.symbol,
    decimals: currency.decimals,
    rate: currency.rate,
  });
  return { account: unit(account), pay: unit(pay) };
}

export async function loadPaymentScreen() {
  const { session, profile } = await requireProfile();
  // Un blocage arrivé à sa date rend d'abord son argent au disponible.
  await settlePlayerVault(session.user.id);
  const provider = getActiveProvider();
  if (!provider)
    return { session, profile, provider: null, fees: null, limits: null, exchange: null, idempotencyKey: '' };
  const [fees, limits, exchange] = await Promise.all([
    getFeeConfig(),
    getPaymentLimits(profile.currencyCode),
    loadExchange(profile),
  ]);
  // Clé du formulaire : un double envoi ne crée qu'un paiement.
  return { session, profile, provider, fees, limits, exchange, idempotencyKey: randomUUID() };
}
