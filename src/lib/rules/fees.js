import { assertAmount, assertPositiveAmount, BPS_SCALE, percentOf, toRateBps } from './money.js';

// Frais d'Îlot (module pur) : dépôt, retrait, déblocage d'urgence.
// Les taux et le mode viennent des réglages (table Setting) ; une opération garde le taux
// et le mode en vigueur à sa création. Les frais de SasPay sont en dehors de ce calcul.
//
// Deux modes, réglables dans le panel :
// - « added » (ajoutés, mode de départ) : le montant saisi est celui crédité ou envoyé,
//   les frais s'y ajoutent (dépôt de 100 000 crédités → 102 000 payés) ;
// - « deducted » (déduits) : le montant saisi est celui payé ou débité, les frais en sont
//   retirés (dépôt de 100 000 payés → 98 000 crédités).
// Le déblocage d'urgence prend toujours ses frais sur la somme débloquée (décision du porteur).

export const FEE_MODES = /** @type {const} */ (['added', 'deducted']);

/** @typedef {(typeof FEE_MODES)[number]} FeeMode */

/**
 * @param {unknown} mode
 * @returns {asserts mode is FeeMode}
 */
function assertFeeMode(mode) {
  if (!FEE_MODES.includes(/** @type {FeeMode} */ (mode))) throw new RangeError(`unknown fee mode: ${String(mode)}`);
}

/**
 * @typedef {object} DepositQuote
 * @property {bigint} amount montant saisi
 * @property {bigint} fee frais d'Îlot
 * @property {bigint} credited ajouté au solde disponible
 * @property {bigint} paid payé par le joueur (hors frais SasPay)
 * @property {number} rateBps
 * @property {FeeMode} mode
 */

/**
 * @param {{ amount: bigint, rateBps: number, mode: FeeMode }} input
 * @returns {DepositQuote}
 */
export function quoteDeposit({ amount, rateBps, mode }) {
  assertPositiveAmount(amount);
  assertFeeMode(mode);
  const fee = percentOf(amount, rateBps);
  return mode === 'added'
    ? { amount, fee, credited: amount, paid: amount + fee, rateBps, mode }
    : { amount, fee, credited: amount - fee, paid: amount, rateBps, mode };
}

/**
 * @typedef {object} WithdrawalQuote
 * @property {bigint} amount montant saisi
 * @property {bigint} fee frais d'Îlot
 * @property {bigint} debited retiré du solde disponible
 * @property {bigint} sent envoyé sur le mobile money du joueur
 * @property {number} rateBps
 * @property {FeeMode} mode
 */

/**
 * @param {{ amount: bigint, rateBps: number, mode: FeeMode }} input
 * @returns {WithdrawalQuote}
 */
export function quoteWithdrawal({ amount, rateBps, mode }) {
  assertPositiveAmount(amount);
  assertFeeMode(mode);
  const fee = percentOf(amount, rateBps);
  return mode === 'added'
    ? { amount, fee, debited: amount + fee, sent: amount, rateBps, mode }
    : { amount, fee, debited: amount, sent: amount - fee, rateBps, mode };
}

/**
 * @typedef {object} EmergencyUnlockQuote
 * @property {bigint} amount somme bloquée débloquée
 * @property {bigint} fee frais d'urgence
 * @property {bigint} released rendu au solde disponible
 * @property {number} rateBps
 */

/**
 * Frais toujours pris sur la somme débloquée, quel que soit le mode des autres frais.
 *
 * @param {{ amount: bigint, rateBps: number }} input
 * @returns {EmergencyUnlockQuote}
 */
export function quoteEmergencyUnlock({ amount, rateBps }) {
  assertPositiveAmount(amount);
  const fee = percentOf(amount, rateBps);
  return { amount, fee, released: amount - fee, rateBps };
}

/**
 * Plus grand montant qu'on peut saisir pour un retrait avec ce solde disponible
 * (bouton « tout retirer »). En mode déduit, c'est le solde ; en mode ajouté, c'est le
 * plus grand montant dont montant + frais tient dans le solde.
 *
 * @param {bigint} available
 * @param {number} rateBps
 * @param {FeeMode} mode
 * @returns {bigint}
 */
export function maxWithdrawal(available, rateBps, mode) {
  assertAmount(available, 'available');
  assertFeeMode(mode);
  if (mode === 'deducted') return available;
  const rate = toRateBps(rateBps);
  // Estimation par le bas, puis ajustement d'une ou deux unités à cause de l'arrondi des frais
  let amount = (available * BPS_SCALE) / (BPS_SCALE + rate);
  while (amount > 0n && amount + percentOf(amount, rate) > available) amount -= 1n;
  while (amount + 1n + percentOf(amount + 1n, rate) <= available) amount += 1n;
  return amount;
}
