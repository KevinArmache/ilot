import { refuseUnlessCron } from '@/lib/cron';
import { drainNotifications } from '@/lib/push/deliver';
import { drainNotificationEmails } from '@/lib/push/email';
import { settleVault } from '@/lib/vault/service';

// Coffre-fort, chaque nuit (vercel.json, 0 h 05 UTC : minuit est passé dans tous les fuseaux
// d'Afrique de UTC+0 à UTC+3) : fins de blocage et déblocages d'urgence arrivés à échéance.
// Les écrans du joueur font la même chose pour ses blocages dès qu'il ouvre l'application.

/** @param {Request} request */
export async function GET(request) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const total = { released: 0, executed: 0, failed: 0 };
  // Par lots, dans la limite de temps de la fonction.
  for (let batch = 0; batch < 20; batch += 1) {
    const result = await settleVault({ limit: 200 });
    total.released += result.released;
    total.executed += result.executed;
    total.failed += result.failed;
    if (result.released + result.executed + result.failed < 200 || result.failed > 0) break;
  }
  const notifications = await drainNotifications();
  const emails = await drainNotificationEmails();
  return Response.json({ ...total, notifications, emails });
}
