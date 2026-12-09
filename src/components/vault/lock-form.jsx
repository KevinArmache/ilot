'use client';

import { useActionState, useId, useState } from 'react';
import { createLockAction } from '@/actions/vault';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, fieldControlClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';
import { formatMoney, toDecimalString } from '@/lib/money-format';
import { parseMoneyInput } from '@/lib/money-input';
import { isCalendarDate } from '@/lib/vault/dates';
import { formatCalendarDate } from '@/lib/vault/format';

/**
 * @typedef {object} LockFormCopy
 * @property {string} amount
 * @property {string} amountHint
 * @property {string} all
 * @property {string} date
 * @property {string} dateHint
 * @property {string} pin
 * @property {string} pinHint
 * @property {string} summary
 * @property {string} summaryLine
 * @property {string} summaryEmpty
 * @property {string} warning
 * @property {string} submit
 * @property {string} pending
 * @property {string} insufficient
 */

/**
 * Formulaire de blocage : montant, date de fin (bornée dans le calendrier du joueur), code PIN.
 * Le récapitulatif rappelle le prix d'une sortie anticipée avant la confirmation.
 *
 * @param {{
 *   locale: import('@/i18n/config').Locale,
 *   currency: import('@/lib/money-format').CurrencyDisplay,
 *   available: bigint,
 *   range: { min: string, max: string },
 *   idempotencyKey: string,
 *   copy: LockFormCopy,
 * }} props
 */
export function LockForm({ locale, currency, available, range, idempotencyKey, copy }) {
  const [state, formAction, isPending] = useActionState(createLockAction, null);
  const [amountInput, setAmountInput] = useState(state?.values?.amount ?? '');
  const [date, setDate] = useState(state?.values?.unlockDate ?? '');
  const id = useId();
  const amountId = `${id}-amount`;
  const dateId = `${id}-date`;
  const pinId = `${id}-pin`;

  const amount = parseMoneyInput(amountInput, currency.decimals);
  const tooMuch = amount !== null && amount > available;
  const validDate = isCalendarDate(date) && date >= range.min && date <= range.max;
  const ready = amount !== null && amount > 0n && !tooMuch && validDate;
  const amountError = tooMuch ? copy.insufficient : null;

  return (
    <form action={formAction} className="space-y-6">
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <FormField inputId={amountId} label={copy.amount} hint={copy.amountHint} error={amountError}>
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
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={describedBy(amountId, { hint: copy.amountHint, error: amountError })}
              className={`${fieldControlClasses} rounded-[var(--radius-field)] pr-16 text-lg font-semibold tabular-nums`}
            />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm text-mist">
              {currency.symbol}
            </span>
          </div>
          {available > 0n ? (
            <button
              type="button"
              onClick={() =>
                setAmountInput(toDecimalString(available, currency.decimals).replace('.', locale === 'fr' ? ',' : '.'))
              }
              className={buttonClasses({ variant: 'secondary', size: 'md', className: 'shrink-0' })}
            >
              {copy.all}
            </button>
          ) : null}
        </div>
      </FormField>

      <FormField inputId={dateId} label={copy.date} hint={copy.dateHint}>
        <input
          id={dateId}
          name="unlockDate"
          type="date"
          required
          min={range.min}
          max={range.max}
          value={date}
          onChange={(event) => setDate(event.target.value)}
          aria-describedby={describedBy(dateId, { hint: copy.dateHint })}
          className={`${fieldClasses} max-w-60`}
        />
      </FormField>

      <FormField inputId={pinId} label={copy.pin} hint={copy.pinHint}>
        <input
          id={pinId}
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          minLength={4}
          maxLength={4}
          required
          aria-describedby={describedBy(pinId, { hint: copy.pinHint })}
          className={`${fieldClasses} max-w-40 tracking-[0.5em]`}
        />
      </FormField>

      <section aria-live="polite" aria-label={copy.summary} className="rounded-[var(--radius-card)] bg-foam p-5">
        <h2 className="text-sm font-semibold tracking-wide text-mist uppercase">{copy.summary}</h2>
        <p className="mt-3 text-sm font-medium text-ink">
          {ready
            ? copy.summaryLine
                .replace('{amount}', formatMoney(amount, currency, locale))
                .replace('{date}', formatCalendarDate(date, locale))
            : copy.summaryEmpty}
        </p>
        <p className="mt-3 text-xs leading-relaxed text-mist">{copy.warning}</p>
      </section>

      <button
        type="submit"
        disabled={isPending || !ready}
        className={buttonClasses({ size: 'lg', className: 'w-full' })}
      >
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
