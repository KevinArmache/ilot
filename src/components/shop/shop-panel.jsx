'use client';

import { useActionState, useId, useState } from 'react';
import { buyItemAction } from '@/actions/shop';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, noticeClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

// Boutique : panneau flottant par-dessus l'île (D10). Tout ce qui est affiché (prix, seuils,
// reste après l'achat) est calculé par le serveur ; l'achat est confirmé par le code PIN.

/**
 * @typedef {object} ShopPanelEntry
 * @property {string} id
 * @property {string} kind
 * @property {'CELL' | 'ROAMING'} placement
 * @property {string} name
 * @property {string} description
 * @property {boolean} unlocked
 * @property {boolean} full
 * @property {boolean} affordable
 * @property {string} price
 * @property {string} from
 * @property {number} progress
 * @property {string} progressLabel
 * @property {string | null} owned
 * @property {string} confirmTitle
 * @property {string | null} confirmLead
 * @property {string | null} missing
 * @property {string} arrived
 *
 * @typedef {object} ShopPanelCopy
 * @property {string} title
 * @property {string} lead
 * @property {string} buy
 * @property {string} full
 * @property {string} pin
 * @property {string} pinHint
 * @property {string} confirm
 * @property {string} pending
 * @property {string} cancel
 * @property {string} close
 * @property {string} empty
 */

/** @param {{ kind: string }} props */
function ShopIcon({ kind }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: /** @type {const} */ ('round'),
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6">
      {kind === 'mango' ? (
        <>
          <path {...common} d="M12 21v-7M12 14c-4 0-6-2-6-5a6 6 0 0 1 12 0c0 3-2 5-6 5z" />
          <circle cx="15" cy="13.5" r="1.6" fill="#f0892a" stroke="none" />
        </>
      ) : kind === 'dog' ? (
        <path
          {...common}
          d="M7 9 5 5l-1 6M17 9l2-4 1 6M7 9a5 5 0 0 1 10 0v3a5 5 0 0 1-10 0zM10 12h.01M14 12h.01M11 15h2"
        />
      ) : kind === 'fountain' ? (
        <path {...common} d="M4 17h16l-1 3H5zM12 17V8M8 7c1-3 7-3 8 0M8 7l-1 4M16 7l1 4" />
      ) : kind === 'birds' ? (
        <path {...common} d="M3 10c2-2 4-2 5 0 1-2 3-2 5 0M11 16c2-2 4-2 5 0 1-2 3-2 5 0" />
      ) : kind === 'sailboat' ? (
        <path {...common} d="M12 3v13M12 4l6 11h-6M12 6l-5 9h5M4 18h16l-2 3H6z" />
      ) : kind === 'fireworks' ? (
        <path
          {...common}
          d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"
        />
      ) : (
        <circle {...common} cx="12" cy="12" r="7" />
      )}
    </svg>
  );
}

/**
 * Confirmation d'un achat : prix, reste après l'achat, code PIN.
 *
 * @param {{
 *   entry: ShopPanelEntry,
 *   copy: ShopPanelCopy,
 *   onCancel: () => void,
 *   onBought: (purchase: { id: string, kind: string, placement: 'CELL' | 'ROAMING' }) => void,
 * }} props
 */
function ConfirmPurchase({ entry, copy, onCancel, onBought }) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const pinId = `${useId()}-pin`;
  const [state, formAction, isPending] = useActionState(
    /**
     * @param {import('@/actions/shop').ShopFormState | null} previous
     * @param {FormData} formData
     */
    async (previous, formData) => {
      const result = await buyItemAction(previous, formData);
      if (result.purchase) onBought(result.purchase);
      return result;
    },
    null,
  );

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <h3 className="text-base font-bold text-lagoon-deep">{entry.confirmTitle}</h3>
        {entry.confirmLead ? <p className="mt-1 text-sm text-ink">{entry.confirmLead}</p> : null}
      </div>
      {!entry.affordable && entry.missing ? (
        <p role="alert" className={alertClasses}>
          {entry.missing}
        </p>
      ) : null}
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="shopItemId" value={entry.id} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {entry.affordable ? (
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
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
          {copy.cancel}
        </button>
        <button
          type="submit"
          disabled={isPending || !entry.affordable}
          aria-busy={isPending}
          className={buttonClasses({ size: 'sm' })}
        >
          {isPending ? copy.pending : copy.confirm}
        </button>
      </div>
    </form>
  );
}

/**
 * @param {{
 *   entries: ShopPanelEntry[],
 *   available: string,
 *   copy: ShopPanelCopy,
 *   onClose: () => void,
 *   onBought: (purchase: { id: string, kind: string, placement: 'CELL' | 'ROAMING' }, entry: ShopPanelEntry) => void,
 * }} props
 */
export function ShopPanel({ entries, available, copy, onClose, onBought }) {
  const [selectedId, setSelectedId] = useState(/** @type {string | null} */ (null));
  const [arrived, setArrived] = useState(/** @type {string | null} */ (null));
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  return (
    <section
      aria-labelledby="shop-title"
      className="pointer-events-auto flex max-h-[min(34rem,calc(100dvh-23.5rem-env(safe-area-inset-bottom)))] w-full max-w-md flex-col rounded-[var(--radius-card)] border border-line bg-white/95 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur"
    >
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 pt-4 pb-3">
        <div>
          <h2 id="shop-title" className="text-lg font-bold text-lagoon-deep">
            {copy.title}
          </h2>
          <p className="text-xs text-mist">{copy.lead}</p>
          <p className="mt-1 text-xs font-semibold text-ink tabular-nums">{available}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
        >
          {copy.close}
        </button>
      </header>

      <div className="overflow-y-auto overscroll-contain p-4">
        {arrived ? (
          <p role="status" className={`${noticeClasses} mb-3`}>
            {arrived}
          </p>
        ) : null}
        {selected ? (
          <ConfirmPurchase
            key={selected.id}
            entry={selected}
            copy={copy}
            onCancel={() => setSelectedId(null)}
            onBought={(purchase) => {
              setSelectedId(null);
              if (purchase.placement === 'ROAMING') setArrived(selected.arrived);
              onBought(purchase, selected);
            }}
          />
        ) : entries.length ? (
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li key={entry.id} className="flex gap-3 rounded-[var(--radius-field)] border border-line bg-foam/60 p-3">
                <span
                  className={`flex size-11 shrink-0 items-center justify-center rounded-full ${
                    entry.unlocked ? 'bg-white text-lagoon' : 'bg-line/60 text-mist'
                  }`}
                >
                  <ShopIcon kind={entry.kind} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-semibold text-ink">{entry.name}</h3>
                    <span className="shrink-0 text-sm font-bold text-ink tabular-nums">{entry.price}</span>
                  </div>
                  <p className="text-xs text-mist">{entry.description}</p>
                  {entry.unlocked ? (
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-mist">{entry.owned}</span>
                      <button
                        type="button"
                        disabled={entry.full}
                        onClick={() => {
                          setArrived(null);
                          setSelectedId(entry.id);
                        }}
                        aria-label={entry.full ? undefined : `${copy.buy} : ${entry.name}`}
                        className={buttonClasses({ size: 'sm', className: 'h-9 px-4' })}
                      >
                        {entry.full ? copy.full : copy.buy}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2">
                      <p className="text-xs font-semibold text-lagoon-deep">{entry.from}</p>
                      <div
                        role="progressbar"
                        aria-label={entry.progressLabel}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(entry.progress * 100)}
                        className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"
                      >
                        <div
                          className="h-full rounded-full bg-lagoon-bright"
                          style={{ width: `${Math.max(2, Math.round(entry.progress * 100))}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist">{copy.empty}</p>
        )}
      </div>
    </section>
  );
}
