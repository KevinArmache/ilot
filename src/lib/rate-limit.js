import 'server-only';
import { Ratelimit } from '@upstash/ratelimit';
import { getRedis } from '@/lib/redis';

// Limitation de débit sur Upstash, pour ce que Better Auth ne couvre pas : ses limites
// ne s'appliquent qu'aux requêtes HTTP de /api/auth, pas aux appels serveur `auth.api.*`
// faits depuis une server action (connexion au panel, par exemple).
//
// Coût sur l'offre gratuite : fenêtre fixe, 2 à 3 commandes par vérification. Un identifiant
// déjà bloqué est refusé en mémoire (ephemeralCache) sans appeler Redis tant que la
// fonction reste chaude, et les statistiques Upstash sont désactivées.

/** @satisfies {Record<string, { tokens: number, window: import('@upstash/ratelimit').Duration }>} */
export const RATE_LIMITS = {
  // 5 essais par minute et par adresse IP.
  adminSignInIp: { tokens: 5, window: '1 m' },
  // 10 essais par quart d'heure sur un même e-mail, quelle que soit l'adresse IP.
  adminSignInEmail: { tokens: 10, window: '15 m' },
  // Joueurs : mêmes limites pour la connexion, plus serrées pour ce qui envoie un e-mail.
  signInIp: { tokens: 10, window: '1 m' },
  signInEmail: { tokens: 10, window: '15 m' },
  signUpIp: { tokens: 5, window: '10 m' },
  passwordResetIp: { tokens: 5, window: '10 m' },
  passwordResetEmail: { tokens: 3, window: '1 h' },
  // Premier réglage (hachage du code PIN, coûteux) : quelques envois par minute.
  onboardingUser: { tokens: 5, window: '1 m' },
  // Dépôts et retraits : chaque envoi appelle le fournisseur de paiement.
  paymentUser: { tokens: 10, window: '1 m' },
  // Statut d'un paiement en attente demandé au fournisseur (la page interroge toutes les 4 s).
  paymentCheck: { tokens: 6, window: '1 m' },
  // Coffre-fort : blocages, déblocages d'urgence et annulations.
  vaultUser: { tokens: 10, window: '1 m' },
  // Placer et déplacer les éléments de l'île.
  islandUser: { tokens: 60, window: '1 m' },
  // Achats dans la boutique (code PIN demandé).
  shopUser: { tokens: 10, window: '1 m' },
  // Lecture des classements (changement d'onglet ou de filtre).
  leaderboardUser: { tokens: 60, window: '1 m' },
  // Compte : pseudonyme, monnaie d'affichage, accord pour les classements, liens et liste d'amis.
  accountUser: { tokens: 20, window: '1 m' },
  // Abonnement aux notifications d'un appareil.
  pushUser: { tokens: 10, window: '1 m' },
  // Mesure des portes de la PWA (visiteurs anonymes).
  gateIp: { tokens: 30, window: '10 m' },
};

/** @typedef {keyof typeof RATE_LIMITS} RateLimitRule */
/** @typedef {{ limit: (identifier: string) => Promise<{ success: boolean, reason?: string }> }} Limiter */

/** @type {Map<RateLimitRule, Ratelimit>} */
const limiters = new Map();

/**
 * @param {RateLimitRule} rule
 * @returns {Ratelimit}
 */
function getLimiter(rule) {
  let limiter = limiters.get(rule);
  if (!limiter) {
    const { tokens, window } = RATE_LIMITS[rule];
    limiter = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.fixedWindow(tokens, window),
      prefix: `ilot:rl:${rule}`,
      analytics: false,
      timeout: 3000,
    });
    limiters.set(rule, limiter);
  }
  return limiter;
}

/**
 * Consomme un essai. Refuse aussi quand Redis ne répond pas : la bibliothèque laisse
 * passer après son délai d'attente, ce qui ouvrirait la porte aux essais en rafale.
 *
 * @param {Limiter} limiter
 * @param {string} identifier
 * @returns {Promise<boolean>} true si la requête peut continuer
 */
export async function isAllowed(limiter, identifier) {
  try {
    const { success, reason } = await limiter.limit(identifier);
    return success && reason !== 'timeout';
  } catch (error) {
    console.error(`[rate-limit] Redis indisponible : ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

/**
 * @param {RateLimitRule} rule
 * @param {string} identifier
 * @returns {Promise<boolean>}
 */
export function consumeRateLimit(rule, identifier) {
  return isAllowed(getLimiter(rule), identifier);
}
