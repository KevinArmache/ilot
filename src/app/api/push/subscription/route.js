import { getSession } from '@/lib/dal';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getSiteUrl } from '@/lib/site';
import { savePushSubscription, subscriptionSchema } from '@/lib/push/subscriptions';

// Nouvel abonnement envoyé par le service worker quand le navigateur renouvelle le sien
// (événement pushsubscriptionchange). Même origine et session du joueur obligatoires.

const MAX_BODY = 4096;

/** @param {Request} request */
export async function POST(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(getSiteUrl()).origin) return Response.json({ error: 'forbidden' }, { status: 403 });
  const session = await getSession();
  if (!session) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'too large' }, { status: 413 });
  /** @type {unknown} */
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'invalid' }, { status: 400 });
  }
  const parsed = subscriptionSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });
  if (!(await consumeRateLimit('pushUser', session.user.id))) {
    return Response.json({ error: 'too many requests' }, { status: 429 });
  }
  await savePushSubscription(session.user.id, parsed.data, { userAgent: request.headers.get('user-agent') });
  return Response.json({ ok: true });
}
