import 'server-only';
import { Redis } from '@upstash/redis';

// Client Upstash Redis. Il passe par l'API REST (HTTPS) : pas de connexion
// permanente à garder ouverte, ce qui convient aux fonctions Vercel.
// Offre gratuite : 500 000 commandes par mois et 250 Mo. Chaque appel compte,
// donc Redis sert seulement à la limitation de débit et à du cache court ;
// l'argent et les données durables restent dans Neon.

/** @type {Redis | undefined} */
let client;

/** Instance unique, créée au premier usage (le build n'en a pas besoin). */
export function getRedis() {
  client ??= Redis.fromEnv();
  return client;
}
