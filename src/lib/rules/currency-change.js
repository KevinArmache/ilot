import { assertAmount, assertPositiveAmount } from './money.js';
import { convertDown } from './exchange.js';

// Changement de monnaie du compte (module pur) : la monnaie du pays ou le dollar, au taux du
// jour. Le solde est converti arrondi vers le bas ; le record de l'île aussi, sans jamais lui
// faire gagner un palier : l'île garde exactement sa taille, sa maison et ses éléments.

/** @typedef {import('./exchange.js').CurrencyUnit & { rate: bigint }} RatedUnit */

/**
 * Monnaies possibles pour un compte : celle du pays, ou le dollar.
 *
 * @param {string} countryCurrency
 * @returns {string[]}
 */
export function accountCurrencyChoices(countryCurrency) {
  return countryCurrency === 'USD' ? ['USD'] : [countryCurrency, 'USD'];
}

/**
 * Record de l'île dans la nouvelle monnaie. Les paliers déjà gagnés restent (la base ne les
 * fait jamais baisser) ; l'arrondi des seuils (3 chiffres) ne doit pas en offrir un de plus,
 * d'où le plafond juste sous le palier suivant.
 *
 * @param {{
 *   record: bigint,
 *   smallCount: bigint,
 *   bigCount: bigint,
 *   from: RatedUnit,
 *   to: RatedUnit & { smallMilestone: bigint, bigMilestone: bigint },
 * }} input
 * @returns {bigint}
 */
export function convertedRecord({ record, smallCount, bigCount, from, to }) {
  assertAmount(record, 'record');
  assertAmount(smallCount, 'smallCount');
  assertAmount(bigCount, 'bigCount');
  assertPositiveAmount(to.smallMilestone, 'smallMilestone');
  assertPositiveAmount(to.bigMilestone, 'bigMilestone');
  const converted = convertDown(record, from, to);
  const belowNextSmall = (smallCount + 1n) * to.smallMilestone - 1n;
  const belowNextBig = (bigCount + 1n) * to.bigMilestone - 1n;
  return [converted, belowNextSmall, belowNextBig].reduce((low, value) => (value < low ? value : low));
}
