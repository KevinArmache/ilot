// Portes d'installation et de notifications (D9, section 6.1), sur téléphone et tablette.
// Toujours actives sur la production Vercel ; PWA_GATES=off les coupe en développement et pour
// les tests de bout en bout.

/** Événements mesurés aux portes (abandons, section 9.7). */
export const GATE_EVENTS = /** @type {const} */ ([
  'install_shown',
  'installed',
  'notifications_shown',
  'notifications_granted',
  'notifications_denied',
]);

/** @typedef {(typeof GATE_EVENTS)[number]} GateEventName */

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function gatesEnabled(env = process.env) {
  if (env.VERCEL_ENV === 'production') return true;
  return env.PWA_GATES !== 'off';
}

let warnedMissingKey = false;

/**
 * Clé publique VAPID donnée aux navigateurs. Absente, la porte des notifications est sautée
 * (personne ne reste bloqué) et l'oubli est signalé une fois dans les journaux.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function notificationPublicKey(env = process.env) {
  const key = env.VAPID_PUBLIC_KEY || null;
  if (!key && !warnedMissingKey) {
    warnedMissingKey = true;
    console.error('[pwa] VAPID_PUBLIC_KEY is missing: the notification gate is skipped');
  }
  return key;
}
