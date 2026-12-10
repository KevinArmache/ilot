import 'server-only';
import { randomInt } from 'node:crypto';
import { cache } from 'react';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { hashPin } from './pin.js';
import { recordAudit } from './audit.js';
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
      cityId: true,
      pseudonym: true,
      leaderboardPublic: true,
      leaderboardShowCity: true,
      country: { select: { code: true, timeZone: true, dialCode: true, currencyCode: true } },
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
