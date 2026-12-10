import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { currencyName } from '@/lib/countries';
import { formatMoney } from '@/lib/money-format';
import { getRatedCurrencies } from '@/lib/rates/service';
import { formatRate, getLastRatesEvent } from '@/lib/rates/refresh';
import { refreshRatesAction, setManualRateAction } from '@/actions/admin-rates';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.rates.metaTitle };
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function codesOf(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === 'string' ? entry : typeof entry?.code === 'string' ? entry.code : ''))
    .filter(Boolean);
}

export default async function AdminRatesPage() {
  // Le rôle est vérifié avant toute lecture de la base.
  await requireAdmin();
  const [t, rated, milestones, last] = await Promise.all([
    loadTranslations('fr'),
    getRatedCurrencies(),
    prisma.currency.findMany({ select: { code: true, smallMilestone: true, bigMilestone: true } }),
    getLastRatesEvent(),
  ]);
  const copy = t.admin.panel.rates;
  const hasKey = Boolean(process.env.SASPAY_API_KEY);
  const milestonesOf = new Map(milestones.map((currency) => [currency.code, currency]));
  const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
  const report = /** @type {Record<string, any>} */ (last?.data ?? {});
  const alert = last?.action === 'rates.alert';
  const notes = [
    report.fetchFailed ? copy.fetchFailed.replace('{code}', String(report.fetchFailed.code ?? '?')) : null,
    codesOf(report.rejected).length ? copy.rejected.replace('{list}', codesOf(report.rejected).join(', ')) : null,
    codesOf(report.missing).length ? copy.missing.replace('{list}', codesOf(report.missing).join(', ')) : null,
    codesOf(report.openWithoutNetwork).length
      ? copy.openWithoutNetwork.replace('{list}', codesOf(report.openWithoutNetwork).join(', '))
      : null,
    Array.isArray(report.updated) && report.updated.length
      ? copy.updated.replace('{count}', String(report.updated.length))
      : null,
  ].filter(Boolean);

  return (
    <div className="max-w-6xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{copy.title}</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-mist">{copy.lead}</p>

      <section
        aria-labelledby="last-refresh-title"
        className={`mt-8 grid gap-4 rounded-[var(--radius-card)] border p-5 sm:grid-cols-[1fr_auto] sm:items-center ${
          alert ? 'border-alert/40 bg-alert/5' : 'border-line bg-foam'
        }`}
      >
        <div className="min-w-0">
          <h2 id="last-refresh-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
            {copy.lastRefresh}
          </h2>
          <p className="mt-2 text-lg font-bold text-ink">
            {!last ? copy.never : alert ? copy.alert : last.action === 'rates.manual' ? copy.manual : copy.ok}
          </p>
          {last ? <p className="mt-1 text-xs text-mist">{dates.format(last.createdAt)}</p> : null}
          {notes.length ? (
            <ul className="mt-3 space-y-1 text-sm text-ink">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
          {hasKey ? null : <p className="mt-3 text-sm text-alert">{copy.noKey}</p>}
        </div>
        {hasKey ? (
          <form action={refreshRatesAction}>
            <button
              type="submit"
              className="h-10 w-full rounded-full bg-lagoon px-5 text-sm font-semibold text-white transition-colors hover:bg-lagoon-deep sm:w-auto"
            >
              {copy.refreshAction}
            </button>
          </form>
        ) : null}
      </section>

      <div className="mt-6 overflow-x-auto rounded-[var(--radius-card)] border border-line">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <caption className="sr-only">{copy.tableLabel}</caption>
          <thead className="bg-foam text-xs tracking-wide text-mist uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">
                {copy.columns.currency}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                {copy.columns.rate}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {copy.columns.source}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {copy.columns.observed}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                {copy.columns.milestones}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {copy.columns.manual}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {[...rated.values()].map((currency) => {
              const steps = milestonesOf.get(currency.code);
              const rejected = codesOf(report.rejected).includes(currency.code);
              return (
                <tr key={currency.code} className={rejected ? 'bg-alert/5' : undefined}>
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    <span className="font-semibold text-ink">{currency.code}</span>{' '}
                    <span className="text-mist">{currencyName(currency.code, 'fr')}</span>
                  </th>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                    {numbers.format(/** @type {any} */ (formatRate(currency.rate)))} {currency.symbol}
                  </td>
                  <td className="px-4 py-3">
                    {copy.sources[/** @type {'saspay' | 'manual'} */ (currency.source)] ?? currency.source}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-mist">{dates.format(currency.observedAt)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                    {steps
                      ? `${formatMoney(steps.smallMilestone, currency, 'fr')} / ${formatMoney(steps.bigMilestone, currency, 'fr')}`
                      : '…'}
                  </td>
                  <td className="px-4 py-3">
                    {currency.code === 'USD' ? null : (
                      <form action={setManualRateAction} className="flex items-center gap-2">
                        <input type="hidden" name="code" value={currency.code} />
                        <label className="sr-only" htmlFor={`rate-${currency.code}`}>
                          {copy.manualLabel.replace('{code}', currency.code)}
                        </label>
                        <input
                          id={`rate-${currency.code}`}
                          name="rate"
                          required
                          inputMode="decimal"
                          autoComplete="off"
                          pattern="[0-9]+([.,][0-9]+)?"
                          placeholder={formatRate(currency.rate)}
                          className="h-9 w-32 rounded-[var(--radius-field)] border border-line bg-white px-3 text-sm tabular-nums focus:border-lagoon focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="h-9 rounded-full border border-lagoon/40 px-4 text-sm font-semibold text-lagoon transition-colors hover:bg-lagoon/5"
                        >
                          {copy.manualAction}
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
