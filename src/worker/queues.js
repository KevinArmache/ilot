// Files d'attente BullMQ partagées entre le worker et l'application (module pur).
// Les prochaines files (fins de blocage, déblocages d'urgence, notifications push,
// rapprochement quotidien, classements) s'ajouteront ici.

export const QUEUE_NAMES = Object.freeze({
  SYSTEM: 'system',
});

export const JOB_NAMES = Object.freeze({
  HEARTBEAT: 'heartbeat',
});

/** Fréquence du heartbeat (contrôle que Redis et la base répondent). */
export const HEARTBEAT_EVERY_MS = 60_000;

/** Préfixe des clés Redis, pour ne jamais mélanger Îlot avec d'autres données. */
export const QUEUE_PREFIX = 'ilot';

/**
 * Options de connexion BullMQ à partir de REDIS_URL (redis:// ou rediss://).
 *
 * @param {string} redisUrl
 * @returns {{ url: string }}
 */
export function redisConnection(redisUrl) {
  return { url: redisUrl };
}
