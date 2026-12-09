'use server';

import { headers } from 'next/headers';
import { getSession } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { clientIp } from '@/lib/request';
import { consumeRateLimit } from '@/lib/rate-limit';
import { GATE_EVENTS } from '@/lib/pwa/gates';
import { savePushSubscription, subscriptionSchema } from '@/lib/push/subscriptions';

const DEVICE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OS = ['ios', 'android', 'desktop'];

/**
 * Enregistre l'abonnement push de cet appareil pour le joueur connecté.
 *
 * @param {unknown} subscription `PushSubscription.toJSON()`
 * @returns {Promise<{ ok: boolean }>}
 */
export async function savePushSubscriptionAction(subscription) {
  const session = await getSession();
  if (!session) return { ok: false };
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return { ok: false };
  if (!(await consumeRateLimit('pushUser', session.user.id))) return { ok: false };
  const requestHeaders = await headers();
  await savePushSubscription(session.user.id, parsed.data, { userAgent: requestHeaders.get('user-agent') });
  return { ok: true };
}

/**
 * Passage à une porte (mesure des abandons). Anonyme : identifiant d'appareil tiré au hasard
 * dans le navigateur, une seule fois par appareil et par événement.
 *
 * @param {string} event
 * @param {string} deviceId
 * @param {string} os
 */
export async function recordGateEventAction(event, deviceId, os) {
  if (!GATE_EVENTS.includes(/** @type {any} */ (event)) || !DEVICE_PATTERN.test(deviceId) || !OS.includes(os)) return;
  if (!(await consumeRateLimit('gateIp', clientIp(await headers())))) return;
  await prisma.gateEvent.createMany({ data: [{ event, deviceId, os }], skipDuplicates: true });
}
