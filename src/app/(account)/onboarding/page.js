import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requirePlayer } from '@/lib/dal';
import { canAccessAdmin } from '@/lib/access';
import { countryName, currencyName, getCountries, getOpenCountries } from '@/lib/countries';
import { getPlayerProfile } from '@/lib/player';
import { localeNames, locales } from '@/i18n/config';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { OnboardingForm } from '@/components/account/onboarding-form';
import { PwaGate } from '@/components/pwa/pwa-gate';
import { signOutAction } from '@/actions/account';
import { AccountView } from '@/views/account-view';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.onboarding.metaTitle, robots: { index: false, follow: false } };
}

/**
 * @param {string} code
 * @param {string} symbol
 * @param {import('@/i18n/config').Locale} locale
 */
function currencyLabel(code, symbol, locale) {
  return `${currencyName(code, locale)} (${symbol})`;
}

export default async function OnboardingPage() {
  const session = await requirePlayer();
  // Un administrateur voit aussi les pays fermés au public, pour essayer le jeu avant l'ouverture.
  const isAdmin = canAccessAdmin(session.user);
  const [profile, countries, locale, requestHeaders] = await Promise.all([
    getPlayerProfile(session.user.id),
    isAdmin ? getCountries() : getOpenCountries(),
    getLocale(),
    headers(),
  ]);
  // Pays du visiteur d'après son adresse IP (Vercel), proposé d'abord s'il est ouvert.
  const visitorCountry = requestHeaders.get('x-vercel-ip-country')?.toUpperCase() ?? '';
  const suggestedCountry = countries.some((country) => country.code === visitorCountry) ? visitorCountry : null;
  if (profile) redirect('/island');
  const t = await loadTranslations(locale);
  const { onboarding } = t;

  const signOut = (
    <form action={signOutAction}>
      <button
        type="submit"
        className="font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
      >
        {t.island.signOut}
      </button>
    </form>
  );

  if (countries.length === 0) {
    return (
      <PwaGate notifications>
        <AccountView title={onboarding.closedTitle} lead={onboarding.closedBody} footer={signOut}>
          <p className="text-sm text-mist">{session.user.email}</p>
        </AccountView>
      </PwaGate>
    );
  }

  return (
    <PwaGate notifications>
      <AccountView title={onboarding.title} lead={onboarding.lead} wide footer={signOut}>
        <OnboardingForm
          locale={locale}
          countries={countries.map((country) => ({
            code: country.code,
            name: country.isOpen
              ? countryName(country.code, locale)
              : `${countryName(country.code, locale)} (${onboarding.closedForPublic})`,
            currencyCode: country.currencyCode,
            currencyLabel: currencyLabel(country.currency.code, country.currency.symbol, locale),
            dialCode: country.dialCode,
          }))}
          suggestedCountry={suggestedCountry}
          usd={{ code: 'USD', label: currencyLabel('USD', '$', locale) }}
          languages={locales.map((code) => ({ code, label: localeNames[code] }))}
          copy={{
            country: onboarding.country,
            countryPlaceholder: onboarding.countryPlaceholder,
            currency: onboarding.currency,
            currencyHint: onboarding.currencyHint,
            language: onboarding.language,
            legalName: onboarding.legalName,
            legalNameHint: onboarding.legalNameHint,
            mobileMoney: onboarding.mobileMoney,
            mobileMoneyHint: onboarding.mobileMoneyHint,
            pin: onboarding.pin,
            pinHint: onboarding.pinHint,
            pinConfirmation: onboarding.pinConfirmation,
            submit: onboarding.submit,
            pending: onboarding.pending,
          }}
        />
      </AccountView>
    </PwaGate>
  );
}
