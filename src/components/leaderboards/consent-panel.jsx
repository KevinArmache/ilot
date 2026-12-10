'use client';

import { useActionState } from 'react';
import { grantConsentAction, revokeConsentAction } from '@/actions/leaderboards';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, noticeClasses } from '@/components/ui/field';

// Accord pour les classements publics (section 3.6) : un bouton explicite pour accepter, un
// seul geste pour retirer l'accord.

/**
 * @typedef {object} ConsentCopy
 * @property {string} grant
 * @property {string} pending
 * @property {string} grantedTitle
 * @property {string} granted
 * @property {string} revoke
 */

/**
 * @param {{ granted: boolean, copy: ConsentCopy }} props
 */
export function ConsentPanel({ granted, copy }) {
  const [grantState, grantAction, granting] = useActionState(grantConsentAction, null);
  const [revokeState, revokeAction, revoking] = useActionState(revokeConsentAction, null);
  const error = grantState?.error ?? revokeState?.error;

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className={alertClasses}>
          {error}
        </p>
      ) : null}
      {granted ? (
        <>
          <div role="status" className={noticeClasses}>
            <p className="font-semibold">{copy.grantedTitle}</p>
            <p className="mt-1">{copy.granted}</p>
          </div>
          <form action={revokeAction}>
            <button
              type="submit"
              disabled={revoking}
              className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
            >
              {revoking ? copy.pending : copy.revoke}
            </button>
          </form>
        </>
      ) : (
        <form action={grantAction} className="space-y-5">
          {revokeState?.notice ? (
            <p role="status" className={noticeClasses}>
              {revokeState.notice}
            </p>
          ) : null}
          <button type="submit" disabled={granting} className={buttonClasses({ size: 'lg', className: 'w-full' })}>
            {granting ? copy.pending : copy.grant}
          </button>
        </form>
      )}
    </div>
  );
}
