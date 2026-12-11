'use client';

import { useActionState, useId, useState } from 'react';
import { startDepositAction, startWithdrawalAction } from '@/actions/payments';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, fieldControlClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';
import { formatMoney, toDecimalString } from '@/lib/money-format';
import { parseMoneyInput } from '@/lib/money-input';
import { checkPaymentLimit, payAmountOf, paymentQuote } from '@/lib/payments/quote';
import { paymentSummaryLines } from '@/lib/payments/summary';
import { estimateOperatorFee } from '@/lib/payments/operator-fees';
import { networkFamily } from '@/lib/payments/operators';
import { intlLocales } from '@/i18n/config';

/**
 * @typedef {object} PaymentFormCopy
 * @property {string} amount
 * @property {string} amountHint
 * @property {string} pin
 * @property {string} pinHint
 * @property {string} all
 * @property {string} summary
 * @property {string} empty
 * @property {string} pays
 * @property {string} credited
 * @property {string} debited
 * @property {string} sent
 * @property {string} fee
 * @property {string} rate
 * @property {string} operatorFee
 * @property {string} operatorFees
 * @property {string} network
 * @property {string} networkHint
 * @property {string} networkMismatch « {operator} » : opérateur du numéro
 * @property {string} otp
 * @property {string} otpHint
 * @property {string} submit
 * @property {string} pending
 * @property {string} min
 * @property {string} max
 */

/**
 * Formulaire de dépôt ou de retrait. Le détail des frais s'affiche pendant la saisie, avec les
 * mêmes règles que le serveur ; c'est le serveur qui décide à l'envoi.
 *
 * @param {{
 *   kind: 'DEPOSIT' | 'WITHDRAWAL',
 *   locale: import('@/i18n/config').Locale,
 *   currency: import('@/lib/money-format').CurrencyDisplay,
 *   fees: { depositBps: number, withdrawalBps: number, mode: import('@/lib/rules/fees').FeeMode },
 *   limits: import('@/lib/payments/quote').PaymentLimits,
 *   units: Record<string, import('@/lib/payments/summary').RatedDisplay>,
 *   payCurrency: string,
 *   networks: import('@/lib/payments/screen').NetworkOption[],
 *   defaultNetwork: string | null,
 *   numberOperator?: { family: string, name: string } | null,
 *   idempotencyKey: string,
 *   maxAmount?: bigint,
 *   copy: PaymentFormCopy,
 * }} props
 *   units : monnaie du compte et monnaie du pays, avec leurs taux du jour
 *   payCurrency : monnaie du mobile money sans opérateur choisi (celle du pays)
 */
export function PaymentForm({
  kind,
  locale,
  currency,
  fees,
  limits,
  units,
  payCurrency,
  networks,
  defaultNetwork,
  numberOperator = null,
  idempotencyKey,
  maxAmount,
  copy,
}) {
  const action = kind === 'DEPOSIT' ? startDepositAction : startWithdrawalAction;
  const [state, formAction, isPending] = useActionState(action, null);
  const [input, setInput] = useState(state?.values?.amount ?? '');
  const [networkCode, setNetworkCode] = useState(state?.values?.network || defaultNetwork || '');
  const id = useId();
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, currency, locale);

  const amount = parseMoneyInput(input, currency.decimals);
  const limit = amount === null || amount === 0n ? null : checkPaymentLimit(kind, amount, limits);
  const quote = amount && !limit ? paymentQuote(kind, amount, fees) : null;
  const rate = new Intl.NumberFormat(intlLocales[locale], { style: 'percent', maximumFractionDigits: 2 }).format(
    (kind === 'DEPOSIT' ? fees.depositBps : fees.withdrawalBps) / 10_000,
  );
  const limitMessage = limit
    ? (limit.problem === 'min' ? copy.min : copy.max).replace('{amount}', money(limit.bound))
    : null;

  // L'opérateur choisi fixe la monnaie du mobile money : un compte en dollars en RDC paie en
  // francs avec Orange Congo, en dollars avec Orange Congo (USD). Montant réel au taux du jour ;
  // le serveur refait le calcul à l'envoi avec le taux en vigueur.
  const network = networks.find((option) => option.code === networkCode) ?? null;
  // Opérateur choisi différent de celui du numéro : SasPay refuserait le paiement.
  const wrongOperator =
    numberOperator && network && networkFamily(network.code) !== numberOperator.family
      ? copy.networkMismatch.replace('{operator}', numberOperator.name)
      : null;
  const account = units[currency.code] ?? { ...currency, rate: 0n };
  const pay = units[network?.currencyCode ?? payCurrency] ?? account;
  const payAmount = quote ? payAmountOf(quote.providerAmount, account, pay) : 0n;
  const operatorFee = quote && network && kind === 'DEPOSIT' ? estimateOperatorFee(network.fees, payAmount, pay) : null;
  const lines = quote
    ? paymentSummaryLines(
        {
          kind,
          fee: quote.fee,
          providerAmount: quote.providerAmount,
          ledgerAmount: quote.ledgerAmount,
          account,
          pay,
          payAmount,
          operatorFee,
          locale,
        },
        { ...copy, fee: copy.fee.replace('{rate}', rate) },
      )
    : [];
  // Montant à composer pour obtenir le code (Orange Côte d'Ivoire : *144*4*6*{amount}#).
  const otpHint = network?.otpRequired
    ? [
        network.otpInstructions.replace(
          '{amount}',
          quote ? toDecimalString(payAmount + (operatorFee ?? 0n), pay.decimals) : '…',
        ),
        copy.otpHint,
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  const amountId = `${id}-amount`;
  return (
    <form action={formAction} className="space-y-6">
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      {networks.length > 0 ? (
        <FormField inputId={`${id}-network`} label={copy.network} hint={copy.networkHint} error={wrongOperator}>
          <select
            id={`${id}-network`}
            name="network"
            required
            value={networkCode}
            onChange={(event) => setNetworkCode(event.target.value)}
            aria-invalid={wrongOperator ? true : undefined}
            aria-describedby={describedBy(`${id}-network`, { hint: copy.networkHint, error: wrongOperator })}
            className={fieldClasses}
          >
            {networks.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </FormField>
      ) : null}

      <FormField inputId={amountId} label={copy.amount} hint={copy.amountHint} error={limitMessage}>
        <div className="mt-2 flex items-stretch gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              id={amountId}
              name="amount"
              type="text"
              inputMode={currency.decimals ? 'decimal' : 'numeric'}
              autoComplete="off"
              required
              maxLength={20}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-invalid={limitMessage ? true : undefined}
              aria-describedby={describedBy(amountId, { hint: copy.amountHint, error: limitMessage })}
              className={`${fieldControlClasses} rounded-[var(--radius-field)] pr-16 text-lg font-semibold tabular-nums`}
            />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm text-mist">
              {currency.symbol}
            </span>
          </div>
          {maxAmount !== undefined && maxAmount > 0n ? (
            <button
              type="button"
              onClick={() =>
                setInput(toDecimalString(maxAmount, currency.decimals).replace('.', locale === 'fr' ? ',' : '.'))
              }
              className={buttonClasses({ variant: 'secondary', size: 'md', className: 'shrink-0' })}
            >
              {copy.all}
            </button>
          ) : null}
        </div>
      </FormField>

      {network?.otpRequired ? (
        <FormField inputId={`${id}-otp`} label={copy.otp} hint={otpHint}>
          <input
            id={`${id}-otp`}
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{4,8}"
            minLength={4}
            maxLength={8}
            required
            aria-describedby={describedBy(`${id}-otp`, { hint: otpHint })}
            className={`${fieldClasses} max-w-48 tracking-[0.3em]`}
          />
        </FormField>
      ) : null}

      {kind === 'WITHDRAWAL' ? (
        <FormField inputId={`${id}-pin`} label={copy.pin} hint={copy.pinHint}>
          <input
            id={`${id}-pin`}
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{4}"
            minLength={4}
            maxLength={4}
            required
            aria-describedby={describedBy(`${id}-pin`, { hint: copy.pinHint })}
            className={`${fieldClasses} max-w-40 tracking-[0.5em]`}
          />
        </FormField>
      ) : null}

      <section aria-live="polite" aria-label={copy.summary} className="rounded-[var(--radius-card)] bg-foam p-5">
        <h2 className="text-sm font-semibold tracking-wide text-mist uppercase">{copy.summary}</h2>
        {quote ? (
          <dl className="mt-4 space-y-3 text-sm">
            {lines.map(({ label, value, strong }) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="text-mist">{label}</dt>
                <dd className={`text-right tabular-nums ${strong ? 'text-base font-semibold text-ink' : 'text-ink'}`}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-mist">{copy.empty}</p>
        )}
        <p className="mt-4 text-xs leading-relaxed text-mist">{copy.operatorFees}</p>
      </section>

      <button
        type="submit"
        disabled={isPending || !quote}
        className={buttonClasses({ size: 'lg', className: 'w-full' })}
      >
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
