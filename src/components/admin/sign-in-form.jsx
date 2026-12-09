'use client';

import { useActionState } from 'react';
import { signInAction } from '@/actions/admin';
import { buttonClasses } from '@/components/ui/button';

const field =
  'mt-2 block h-12 w-full rounded-[var(--radius-field)] border border-line bg-white px-4 text-ink placeholder:text-mist/60 focus:border-lagoon focus:ring-2 focus:ring-lagoon/20 focus:outline-none';

/**
 * @param {{ copy: { email: string, password: string, submit: string, pending: string } }} props
 */
export function SignInForm({ copy }) {
  const [state, formAction, isPending] = useActionState(signInAction, null);
  return (
    <form action={formAction} className="space-y-6">
      {state?.error ? (
        <p
          role="alert"
          className="rounded-[var(--radius-field)] border border-alert/40 bg-alert/5 p-3 text-sm text-ink"
        >
          {state.error}
        </p>
      ) : null}
      <label className="block text-sm font-medium text-ink">
        {copy.email}
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <label className="block text-sm font-medium text-ink">
        {copy.password}
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      <button type="submit" disabled={isPending} className={buttonClasses({ className: 'w-full' })}>
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
