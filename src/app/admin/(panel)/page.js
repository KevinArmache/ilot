import Link from 'next/link';
import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getLastReconciliation } from '@/lib/payments/reconcile';
import { countGateEvents } from '@/lib/pwa/stats';
import { loadTranslations } from '@/i18n/translations';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.panel.dashboard.metaTitle };
}

export default async function AdminDashboardPage() {
  // Chaque page du panel vérifie elle-même le rôle (le layout ne suffit pas).
  const session = await requireAdmin();
  const [t, reconciliation, reviewCount, pendingCount, gates] = await Promise.all([
    loadTranslations('fr'),
    getLastReconciliation(),
    prisma.payment.count({ where: { needsReview: true } }),
    prisma.payment.count({ where: { status: { in: ['CREATED', 'PENDING'] } } }),
    countGateEvents(),
  ]);
  const { dashboard } = t.admin.panel;
  const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const alert = reconciliation?.action === 'reconciliation.alert';
  const numbers = new Intl.NumberFormat('fr-FR');
  const widest = Math.max(1, ...gates.map((gate) => gate.devices));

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

      <section
        aria-labelledby="gates-title"
        className="mt-8 rounded-[var(--radius-card)] border border-line bg-white p-5"
      >
        <h2 id="gates-title" className="text-xs font-semibold tracking-wide text-mist uppercase">
          {dashboard.gates}
        </h2>
        <dl className="mt-4 space-y-3">
          {gates.map((gate) => (
            <div key={gate.event}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <dt className="text-ink">{dashboard.gateEvents[gate.event]}</dt>
                <dd className="font-semibold text-ink tabular-nums">
                  {dashboard.devices.replace('{count}', numbers.format(gate.devices))}
                </dd>
              </div>
              <div aria-hidden="true" className="mt-1 h-1.5 rounded-full bg-foam">
                <div
                  className={`h-full rounded-full ${gate.event === 'notifications_denied' ? 'bg-coral' : 'bg-lagoon'}`}
                  style={{ width: `${(gate.devices / widest) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </dl>
      </section>

      <p className="mt-8 rounded-[var(--radius-card)] border border-line bg-white p-5 text-sm text-ink">
        {dashboard.signedInAs} <strong className="font-semibold">{session.user.email}</strong>
      </p>
    </div>
  );
}
