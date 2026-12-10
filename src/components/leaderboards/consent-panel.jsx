'use client';

import { useActionState, useId } from 'react';
import { grantConsentAction, revokeConsentAction } from '@/actions/leaderboards';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, noticeClasses } from '@/components/ui/field';

// Accord pour les classements publics (section 3.6) : une case jamais cochée d'avance pour la
// ville, un bouton explicite pour accepter, un seul geste pour retirer l'accord.

/**
 * @typedef {object} ConsentCopy
 * @property {string} showCity
 * @property {string} noCity
 * @property {string} grant
 * @property {string} pending
 * @property {string} grantedTitle
 * @property {string} granted
 * @property {string} cityShown
 * @property {string} cityHidden
 * @property {string} showCityAction
 * @property {string} hideCityAction
 * @property {string} revoke
 */

/**
 * @param {{ granted: boolean, showCity: boolean, city: string | null, copy: ConsentCopy }} props
 */
export function ConsentPanel({ granted, showCity, city, copy }) {
  const [grantState, grantAction, granting] = useActionState(grantConsentAction, null);
  const [revokeState, revokeAction, revoking] = useActionState(revokeConsentAction, null);
  const checkboxId = `${useId()}-city`;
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
            {city ? <p className="mt-1">{showCity ? copy.cityShown : copy.cityHidden}</p> : null}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            {city ? (
              <form action={grantAction} className="sm:flex-1">
                {showCity ? null : <input type="hidden" name="showCity" value="on" />}
                <button
                  type="submit"
                  disabled={granting}
                  className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full' })}
                >
                  {granting ? copy.pending : showCity ? copy.hideCityAction : copy.showCityAction}
                </button>
              </form>
            ) : null}
            <form action={revokeAction} className="sm:flex-1">
              <button
                type="submit"
                disabled={revoking}
                className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full' })}
              >
                {revoking ? copy.pending : copy.revoke}
              </button>
            </form>
          </div>
        </>
      ) : (
        <form action={grantAction} className="space-y-5">
          {revokeState?.notice ? (
            <p role="status" className={noticeClasses}>
              {revokeState.notice}
            </p>
          ) : null}
          {city ? (
            <div className="flex items-start gap-3">
              <input
                id={checkboxId}
                type="checkbox"
                name="showCity"
                className="mt-0.5 size-5 shrink-0 rounded border-line accent-lagoon"
              />
              <label htmlFor={checkboxId} className="text-sm text-ink">
                {copy.showCity.replace('{city}', city)}
              </label>
            </div>
          ) : (
            <p className="text-sm text-mist">{copy.noCity}</p>
          )}
          <button type="submit" disabled={granting} className={buttonClasses({ size: 'lg', className: 'w-full' })}>
            {granting ? copy.pending : copy.grant}
          </button>
        </form>
      )}
    </div>
  );
}
