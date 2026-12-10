import Link from 'next/link';
import { requireProfile } from '@/lib/dal';
import { fillTemplate } from '@/lib/email';
import { prisma } from '@/lib/prisma';
import { ConsentPanel } from '@/components/leaderboards/consent-panel';
import { PaymentScreen } from '@/views/payment-screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Écran d'accord pour les classements publics (section 3.6) : ce qui sera visible, ce qui
// reste privé, puis « J'accepte d'apparaître ». Rien n'est activé sans ce geste.

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.consent.metaTitle, robots: { index: false, follow: false } };
}

export default async function LeaderboardConsentPage() {
  const { profile } = await requireProfile();
  const [t, city] = await Promise.all([
    loadTranslations(await getLocale()),
    profile.cityId ? prisma.city.findUnique({ where: { id: profile.cityId }, select: { name: true } }) : null,
  ]);
  const copy = t.consent;

  return (
    <PaymentScreen title={copy.title} lead={copy.lead} backLabel={t.payments.backToIsland}>
      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="visible-title">
          <h2 id="visible-title" className="text-base font-semibold text-ink">
            {copy.visibleTitle}
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm text-mist">
            {copy.visible.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden="true" className="text-palm">
                  ✓
                </span>
                <span>{fillTemplate(line, { pseudonym: profile.pseudonym })}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="hidden-title">
          <h2 id="hidden-title" className="text-base font-semibold text-ink">
            {copy.hiddenTitle}
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm text-mist">
            {copy.hidden.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden="true" className="text-alert">
                  ✕
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mt-8 border-t border-line pt-6">
        <ConsentPanel
          granted={profile.leaderboardPublic}
          showCity={profile.leaderboardShowCity}
          city={city?.name ?? null}
          copy={copy}
        />
      </div>

      <div className="mt-6 space-y-2 text-sm text-mist">
        <p>{copy.friendsNote}</p>
        <Link
          href="/account#pseudonym"
          className="inline-block font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
        >
          {copy.pseudonymLink}
        </Link>
      </div>
    </PaymentScreen>
  );
}
