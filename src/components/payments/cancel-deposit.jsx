'use client';

import { useId, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { cancelDepositAction } from '@/actions/payments';
import { buttonClasses } from '@/components/ui/button';

/**
 * @typedef {object} CancelCopy
 * @property {string} button
 * @property {string} confirmTitle
 * @property {string} confirmLead
 * @property {string} confirm
 * @property {string} keep
 * @property {string} pending
 */

/**
 * Annulation d'un dépôt en deux temps : le bouton, puis une confirmation sur place.
 *
 * @param {{
 *   paymentId: string,
 *   back?: 'payment' | 'history',
 *   size?: 'sm' | 'md',
 *   className?: string,
 *   copy: CancelCopy,
 * }} props
 */
export function CancelDeposit({ paymentId, back = 'payment', size = 'md', className = '', copy }) {
  const [asking, setAsking] = useState(false);
  const titleId = useId();

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={buttonClasses({ variant: 'secondary', size, className })}
      >
        {copy.button}
      </button>
    );
  }

  // basis-full : à côté d'un autre bouton, la confirmation passe sur sa propre ligne.
  return (
    <form
      action={cancelDepositAction}
      role="group"
      aria-labelledby={titleId}
      className={`basis-full rounded-[var(--radius-field)] border border-alert/30 bg-alert/5 p-4 ${className}`}
    >
      <input type="hidden" name="paymentId" value={paymentId} />
      <input type="hidden" name="back" value={back} />
      <p id={titleId} className="text-sm font-semibold text-ink">
        {copy.confirmTitle}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-mist">{copy.confirmLead}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ConfirmButton copy={copy} />
        {/* Le focus va sur « garder » : rien n'est annulé par une touche Entrée de trop. */}
        <button
          type="button"
          autoFocus
          onClick={() => setAsking(false)}
          className={buttonClasses({ variant: 'quiet', className: 'text-sm font-semibold' })}
        >
          {copy.keep}
        </button>
      </div>
    </form>
  );
}

/** @param {{ copy: CancelCopy }} props */
function ConfirmButton({ copy }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex h-10 items-center justify-center rounded-full bg-alert px-5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-alert/90 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? copy.pending : copy.confirm}
    </button>
  );
}
