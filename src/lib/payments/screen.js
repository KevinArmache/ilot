import 'server-only';
import { randomUUID } from 'node:crypto';
import { requireProfile } from '../dal.js';
import { displayCodeOf } from '../display-money.js';
import { prisma } from '../prisma.js';
import { getFeeConfig, getPaymentLimits } from '../settings.js';
import { getRatedCurrency } from '../rates/service.js';
import { getActiveProvider } from './active.js';
import { settlePlayerVault } from '../vault/settle.js';

// Données communes des écrans Déposer et Retirer.

/**
 * @typedef {object} NetworkOption
 * @property {string} code
 * @property {string} name
 * @property {string} currencyCode monnaie du mobile money avec cet opérateur
 * @property {boolean} otpRequired
 * @property {string} otpInstructions
 * @property {unknown} fees paliers de frais de SasPay pour ce sens
 */

/**
 * Opérateurs ouverts dans le pays du joueur pour ce sens, qui paient dans la monnaie du compte
 * ou dans celle du pays (mêmes règles que findNetwork dans service.js).
 *
 * @param {'DEPOSIT' | 'WITHDRAWAL'} kind
 * @param {{ countryCode: string, currencyCode: string, country: { currencyCode: string } }} profile
 * @returns {Promise<NetworkOption[]>}
 */
async function loadNetworks(kind, profile) {
  const deposit = kind === 'DEPOSIT';
  const rows = await prisma.paymentNetwork.findMany({
    where: {
      countryCode: profile.countryCode,
      currencyCode: { in: [profile.currencyCode, profile.country.currencyCode] },
      ...(deposit ? { payinAvailable: true } : { payoutAvailable: true }),
    },
    select: {
      code: true,
      name: true,
      currencyCode: true,
      otpRequired: true,
      otpInstructions: true,
      payinFees: true,
      payoutFees: true,
    },
    orderBy: [{ name: 'asc' }, { code: 'asc' }],
  });
  return rows.map(({ payinFees, payoutFees, otpRequired, otpInstructions, ...network }) => ({
    ...network,
    otpRequired: deposit && otpRequired,
    otpInstructions: deposit ? otpInstructions : '',
    fees: deposit ? payinFees : payoutFees,
  }));
}

/**
 * Monnaie du compte, monnaie du pays et monnaie d'affichage avec leurs taux du jour : le montant
 * réellement payé ou envoyé dépend de l'opérateur choisi (un compte en dollars en RDC peut payer
 * en francs).
 *
 * @param {{ currencyCode: string, displayCurrencyCode: string | null, country: { currencyCode: string } }} profile
 * @returns {Promise<Record<string, import('./summary.js').RatedDisplay>>}
 */
async function loadUnits(profile) {
  const codes = [...new Set([profile.currencyCode, profile.country.currencyCode, displayCodeOf(profile)])];
  const rated = await Promise.all(codes.map((code) => getRatedCurrency(code)));
  return Object.fromEntries(
    rated.map((currency) => [
      currency.code,
      { code: currency.code, symbol: currency.symbol, decimals: currency.decimals, rate: currency.rate },
    ]),
  );
}

/** @param {'DEPOSIT' | 'WITHDRAWAL'} kind */
export async function loadPaymentScreen(kind) {
  const { session, profile } = await requireProfile();
  // Un blocage arrivé à sa date rend d'abord son argent au disponible.
  await settlePlayerVault(session.user.id);
  const provider = getActiveProvider();
  if (!provider) {
    return {
      session,
      profile,
      provider: null,
      fees: null,
      limits: null,
      units: {},
      networks: [],
      defaultNetwork: null,
      displayCurrency: displayCodeOf(profile),
      idempotencyKey: '',
    };
  }
  const [fees, limits, units, networks] = await Promise.all([
    getFeeConfig(),
    getPaymentLimits(profile.currencyCode),
    loadUnits(profile),
    loadNetworks(kind, profile),
  ]);
  const remembered = networks.find((network) => network.code === profile.networkCode);
  return {
    session,
    profile,
    provider,
    fees,
    limits,
    units,
    networks,
    defaultNetwork: (remembered ?? networks[0])?.code ?? null,
    displayCurrency: displayCodeOf(profile),
    // Clé du formulaire : un double envoi ne crée qu'un paiement.
    idempotencyKey: randomUUID(),
  };
}
