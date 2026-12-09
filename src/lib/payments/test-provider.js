import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { WebhookSignatureError } from './provider.js';

// Fournisseur de TEST : aucun argent réel ne circule. Il sert à développer et à démontrer le
// parcours complet (dépôt, notification, crédit, retrait) avant SasPay.
// Ses notifications sont signées comme le ferait un vrai prestataire : HMAC-SHA256 de
// « horodatage.corps » avec PAYMENTS_TEST_SECRET, dans l'en-tête x-ilot-test-signature.

export const TEST_SIGNATURE_HEADER = 'x-ilot-test-signature';
const TOLERANCE_SECONDS = 5 * 60;

const eventSchema = z.object({
  eventId: z.string().min(1).max(200),
  providerRef: z.string().min(1).max(200),
  status: z.enum(['pending', 'succeeded', 'failed']),
  amount: z.string().regex(/^\d{1,18}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  reason: z.string().max(200).optional(),
});

/**
 * @param {string} body
 * @param {string} secret
 * @param {number} timestamp secondes Unix
 */
function signature(body, secret, timestamp) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

/**
 * Signe une notification de test (simulation depuis l'écran du paiement, tests).
 *
 * @param {z.input<typeof eventSchema>} event
 * @param {string} secret
 * @param {Date} [now]
 * @returns {{ body: string, headers: Headers }}
 */
export function signTestEvent(event, secret, now = new Date()) {
  const body = JSON.stringify(eventSchema.parse(event));
  const timestamp = Math.floor(now.getTime() / 1000);
  const headers = new Headers({
    'content-type': 'application/json',
    [TEST_SIGNATURE_HEADER]: `t=${timestamp},v1=${signature(body, secret, timestamp)}`,
  });
  return { body, headers };
}

/**
 * @param {string} secret PAYMENTS_TEST_SECRET
 * @returns {import('./provider.js').PaymentProvider}
 */
export function createTestProvider(secret) {
  if (secret.length < 32) throw new Error('PAYMENTS_TEST_SECRET must contain at least 32 characters');
  return {
    id: 'test',
    supportsPayouts: true,
    isTest: true,
    async createCollection({ paymentId }) {
      return { providerRef: `test_in_${paymentId}` };
    },
    async createPayout({ paymentId }) {
      return { providerRef: `test_out_${paymentId}` };
    },
    // Le simulateur ne garde aucun état : le statut n'arrive que par notification.
    async getStatus() {
      return null;
    },
    parseWebhook({ headers, body, now = new Date() }) {
      const header = headers.get(TEST_SIGNATURE_HEADER) ?? '';
      const parts = Object.fromEntries(header.split(',').map((part) => part.trim().split('=', 2)));
      const timestamp = Number(parts.t);
      if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) {
        throw new WebhookSignatureError('missing or malformed signature');
      }
      if (Math.abs(now.getTime() / 1000 - timestamp) > TOLERANCE_SECONDS) {
        throw new WebhookSignatureError('signature timestamp outside tolerance');
      }
      const expected = Buffer.from(signature(body, secret, timestamp), 'hex');
      if (!timingSafeEqual(expected, Buffer.from(parts.v1, 'hex'))) {
        throw new WebhookSignatureError('invalid signature');
      }
      let json;
      try {
        json = JSON.parse(body);
      } catch {
        throw new WebhookSignatureError('body is not JSON');
      }
      const event = eventSchema.parse(json);
      return { ...event, amount: BigInt(event.amount), payload: json };
    },
  };
}
