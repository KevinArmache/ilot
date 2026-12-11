import Link from 'next/link';
import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { formatMoney } from '@/lib/money-format';
import { canCancel, displayStatus, OPEN_STATUSES } from '@/lib/payments/status';
import {
  groupByMonth,
  HISTORY_FILTERS,
  HISTORY_PAGE_SIZE,
  historyHref,
  kindOfFilter,
  parseHistoryFilter,
  parseHistoryPage,
} from '@/lib/payments/history';
import { alertClasses, noticeClasses } from '@/components/ui/field';
import { Button, buttonClasses } from '@/components/ui/button';
import { CancelDeposit } from '@/components/payments/cancel-deposit';
import { PaymentKindIcon } from '@/components/payments/payment-kind-icon';
import { PaymentScreen } from '@/views/payment-screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { intlLocales } from '@/i18n/config';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.payments.history.metaTitle, robots: { index: false, follow: false } };
}

// Demandes ouvertes affichées en haut (au-delà, elles restent visibles une fois fermées).
const OPEN_LIMIT = 10;

const SELECT = /** @type {const} */ ({
  id: true,
  kind: true,
  status: true,
  failureReason: true,
  needsReview: true,
  ledgerAmount: true,
  createdAt: true,
});

/** Pastille des mouvements qui n'ont pas abouti (rien n'a bougé sur le solde). */
const TONES = /** @type {Record<string, string>} */ ({
  FAILED: 'bg-alert/10 text-alert',
  EXPIRED: 'bg-line/60 text-mist',
  CANCELLED: 'bg-line/60 text-mist',
  REVERSED: 'bg-line/60 text-mist',
});

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function PaymentsPage({ searchParams }) {
  const { session, profile } = await requireProfile();
  const locale = await getLocale();
  const [translations, params] = await Promise.all([loadTranslations(locale), searchParams]);
  const t = translations.payments;
  const statusLabels = /** @type {Record<string, string>} */ (translations.island.history.status);
  const filter = parseHistoryFilter(params.filter);
  const page = parseHistoryPage(params.page);
  const userId = session.user.id;

  const [open, rows] = await Promise.all([
    prisma.payment.findMany({
      where: { userId, status: { in: [...OPEN_STATUSES] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: OPEN_LIMIT,
      select: SELECT,
    }),
    prisma.payment.findMany({
      where: { userId, status: { notIn: [...OPEN_STATUSES] }, kind: kindOfFilter(filter) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * HISTORY_PAGE_SIZE,
      take: HISTORY_PAGE_SIZE + 1,
      select: SELECT,
    }),
  ]);
  const hasMore = rows.length > HISTORY_PAGE_SIZE;
  const intl = intlLocales[locale];
  const { timeZone } = profile.country;
  const groups = groupByMonth(rows.slice(0, HISTORY_PAGE_SIZE), { locale: intl, timeZone });
  const when = new Intl.DateTimeFormat(intl, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, profile.currency, locale);
  const signed = (/** @type {{ kind: string, ledgerAmount: bigint }} */ payment) =>
    `${payment.kind === 'DEPOSIT' ? '+' : '−'}${money(payment.ledgerAmount)}`;
  const kindLabel = (/** @type {string} */ kind) =>
    kind === 'DEPOSIT' ? translations.island.history.deposit : translations.island.history.withdrawal;

  const cancelResult = typeof params.cancel === 'string' ? params.cancel : null;
  const cancelMessage =
    cancelResult === 'cancelled' || cancelResult === 'settled' || cancelResult === 'refused'
      ? t.cancel[cancelResult]
      : null;
  const nothingYet = !open.length && !groups.length && filter === 'all' && page === 1;

  return (
    <PaymentScreen title={t.history.title} lead={t.history.lead} backLabel={t.backToIsland}>
      {cancelMessage ? (
        <p
          role={cancelResult === 'refused' ? 'alert' : 'status'}
          className={`${cancelResult === 'refused' ? alertClasses : noticeClasses} mb-8`}
        >
          {cancelMessage}
        </p>
      ) : null}

      {open.length ? (
        <section aria-labelledby="open-title" className="mb-10">
          <h2 id="open-title" className="text-sm font-semibold tracking-wide text-mist uppercase">
            {t.history.open} ({open.length})
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-mist">{t.history.openLead}</p>
          <ul className="mt-4 space-y-3">
            {open.map((payment) => {
              const deposit = payment.kind === 'DEPOSIT';
              return (
                <li key={payment.id} className="rounded-[var(--radius-card)] border border-sand-deep bg-sand/40 p-4">
                  <div className="flex items-center gap-3">
                    <PaymentKindIcon deposit={deposit} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="text-sm font-semibold text-ink">{kindLabel(payment.kind)}</span>
                        <span className="text-sm font-semibold text-ink tabular-nums">{signed(payment)}</span>
                      </p>
                      <p className="text-xs text-mist">
                        <time dateTime={payment.createdAt.toISOString()}>{when.format(payment.createdAt)}</time> ·{' '}
                        {statusLabels[payment.status]}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button href={`/payments/${payment.id}`} size="sm" variant={deposit ? 'primary' : 'secondary'}>
                      {deposit ? t.history.continue : t.history.follow}
                    </Button>
                    {canCancel(payment) ? (
                      <CancelDeposit
                        paymentId={payment.id}
                        back="history"
                        size="sm"
                        copy={{ ...t.cancel, button: t.cancel.short }}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {nothingYet ? (
        <div className="rounded-[var(--radius-card)] bg-foam p-6 text-center">
          <p className="leading-relaxed text-mist">{t.history.empty}</p>
          <Button href="/deposit" className="mt-5">
            {t.history.deposit}
          </Button>
        </div>
      ) : (
        <>
          <nav aria-label={t.history.filters} className="flex flex-wrap gap-2">
            {HISTORY_FILTERS.map((value) => (
              <Link
                key={value}
                href={historyHref({ filter: value })}
                aria-current={value === filter ? 'page' : undefined}
                className={`inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold transition-colors duration-200 ${
                  value === filter
                    ? 'bg-lagoon-deep text-white'
                    : 'border border-line bg-white text-lagoon-deep hover:border-lagoon'
                }`}
              >
                {t.history[value]}
              </Link>
            ))}
          </nav>

          {groups.length ? (
            groups.map((group) => (
              <section key={group.key} aria-labelledby={`month-${group.key}`} className="mt-6">
                <h2 id={`month-${group.key}`} className="text-xs font-semibold tracking-wide text-mist uppercase">
                  {group.label}
                </h2>
                <ul className="mt-2 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-white">
                  {group.items.map((payment) => {
                    const deposit = payment.kind === 'DEPOSIT';
                    const status = displayStatus(payment);
                    const succeeded = status === 'SUCCEEDED';
                    return (
                      <li key={payment.id}>
                        <Link
                          href={`/payments/${payment.id}`}
                          className="flex items-center gap-3 px-4 py-3 transition-colors duration-200 hover:bg-foam"
                        >
                          <PaymentKindIcon deposit={deposit} muted={!succeeded} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-ink">{kindLabel(payment.kind)}</span>
                            <time
                              dateTime={payment.createdAt.toISOString()}
                              className="block truncate text-xs text-mist"
                            >
                              {when.format(payment.createdAt)}
                            </time>
                          </span>
                          <span className="shrink-0 text-right">
                            <span
                              className={`block text-sm font-semibold tabular-nums ${
                                succeeded ? (deposit ? 'text-palm' : 'text-ink') : 'text-mist line-through'
                              }`}
                            >
                              {signed(payment)}
                            </span>
                            {succeeded ? null : (
                              <span
                                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${TONES[status] ?? 'bg-line/60 text-mist'}`}
                              >
                                {statusLabels[status]}
                              </span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          ) : (
            <p className="mt-6 rounded-[var(--radius-card)] bg-foam p-5 text-center text-sm text-mist">
              {t.history.emptyFilter}
            </p>
          )}

          {page > 1 || hasMore ? (
            <nav aria-label={t.history.pages} className="mt-6 flex items-center justify-between gap-3">
              {page > 1 ? (
                <Link
                  href={historyHref({ filter, page: page - 1 })}
                  className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                >
                  <span aria-hidden="true">←</span> {t.history.newer}
                </Link>
              ) : (
                <span />
              )}
              {hasMore ? (
                <Link
                  href={historyHref({ filter, page: page + 1 })}
                  className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                >
                  {t.history.older} <span aria-hidden="true">→</span>
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </PaymentScreen>
  );
}
