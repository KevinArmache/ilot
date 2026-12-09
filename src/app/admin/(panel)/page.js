import { requireAdmin } from '@/lib/dal';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.dashboard.metaTitle };
}

export default async function AdminDashboardPage() {
  // Chaque page du panel vérifie elle-même le rôle (le layout ne suffit pas).
  const [session, t] = await Promise.all([requireAdmin(), loadTranslations('fr')]);
  const { dashboard } = t.admin.panel;
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{dashboard.title}</h1>
      <p className="mt-3 leading-relaxed text-mist">{dashboard.lead}</p>
      <p className="mt-8 rounded-[var(--radius-card)] border border-line bg-foam p-5 text-sm text-ink">
        {dashboard.signedInAs} <strong className="font-semibold">{session.user.email}</strong>
      </p>
    </div>
  );
}
