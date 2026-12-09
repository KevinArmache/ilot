import Link from 'next/link';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { SITE_NAME } from '@/lib/site';
import { IslandMark } from '@/components/site/island-mark';
import { LanguageSwitcher } from '@/components/site/language-switcher';

// Gabarit des écrans de compte : inscription, connexion, mot de passe, premier réglage.

/** @param {{ children: import('react').ReactNode }} props */
export default async function AccountLayout({ children }) {
  const locale = await getLocale();
  const t = await loadTranslations(locale);
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-[radial-gradient(120%_70%_at_50%_0%,#d9f3ef_0%,#f3fbf9_60%)]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
        <Link
          href="/"
          aria-label={t.account.shell.home}
          className="flex items-center gap-2 text-lg font-bold tracking-tight text-lagoon-deep"
        >
          <IslandMark className="size-8" />
          {SITE_NAME}
        </Link>
        <LanguageSwitcher locale={locale} label={t.locale.label} />
      </header>
      <main className="flex flex-1 justify-center px-5 pt-10 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-16">
        {children}
      </main>
    </div>
  );
}
