import Link from 'next/link';
import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getLastReconciliation } from '@/lib/payments/reconcile';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.dashboard.metaTitle };
}

export default async function AdminDashboardPage() {
  // Chaque page du panel vérifie elle-même le rôle (le layout ne suffit pas).
  const session = await requireAdmin();
  const [t, reconciliation, reviewCount, pendingCount] = await Promise.all([
    loadTranslations('fr'),
    getLastReconciliation(),
    prisma.payment.count({ where: { needsReview: true } }),
    prisma.payment.count({ where: { status: { in: ['CREATED', 'PENDING'] } } }),
  ]);
  const { dashboard } = t.admin.panel;
  const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const alert = reconciliation?.action === 'reconciliation.alert';

  return (
    <div className="max-w-4xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{dashboard.title}</h1>
      <p className="mt-3 leading-relaxed text-mist">{dashboard.lead}</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <section
          aria-labelledby="reconciliation-title"
          className={`rounded-[var(--radius-card)] border p-5 ${alert ? 'border-alert/40 bg-alert/5' : 'border-line bg-foam'}`}
        >
          <h2 id="reconciliation-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
            {dashboard.reconciliation}
          </h2>
          <p className="mt-2 text-lg font-bold text-ink">
            {!reconciliation ? dashboard.never : alert ? dashboard.alert : dashboard.ok}
          </p>
          {reconciliation ? <p className="mt-1 text-xs text-mist">{dates.format(reconciliation.createdAt)}</p> : null}
        </section>
        <section
          aria-labelledby="review-title"
          className={`rounded-[var(--radius-card)] border p-5 ${reviewCount ? 'border-alert/40 bg-alert/5' : 'border-line bg-foam'}`}
        >
          <h2 id="review-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
            {dashboard.toReview}
          </h2>
          <p className="mt-2 text-3xl font-extrabold text-ink tabular-nums">{reviewCount}</p>
          {reviewCount ? (
            <Link href="/admin/payments?review=1" className="mt-1 inline-block text-xs font-semibold text-lagoon">
              {dashboard.see}
            </Link>
          ) : null}
        </section>
        <section
          aria-labelledby="pending-title"
          className="rounded-[var(--radius-card)] border border-line bg-foam p-5"
        >
          <h2 id="pending-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
            {dashboard.pending}
          </h2>
          <p className="mt-2 text-3xl font-extrabold text-ink tabular-nums">{pendingCount}</p>
        </section>
      </div>

      <p className="mt-8 rounded-[var(--radius-card)] border border-line bg-white p-5 text-sm text-ink">
        {dashboard.signedInAs} <strong className="font-semibold">{session.user.email}</strong>
      </p>
    </div>
  );
}
