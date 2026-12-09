import Link from 'next/link';
import { requireProfile } from '@/lib/dal';
import { fillTemplate } from '@/lib/email';
import { getEmergencyDelayHours, getFeeConfig } from '@/lib/settings';
import { buttonClasses } from '@/components/ui/button';
import { PaymentScreen } from '@/views/payment-screen';
import { intlLocales } from '@/i18n/config';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.help.metaTitle, robots: { index: false, follow: false } };
}

export default async function HelpPage() {
  await requireProfile();
  const locale = await getLocale();
  const [translations, fees, delayHours] = await Promise.all([
    loadTranslations(locale),
    getFeeConfig(),
    getEmergencyDelayHours(),
  ]);
  const t = translations.help;
  const percent = new Intl.NumberFormat(intlLocales[locale], { style: 'percent', maximumFractionDigits: 2 });
  const rates = {
    deposit: percent.format(fees.depositBps / 10_000),
    withdrawal: percent.format(fees.withdrawalBps / 10_000),
    emergency: percent.format(fees.emergencyBps / 10_000),
  };

  return (
    <PaymentScreen title={t.title} lead={t.lead} backLabel={translations.payments.backToIsland}>
      <div className="divide-y divide-line">
        {t.questions.map((item) => (
          <section key={item.question} className="py-5 first:pt-0">
            <h2 className="text-base font-semibold text-ink">{item.question}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{fillTemplate(item.answer, rates)}</p>
          </section>
        ))}
        <section id="emergency" aria-labelledby="emergency-title" className="scroll-mt-6 py-5">
          <h2 id="emergency-title" className="text-base font-semibold text-ink">
            {t.emergency.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-mist">
            {fillTemplate(t.emergency.text, { rate: rates.emergency, hours: delayHours })}
          </p>
          <Link
            href="/help/emergency-unlock"
            className={buttonClasses({ variant: 'secondary', size: 'md', className: 'mt-4 w-full sm:w-auto' })}
          >
            {t.emergency.link}
          </Link>
        </section>
      </div>
    </PaymentScreen>
  );
}
