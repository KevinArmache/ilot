import Link from 'next/link';
import { requireProfile } from '@/lib/dal';
import { countryName, currencyName } from '@/lib/countries';
import { fillTemplate } from '@/lib/email';
import { listFriends } from '@/lib/friends/service';
import { getBalances } from '@/lib/ledger/balances';
import { formatMoney } from '@/lib/money-format';
import { prisma } from '@/lib/prisma';
import { getRatedCurrencies } from '@/lib/rates/service';
import { accountCurrencyChoices } from '@/lib/rules/currency-change';
import { convertDown } from '@/lib/rules/exchange';
import { getFriendRules } from '@/lib/settings';
import { AccountCurrencyForm, ProfileDetailsForm, PseudonymForm } from '@/components/account/profile-forms';
import { FriendsSection } from '@/components/friends/friends-section';
import { buttonClasses } from '@/components/ui/button';
import { PaymentScreen } from '@/views/payment-screen';
import { intlLocales } from '@/i18n/config';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

// Compte du joueur (section 6.3) : nom et numéro mobile money, pseudonyme, pays et monnaie du
// compte, accord pour les classements publics et amis.

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.myAccount.metaTitle, robots: { index: false, follow: false } };
}

/**
 * @param {{ id: string, title: string, children: import('react').ReactNode, aside?: string }} props
 */
function Section({ id, title, aside, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 py-6 first:pt-0 last:pb-0">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-bold text-lagoon-deep">
          {title}
        </h2>
        {aside ? <span className="text-xs font-semibold text-mist tabular-nums">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

export default async function AccountPage() {
  const { session, profile } = await requireProfile();
  const locale = await getLocale();
  const [translations, rated, friends, rules, balances] = await Promise.all([
    loadTranslations(locale),
    getRatedCurrencies(),
    listFriends(session.user.id),
    getFriendRules(),
    getBalances(prisma, session.user.id, profile.currencyCode),
  ]);
  const t = translations.myAccount;
  // Monnaie du compte : celle du pays ou le dollar, avec ce que deviendrait le solde disponible.
  const current = rated.get(profile.currencyCode);
  const currencies = accountCurrencyChoices(profile.country.currencyCode).flatMap((code) => {
    const target = rated.get(code);
    if (!target) return [];
    const converted = current && code !== current.code && balances.available > 0n;
    return [
      {
        code,
        label: `${currencyName(code, locale)} (${target.symbol})`,
        preview: converted
          ? fillTemplate(t.currency.preview, {
              from: formatMoney(balances.available, current, locale),
              to: formatMoney(convertDown(balances.available, current, target), target, locale),
            })
          : null,
      },
    ];
  });
  // Numéro sans l'indicatif, affiché devant le champ.
  const { dialCode } = profile.country;
  const localNumber = profile.mobileMoneyNumber.startsWith(dialCode)
    ? profile.mobileMoneyNumber.slice(dialCode.length)
    : profile.mobileMoneyNumber;
  const dates = new Intl.DateTimeFormat(intlLocales[locale], {
    dateStyle: 'long',
    timeZone: profile.country.timeZone,
  });

  return (
    <PaymentScreen title={t.title} lead={t.lead} backLabel={translations.payments.backToIsland}>
      <div className="divide-y divide-line">
        <Section id="profile" title={t.profile.title}>
          <ProfileDetailsForm
            legalName={profile.legalName}
            localNumber={localNumber}
            dialCode={dialCode}
            copy={t.profile}
            pinCopy={t.pin}
          />
        </Section>

        <Section id="pseudonym" title={t.pseudonym.title}>
          <PseudonymForm pseudonym={profile.pseudonym} copy={t.pseudonym} />
        </Section>

        <Section id="country" title={t.country.title}>
          <dl className="mb-2 text-sm">
            <dt className="text-xs text-mist">{t.country.country}</dt>
            <dd className="font-semibold text-ink">{countryName(profile.countryCode, locale)}</dd>
          </dl>
          <p className="mb-5 text-sm text-mist">{t.country.lead}</p>
          <AccountCurrencyForm value={profile.currencyCode} options={currencies} copy={t.currency} pinCopy={t.pin} />
        </Section>

        <Section id="consent" title={t.consent.title}>
          <p className="text-sm text-ink">{profile.leaderboardPublic ? t.consent.on : t.consent.off}</p>
          <Link
            href="/leaderboards/consent"
            className={buttonClasses({
              variant: profile.leaderboardPublic ? 'secondary' : 'primary',
              size: 'md',
              className: 'mt-4 w-full sm:w-auto',
            })}
          >
            {profile.leaderboardPublic ? t.consent.manage : t.consent.join}
          </Link>
        </Section>

        <Section
          id="friends"
          title={t.friends.title}
          aside={fillTemplate(t.friends.count, { count: friends.length, max: rules.maxFriends })}
        >
          <p className="mb-4 text-sm text-mist">{t.friends.lead}</p>
          <FriendsSection
            friends={friends.map((friend) => ({
              id: friend.id,
              name: friend.name,
              since: fillTemplate(t.friends.since, { date: dates.format(friend.since) }),
            }))}
            canInvite={friends.length < rules.maxFriends}
            copy={t.friends}
          />
        </Section>
      </div>
    </PaymentScreen>
  );
}
