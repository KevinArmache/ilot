import { refuseUnlessCron } from '@/lib/cron';
import { getActiveProvider } from '@/lib/payments/active';
import { runReconciliation } from '@/lib/payments/reconcile';

// Rapprochement quotidien, lancé par Vercel Cron (vercel.json).

/** @param {Request} request */
export async function GET(request) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const report = await runReconciliation({ provider: getActiveProvider() });
  return Response.json({ ok: report.ok, needsReview: report.needsReview, ledgerOk: report.ledgerOk });
}
