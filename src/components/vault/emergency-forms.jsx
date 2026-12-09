'use client';

import { useActionState, useId } from 'react';
import { cancelEmergencyUnlockAction, requestEmergencyUnlockAction } from '@/actions/vault';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

/**
 * Demande de déblocage d'urgence pour un blocage : le détail (frais, somme rendue, date) est
 * calculé par le serveur et affiché avant la confirmation par code PIN.
 *
 * @param {{
 *   lockId: string,
 *   idempotencyKey: string,
 *   copy: { pin: string, pinHint: string, submit: string, pending: string },
 * }} props
 */
export function EmergencyRequestForm({ lockId, idempotencyKey, copy }) {
  const [state, formAction, isPending] = useActionState(requestEmergencyUnlockAction, null);
  const pinId = `${useId()}-pin`;
  return (
    <form action={formAction} className="mt-5 space-y-5">
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="lockId" value={lockId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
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
      <button
        type="submit"
        disabled={isPending}
        className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
      >
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}

/**
 * Annulation d'une demande en attente (sans frais).
 *
 * @param {{ requestId: string, copy: { cancel: string, cancelPending: string } }} props
 */
export function EmergencyCancelForm({ requestId, copy }) {
  const [state, formAction, isPending] = useActionState(cancelEmergencyUnlockAction, null);
  return (
    <form action={formAction} className="mt-4 space-y-3">
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="requestId" value={requestId} />
      <button
        type="submit"
        disabled={isPending}
        className={buttonClasses({ variant: 'primary', size: 'md', className: 'w-full sm:w-auto' })}
      >
        {isPending ? copy.cancelPending : copy.cancel}
      </button>
    </form>
  );
}
