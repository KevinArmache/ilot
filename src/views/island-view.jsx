import Link from 'next/link';
import { signOutAction } from '@/actions/account';
import { IslandGame } from '@/components/island/island-game';
import { IslandMenu } from '@/components/island/island-menu';
import { MenuChevron, MenuIcon, menuRowClasses } from '@/components/island/menu-icon';
import { PanelButton } from '@/components/island/panel-button';
import { LanguageSwitcher } from '@/components/site/language-switcher';
import { Button, buttonClasses } from '@/components/ui/button';

/**
 * Écran principal (section 6.3) : l'île en 3D occupe tout l'écran. Par-dessus, le strict
 * nécessaire : le solde et le prochain palier, le menu, Déposer et Retirer. Tout le reste
 * (coffre-fort, boutique, classement, mouvements, aide, compte) est dans le menu.
 *
 * @param {{
 *   locale: import('@/i18n/config').Locale,
 *   t: import('@/i18n/translations').Translations,
 *   greeting: string,
 *   balances: { total: string, equivalent: string | null, available: string, locked: string },
 *   record: string,
 *   nextMilestone: string,
 *   progress: number,
 *   house: { name: string, extraFloors: string | null },
 *   vault: { locked: string | null, detail: string, emergency: string | null },
 *   paymentsOpen: boolean,
 *   testMode: string | null,
 *   pendingPayments: string | null,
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
 *   progress : avancée vers le prochain palier, de 0 à 100
 *   isAdmin : lien vers le panel dans le menu (le panel revérifie le rôle côté serveur)
 */
export function IslandView({
  locale,
  t,
  greeting,
  balances,
  record,
  nextMilestone,
  progress,
  house,
  vault,
  paymentsOpen,
  testMode,
  pendingPayments,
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

      {/* Haut de l'écran : épargne et prochain palier, menu */}
      {/* Menu ouvert : tout le haut passe devant les boutons du bas et les panneaux de l'île. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] has-[details[open]]:z-30 sm:px-6">
        <div className="flex items-start justify-between gap-2">
          <section
            aria-labelledby="balance-title"
            className={`pointer-events-auto w-[min(15rem,calc(100vw-8.5rem))] px-4 py-3 ${card}`}
          >
            <h1 className="sr-only">{greeting}</h1>
            <h2 id="balance-title" className="sr-only">
              {island.balanceTitle}
            </h2>
            <p className="text-3xl font-extrabold tracking-tight text-ink tabular-nums">{balances.total}</p>
            {balances.equivalent ? (
              <p className="text-xs font-medium text-mist tabular-nums">{balances.equivalent}</p>
            ) : null}
            <div aria-hidden="true" className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-sand">
              <div className="h-full rounded-full bg-coral" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-1.5 text-xs font-semibold text-ink">{nextMilestone}</p>
          </section>

          <IslandMenu className="group pointer-events-auto relative">
            <summary className={`${pill} relative cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
              <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              {island.menu}
              {pendingPayments ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-coral"
                />
              ) : null}
            </summary>
            <div
              className={`absolute right-0 z-30 mt-2 max-h-[calc(100dvh-5rem)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto p-3 ${card} bg-white/95`}
            >
              <p className="px-2 pt-1 text-sm font-semibold text-ink">{greeting}</p>
              <dl className="mt-2 grid grid-cols-3 gap-2 rounded-[var(--radius-field)] bg-foam px-3 py-2.5 text-sm">
                <div>
                  <dt className="text-xs text-mist">{island.available}</dt>
                  <dd className="font-semibold text-ink tabular-nums">{balances.available}</dd>
                </div>
                <div>
                  <dt className="text-xs text-mist">{island.locked}</dt>
                  <dd className="font-semibold text-ink tabular-nums">{balances.locked}</dd>
                </div>
                <div>
                  <dt className="text-xs text-mist">{island.record}</dt>
                  <dd className="font-semibold text-ink tabular-nums">{record}</dd>
                </div>
              </dl>

              <nav aria-label={island.menu} className="mt-2">
                <ul>
                  <li>
                    <Link href="/vault" className={menuRowClasses}>
                      <MenuIcon name="vault" />
                      <span className="flex-1">{island.vault.title}</span>
                      {vault.locked ? (
                        <span className="text-xs font-semibold text-mist tabular-nums">{vault.locked}</span>
                      ) : null}
                      <MenuChevron />
                    </Link>
                  </li>
                  {shop ? (
                    <li>
                      <PanelButton panel="shop" label={t.shop.open} />
                    </li>
                  ) : null}
                  <li>
                    <PanelButton panel="leaderboards" label={t.leaderboards.open} />
                  </li>
                  <li>
                    <Link href="/payments" className={menuRowClasses}>
                      <MenuIcon name="payments" />
                      <span className="flex-1">{t.payments.history.title}</span>
                      {pendingPayments ? (
                        <span className="rounded-full bg-sand px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-ink">
                          {pendingPayments}
                        </span>
                      ) : null}
                      <MenuChevron />
                    </Link>
                  </li>
                  <li>
                    <Link href="/help" className={menuRowClasses}>
                      <MenuIcon name="help" />
                      <span className="flex-1">{island.help}</span>
                      <MenuChevron />
                    </Link>
                  </li>
                  <li>
                    <Link href="/account" className={menuRowClasses}>
                      <MenuIcon name="account" />
                      <span className="flex-1">{t.myAccount.open}</span>
                      <MenuChevron />
                    </Link>
                  </li>
                  {isAdmin ? (
                    <li>
                      <Link href="/admin" className={menuRowClasses}>
                        <MenuIcon name="admin" />
                        <span className="flex-1">{t.admin.meta.title}</span>
                        <MenuChevron />
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </nav>

              <div className="mt-2 flex items-center justify-between gap-3 border-t border-line px-2 pt-3 pb-1">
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
          </IslandMenu>
        </div>

        {/* Seulement ce qui demande l'attention : un déblocage d'urgence prévu, le mode test. */}
        {vault.emergency || testMode ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {vault.emergency ? (
              <Link href="/help/emergency-unlock" className={`pointer-events-auto ${pill} text-alert`}>
                {vault.emergency}
              </Link>
            ) : null}
            {testMode ? <p className={`pointer-events-auto ${pill} bg-sand/90 text-ink`}>{testMode}</p> : null}
          </div>
        ) : null}
      </header>

      {/* Bas de l'écran : Déposer et Retirer */}
      <nav
        aria-label={island.balanceTitle}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="pointer-events-auto mx-auto flex max-w-md gap-3">
          {paymentsOpen ? (
            <>
              <Button href="/deposit" size="lg" className="flex-1">
                {island.deposit}
              </Button>
              <Button href="/withdraw" variant="secondary" size="lg" className="flex-1 bg-white/90">
                {island.withdraw}
              </Button>
            </>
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
        </div>
        {paymentsOpen ? null : (
          <p className="mt-2 text-center">
            <span
              id="payments-paused"
              className="pointer-events-auto rounded-full bg-white/70 px-3 py-1 text-xs text-ink"
            >
              {island.paymentsPaused}
            </span>
          </p>
        )}
      </nav>
    </div>
  );
}
