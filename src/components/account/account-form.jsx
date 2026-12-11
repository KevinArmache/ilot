'use client';

import { useActionState, useId } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, noticeClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

/**
 * @typedef {object} AccountField
 * @property {string} name
 * @property {'email' | 'password'} type
 * @property {string} label
 * @property {string} autoComplete
 * @property {string} [hint]
 * @property {number} [minLength]
 * @property {number} [maxLength]
 */

/** @typedef {import('@/actions/account').AccountFormState} AccountFormState */

/**
 * Formulaire de compte (inscription, connexion, mot de passe oublié ou nouveau).
 * Affiche l'erreur renvoyée par l'action, ou son message de fin à la place du formulaire.
 *
 * @param {{
 *   action: (state: AccountFormState | null, formData: FormData) => Promise<AccountFormState>,
 *   fields: AccountField[],
 *   hidden?: Record<string, string>,
 *   notice?: string,
 *   copy: { submit: string, pending: string },
 * }} props
 */
export function AccountForm({ action, fields, hidden = {}, notice, copy }) {
  const [state, formAction, isPending] = useActionState(action, null);
  const id = useId();

  if (state?.done) {
    return (
      <div role="status" className={noticeClasses}>
        <p>{state.done}</p>
        {state.hint ? <p className="mt-2 font-semibold">{state.hint}</p> : null}
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-5">
      {state?.error ? (
        <div role="alert" className={alertClasses}>
          <p>{state.error}</p>
          {state.hint ? <p className="mt-2 font-semibold">{state.hint}</p> : null}
        </div>
      ) : notice ? (
        <p role="status" className={noticeClasses}>
          {notice}
        </p>
      ) : null}
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {fields.map((field) => {
        const inputId = `${id}-${field.name}`;
        return (
          <FormField key={field.name} inputId={inputId} label={field.label} hint={field.hint}>
            <input
              id={inputId}
              name={field.name}
              type={field.type}
              autoComplete={field.autoComplete}
              required
              minLength={field.minLength}
              maxLength={field.maxLength}
              defaultValue={field.type === 'password' ? undefined : state?.values?.[field.name]}
              aria-describedby={describedBy(inputId, { hint: field.hint })}
              inputMode={field.type === 'email' ? 'email' : undefined}
              className={fieldClasses}
            />
          </FormField>
        );
      })}
      <button type="submit" disabled={isPending} className={buttonClasses({ className: 'w-full' })}>
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
