import Link from 'next/link';
import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { formatMoney } from '@/lib/money-format';
import { displayStatus } from '@/lib/payments/status';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.payments.metaTitle };
}

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function AdminPaymentsPage({ searchParams }) {
  await requireAdmin();
  const [t, params] = await Promise.all([loadTranslations('fr'), searchParams]);
  const copy = t.admin.panel.payments;
  const reviewOnly = params.review === '1';
  const [payments, currencies, reviewCount] = await Promise.all([
    prisma.payment.findMany({
      where: reviewOnly ? { needsReview: true } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        kind: true,
        status: true,
        failureReason: true,
        provider: true,
        providerRef: true,
        currency: true,
        amount: true,
        fee: true,
        ledgerAmount: true,
        providerAmount: true,
        payCurrency: true,
        payAmount: true,
        network: true,
        needsReview: true,
        createdAt: true,
        user: { select: { email: true } },
      },
    }),
    prisma.currency.findMany({ select: { code: true, symbol: true, decimals: true } }),
    prisma.payment.count({ where: { needsReview: true } }),
  ]);
  const currencyOf = new Map(currencies.map((currency) => [currency.code, currency]));
  const money = (/** @type {bigint} */ amount, /** @type {string} */ code) => {
    const currency = currencyOf.get(code);
    return currency ? formatMoney(amount, currency, 'fr') : `${amount} ${code}`;
  };
  const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const tab = 'rounded-full px-4 py-2 text-sm font-semibold transition-colors';

  return (
    <div className="max-w-6xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{copy.title}</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-mist">{copy.lead}</p>

      <nav aria-label={copy.filters} className="mt-6 flex flex-wrap gap-2">
        <Link
          href="/admin/payments"
          aria-current={reviewOnly ? undefined : 'page'}
          className={`${tab} ${reviewOnly ? 'bg-foam text-ink' : 'bg-lagoon text-white'}`}
        >
          {copy.all}
        </Link>
        <Link
          href="/admin/payments?review=1"
          aria-current={reviewOnly ? 'page' : undefined}
          className={`${tab} ${reviewOnly ? 'bg-lagoon text-white' : 'bg-foam text-ink'}`}
        >
          {copy.review.replace('{count}', String(reviewCount))}
        </Link>
      </nav>

      {payments.length === 0 ? (
        <p className="mt-8 rounded-[var(--radius-card)] border border-line bg-foam p-5 text-sm text-mist">
          {copy.empty}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-[var(--radius-card)] border border-line">
          <table className="w-full min-w-[48rem] text-left text-sm">
            <thead className="bg-foam text-xs tracking-wide text-mist uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {copy.columns.date}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {copy.columns.player}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {copy.columns.kind}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  {copy.columns.player_amount}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  {copy.columns.provider_amount}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  {copy.columns.fee}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {copy.columns.status}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {copy.columns.reference}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {payments.map((payment) => (
                <tr key={payment.id} className={payment.needsReview ? 'bg-alert/5' : undefined}>
                  <td className="px-4 py-3 whitespace-nowrap text-mist">{dates.format(payment.createdAt)}</td>
                  <td className="max-w-48 truncate px-4 py-3" title={payment.user.email}>
                    {payment.user.email}
                  </td>
                  <td className="px-4 py-3">{payment.kind === 'DEPOSIT' ? copy.deposit : copy.withdrawal}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(payment.ledgerAmount, payment.currency)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {money(payment.payAmount, payment.payCurrency)}
                    {payment.payCurrency === payment.currency ? null : (
                      <span className="block text-xs text-mist">{money(payment.providerAmount, payment.currency)}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(payment.fee, payment.currency)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {payment.status}
                    {displayStatus(payment) === 'CANCELLED' ? (
                      <span className="ml-2 rounded-full bg-line/60 px-2 py-0.5 text-xs font-semibold text-mist">
                        {copy.cancelled}
                      </span>
                    ) : null}
                    {payment.needsReview ? (
                      <span className="ml-2 rounded-full bg-alert/10 px-2 py-0.5 text-xs font-semibold text-alert">
                        {copy.toReview}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-mist">
                    {payment.provider}:{payment.providerRef ?? '…'}
                    {payment.network ? <span className="block">{payment.network}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
