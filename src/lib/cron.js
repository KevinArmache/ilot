import 'server-only';
import { timingSafeEqual } from 'node:crypto';

// Tâches planifiées Vercel Cron (vercel.json). Vercel envoie
// « Authorization: Bearer <CRON_SECRET> » ; toute autre requête est refusée.

/**
 * Réponse d'erreur si la requête ne vient pas de Vercel Cron, sinon null.
 *
 * @param {Request} request
 * @returns {Response | null}
 */
export function refuseUnlessCron(request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (secret.length < 32) return Response.json({ error: 'cron not configured' }, { status: 503 });
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get('authorization') ?? '');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  return null;
}
