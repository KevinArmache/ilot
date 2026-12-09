import { z } from 'zod';

// Variables d'environnement du serveur, validées au démarrage de Next.js
// (src/instrumentation.js) et du worker. Module pur : pas de 'server-only'
// ni d'alias '@/', pour rester utilisable par le worker et les tests.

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
  REDIS_URL: z.string().regex(/^rediss?:\/\//, 'REDIS_URL doit commencer par redis:// ou rediss://'),
});

export const workerEnvSchema = serverEnvSchema.pick({
  NODE_ENV: true,
  DATABASE_URL: true,
  REDIS_URL: true,
});

/** @typedef {z.infer<typeof serverEnvSchema>} ServerEnv */
/** @typedef {z.infer<typeof workerEnvSchema>} WorkerEnv */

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

/**
 * @param {Record<string, string | undefined>} [source]
 * @returns {WorkerEnv}
 */
export function parseWorkerEnv(source = process.env) {
  return parseEnv(workerEnvSchema, source);
}
