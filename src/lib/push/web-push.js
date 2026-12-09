import 'server-only';
import { sendNotification } from 'web-push';

// Envoi Web Push signé avec les clés VAPID (section 9.6). Sans clés, ou sans contact https,
// aucun envoi : les notifications restent dans la file.

/**
 * @typedef {{ endpoint: string, keys: { p256dh: string, auth: string } }} PushTarget
 * @typedef {{ ok: true } | { ok: false, gone: boolean, status: number | null, message: string }} SendResult
 * @typedef {{ send: (target: PushTarget, payload: string) => Promise<SendResult> }} PushSender
 */

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {PushSender | null}
 */
export function createWebPushSender(env = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const site = env.NEXT_PUBLIC_SITE_URL ?? '';
  const subject = env.VAPID_SUBJECT || (site.startsWith('https://') ? site : '');
  if (!publicKey || !privateKey || !subject) return null;
  const vapidDetails = { subject, publicKey, privateKey };
  return {
    async send(target, payload) {
      try {
        // TTL : le service garde le message un jour si le téléphone est éteint.
        await sendNotification(target, payload, {
          vapidDetails,
          TTL: 86_400,
          urgency: 'normal',
          timeout: 10_000,
        });
        return { ok: true };
      } catch (error) {
        const status =
          error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number'
            ? error.statusCode
            : null;
        return {
          ok: false,
          // 404 et 410 : l'abonnement n'existe plus (application désinstallée, permission retirée).
          gone: status === 404 || status === 410,
          status,
          message: error instanceof Error ? error.message.slice(0, 200) : 'push failed',
        };
      }
    },
  };
}
