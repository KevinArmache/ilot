import { getProviderById } from '@/lib/payments/active';
import { WebhookSignatureError } from '@/lib/payments/provider';
import { applyProviderEvent } from '@/lib/payments/service';
import { deliverSoon } from '@/lib/push/soon';

// Notifications des fournisseurs de paiement (webhooks) : /api/payments/<fournisseur>/webhook.
// La signature est vérifiée avant toute lecture ; une même notification ne s'applique qu'une fois.
// Réponses : 200 dès que la notification est enregistrée (même déjà reçue ou à vérifier),
// 401 si la signature est mauvaise, 404 si le fournisseur n'est pas actif, 500 sinon (le
// fournisseur renverra la notification).

const MAX_BODY_BYTES = 64 * 1024;

/**
 * @param {Request} request
 * @param {{ params: Promise<{ provider: string }> }} context
 */
export async function POST(request, { params }) {
  const provider = getProviderById((await params).provider);
  if (!provider) return Response.json({ error: 'unknown provider' }, { status: 404 });

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return Response.json({ error: 'payload too large' }, { status: 413 });

  let event;
  try {
    event = provider.parseWebhook({ headers: request.headers, body });
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      console.warn(`[payments] ${provider.id} webhook refused: ${error.message}`);
      return Response.json({ error: 'invalid signature' }, { status: 401 });
    }
    return Response.json({ error: 'invalid payload' }, { status: 400 });
  }

  // Notification valable qui ne concerne aucun paiement (essai depuis le tableau de bord…).
  if (!event) return Response.json({ received: true, outcome: 'ignored' });

  const { outcome } = await applyProviderEvent(provider.id, event);
  if (outcome === 'applied') deliverSoon();
  return Response.json({ received: true, outcome });
}
