import { refuseUnlessCron } from '@/lib/cron';
import { getSaspayClient } from '@/lib/saspay/config';
import { refreshRates } from '@/lib/rates/refresh';

// Relecture quotidienne des taux de change et des réseaux SasPay, lancée par Vercel Cron
// (vercel.json).

/** @param {Request} request */
export async function GET(request) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const client = getSaspayClient();
  if (!client) return Response.json({ error: 'saspay not configured' }, { status: 503 });
  const report = await refreshRates({ client });
  return Response.json({
    ok: report.ok,
    updated: 'updated' in report ? report.updated.length : 0,
    rejected: 'rejected' in report ? report.rejected.map((entry) => entry.code) : [],
  });
}
