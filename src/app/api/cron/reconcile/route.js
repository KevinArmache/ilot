import { timingSafeEqual } from 'node:crypto';
import { getActiveProvider } from '@/lib/payments/active';
import { runReconciliation } from '@/lib/payments/reconcile';

// Rapprochement quotidien, lancé par Vercel Cron (vercel.json). Vercel envoie
// « Authorization: Bearer <CRON_SECRET> » ; toute autre requête est refusée.

/**
 * @param {string | null} header
 * @param {string} secret
 */
function isAuthorized(header, secret) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header ?? '');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** @param {Request} request */
export async function GET(request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (secret.length < 32) return Response.json({ error: 'cron not configured' }, { status: 503 });
  if (!isAuthorized(request.headers.get('authorization'), secret)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const report = await runReconciliation({ provider: getActiveProvider() });
  return Response.json({ ok: report.ok, needsReview: report.needsReview, ledgerOk: report.ledgerOk });
}
