import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/ledger/balances';
import { formatMoney } from '@/lib/money-format';
import { maxWithdrawal } from '@/lib/rules/fees';
import { loadPaymentScreen } from '@/lib/payments/screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { PaymentForm } from '@/components/payments/payment-form';
import { PaymentScreen } from '@/views/payment-screen';
import { paymentFormCopy } from '@/views/payment-copy';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.payments.withdraw.metaTitle, robots: { index: false, follow: false } };
}

export default async function WithdrawPage() {
  const screen = await loadPaymentScreen('WITHDRAWAL');
  const locale = await getLocale();
  const t = (await loadTranslations(locale)).payments;
  if (!screen.provider || !screen.fees || !screen.limits) {
    return <PaymentScreen title={t.withdraw.title} lead={t.errors.closed} backLabel={t.backToIsland} />;
  }
  const { currency } = screen.profile;
  const balances = await getBalances(prisma, screen.session.user.id, screen.profile.currencyCode);
  const most = maxWithdrawal(balances.available, screen.fees.withdrawalBps, screen.fees.mode);
  return (
    <PaymentScreen
      title={t.withdraw.title}
      lead={t.withdraw.lead
        .replace('{available}', formatMoney(balances.available, currency, locale))
        .replace('{number}', screen.profile.mobileMoneyNumber)}
      backLabel={t.backToIsland}
      testMode={screen.provider.isTest ? t.testMode : null}
    >
      {balances.locked > 0n ? (
        <p className="mb-6 text-sm text-mist">
          {t.withdraw.lockedNote.replace('{locked}', formatMoney(balances.locked, currency, locale))}
        </p>
      ) : null}
      <PaymentForm
        kind="WITHDRAWAL"
        locale={locale}
        currency={currency}
        fees={screen.fees}
        limits={screen.limits}
        units={screen.units}
        payCurrency={screen.profile.country.currencyCode}
        displayCurrency={screen.displayCurrency}
        networks={screen.networks}
        defaultNetwork={screen.defaultNetwork}
        idempotencyKey={screen.idempotencyKey}
        maxAmount={most < screen.limits.maxWithdrawal ? most : screen.limits.maxWithdrawal}
        copy={paymentFormCopy(t, 'withdraw')}
      />
    </PaymentScreen>
  );
}
