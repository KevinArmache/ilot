import { z } from 'zod';

// Variables d'environnement du serveur, validées au démarrage de Next.js
// (src/instrumentation.js). Module pur : pas de 'server-only' ni d'alias '@/',
// pour rester utilisable par les tests et les scripts.

/**
 * Variable facultative : une valeur vide (copiée de .env.example) compte comme absente.
 *
 * @template {z.ZodType} T
 * @param {T} schema
 */
const optional = (schema) => z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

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
  // Secret mêlé au hachage des codes PIN : sans lui, une copie de la base ne suffit pas
  // pour retrouver un code à 4 chiffres.
  PIN_PEPPER: z.string().min(32, 'PIN_PEPPER doit contenir au moins 32 caractères'),
  // Envoi des e-mails par Nodemailer, sur le serveur SMTP de la boîte d'envoi (facultatif en
  // développement : console). 465 = TLS dès la connexion, 587 (par défaut) = STARTTLS.
  SMTP_HOST: optional(z.string().regex(/^[A-Za-z0-9.-]+$/, 'SMTP_HOST : nom du serveur SMTP, sans protocole')),
  SMTP_PORT: optional(z.coerce.number().int().min(1).max(65_535)),
  SMTP_USER: optional(z.string().min(1)),
  SMTP_PASSWORD: optional(z.string().min(1)),
  EMAIL_FROM: optional(z.string().min(3)),
  // Paiements : `saspay` (argent réel) ou `test` (simulation réservée aux parcours
  // automatiques, refusée sur la production Vercel). Vide : paiements fermés.
  PAYMENT_PROVIDER: optional(z.enum(['saspay', 'test'])),
  PAYMENTS_TEST_SECRET: optional(z.string().min(32, 'PAYMENTS_TEST_SECRET doit contenir au moins 32 caractères')),
  // SasPay (https://docs.saspay.me) : clé secrète du tableau de bord (sk_live_… ou sk_test_…)
  // et API visée. Sert aux taux de change chaque jour et aux paiements.
  SASPAY_ENV: optional(z.enum(['live', 'sandbox'])),
  SASPAY_API_KEY: optional(
    z
      .string()
      .regex(/^sk_(live|test)_[A-Za-z0-9_-]{16,128}$/, 'SASPAY_API_KEY : clé secrète SasPay (sk_live_… ou sk_test_…)'),
  ),
  // Secret de signature du webhook SasPay (affiché une seule fois à sa création). Sans lui, aucune
  // notification n'est appliquée et le statut des paiements vient des vérifications auprès de SasPay.
  SASPAY_WEBHOOK_SECRET: optional(z.string().min(16, 'SASPAY_WEBHOOK_SECRET doit contenir au moins 16 caractères')),
  // Retraits par SasPay, ouverts par défaut ; `off` les ferme (SasPay exige l'adresse IP du
  // serveur sur sa liste blanche).
  SASPAY_PAYOUTS: optional(z.enum(['on', 'off'])),
  // Secret envoyé par Vercel Cron à /api/cron/* (en-tête Authorization: Bearer).
  CRON_SECRET: optional(z.string().min(32, 'CRON_SECRET doit contenir au moins 32 caractères')),
  // Notifications push (Web Push) : paire de clés VAPID (`web-push generate-vapid-keys`).
  VAPID_PUBLIC_KEY: optional(
    z.string().regex(/^[A-Za-z0-9_-]{80,100}$/, 'VAPID_PUBLIC_KEY : clé publique VAPID (base64url)'),
  ),
  VAPID_PRIVATE_KEY: optional(
    z.string().regex(/^[A-Za-z0-9_-]{40,50}$/, 'VAPID_PRIVATE_KEY : clé privée VAPID (base64url)'),
  ),
  // Contact du serveur d'envoi (mailto: ou https:) ; par défaut l'URL du site si elle est en https.
  VAPID_SUBJECT: optional(z.string().regex(/^(mailto:|https:\/\/)/, 'VAPID_SUBJECT commence par mailto: ou https://')),
  // Portes d'installation et de notifications (section 6.1). Toujours actives sur la production
  // Vercel ; `off` pour le développement sur ordinateur et les tests de bout en bout.
  PWA_GATES: optional(z.enum(['on', 'off'])),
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
