'use client';

import { useActionState, useId } from 'react';
import { saveCityAction, savePseudonymAction } from '@/actions/leaderboards';
import { buttonClasses } from '@/components/ui/button';
import { fieldClasses, noticeClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

// Réglages du compte liés aux classements : pseudonyme (modéré par le serveur) et ville.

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
 * @param {{
 *   cities: { id: string, name: string }[],
 *   cityId: string | null,
 *   copy: { label: string, none: string, hint: string, save: string, pending: string },
 * }} props
 */
export function CityForm({ cities, cityId, copy }) {
  const [state, formAction, isPending] = useActionState(saveCityAction, null);
  const selectId = `${useId()}-city`;
  return (
    <form action={formAction} className="space-y-4">
      <Saved notice={state?.notice} />
      <FormField inputId={selectId} label={copy.label} hint={copy.hint} error={state?.error}>
        <select
          id={selectId}
          name="cityId"
          defaultValue={cityId ?? ''}
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={describedBy(selectId, { hint: copy.hint, error: state?.error })}
          className={fieldClasses}
        >
          <option value="">{copy.none}</option>
          {cities.map((city) => (
            <option key={city.id} value={city.id}>
              {city.name}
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
