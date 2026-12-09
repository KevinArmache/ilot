import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../prisma.js';

// Abonnements Web Push des appareils d'un joueur.

/** @typedef {import('../transaction.js').Db} Db */

const base64url = (/** @type {number} */ min, /** @type {number} */ max) =>
  z
    .string()
    .regex(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}={0,2}$`))
    .transform((value) => value.replace(/=+$/, ''));

/** Abonnement tel que le donne `PushSubscription.toJSON()` dans le navigateur. */
export const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  keys: z.object({ p256dh: base64url(40, 200), auth: base64url(10, 100) }),
});

/** @typedef {z.infer<typeof subscriptionSchema>} SubscriptionInput */

/**
 * Enregistre l'abonnement de cet appareil. Un appareil déjà connu (même adresse) passe au
 * joueur connecté : c'est lui qui utilise maintenant ce téléphone.
 *
 * @param {string} userId
 * @param {SubscriptionInput} subscription
 * @param {{ userAgent?: string | null, now?: Date, db?: Db }} [options]
 */
export function savePushSubscription(userId, subscription, { userAgent = null, now = new Date(), db = prisma } = {}) {
  const values = {
    userId,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    userAgent: userAgent?.slice(0, 300) ?? null,
    lastSeenAt: now,
    failures: 0,
  };
  return db.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: { id: randomUUID(), endpoint: subscription.endpoint, ...values },
    update: values,
    select: { id: true },
  });
}

/**
 * Le joueur a-t-il au moins un appareil abonné ?
 *
 * @param {string} userId
 * @param {{ db?: Db }} [options]
 */
export async function hasPushSubscription(userId, { db = prisma } = {}) {
  return (await db.pushSubscription.count({ where: { userId } })) > 0;
}

/**
 * Cet appareil est-il abonné pour ce joueur ?
 *
 * @param {string} userId
 * @param {string} endpoint
 * @param {{ db?: Db }} [options]
 */
export async function isDeviceSubscribed(userId, endpoint, { db = prisma } = {}) {
  return (await db.pushSubscription.count({ where: { userId, endpoint } })) > 0;
}
