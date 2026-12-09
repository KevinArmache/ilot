import { requireAdmin } from '@/lib/dal';
import { countryName, getCountries } from '@/lib/countries';
import { formatMoney } from '@/lib/money-format';
import { setCountryOpenAction } from '@/actions/admin-countries';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.countries.metaTitle };
}

export default async function AdminCountriesPage() {
  // Le rôle est vérifié avant toute lecture de la base.
  await requireAdmin();
  const [t, countries] = await Promise.all([loadTranslations('fr'), getCountries()]);
  const copy = t.admin.panel.countries;
  return (
    <div className="max-w-5xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{copy.title}</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-mist">{copy.lead}</p>

      <ul className="mt-8 grid gap-3">
        {countries.map((country) => (
          <li
            key={country.code}
            className="grid gap-4 rounded-[var(--radius-card)] border border-line bg-white p-5 sm:grid-cols-[1fr_auto] sm:items-center"
          >
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-ink">{countryName(country.code, 'fr')}</span>
                <span className="text-xs text-mist">
                  {country.code} · {country.dialCode} · {country.timeZone}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    country.isOpen ? 'bg-palm/10 text-palm' : 'bg-line/60 text-mist'
                  }`}
                >
                  {country.isOpen ? copy.open : copy.closed}
                </span>
              </p>
              <p className="mt-2 text-sm text-mist">
                {copy.currency} : {country.currency.code} ({country.currency.symbol}) · {copy.milestones} :{' '}
                {formatMoney(country.currency.smallMilestone, country.currency, 'fr')} /{' '}
                {formatMoney(country.currency.bigMilestone, country.currency, 'fr')}
              </p>
            </div>
            <form action={setCountryOpenAction}>
              <input type="hidden" name="code" value={country.code} />
              <input type="hidden" name="open" value={country.isOpen ? 'false' : 'true'} />
              <button
                type="submit"
                className={`h-10 w-full rounded-full px-5 text-sm font-semibold transition-colors sm:w-auto ${
                  country.isOpen
                    ? 'border border-alert/40 text-alert hover:bg-alert/5'
                    : 'bg-lagoon text-white hover:bg-lagoon-deep'
                }`}
              >
                {country.isOpen ? copy.closeAction : copy.openAction}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
