'use client';

import { useActionState, useId } from 'react';
import { savePseudonymAction } from '@/actions/leaderboards';
import { saveDisplayCurrencyAction } from '@/actions/profile';
import { buttonClasses } from '@/components/ui/button';
import { fieldClasses, noticeClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

// Réglages du compte : pseudonyme des classements (modéré par le serveur) et monnaie d'affichage.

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
 * Monnaie dans laquelle le joueur voit ses montants. « Automatique » suit la monnaie du pays.
 *
 * @param {{
 *   value: string,
 *   options: { code: string, label: string }[],
 *   copy: { label: string, auto: string, hint: string, save: string, pending: string },
 * }} props
 *   value : code choisi, ou '' pour automatique
 */
export function DisplayCurrencyForm({ value, options, copy }) {
  const [state, formAction, isPending] = useActionState(saveDisplayCurrencyAction, null);
  const selectId = `${useId()}-currency`;
  return (
    <form action={formAction} className="space-y-4">
      <Saved notice={state?.notice} />
      <FormField inputId={selectId} label={copy.label} hint={copy.hint} error={state?.error}>
        <select
          id={selectId}
          name="currency"
          defaultValue={value}
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={describedBy(selectId, { hint: copy.hint, error: state?.error })}
          className={fieldClasses}
        >
          <option value="">{copy.auto}</option>
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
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
