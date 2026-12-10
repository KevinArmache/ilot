'use client';

import { useActionState, useId, useState } from 'react';
import { savePseudonymAction } from '@/actions/leaderboards';
import { changeAccountCurrencyAction, saveProfileDetailsAction } from '@/actions/profile';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, fieldControlClasses, noticeClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

// Réglages du compte : nom et numéro mobile money, pseudonyme des classements (modéré par le
// serveur) et monnaie du compte. Nom, numéro et monnaie se confirment avec le code PIN.

/**
 * @param {{ notice?: string }} props
 */
function Saved({ notice }) {
  return notice ? (
    <p role="status" className={noticeClasses}>
      {notice}
    </p>
  ) : null;
}

/**
 * @param {{
 *   pseudonym: string,
 *   copy: { label: string, hint: string, save: string, pending: string },
 * }} props
 */
export function PseudonymForm({ pseudonym, copy }) {
  const [state, formAction, isPending] = useActionState(savePseudonymAction, null);
  const inputId = `${useId()}-pseudonym`;
  return (
    <form action={formAction} className="space-y-4">
      <Saved notice={state?.notice} />
      <FormField inputId={inputId} label={copy.label} hint={copy.hint} error={state?.error}>
        <input
          id={inputId}
          name="pseudonym"
          type="text"
          defaultValue={state?.error ? state.value : pseudonym}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          minLength={3}
          maxLength={24}
          required
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={describedBy(inputId, { hint: copy.hint, error: state?.error })}
          className={fieldClasses}
        />
      </FormField>
      <button
        type="submit"
        disabled={isPending}
        className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
      >
        {isPending ? copy.pending : copy.save}
      </button>
    </form>
  );
}

/**
 * @param {{ error?: string }} props
 */
function Problem({ error }) {
  return error ? (
    <p role="alert" className={alertClasses}>
      {error}
    </p>
  ) : null;
}

/**
 * Code PIN qui confirme un changement sensible.
 *
 * @param {{ inputId: string, label: string, hint: string, error?: string }} props
 */
function PinField({ inputId, label, hint, error }) {
  return (
    <FormField inputId={inputId} label={label} hint={hint} error={error} className="sm:max-w-48">
      <input
        id={inputId}
        name="pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]{4}"
        minLength={4}
        maxLength={4}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(inputId, { hint, error })}
        className={`${fieldClasses} tracking-[0.5em]`}
      />
    </FormField>
  );
}

/**
 * @typedef {object} PinCopy
 * @property {string} label
 * @property {string} hint
 */

/**
 * Nom complet et numéro mobile money. Le numéro se saisit sans l'indicatif, affiché devant.
 *
 * @param {{
 *   legalName: string,
 *   localNumber: string,
 *   dialCode: string,
 *   copy: { name: string, nameHint: string, number: string, numberHint: string, save: string, pending: string },
 *   pinCopy: PinCopy,
 * }} props
 */
export function ProfileDetailsForm({ legalName, localNumber, dialCode, copy, pinCopy }) {
  const [state, formAction, isPending] = useActionState(saveProfileDetailsAction, null);
  const id = useId();
  const errors = state?.fieldErrors ?? {};
  const nameId = `${id}-legalName`;
  const numberId = `${id}-localNumber`;
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <Saved notice={state?.notice} />
      <Problem error={state?.error && !state.fieldErrors?.pin ? state.error : undefined} />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField inputId={nameId} label={copy.name} hint={copy.nameHint} error={errors.legalName}>
          <input
            id={nameId}
            name="legalName"
            type="text"
            autoComplete="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={state?.values?.legalName ?? legalName}
            aria-invalid={errors.legalName ? true : undefined}
            aria-describedby={describedBy(nameId, { hint: copy.nameHint, error: errors.legalName })}
            className={fieldClasses}
          />
        </FormField>
        <FormField inputId={numberId} label={copy.number} hint={copy.numberHint} error={errors.localNumber}>
          <div className="mt-2 flex">
            <span
              className="inline-flex h-12 shrink-0 items-center rounded-l-[var(--radius-field)] border border-r-0 border-line bg-foam px-3 text-base text-mist"
              aria-hidden="true"
            >
              {dialCode}
            </span>
            <input
              id={numberId}
              name="localNumber"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              required
              maxLength={20}
              defaultValue={state?.values?.localNumber ?? localNumber}
              aria-invalid={errors.localNumber ? true : undefined}
              aria-describedby={describedBy(numberId, { hint: copy.numberHint, error: errors.localNumber })}
              className={`${fieldControlClasses} min-w-0 rounded-r-[var(--radius-field)]`}
            />
          </div>
        </FormField>
      </div>
      <PinField inputId={`${id}-pin`} label={pinCopy.label} hint={pinCopy.hint} error={errors.pin} />
      <button
        type="submit"
        disabled={isPending}
        className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
      >
        {isPending ? copy.pending : copy.save}
      </button>
    </form>
  );
}

/**
 * Monnaie du compte : celle du pays ou le dollar. Chaque choix montre ce que devient le solde.
 *
 * @param {{
 *   value: string,
 *   options: { code: string, label: string, preview: string | null }[],
 *   copy: { label: string, hint: string, save: string, pending: string },
 *   pinCopy: PinCopy,
 * }} props
 *   preview : solde converti au taux du jour (null pour la monnaie actuelle ou un solde nul)
 */
export function AccountCurrencyForm({ value, options, copy, pinCopy }) {
  const [state, formAction, isPending] = useActionState(changeAccountCurrencyAction, null);
  const [choice, setChoice] = useState(state?.values?.currency ?? value);
  const id = useId();
  const selectId = `${id}-currency`;
  const preview = options.find((option) => option.code === choice)?.preview ?? null;
  const errors = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-5">
      <Saved notice={state?.notice} />
      <Problem error={state?.error && !state.fieldErrors?.pin ? state.error : undefined} />
      <FormField inputId={selectId} label={copy.label} hint={copy.hint}>
        <select
          id={selectId}
          name="currency"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
          aria-describedby={describedBy(selectId, { hint: copy.hint })}
          className={fieldClasses}
        >
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
      </FormField>
      {choice !== value ? (
        <>
          {preview ? (
            <p role="status" className="text-sm font-semibold text-ink">
              {preview}
            </p>
          ) : null}
          <PinField inputId={`${id}-pin`} label={pinCopy.label} hint={pinCopy.hint} error={errors.pin} />
          <button
            type="submit"
            disabled={isPending}
            className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
          >
            {isPending ? copy.pending : copy.save}
          </button>
        </>
      ) : null}
    </form>
  );
}
