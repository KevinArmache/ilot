import Link from 'next/link';
import { signOutAction } from '@/actions/account';
import { IslandMark } from '@/components/site/island-mark';
import { LanguageSwitcher } from '@/components/site/language-switcher';
import { Button, buttonClasses } from '@/components/ui/button';
import { SITE_NAME } from '@/lib/site';

/**
 * Écran du joueur, provisoire : l'île en 3D arrive avec J6.
 *
 * @param {{
 *   locale: import('@/i18n/config').Locale,
 *   t: import('@/i18n/translations').Translations,
 *   greeting: string,
 *   balances: { total: string, available: string, locked: string },
 *   record: string,
 *   nextMilestone: string,
 *   house: { name: string, extraFloors: string | null },
 *   vault: { locked: string | null, detail: string, emergency: string | null },
 *   paymentsOpen: boolean,
 *   testMode: string | null,
 *   payments: { id: string, label: string, amount: string, status: string, date: string, dateTime: string }[],
 * }} props
 */
export function IslandView({
  locale,
  t,
  greeting,
  balances,
  record,
  nextMilestone,
  house,
  vault,
  paymentsOpen,
  testMode,
  payments,
}) {
  const { island } = t;
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-[radial-gradient(120%_80%_at_50%_0%,#d9f3ef_0%,#f3fbf9_55%,#f6e7c8_100%)]">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
        <p className="flex items-center gap-2 text-lg font-bold tracking-tight text-lagoon-deep">
          <IslandMark className="size-8" />
          <span className="max-[359px]:sr-only">{SITE_NAME}</span>
        </p>
        <div className="flex items-center gap-3">
          <LanguageSwitcher locale={locale} label={t.locale.label} />
          <form action={signOutAction}>
            <button
              type="submit"
              className="text-sm font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
            >
              {island.signOut}
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-start gap-8 px-5 py-10 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8 md:grid-cols-[1fr_1fr] md:py-16">
        <section aria-labelledby="island-title" className="md:order-2">
          <div className="mx-auto max-w-xs sm:max-w-sm" aria-hidden="true">
            <IslandMark className="h-auto w-full drop-shadow-[0_30px_40px_rgb(7_59_76/0.25)]" />
          </div>
          <h2 id="island-title" className="sr-only">
            {island.house}
          </h2>
          <p className="mt-6 text-center text-sm text-mist">{island.sceneSoon}</p>
        </section>

        <section aria-labelledby="balance-title" className="space-y-6">
          <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep sm:text-4xl">{greeting}</h1>
          {testMode ? (
            <p className="rounded-[var(--radius-field)] border border-sand-deep bg-sand/60 px-4 py-3 text-sm font-medium text-ink">
              {testMode}
            </p>
          ) : null}
          <div className="rounded-[var(--radius-card)] border border-line bg-white/90 p-6 backdrop-blur sm:p-8">
            <h2 id="balance-title" className="text-sm font-semibold tracking-wide text-mist uppercase">
              {island.balanceTitle}
            </h2>
            <p className="mt-2 text-4xl font-extrabold tracking-tight text-ink tabular-nums sm:text-5xl">
              {balances.total}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-6 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-mist">{island.available}</dt>
                <dd className="mt-1 text-lg font-semibold text-ink tabular-nums">{balances.available}</dd>
              </div>
              <div>
                <dt className="text-mist">{island.locked}</dt>
                <dd className="mt-1 text-lg font-semibold text-ink tabular-nums">{balances.locked}</dd>
              </div>
              <div>
                <dt className="text-mist">{island.record}</dt>
                <dd className="mt-1 text-lg font-semibold text-ink tabular-nums">{record}</dd>
              </div>
            </dl>
            <p className="mt-6 rounded-[var(--radius-field)] bg-sand/60 px-4 py-3 text-sm font-medium text-ink">
              {nextMilestone}
            </p>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-line bg-white/80 px-6 py-4">
            <p className="text-sm text-mist">{island.house}</p>
            <p className="text-right font-semibold text-lagoon-deep">
              {house.name}
              {house.extraFloors ? (
                <span className="block text-xs font-normal text-mist">{house.extraFloors}</span>
              ) : null}
            </p>
          </div>

          <Link
            href="/vault"
            className="block rounded-[var(--radius-card)] border border-sand-deep bg-sand/50 px-6 py-4 transition-colors hover:bg-sand/80"
          >
            <span className="flex items-baseline justify-between gap-4">
              <span className="text-sm font-semibold text-ink">{island.vault.title}</span>
              {vault.locked ? (
                <span className="font-semibold text-ink tabular-nums">{vault.locked}</span>
              ) : (
                <span className="text-sm font-semibold text-lagoon">{island.vault.open}</span>
              )}
            </span>
            <span className="mt-1 block text-sm text-mist">{vault.detail}</span>
            {vault.emergency ? (
              <span className="mt-1 block text-sm font-medium text-alert">{vault.emergency}</span>
            ) : null}
          </Link>

          {paymentsOpen ? (
            <div className="space-y-3">
              <Button href="/deposit" size="lg" className="w-full">
                {island.deposit}
              </Button>
              <p className="text-center">
                <Link
                  href="/withdraw"
                  className="text-sm font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
                >
                  {island.withdraw}
                </Link>
              </p>
            </div>
          ) : (
            <div>
              <button
                type="button"
                disabled
                aria-describedby="deposit-soon"
                className={buttonClasses({ size: 'lg', className: 'w-full' })}
              >
                {island.deposit}
              </button>
              <p id="deposit-soon" className="mt-2 text-center text-sm text-mist">
                {island.depositSoon}
              </p>
            </div>
          )}

          {payments.length ? (
            <section aria-labelledby="history-title">
              <h2 id="history-title" className="text-sm font-semibold tracking-wide text-mist uppercase">
                {island.history.title}
              </h2>
              <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-white/80">
                {payments.map((payment) => (
                  <li key={payment.id}>
                    <Link
                      href={`/payments/${payment.id}`}
                      className="flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-white"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{payment.label}</span>
                        <span className="block text-xs text-mist">
                          <time dateTime={payment.dateTime}>{payment.date}</time> · {payment.status}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">{payment.amount}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="text-center">
            <Link
              href="/help"
              className="text-sm font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
            >
              {island.help}
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}
