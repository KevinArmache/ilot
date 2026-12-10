import Link from 'next/link';
import { io } from 'next/cache';
import { getSession } from '@/lib/dal';
import { fillTemplate } from '@/lib/email';
import { readFriendInvite } from '@/lib/friends/service';
import { getPlayerProfile } from '@/lib/player';
import { AcceptInvite } from '@/components/friends/accept-invite';
import { buttonClasses } from '@/components/ui/button';
import { AccountLink, AccountView } from '@/views/account-view';
import { getTranslations } from '@/i18n/server';

// Lien d'ami (classement « Entre amis ») : il s'ouvre sans session. Le titre partagé reste
// neutre (aucun prénom dans l'aperçu d'une messagerie) et l'adresse, qui contient le lien
// secret, n'est jamais envoyée à un autre site.

export async function generateMetadata() {
  const t = (await getTranslations()).friendInvite;
  return {
    title: t.metaTitle,
    description: t.metaDescription,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
    openGraph: { title: t.metaTitle, description: t.metaDescription },
    twitter: { title: t.metaTitle, description: t.metaDescription },
  };
}

/** @param {{ params: Promise<{ token: string }> }} props */
export default async function FriendInvitePage({ params }) {
  const [{ token }, translations, session] = await Promise.all([params, getTranslations(), getSession()]);
  const t = translations.friendInvite;
  const viewerId = session?.user.id ?? null;
  // L'état du lien (expiré ou non) se lit à l'heure de la requête, jamais au pré-rendu.
  await io();
  const [invite, profile] = await Promise.all([
    readFriendInvite({ token, viewerId }),
    viewerId ? getPlayerProfile(viewerId) : null,
  ]);

  if (!invite) {
    return (
      <AccountView title={t.invalidTitle} footer={<AccountLink href="/" label={translations.notFound.back} />}>
        <p className="text-ink">{t.states.not_found}</p>
      </AccountView>
    );
  }

  const name = invite.inviter;
  const title = fillTemplate(t.title, { name });

  if (!session) {
    return (
      <AccountView title={title} lead={t.lead}>
        <div className="space-y-5">
          {invite.state === 'open' ? (
            <Link
              href={`/sign-in?next=${encodeURIComponent(`/friends/${token}`)}`}
              className={buttonClasses({ size: 'lg', className: 'w-full' })}
            >
              {t.signIn}
            </Link>
          ) : (
            <p className="text-ink">{fillTemplate(t.states[invite.state], { name })}</p>
          )}
          <p className="text-sm text-mist">{t.signUpLead}</p>
          <Link href="/sign-up" className={buttonClasses({ variant: 'secondary', size: 'md', className: 'w-full' })}>
            {t.signUp}
          </Link>
        </div>
      </AccountView>
    );
  }

  if (!profile) {
    return (
      <AccountView title={title} lead={t.lead}>
        <p className="text-ink">{t.onboarding}</p>
        <Link href="/onboarding" className={buttonClasses({ size: 'lg', className: 'mt-5 w-full' })}>
          {t.onboardingLink}
        </Link>
      </AccountView>
    );
  }

  return (
    <AccountView title={title} lead={t.lead}>
      {invite.state === 'open' ? (
        <AcceptInvite
          token={token}
          name={name}
          copy={{
            accept: t.accept,
            pending: t.pending,
            done: t.done,
            toIsland: t.toIsland,
            toAccount: t.toAccount,
            states: t.states,
            errors: t.errors,
          }}
        />
      ) : (
        <div className="space-y-5">
          <p className="text-ink">{fillTemplate(t.states[invite.state], { name })}</p>
          <Link href="/island" className={buttonClasses({ size: 'md', className: 'w-full' })}>
            {t.toIsland}
          </Link>
        </div>
      )}
    </AccountView>
  );
}
