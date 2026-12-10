import Link from 'next/link';
import { signOutAction } from '@/actions/account';
import { IslandGame } from '@/components/island/island-game';
import { PanelButton } from '@/components/island/panel-button';
import { LanguageSwitcher } from '@/components/site/language-switcher';
import { Button, buttonClasses } from '@/components/ui/button';

/**
 * Écran principal (section 6.3) : l'île en 3D occupe tout l'écran ; en surimpression, le solde,
 * le prochain palier, les boutons Déposer et Bloquer, le lien Retirer, la boutique, l'aide et le menu.
 *
 * @param {{
 *   locale: import('@/i18n/config').Locale,
 *   t: import('@/i18n/translations').Translations,
 *   greeting: string,
 *   balances: { total: string, equivalent: string | null, available: string, locked: string },
 *   record: string,
 *   nextMilestone: string,
 *   house: { name: string, extraFloors: string | null },
 *   vault: { locked: string | null, detail: string, emergency: string | null },
 *   paymentsOpen: boolean,
 *   testMode: string | null,
 *   payments: { id: string, label: string, amount: string, status: string, date: string, dateTime: string }[],
 *   scene: {
 *     island: import('@/components/island/scene').SceneIsland,
 *     toPlace: number,
 *     freeKinds: string[],
 *     shopToPlace: { purchaseId: string, kind: string }[],
 *     celebrateKey: string | null,
 *   },
 *   shop: {
 *     entries: import('@/components/shop/shop-panel').ShopPanelEntry[],
 *     available: string,
 *     copy: import('@/components/shop/shop-panel').ShopPanelCopy,
 *   } | null,
 *   leaderboards: { intlLocale: string },
 *   isAdmin?: boolean,
 * }} props
 *   isAdmin : lien vers le panel dans le menu (le panel revérifie le rôle côté serveur)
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
  scene,
  shop,
  leaderboards,
  isAdmin = false,
}) {
  const { island } = t;
  const card =
    'rounded-[var(--radius-card)] border border-white/70 bg-white/85 shadow-[0_16px_40px_-24px_rgb(7_59_76/0.55)] backdrop-blur';
  const pill =
    'inline-flex min-h-10 items-center gap-2 rounded-full border border-white/70 bg-white/85 px-4 text-sm font-semibold text-lagoon-deep shadow-[0_8px_20px_-12px_rgb(7_59_76/0.6)] backdrop-blur transition-colors hover:bg-white';

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#8fd3ee] select-none">
      <IslandGame
        island={scene.island}
        toPlace={scene.toPlace}
        freeKinds={scene.freeKinds}
        shopToPlace={scene.shopToPlace}
        shop={shop}
        leaderboards={{ copy: t.leaderboards, ...leaderboards }}
        celebrateKey={scene.celebrateKey}
        copy={/** @type {import('@/components/island/island-game').SceneCopy} */ (island.scene)}
        panels={{
          house: (
            <div>
              <p className="text-xs font-semibold tracking-wide text-mist uppercase">{island.house}</p>
              <p className="mt-1 text-xl font-bold text-lagoon-deep">
                {house.name}
                {house.extraFloors ? (
                  <span className="ml-2 text-sm font-semibold text-mist">{house.extraFloors}</span>
                ) : null}
              </p>
              <p className="mt-1 text-sm text-mist">{island.houseHint}</p>
            </div>
          ),
          vault: (
            <div>
              <p className="text-xs font-semibold tracking-wide text-mist uppercase">{island.vault.title}</p>
              {vault.locked ? <p className="mt-1 text-xl font-bold text-ink tabular-nums">{vault.locked}</p> : null}
              <p className="mt-1 text-sm text-mist">{vault.detail}</p>
              {vault.emergency ? <p className="mt-1 text-sm font-medium text-alert">{vault.emergency}</p> : null}
              <Link
                href="/vault"
                className="mt-2 inline-block text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
              >
                {island.vault.open}
              </Link>
            </div>
          ),
        }}
      />

      {/* Haut de l'écran : épargne et prochain palier */}
      {/* Menu ouvert : tout le haut passe devant les boutons du bas et les panneaux de l'île. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] has-[details[open]]:z-30 sm:px-6">
        <div className="flex items-start justify-between gap-2">
          <section
            aria-labelledby="balance-title"
            className={`pointer-events-auto max-w-[17rem] px-4 py-3 sm:max-w-xs ${card}`}
          >
            <h1 className="text-sm font-semibold text-mist">{greeting}</h1>
            <h2 id="balance-title" className="sr-only">
              {island.balanceTitle}
            </h2>
            <p className="text-3xl font-extrabold tracking-tight text-ink tabular-nums">{balances.total}</p>
            {balances.equivalent ? (
              <p className="text-xs font-medium text-mist tabular-nums">{balances.equivalent}</p>
            ) : null}
            <p className="text-xs text-mist">
              {island.record} <span className="font-semibold text-ink tabular-nums">{record}</span>
            </p>
            <p className="mt-2 rounded-[var(--radius-field)] bg-sand/70 px-3 py-1.5 text-xs font-semibold text-ink">
              {nextMilestone}
            </p>
          </section>

          <nav aria-label={island.menu} className="pointer-events-auto flex flex-col items-end gap-2">
            <Link href="/help" className={pill}>
              {island.help}
            </Link>
            <details className="group relative">
              <summary className={`${pill} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                {island.menu}
              </summary>
              <div
                className={`absolute right-0 z-30 mt-2 max-h-[65dvh] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto p-4 ${card} bg-white/95`}
              >
                <h2 className="text-xs font-semibold tracking-wide text-mist uppercase">{island.details}</h2>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-mist">{island.available}</dt>
                    <dd className="font-semibold text-ink tabular-nums">{balances.available}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-mist">{island.locked}</dt>
                    <dd className="font-semibold text-ink tabular-nums">{balances.locked}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-mist">{island.house}</dt>
                    <dd className="font-semibold text-ink">{house.name}</dd>
                  </div>
                </dl>
                {payments.length ? (
                  <section aria-labelledby="history-title" className="mt-4">
                    <h2 id="history-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
                      {island.history.title}
                    </h2>
                    <ul className="mt-2 divide-y divide-line">
                      {payments.map((payment) => (
                        <li key={payment.id}>
                          <Link
                            href={`/payments/${payment.id}`}
                            className="flex items-center justify-between gap-3 py-2 hover:text-lagoon"
                          >
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-ink">{payment.label}</span>
                              <span className="block text-xs text-mist">
                                <time dateTime={payment.dateTime}>{payment.date}</time> · {payment.status}
                              </span>
                            </span>
                            <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                              {payment.amount}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <Link
                  href="/account"
                  className="mt-4 flex items-center justify-between border-t border-line pt-3 text-sm font-semibold text-lagoon-deep hover:text-lagoon"
                >
                  {t.myAccount.open}
                  <span aria-hidden="true">›</span>
                </Link>
                {isAdmin ? (
                  <Link
                    href="/admin"
                    className="mt-3 flex items-center justify-between border-t border-line pt-3 text-sm font-semibold text-lagoon-deep hover:text-lagoon"
                  >
                    {t.admin.meta.title}
                    <span aria-hidden="true">›</span>
                  </Link>
                ) : null}
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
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
              </div>
            </details>
          </nav>
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          <Link href="/vault" className={`pointer-events-auto ${pill} bg-sand/90`}>
            <span>{island.vault.title}</span>
            {vault.locked ? <span className="tabular-nums">{vault.locked}</span> : null}
          </Link>
          {shop ? <PanelButton panel="shop" label={t.shop.open} className={`pointer-events-auto ${pill}`} /> : null}
          <PanelButton panel="leaderboards" label={t.leaderboards.open} className={`pointer-events-auto ${pill}`} />
          {vault.emergency ? <p className={`pointer-events-auto ${pill} text-alert`}>{vault.emergency}</p> : null}
          {testMode ? <p className={`pointer-events-auto ${pill} bg-sand/90 text-ink`}>{testMode}</p> : null}
        </div>
      </header>

      {/* Bas de l'écran : Déposer, Bloquer, Retirer */}
      <nav
        aria-label={island.balanceTitle}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="pointer-events-auto mx-auto flex max-w-md gap-3">
          {paymentsOpen ? (
            <Button href="/deposit" size="lg" className="flex-1">
              {island.deposit}
            </Button>
          ) : (
            <button
              type="button"
              disabled
              aria-describedby="payments-paused"
              className={buttonClasses({ size: 'lg', className: 'flex-1' })}
            >
              {island.deposit}
            </button>
          )}
          <Button href="/vault" variant="secondary" size="lg" className="flex-1 bg-white/90">
            {island.block}
          </Button>
        </div>
        <p className="mt-2 text-center">
          {paymentsOpen ? (
            <Link
              href="/withdraw"
              className="pointer-events-auto inline-block rounded-full bg-white/70 px-3 py-1 text-sm font-semibold text-lagoon-deep underline-offset-4 backdrop-blur hover:underline"
            >
              {island.withdraw}
            </Link>
          ) : (
            <span
              id="payments-paused"
              className="pointer-events-auto rounded-full bg-white/70 px-3 py-1 text-xs text-ink"
            >
              {island.paymentsPaused}
            </span>
          )}
        </p>
      </nav>
    </div>
  );
}
