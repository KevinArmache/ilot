import { randomUUID } from 'node:crypto';
import { formatMoney } from '@/lib/money-format';
import { fillTemplate } from '@/lib/email';
import { quoteEmergencyUnlock } from '@/lib/rules/fees';
import { formatCalendarDate, formatInstant } from '@/lib/vault/format';
import { loadVaultScreen } from '@/lib/vault/screen';
import { noticeClasses } from '@/components/ui/field';
import { EmergencyCancelForm, EmergencyRequestForm } from '@/components/vault/emergency-forms';
import { PaymentScreen } from '@/views/payment-screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

const HOUR_MS = 3_600_000;

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.emergency.metaTitle, robots: { index: false, follow: false } };
}

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function EmergencyUnlockPage({ searchParams }) {
  const locale = await getLocale();
  const screen = await loadVaultScreen(locale);
  const [translations, params] = await Promise.all([loadTranslations(locale), searchParams]);
  const t = translations.emergency;
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, screen.profile.currency, locale);
  // Même calcul que le service au moment de la demande : taux en vigueur, fin du délai.
  const executeAt = new Date(screen.now.getTime() + screen.delayHours * HOUR_MS);
  const notice = params.requested === '1' ? t.requested : params.cancelled === '1' ? t.cancelled : null;

  return (
    <PaymentScreen
      title={t.title}
      lead={fillTemplate(t.lead, { rate: screen.emergencyRate, hours: screen.delayHours })}
      backLabel={t.back}
      backHref="/help"
    >
      {notice ? (
        <p role="status" className={`${noticeClasses} mb-8`}>
          {notice}
        </p>
      ) : null}
      {screen.vault.active.length ? (
        <ul className="space-y-6">
          {screen.vault.active.map((lock) => {
            const title = fillTemplate(t.lock, {
              amount: money(lock.amount),
              date: formatCalendarDate(lock.unlockDate, locale),
            });
            if (lock.pending) {
              return (
                <li key={lock.id} className="rounded-[var(--radius-card)] border border-sand-deep bg-sand/40 p-5">
                  <h2 className="text-base font-semibold text-ink">{title}</h2>
                  <p className="mt-3 text-sm font-semibold text-alert">
                    {fillTemplate(t.pendingTitle, {
                      date: formatInstant(lock.pending.executeAt, locale, lock.timeZone),
                    })}
                  </p>
                  <p className="mt-1 text-sm text-mist">
                    {fillTemplate(t.pendingText, {
                      released: money(lock.pending.released),
                      fee: money(lock.pending.fee),
                    })}
                  </p>
                  <EmergencyCancelForm requestId={lock.pending.id} copy={t} />
                </li>
              );
            }
            const endsSooner = lock.unlockAt <= executeAt;
            const quote = quoteEmergencyUnlock({ amount: lock.amount, rateBps: screen.fees.emergencyBps });
            return (
              <li key={lock.id} className="rounded-[var(--radius-card)] border border-line bg-foam p-5">
                <h2 className="text-base font-semibold text-ink">{title}</h2>
                {endsSooner ? (
                  <p className="mt-3 text-sm text-mist">
                    {fillTemplate(t.endsSooner, { date: formatCalendarDate(lock.unlockDate, locale) })}
                  </p>
                ) : (
                  <>
                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex items-baseline justify-between gap-4">
                        <dt className="text-mist">{fillTemplate(t.fee, { rate: screen.emergencyRate })}</dt>
                        <dd className="text-ink tabular-nums">{money(quote.fee)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-4">
                        <dt className="text-mist">{t.released}</dt>
                        <dd className="text-base font-semibold text-ink tabular-nums">{money(quote.released)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-4">
                        <dt className="text-mist">{t.when}</dt>
                        <dd className="text-right text-ink">{formatInstant(executeAt, locale, lock.timeZone)}</dd>
                      </div>
                    </dl>
                    <EmergencyRequestForm lockId={lock.id} idempotencyKey={randomUUID()} copy={t} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-mist">{t.none}</p>
      )}
    </PaymentScreen>
  );
}
