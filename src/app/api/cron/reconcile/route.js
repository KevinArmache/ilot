import { refuseUnlessCron } from '@/lib/cron';
import { getActiveProvider } from '@/lib/payments/active';
import { runReconciliation } from '@/lib/payments/reconcile';
import { drainNotifications } from '@/lib/push/deliver';
import { drainNotificationEmails } from '@/lib/push/email';

// Rapprochement quotidien, lancé par Vercel Cron (vercel.json).

/** @param {Request} request */
export async function GET(request) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const report = await runReconciliation({ provider: getActiveProvider() });
  // Notifications restées en file (envoi immédiat interrompu) : nouvel essai.
  const notifications = await drainNotifications();
  const emails = await drainNotificationEmails();
  return Response.json({
    ok: report.ok,
    needsReview: report.needsReview,
    ledgerOk: report.ledgerOk,
    notifications,
    emails,
  });
}
