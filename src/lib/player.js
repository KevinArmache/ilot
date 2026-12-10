import 'server-only';
import { randomInt } from 'node:crypto';
import { cache } from 'react';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { hashPin } from './pin.js';
import { recordAudit } from './audit.js';
import { inTransaction } from './transaction.js';
import { generatePseudonym, pseudonymKey } from './leaderboards/pseudonym.js';

// Profil de jeu du joueur (rempli au premier réglage après l'inscription).

/** Profil du joueur avec son pays et sa monnaie, ou null (une lecture par rendu). */
export const getPlayerProfile = cache(async (/** @type {string} */ userId) =>
  prisma.playerProfile.findUnique({
    where: { userId },
    select: {
      userId: true,
      countryCode: true,
      currencyCode: true,
      locale: true,
      legalName: true,
      mobileMoneyNumber: true,
      networkCode: true,
      kycLevel: true,
      pseudonym: true,
      leaderboardPublic: true,
      country: { select: { code: true, timeZone: true, dialCode: true, currencyCode: true, keepsLeadingZero: true } },
      currency: { select: { code: true, symbol: true, decimals: true, smallMilestone: true, bigMilestone: true } },
    },
  }),
);

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * Enregistre le premier réglage : profil (niveau KYC 1), nom complet, code PIN haché,
 * journal d'audit. Sans effet si le profil existe déjà (double envoi du formulaire).
 *
 * @param {string} userId
 * @param {import('./onboarding.js').OnboardingInput} input
 * @param {{ headers?: Pick<Headers, 'get'> }} [options]
 * @returns {Promise<{ created: boolean }>}
 */
export async function completeOnboarding(userId, input, options = {}) {
  const pinHash = await hashPin(input.pin, process.env.PIN_PEPPER ?? '');
  try {
    return await prisma.$transaction((tx) => saveOnboarding(tx, userId, input, pinHash, options));
  } catch (error) {
    // Deux envois simultanés : le second bute sur la clé primaire du profil.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return { created: false };
    throw error;
  }
}

/**
 * Écriture du premier réglage dans une transaction fournie (utilisée seule par les tests,
 * dans une transaction annulée).
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {import('./onboarding.js').OnboardingInput} input
 * @param {string} pinHash résultat de hashPin
 * @param {{ headers?: Pick<Headers, 'get'> }} [options]
 * @returns {Promise<{ created: boolean }>}
 */
export async function saveOnboarding(tx, userId, input, pinHash, { headers } = {}) {
  const existing = await tx.playerProfile.findUnique({ where: { userId }, select: { userId: true } });
  if (existing) return { created: false };
  const pseudonym = await freePseudonym(tx);
  await tx.playerProfile.create({
    data: {
      pseudonym,
      pseudonymKey: pseudonymKey(pseudonym),
      userId,
      countryCode: input.countryCode,
      currencyCode: input.currencyCode,
      locale: input.locale,
      legalName: input.legalName,
      mobileMoneyNumber: input.mobileMoneyNumber,
      kycLevel: 1,
    },
  });
  // Nom laissé vide à l'inscription : le nom complet sert aux recherches du panel.
  await tx.user.update({ where: { id: userId }, data: { name: input.legalName }, select: { id: true } });
  // L'île naît avec sa graine (forme fixe) et un record à zéro.
  await tx.island.create({
    data: { userId, currencyCode: input.currencyCode, seed: randomInt(0, 2 ** 31 - 1) },
    select: { userId: true },
  });
  await tx.userPin.upsert({
    where: { userId },
    create: { userId, hash: pinHash },
    update: { hash: pinHash, failedAttempts: 0, lockedUntil: null },
  });
  await recordAudit(tx, {
    actorId: userId,
    action: 'player.onboarded',
    targetType: 'user',
    targetId: userId,
    data: { countryCode: input.countryCode, currencyCode: input.currencyCode, locale: input.locale, kycLevel: 1 },
    headers,
  });
  return { created: true };
}

export class ProfileDetailsError extends Error {
  /** @param {'no_profile' | 'name_locked'} code */
  constructor(code) {
    super(`profile details: ${code}`);
    this.name = 'ProfileDetailsError';
    this.code = code;
  }
}

/**
 * Numéro masqué pour le journal d'audit : indicatif et 2 derniers chiffres.
 *
 * @param {string} number
 */
function maskNumber(number) {
  return `${number.slice(0, 4)}…${number.slice(-2)}`;
}

/**
 * Nom complet et numéro mobile money corrigés par le joueur (code PIN vérifié avant). Le nom ne
 * change plus une fois l'identité vérifiée (niveau KYC 2). Les paiements déjà créés gardent le
 * numéro avec lequel ils sont partis.
 *
 * @param {{ userId: string, legalName: string, mobileMoneyNumber: string, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: import('./transaction.js').Db }} [options]
 * @returns {Promise<{ changed: ('legalName' | 'mobileMoneyNumber')[] }>}
 */
export async function updateProfileDetails({ userId, legalName, mobileMoneyNumber, headers }, { db = prisma } = {}) {
  return inTransaction(db, async (tx) => {
    const profile = await tx.playerProfile.findUnique({
      where: { userId },
      select: { legalName: true, mobileMoneyNumber: true, kycLevel: true },
    });
    if (!profile) throw new ProfileDetailsError('no_profile');
    /** @type {('legalName' | 'mobileMoneyNumber')[]} */
    const changed = [];
    if (legalName !== profile.legalName) {
      if (profile.kycLevel >= 2) throw new ProfileDetailsError('name_locked');
      changed.push('legalName');
    }
    if (mobileMoneyNumber !== profile.mobileMoneyNumber) changed.push('mobileMoneyNumber');
    if (!changed.length) return { changed };

    await tx.playerProfile.update({ where: { userId }, data: { legalName, mobileMoneyNumber }, select: { userId: true } });
    // Le nom complet sert aussi aux recherches du panel.
    if (changed.includes('legalName')) {
      await tx.user.update({ where: { id: userId }, data: { name: legalName }, select: { id: true } });
    }
    await recordAudit(tx, {
      actorId: userId,
      action: 'profile.updated',
      targetType: 'user',
      targetId: userId,
      data: {
        changed,
        ...(changed.includes('mobileMoneyNumber')
          ? { numberBefore: maskNumber(profile.mobileMoneyNumber), numberAfter: maskNumber(mobileMoneyNumber) }
          : {}),
      },
      headers,
    });
    return { changed };
  });
}

/**
 * Pseudonyme tiré au hasard et encore libre. Les joueurs n'apparaissent dans aucun classement
 * public sans leur accord (D14) ; ils peuvent le changer ensuite.
 *
 * @param {Tx} tx
 */
async function freePseudonym(tx) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const pseudonym = generatePseudonym(() => randomInt(0, 1_000_000) / 1_000_000);
    const taken = await tx.playerProfile.findUnique({
      where: { pseudonymKey: pseudonymKey(pseudonym) },
      select: { userId: true },
    });
    if (!taken) return pseudonym;
  }
  throw new Error('no free pseudonym after 8 attempts');
}
