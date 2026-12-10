import { loadPaymentScreen } from '@/lib/payments/screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { PaymentForm } from '@/components/payments/payment-form';
import { PaymentScreen } from '@/views/payment-screen';
import { paymentFormCopy } from '@/views/payment-copy';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.payments.deposit.metaTitle, robots: { index: false, follow: false } };
}

export default async function DepositPage() {
  const screen = await loadPaymentScreen();
  const locale = await getLocale();
  const t = (await loadTranslations(locale)).payments;
  if (!screen.provider || !screen.fees || !screen.limits) {
    return <PaymentScreen title={t.deposit.title} lead={t.errors.closed} backLabel={t.backToIsland} />;
  }
  return (
    <PaymentScreen
      title={t.deposit.title}
      lead={t.deposit.lead.replace('{number}', screen.profile.mobileMoneyNumber)}
      backLabel={t.backToIsland}
      testMode={screen.provider.isTest ? t.testMode : null}
    >
      <PaymentForm
        kind="DEPOSIT"
        locale={locale}
        currency={screen.profile.currency}
        fees={screen.fees}
        limits={screen.limits}
        exchange={screen.exchange}
        idempotencyKey={screen.idempotencyKey}
        copy={paymentFormCopy(t, 'deposit')}
      />
    </PaymentScreen>
  );
}
