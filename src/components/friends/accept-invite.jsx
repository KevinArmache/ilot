'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { acceptFriendInviteAction } from '@/actions/friends';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, noticeClasses } from '@/components/ui/field';

/**
 * Acceptation d'un lien d'ami par un joueur connecté.
 *
 * @param {{
 *   token: string,
 *   name: string,
 *   copy: {
 *     accept: string,
 *     pending: string,
 *     done: string,
 *     toIsland: string,
 *     toAccount: string,
 *     states: Record<string, string>,
 *     errors: { tooMany: string },
 *   },
 * }} props
 */
export function AcceptInvite({ token, name, copy }) {
  const [state, formAction, isPending] = useActionState(acceptFriendInviteAction, null);
  if (state?.done) {
    return (
      <div className="space-y-5">
        <p role="status" className={noticeClasses}>
          {copy.done.replace('{name}', name)}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/island" className={buttonClasses({ size: 'md', className: 'sm:flex-1' })}>
            {copy.toIsland}
          </Link>
          <Link
            href="/account#friends"
            className={buttonClasses({ variant: 'secondary', size: 'md', className: 'sm:flex-1' })}
          >
            {copy.toAccount}
          </Link>
        </div>
      </div>
    );
  }
  const error = state?.error
    ? state.error === 'too_many'
      ? copy.errors.tooMany
      : (copy.states[state.error] ?? copy.states.not_found).replace('{name}', name)
    : null;
  return (
    <form action={formAction} className="space-y-5">
      {error ? (
        <p role="alert" className={alertClasses}>
          {error}
        </p>
      ) : null}
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={isPending} className={buttonClasses({ size: 'lg', className: 'w-full' })}>
        {isPending ? copy.pending : copy.accept}
      </button>
    </form>
  );
}
