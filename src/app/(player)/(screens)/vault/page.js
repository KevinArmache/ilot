import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { profileMoneyDisplay } from '@/lib/display-money';
import { getRatedCurrencies } from '@/lib/rates/service';
import { fillTemplate } from '@/lib/email';
import { lockDateRange } from '@/lib/vault/dates';
import { formatCalendarDate, formatInstant } from '@/lib/vault/format';
import { loadVaultScreen } from '@/lib/vault/screen';
import { noticeClasses } from '@/components/ui/field';
import { LockForm } from '@/components/vault/lock-form';
import { PaymentScreen } from '@/views/payment-screen';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.vault.metaTitle, robots: { index: false, follow: false } };
}

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function VaultPage({ searchParams }) {
  const locale = await getLocale();
  const screen = await loadVaultScreen(locale);
  const [translations, params, rated] = await Promise.all([
    loadTranslations(locale),
    searchParams,
    getRatedCurrencies(),
  ]);
  const t = translations.vault;
  const { currency, country } = screen.profile;
  // Blocages et historique dans la monnaie d'affichage ; le formulaire bloque dans celle du compte.
  const view = profileMoneyDisplay(screen.profile, rated, locale);
  const money = view.show;
  const range = lockDateRange(screen.now, country.timeZone, screen.rules);
  const { active, history } = screen.vault;

  return (
    <PaymentScreen title={t.title} lead={t.lead} backLabel={translations.payments.backToIsland}>
      {params.locked === '1' ? (
        <p role="status" className={`${noticeClasses} mb-8`}>
          {t.created}
        </p>
      ) : null}

      <section aria-labelledby="vault-active">
        <h2 id="vault-active" className="text-sm font-semibold tracking-wide text-mist uppercase">
          {t.active.title}
        </h2>
        {active.length ? (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-sand-deep bg-sand/40">
            {active.map((lock) => (
              <li key={lock.id} className="px-5 py-4">
                <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-lg font-semibold text-ink tabular-nums">{money(lock.amount)}</span>
                  <span className="text-sm text-mist">
                    {fillTemplate(t.active.until, { date: formatCalendarDate(lock.unlockDate, locale) })}
                  </span>
                </p>
                {lock.pending ? (
                  <p className="mt-2 text-sm font-medium text-alert">
                    {fillTemplate(t.active.emergency, {
                      date: formatInstant(lock.pending.executeAt, locale, lock.timeZone),
                    })}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-mist">{t.active.empty}</p>
        )}
        {active.length ? (
          <p className="mt-3 text-sm">
            <Link
              href="/help#emergency"
              className="font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
            >
              {t.helpLink}
            </Link>
          </p>
        ) : null}
      </section>

      <section aria-labelledby="vault-form" className="mt-10 border-t border-line pt-8">
        <h2 id="vault-form" className="text-xl font-bold tracking-tight text-lagoon-deep">
          {t.form.title}
        </h2>
        <p className="mt-2 mb-6 text-sm text-mist">
          {fillTemplate(t.available, { amount: view.exact(screen.balances.available) })}
        </p>
        <LockForm
          locale={locale}
          currency={currency}
          available={screen.balances.available}
          range={{ min: range.min, max: range.max }}
          idempotencyKey={randomUUID()}
          copy={{
            ...t.form,
            warning: fillTemplate(t.form.warning, { rate: screen.emergencyRate, hours: screen.delayHours }),
            insufficient: t.errors.insufficient_funds,
          }}
        />
      </section>

      {history.length ? (
        <section aria-labelledby="vault-history" className="mt-10 border-t border-line pt-8">
          <h2 id="vault-history" className="text-sm font-semibold tracking-wide text-mist uppercase">
            {t.history.title}
          </h2>
          <ul className="mt-3 space-y-3 text-sm">
            {history.map((lock) => {
              const date = lock.releasedAt ? formatInstant(lock.releasedAt, locale, lock.timeZone) : '';
              return (
                <li key={lock.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="font-medium text-ink tabular-nums">{money(lock.amount)}</span>
                  <span className="text-mist">
                    {lock.emergency
                      ? fillTemplate(t.history.emergency, { date, fee: money(lock.emergency.fee) })
                      : fillTemplate(t.history.released, { date })}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </PaymentScreen>
  );
}
