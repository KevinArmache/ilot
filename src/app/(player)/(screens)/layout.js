import Link from 'next/link';
import { signOutAction } from '@/actions/account';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { SITE_NAME } from '@/lib/site';
import { IslandMark } from '@/components/site/island-mark';
import { LanguageSwitcher } from '@/components/site/language-switcher';

// Écrans du joueur hors de l'île (dépôt, retrait, suivi d'un paiement).

/** @param {{ children: import('react').ReactNode }} props */
export default async function PlayerScreensLayout({ children }) {
  const locale = await getLocale();
  const t = await loadTranslations(locale);
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-[radial-gradient(120%_70%_at_50%_0%,#d9f3ef_0%,#f3fbf9_60%)]">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
        <Link
          href="/island"
          aria-label={t.payments.backToIsland}
          className="flex items-center gap-2 text-lg font-bold tracking-tight text-lagoon-deep"
        >
          <IslandMark className="size-8" />
          <span className="max-[359px]:sr-only">{SITE_NAME}</span>
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSwitcher locale={locale} label={t.locale.label} />
          <form action={signOutAction}>
            <button
              type="submit"
              className="text-sm font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
            >
              {t.island.signOut}
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pt-8 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-12">
        {children}
      </main>
    </div>
  );
}
