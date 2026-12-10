'use client';

import { useActionState, useId, useState } from 'react';
import { createFriendInviteAction, removeFriendAction } from '@/actions/friends';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldControlClasses, noticeClasses } from '@/components/ui/field';

// Amis du joueur : création d'un lien à usage unique (copier ou partager), liste par prénom
// et retrait en un geste.

/**
 * @typedef {object} FriendsCopy
 * @property {string} empty
 * @property {string} remove
 * @property {string} removeLabel
 * @property {string} pending
 * @property {string} invite
 * @property {string} invitePending
 * @property {string} inviteWarning
 * @property {string} linkLabel
 * @property {string} copy
 * @property {string} copied
 * @property {string} share
 * @property {string} shareTitle
 * @property {string} shareText
 */

/**
 * @param {{ friend: { id: string, name: string, since: string }, copy: FriendsCopy }} props
 */
function FriendRow({ friend, copy }) {
  const [state, formAction, isPending] = useActionState(removeFriendAction, null);
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <span className="min-w-0">
        <span className="block truncate font-semibold text-ink">{friend.name}</span>
        <span className="block text-xs text-mist">{friend.since}</span>
        {state?.error ? (
          <span role="alert" className="block text-xs font-medium text-alert">
            {state.error}
          </span>
        ) : null}
      </span>
      <form action={formAction} className="shrink-0">
        <input type="hidden" name="friendId" value={friend.id} />
        <button
          type="submit"
          disabled={isPending}
          aria-label={copy.removeLabel.replace('{name}', friend.name)}
          className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'h-9 px-4' })}
        >
          {isPending ? copy.pending : copy.remove}
        </button>
      </form>
    </li>
  );
}

/**
 * @param {{ link: string, expires: string, copy: FriendsCopy }} props
 */
function InviteLink({ link, expires, copy }) {
  const linkId = `${useId()}-link`;
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <div className={`${noticeClasses} space-y-3`}>
      <p>{expires}</p>
      <p className="font-semibold">{copy.inviteWarning}</p>
      <div>
        <label htmlFor={linkId} className="sr-only">
          {copy.linkLabel}
        </label>
        <input
          id={linkId}
          type="text"
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className={`rounded-[var(--radius-field)] ${fieldControlClasses} font-mono text-xs`}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className={buttonClasses({ size: 'sm' })}
        >
          {copy.copy}
        </button>
        {canShare ? (
          <button
            type="button"
            onClick={() => {
              navigator.share({ title: copy.shareTitle, text: copy.shareText, url: link }).catch(() => undefined);
            }}
            className={buttonClasses({ variant: 'secondary', size: 'sm' })}
          >
            {copy.share}
          </button>
        ) : null}
      </div>
      {copied ? <p role="status">{copy.copied}</p> : null}
    </div>
  );
}

/**
 * @param {{ friends: { id: string, name: string, since: string }[], canInvite: boolean, copy: FriendsCopy }} props
 */
export function FriendsSection({ friends, canInvite, copy }) {
  const [state, formAction, isPending] = useActionState(createFriendInviteAction, null);
  return (
    <div className="space-y-4">
      {friends.length ? (
        <ul className="divide-y divide-line">
          {friends.map((friend) => (
            <FriendRow key={friend.id} friend={friend} copy={copy} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-mist">{copy.empty}</p>
      )}
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}
      {state?.link && state.expires ? (
        <InviteLink key={state.link} link={state.link} expires={state.expires} copy={copy} />
      ) : null}
      {canInvite ? (
        <form action={formAction}>
          <button
            type="submit"
            disabled={isPending}
            className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full sm:w-auto' })}
          >
            {isPending ? copy.invitePending : copy.invite}
          </button>
        </form>
      ) : null}
    </div>
  );
}
