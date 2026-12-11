import { Suspense } from 'react';
import Link from 'next/link';
import { requireAdmin } from '@/lib/dal';
import { signOutAction } from '@/actions/admin';
import { loadTranslations } from '@/i18n/translations';
import { SITE_NAME } from '@/lib/site';
import { IslandMark } from '@/components/site/island-mark';
import { PanelNav } from '@/components/admin/panel-nav';

async function AdminUser() {
  const [session, t] = await Promise.all([requireAdmin(), loadTranslations('fr')]);
  return (
    <div className="flex items-center gap-3 lg:flex-col lg:items-start">
      <p className="truncate text-xs text-mist" title={session.user.email}>
        {session.user.email}
      </p>
      <form action={signOutAction}>
        <button
          type="submit"
          className="text-xs font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
        >
          {t.admin.panel.signOut}
        </button>
      </form>
    </div>
  );
}

/** @param {{ children: import('react').ReactNode }} props */
export default async function PanelLayout({ children }) {
  const t = await loadTranslations('fr');
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="border-b border-line bg-foam px-5 py-4 lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-b-0 lg:py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 lg:flex-col lg:items-stretch lg:gap-8">
          <p className="flex items-center gap-2 font-bold text-lagoon-deep">
            <IslandMark className="size-7" />
            {SITE_NAME}
            <span className="text-xs font-normal text-mist">{t.admin.panel.label}</span>
          </p>
          <PanelNav
            label={t.admin.panel.nav.label}
            links={[
              { href: '/admin', label: t.admin.panel.nav.dashboard },
              { href: '/admin/payments', label: t.admin.panel.nav.payments },
              { href: '/admin/countries', label: t.admin.panel.nav.countries },
              { href: '/admin/rates', label: t.admin.panel.nav.rates },
            ]}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 lg:flex-col lg:items-start">
            {/* L'administrateur est aussi joueur : il retrouve son île sans se déconnecter. */}
            <Link
              href="/island"
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-lagoon/30 bg-white px-4 text-sm font-semibold text-lagoon-deep transition-colors hover:border-lagoon"
            >
              <span aria-hidden="true">←</span>
              {t.admin.panel.toIsland}
            </Link>
            <Suspense fallback={<p className="text-xs text-mist">…</p>}>
              <AdminUser />
            </Suspense>
          </div>
        </div>
      </aside>
      <main className="min-w-0 px-5 py-8 sm:px-8 lg:px-12 lg:py-12">{children}</main>
    </div>
  );
}
