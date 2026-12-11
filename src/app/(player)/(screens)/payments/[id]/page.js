import { notFound } from 'next/navigation';
import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getActiveProvider } from '@/lib/payments/active';
import { paymentSummaryLines } from '@/lib/payments/summary';
import { canCancel, displayStatus } from '@/lib/payments/status';
import { simulateTestPaymentAction } from '@/actions/payments';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { intlLocales } from '@/i18n/config';
import { Button, buttonClasses } from '@/components/ui/button';
import { alertClasses, noticeClasses } from '@/components/ui/field';
import { CancelDeposit } from '@/components/payments/cancel-deposit';
import { PaymentRefresher } from '@/components/payments/payment-refresher';
import { PaymentScreen } from '@/views/payment-screen';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.payments.status.metaTitle, robots: { index: false, follow: false } };
}

const TONES = /** @type {Record<string, string>} */ ({
  CREATED: 'bg-sand/60 text-ink',
  PENDING: 'bg-sand/60 text-ink',
  SUCCEEDED: 'bg-palm/10 text-palm',
  FAILED: 'bg-alert/10 text-alert',
  EXPIRED: 'bg-line/60 text-mist',
  CANCELLED: 'bg-line/60 text-mist',
  REVERSED: 'bg-line/60 text-mist',
});

/**
 * @param {{
 *   params: Promise<{ id: string }>,
 *   searchParams: Promise<Record<string, string | string[] | undefined>>,
 * }} props
 */
export default async function PaymentPage({ params, searchParams }) {
  const { session, profile } = await requireProfile();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const payment = /^[0-9a-f-]{36}$/.test(id)
    ? await prisma.payment.findFirst({ where: { id, userId: session.user.id } })
    : null;
  if (!payment) notFound();

  const locale = await getLocale();
  const t = (await loadTranslations(locale)).payments;
  const provider = getActiveProvider();
  const waiting = payment.status === 'CREATED' || payment.status === 'PENDING';
  const deposit = payment.kind === 'DEPOSIT';
  const status = displayStatus(payment);
  const statusText = /** @type {Record<string, string>} */ (deposit ? t.status.deposit : t.status.withdrawal)[status];
  // Retour de l'annulation (cancelDepositAction).
  const cancelResult = typeof query.cancel === 'string' ? query.cancel : null;
  const cancelMessage = cancelResult === 'settled' || cancelResult === 'refused' ? t.cancel[cancelResult] : null;
  const rate = new Intl.NumberFormat(intlLocales[locale], { style: 'percent', maximumFractionDigits: 2 }).format(
    payment.feeRateBps / 10_000,
  );

  // Montants et taux figés à la création : le compte et la monnaie réellement payée ou envoyée.
  const payCurrency =
    payment.payCurrency === payment.currency
      ? null
      : await prisma.currency.findUnique({
          where: { code: payment.payCurrency },
          select: { code: true, symbol: true, decimals: true },
        });
  const lines = paymentSummaryLines(
    {
      kind: payment.kind,
      fee: payment.fee,
      providerAmount: payment.providerAmount,
      ledgerAmount: payment.ledgerAmount,
      account: { ...profile.currency, rate: payment.accountRate },
      pay: payCurrency ? { ...payCurrency, rate: payment.payRate } : null,
      payAmount: payment.payAmount,
      locale,
    },
    { ...t.summary, fee: t.summary.fee.replace('{rate}', rate) },
  );

  return (
    <PaymentScreen
      title={deposit ? t.status.depositTitle : t.status.withdrawalTitle}
      backLabel={t.backToIsland}
      testMode={provider?.isTest && payment.provider === provider.id ? t.testMode : null}
    >
      {waiting ? <PaymentRefresher paymentId={payment.id} /> : null}
      {cancelMessage ? (
        <p
          role={cancelResult === 'refused' ? 'alert' : 'status'}
          className={`${cancelResult === 'refused' ? alertClasses : noticeClasses} mb-4`}
        >
          {cancelMessage}
        </p>
      ) : null}
      <p role="status" className={`rounded-[var(--radius-field)] px-4 py-3 text-sm font-semibold ${TONES[status]}`}>
        {statusText}
      </p>
      {waiting && deposit && payment.checkoutUrl ? (
        <div className="mt-4">
          <p className="text-sm leading-relaxed text-mist">{t.status.checkoutLead}</p>
          <a
            href={payment.checkoutUrl}
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className={buttonClasses({ size: 'lg', className: 'mt-4 w-full' })}
          >
            {t.status.checkout}
          </a>
        </div>
      ) : waiting && deposit ? (
        <p className="mt-4 text-sm leading-relaxed text-mist">
          {t.status.confirmOnPhone.replace('{number}', payment.mobileMoneyNumber)}
        </p>
      ) : null}
      {canCancel(payment) ? <CancelDeposit paymentId={payment.id} copy={t.cancel} className="mt-3 w-full" /> : null}
      {waiting && !deposit ? (
        <p className="mt-4 text-sm leading-relaxed text-mist">{t.status.withdrawalNoCancel}</p>
      ) : null}
      {payment.needsReview ? <p className="mt-4 text-sm leading-relaxed text-mist">{t.status.review}</p> : null}

      <dl className="mt-6 space-y-3 rounded-[var(--radius-card)] bg-foam p-5 text-sm">
        {lines.map(({ label, value, strong }) => (
          <div key={label} className="flex items-baseline justify-between gap-4">
            <dt className="text-mist">{label}</dt>
            <dd className={`text-right text-ink tabular-nums ${strong ? 'font-semibold' : ''}`}>{value}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
          <dt className="text-mist">{t.status.number}</dt>
          <dd className="text-ink tabular-nums">{payment.mobileMoneyNumber}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-mist">{t.status.date}</dt>
          <dd className="text-ink">
            <time dateTime={payment.createdAt.toISOString()}>
              {new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'medium', timeStyle: 'short' }).format(
                payment.createdAt,
              )}
            </time>
          </dd>
        </div>
      </dl>

      {provider?.id === 'test' && payment.provider === 'test' && payment.status === 'PENDING' ? (
        <form action={simulateTestPaymentAction} className="mt-6 grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="paymentId" value={payment.id} />
          <button type="submit" name="outcome" value="succeeded" className={buttonClasses({ className: 'w-full' })}>
            {t.status.simulateSuccess}
          </button>
          <button
            type="submit"
            name="outcome"
            value="failed"
            className={buttonClasses({ variant: 'secondary', className: 'w-full' })}
          >
            {t.status.simulateFailure}
          </button>
        </form>
      ) : null}

      {!waiting ? (
        <Button href="/island" variant="secondary" className="mt-6 w-full">
          {t.backToIsland}
        </Button>
      ) : null}
      <p className="mt-4 text-center">
        <Button href="/payments" variant="quiet" className="text-sm font-semibold">
          {t.status.allMovements}
        </Button>
      </p>
    </PaymentScreen>
  );
}
