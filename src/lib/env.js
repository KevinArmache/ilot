import { z } from 'zod';

// Variables d'environnement du serveur, validées au démarrage de Next.js
// (src/instrumentation.js). Module pur : pas de 'server-only' ni d'alias '@/',
// pour rester utilisable par les tests et les scripts.

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().startsWith('postgres', 'DATABASE_URL doit être une URL PostgreSQL (Neon, hôte -pooler)'),
  DIRECT_URL: z
    .string()
    .startsWith('postgres', 'DIRECT_URL doit être une URL PostgreSQL (Neon, sans -pooler)')
    .optional(),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET doit contenir au moins 32 caractères'),
  BETTER_AUTH_URL: z.url(),
  NEXT_PUBLIC_SITE_URL: z.url(),
  // Upstash Redis, API REST (limitation de débit, cache court).
  UPSTASH_REDIS_REST_URL: z.url({
    protocol: /^https$/,
    error: 'UPSTASH_REDIS_REST_URL doit être l’URL https:// de la base Upstash',
  }),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1, 'UPSTASH_REDIS_REST_TOKEN est manquant'),
});

/** @typedef {z.infer<typeof serverEnvSchema>} ServerEnv */

/**
 * Valide un ensemble de variables avec un schéma Zod.
 * Lève une erreur lisible qui liste toutes les variables invalides ou manquantes.
 *
 * @template {z.ZodType} S
 * @param {S} schema
 * @param {Record<string, string | undefined>} source
 * @returns {z.infer<S>}
 */
export function parseEnv(schema, source) {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Variables d'environnement invalides :\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/**
 * @param {Record<string, string | undefined>} [source]
 * @returns {ServerEnv}
 */
export function parseServerEnv(source = process.env) {
  return parseEnv(serverEnvSchema, source);
}
