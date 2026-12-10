import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { FEE_MODES } from '@/lib/rules/fees';
import { ITEM_KINDS } from '@/lib/island/placement';

// Réglages avec historique (table Setting). Un changement ajoute une ligne ; la valeur en
// vigueur à une date est la plus récente dont validFrom est passé. Une opération lit les
// réglages au moment où elle est créée et garde dans son journal le taux appliqué.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Db */

export const FEE_SETTING_KEYS = /** @type {const} */ ({
  depositBps: 'fees.deposit.rateBps',
  withdrawalBps: 'fees.withdrawal.rateBps',
  emergencyBps: 'fees.emergency.rateBps',
  mode: 'fees.mode',
});

const rateSchema = z.number().int().min(0).max(10_000);
const feeConfigSchema = z.object({
  depositBps: rateSchema,
  withdrawalBps: rateSchema,
  emergencyBps: rateSchema,
  mode: z.enum(FEE_MODES),
});
const houseLevelsSchema = z.array(z.string().min(1)).min(1);

/** @typedef {z.infer<typeof feeConfigSchema>} FeeConfig */

/**
 * Valeurs en vigueur à une date pour plusieurs clés (une seule requête).
 *
 * @param {readonly string[]} keys
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<Map<string, unknown>>}
 */
export async function getSettings(keys, { at = new Date(), db = prisma } = {}) {
  const rows = await db.setting.findMany({
    where: { key: { in: [...keys] }, validFrom: { lte: at } },
    orderBy: [{ validFrom: 'desc' }, { id: 'desc' }],
    select: { key: true, value: true },
  });
  /** @type {Map<string, unknown>} */
  const values = new Map();
  for (const row of rows) if (!values.has(row.key)) values.set(row.key, row.value);
  const missing = keys.filter((key) => !values.has(key));
  if (missing.length) throw new Error(`settings not defined: ${missing.join(', ')}`);
  return values;
}

/**
 * @param {string} key
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<unknown>}
 */
export async function getSetting(key, options) {
  return (await getSettings([key], options)).get(key);
}

/**
 * Taux (en points de base) et mode des frais en vigueur.
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<FeeConfig>}
 */
export async function getFeeConfig(options) {
  const values = await getSettings(Object.values(FEE_SETTING_KEYS), options);
  return feeConfigSchema.parse(
    Object.fromEntries(Object.entries(FEE_SETTING_KEYS).map(([field, key]) => [field, values.get(key)])),
  );
}

/**
 * Niveaux de la maison, du plus petit au plus grand.
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<string[]>}
 */
export async function getHouseLevels(options) {
  return houseLevelsSchema.parse(await getSetting('game.houseLevels', options));
}

const amountSchema = z
  .string()
  .regex(/^\d{1,18}$/)
  .transform((value) => BigInt(value));
const limitsSchema = z.record(
  z.string().regex(/^[A-Z]{3}$/),
  z.object({
    minDeposit: amountSchema,
    maxDeposit: amountSchema,
    minWithdrawal: amountSchema,
    maxWithdrawal: amountSchema,
  }),
);

/**
 * Plafonds par opération dans une monnaie (niveau KYC 1). Sans plafond pour la monnaie :
 * erreur, on ne laisse jamais passer un paiement sans limite.
 *
 * @param {string} currency
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<import('./payments/quote.js').PaymentLimits>}
 */
export async function getPaymentLimits(currency, options) {
  const limits = limitsSchema.parse(await getSetting('payments.limits', options))[currency];
  if (!limits) throw new Error(`payment limits not defined for ${currency}`);
  return limits;
}

/**
 * Délai laissé au joueur pour valider un dépôt sur son téléphone.
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<number>} minutes
 */
export async function getDepositExpiryMinutes(options) {
  return z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .parse(await getSetting('payments.depositExpiryMinutes', options));
}

/**
 * Ajoute une valeur à l'historique d'un réglage (le panel s'en servira en J9).
 *
 * @param {Db} db
 * @param {{ key: string, value: import('@prisma/client').Prisma.InputJsonValue, note?: string, createdById?: string | null, validFrom?: Date }} input
 */
export function addSetting(db, { key, value, note, createdById = null, validFrom = new Date() }) {
  return db.setting.create({ data: { key, value, note, createdById, validFrom }, select: { id: true } });
}

const vaultRulesSchema = z
  .object({
    minDays: z.number().int().min(1).max(36_500),
    maxDays: z.number().int().min(1).max(36_500),
    maxActiveLocks: z.number().int().min(1).max(1000),
  })
  .refine((rules) => rules.minDays <= rules.maxDays, 'minDays > maxDays');

/** @typedef {z.infer<typeof vaultRulesSchema>} VaultRules */

/**
 * Règles du coffre-fort : durée minimale et maximale d'un blocage (en jours du calendrier du
 * joueur), nombre de blocages actifs à la fois.
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<VaultRules>}
 */
export async function getVaultRules(options) {
  return vaultRulesSchema.parse(await getSetting('vault.lockRules', options));
}

/**
 * Délai avant l'exécution d'un déblocage d'urgence (annulable pendant ce temps).
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<number>} heures
 */
export async function getEmergencyDelayHours(options) {
  return z
    .number()
    .int()
    .min(0)
    .max(24 * 30)
    .parse(await getSetting('vault.emergencyDelayHours', options));
}

/**
 * Éléments gratuits que le joueur peut choisir à chaque petit palier (section 3.3).
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<import('@/lib/island/placement').ItemKind[]>}
 */
export async function getFreeItems(options) {
  return z
    .array(z.enum(ITEM_KINDS))
    .min(1)
    .parse(await getSetting('island.freeItems', options));
}

/**
 * Dépôt minimum, par monnaie, pour qu'une semaine compte dans la série de régularité (section 3.6).
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<Map<string, bigint>>}
 */
export async function getStreakMinDeposits(options) {
  const values = z
    .record(z.string().regex(/^[A-Z]{3}$/), amountSchema)
    .parse(await getSetting('leaderboards.streakMinDeposit', options));
  return new Map(Object.entries(values));
}

/**
 * Mots refusés dans les pseudonymes (en minuscules, sans accents).
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<string[]>}
 */
export async function getBlockedWords(options) {
  return z.array(z.string().regex(/^[a-z0-9_-]{2,30}$/)).parse(await getSetting('leaderboards.blockedWords', options));
}

/**
 * Amis : nombre maximum par joueur et durée de validité d'un lien.
 *
 * @param {{ at?: Date, db?: Db }} [options]
 * @returns {Promise<{ maxFriends: number, inviteHours: number }>}
 */
export async function getFriendRules(options) {
  const values = await getSettings(['friends.maxFriends', 'friends.inviteHours'], options);
  return {
    maxFriends: z.number().int().min(1).max(10_000).parse(values.get('friends.maxFriends')),
    inviteHours: z
      .number()
      .int()
      .min(1)
      .max(24 * 90)
      .parse(values.get('friends.inviteHours')),
  };
}
