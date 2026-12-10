import { formatMoney } from '../money-format.js';
import { convert } from '../rules/exchange.js';
import { unitRate } from './quote.js';

// Lignes du détail d'un paiement (module pur), communes au formulaire et à la page de suivi.
// Les montants du compte restent dans sa monnaie ; quand le mobile money paie ou reçoit dans
// une autre monnaie (compte en dollars en RDC), le montant réel et le taux du jour s'affichent.
// Si le joueur voit ses montants dans une troisième monnaie, son équivalent s'ajoute.

/** @typedef {import('../money-format.js').CurrencyDisplay & { rate: bigint }} RatedDisplay */

/**
 * @typedef {object} SummaryCopy
 * @property {string} pays
 * @property {string} credited
 * @property {string} debited
 * @property {string} sent
 * @property {string} fee libellé des frais, taux déjà rempli
 * @property {string} rate
 * @property {string} [operatorFee]
 * @property {string} [equivalent] libellé de l'équivalent dans la monnaie d'affichage
 */

/** @typedef {{ label: string, value: string, strong: boolean }} SummaryLine */

/**
 * @param {{
 *   kind: 'DEPOSIT' | 'WITHDRAWAL',
 *   fee: bigint,
 *   providerAmount: bigint,
 *   ledgerAmount: bigint,
 *   account: RatedDisplay,
 *   pay: RatedDisplay | null,
 *   payAmount: bigint,
 *   operatorFee?: bigint | null,
 *   display?: RatedDisplay | null,
 *   locale: import('@/i18n/config').Locale,
 * }} input
 *   operatorFee : frais estimés que l'opérateur ajoute au montant payé (dépôt)
 *   display : monnaie d'affichage du joueur, avec son taux du jour
 * @param {SummaryCopy} copy
 * @returns {SummaryLine[]}
 */
export function paymentSummaryLines(input, copy) {
  const { kind, fee, providerAmount, ledgerAmount, account, payAmount, locale } = input;
  const pay = input.pay && input.pay.code !== account.code ? input.pay : null;
  const inAccount = (/** @type {bigint} */ amount) => formatMoney(amount, account, locale);
  const paid = pay ? formatMoney(payAmount, pay, locale) : inAccount(providerAmount);
  /** @type {SummaryLine[]} */
  const rate = pay
    ? [
        {
          label: copy.rate,
          value: `${formatMoney(10n ** BigInt(account.decimals), account, locale)} = ${formatMoney(unitRate(account, pay), pay, locale)}`,
          strong: false,
        },
      ]
    : [];
  const feeLine = { label: copy.fee, value: inAccount(fee), strong: false };
  const payUnit = pay ?? account;
  /** @type {SummaryLine[]} */
  const operator =
    input.operatorFee && copy.operatorFee
      ? [{ label: copy.operatorFee, value: `≈ ${formatMoney(input.operatorFee, payUnit, locale)}`, strong: false }]
      : [];
  const display = input.display;
  /** @type {SummaryLine[]} */
  const equivalent =
    display && copy.equivalent && display.code !== account.code && display.code !== payUnit.code
      ? [{ label: copy.equivalent, value: formatMoney(convert(ledgerAmount, account, display), display, locale), strong: false }]
      : [];
  return kind === 'DEPOSIT'
    ? [
        { label: copy.pays, value: paid, strong: true },
        ...operator,
        ...rate,
        feeLine,
        { label: copy.credited, value: inAccount(ledgerAmount), strong: true },
        ...equivalent,
      ]
    : [
        { label: copy.debited, value: inAccount(ledgerAmount), strong: true },
        ...equivalent,
        feeLine,
        ...rate,
        { label: copy.sent, value: paid, strong: true },
      ];
}
