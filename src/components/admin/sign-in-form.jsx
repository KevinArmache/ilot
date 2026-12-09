'use client';

import { useActionState } from 'react';
import { signInAction } from '@/actions/admin';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses as field, labelClasses } from '@/components/ui/field';

/**
 * @param {{ copy: { email: string, password: string, submit: string, pending: string } }} props
 */
export function SignInForm({ copy }) {
  const [state, formAction, isPending] = useActionState(signInAction, null);
  return (
    <form action={formAction} className="space-y-6">
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <label className={labelClasses}>
        {copy.email}
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <label className={labelClasses}>
        {copy.password}
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      <button type="submit" disabled={isPending} className={buttonClasses({ className: 'w-full' })}>
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
