import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { countryName, getCountries } from '@/lib/countries';
import { formatMoney } from '@/lib/money-format';
import { setCountryOpenAction } from '@/actions/admin-countries';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.countries.metaTitle };
}

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function AdminCountriesPage({ searchParams }) {
  // Le rôle est vérifié avant toute lecture de la base.
  await requireAdmin();
  const [t, countries, networks, params] = await Promise.all([
    loadTranslations('fr'),
    getCountries(),
    prisma.paymentNetwork.findMany({
      where: { OR: [{ payinAvailable: true }, { payoutAvailable: true }] },
      select: { code: true, name: true, countryCode: true, currencyCode: true, payinAvailable: true },
      orderBy: { name: 'asc' },
    }),
    searchParams,
  ]);
  const copy = t.admin.panel.countries;
  const refused = typeof params.refused === 'string' ? params.refused : null;
  /** @type {Map<string, typeof networks>} */
  const networksOf = new Map();
  for (const network of networks) {
    networksOf.set(network.countryCode, [...(networksOf.get(network.countryCode) ?? []), network]);
  }
  return (
    <div className="max-w-5xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{copy.title}</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-mist">{copy.lead}</p>

      <ul className="mt-8 grid gap-3">
        {countries.map((country) => {
          const operators = networksOf.get(country.code) ?? [];
          const canOpen = operators.some((network) => network.payinAvailable);
          return (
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
                <p className="mt-1 text-sm text-mist">
                  {copy.networks} :{' '}
                  {operators.length
                    ? operators
                        .map((network) =>
                          network.currencyCode === country.currencyCode
                            ? network.name
                            : `${network.name} (${network.currencyCode})`,
                        )
                        .join(', ')
                    : '…'}
                </p>
                {!country.isOpen && !canOpen ? <p className="mt-1 text-sm text-alert">{copy.noNetwork}</p> : null}
                {refused === country.code ? (
                  <p role="alert" className="mt-1 text-sm font-semibold text-alert">
                    {copy.openRefused}
                  </p>
                ) : null}
              </div>
              <form action={setCountryOpenAction}>
                <input type="hidden" name="code" value={country.code} />
                <input type="hidden" name="open" value={country.isOpen ? 'false' : 'true'} />
                <button
                  type="submit"
                  disabled={!country.isOpen && !canOpen}
                  className={`h-10 w-full rounded-full px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto ${
                    country.isOpen
                      ? 'border border-alert/40 text-alert hover:bg-alert/5'
                      : 'bg-lagoon text-white hover:bg-lagoon-deep disabled:hover:bg-lagoon'
                  }`}
                >
                  {country.isOpen ? copy.closeAction : copy.openAction}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
