import 'server-only';
import { requireProfile } from '../dal.js';
import { prisma } from '../prisma.js';
import { getBalances } from '../ledger/balances.js';
import { getEmergencyDelayHours, getFeeConfig, getVaultRules } from '../settings.js';
import { intlLocales } from '../../i18n/config.js';
import { getVault } from './service.js';
import { settlePlayerVault } from './settle.js';

// Données communes des écrans Coffre-fort et Déblocage d'urgence. Les blocages du joueur
// arrivés à échéance sont d'abord traités (sans attendre la tâche de la nuit).

/**
 * @param {import('../../i18n/config.js').Locale} locale
 */
export async function loadVaultScreen(locale) {
  const { session, profile } = await requireProfile();
  const userId = session.user.id;
  await settlePlayerVault(userId);
  const [vault, balances, rules, fees, delayHours] = await Promise.all([
    getVault(userId),
    getBalances(prisma, userId, profile.currencyCode),
    getVaultRules(),
    getFeeConfig(),
    getEmergencyDelayHours(),
  ]);
  const emergencyRate = new Intl.NumberFormat(intlLocales[locale], {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(fees.emergencyBps / 10_000);
  // Heure de référence de l'écran (dates proposées, fin du délai d'urgence affichée).
  const now = new Date();
  return { session, profile, vault, balances, rules, fees, delayHours, emergencyRate, now };
}
