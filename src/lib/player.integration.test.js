import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from './prisma.js';
import { hashPin } from './pin.js';
import { saveOnboarding } from './player.js';
import { PIN_LOCK_MINUTES, PIN_MAX_ATTEMPTS, verifyUserPin } from './player-pin.js';
import { getSetting } from './settings.js';
import { getRatedCurrencies } from './rates/service.js';
import { currencyMilestones, parseUsdAmounts } from './rates/derived.js';

// Pays, profil joueur, code PIN et journal d'audit contre la base Neon du .env
// (`pnpm test:integration`, après la migration *_countries_players).
// Le journal d'audit ne s'efface jamais : chaque test tourne dans une transaction ANNULÉE.

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @template T
 * @param {(tx: Tx, userId: string) => Promise<T>} run
 * @returns {Promise<T>}
 */
async function inRollback(run) {
  /** @type {T | undefined} */
  let result;
  try {
    await prisma.$transaction(
      async (tx) => {
        const userId = `test-${randomUUID()}`;
        await tx.user.create({
          data: { id: userId, name: '', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() },
        });
        result = await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return /** @type {T} */ (result);
}

const PEPPER = process.env.PIN_PEPPER ?? '';

/** @type {import('./onboarding.js').OnboardingInput} */
const input = {
  countryCode: 'CD',
  currencyCode: 'CDF',
  locale: 'fr',
  legalName: 'Awa Mbuyi',
  mobileMoneyNumber: '+243812345678',
  pin: '2580',
};

/**
 * Vérifie qu'une instruction échoue dans un point de sauvegarde, sans casser la transaction.
 *
 * @param {Tx} tx
 * @param {() => Promise<unknown>} statement
 * @returns {Promise<string>} message d'erreur de la base
 */
async function failsInSavepoint(tx, statement) {
  await tx.$executeRawUnsafe('SAVEPOINT expect_failure');
  try {
    await statement();
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT expect_failure');
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('statement should have failed');
}

describe('pays et monnaies', () => {
  it('les pays existent avec leur monnaie ; ceux qui ont un opérateur de dépôt sont ouverts', async () => {
    const countries = await prisma.country.findMany({
      select: {
        code: true,
        currencyCode: true,
        isOpen: true,
        networks: { where: { payinAvailable: true }, select: { code: true } },
      },
    });
    const byCode = Object.fromEntries(countries.map((country) => [country.code, country]));
    expect(byCode.CD).toMatchObject({ currencyCode: 'CDF' });
    expect(byCode.CI).toMatchObject({ currencyCode: 'XOF' });
    expect(byCode.CM).toMatchObject({ currencyCode: 'XAF' });
    expect(byCode.GH).toMatchObject({ currencyCode: 'GHS', isOpen: true });
    expect(byCode.CD.isOpen && byCode.CI.isOpen && byCode.CM.isOpen).toBe(true);
    // Le Nigeria n'a que le virement bancaire, non proposé : il reste fermé.
    expect(byCode.NG?.isOpen).toBe(false);
    expect(countries.filter((country) => country.isOpen).length).toBeGreaterThanOrEqual(20);
    for (const country of countries) expect(country.isOpen).toBe(country.networks.length > 0);
    // Paliers : 5 $ et 50 $ dans chaque monnaie, au taux en vigueur.
    const usd = parseUsdAmounts(await getSetting('amounts.usd'));
    const rated = await getRatedCurrencies();
    const currencies = await prisma.currency.findMany({
      select: { code: true, smallMilestone: true, bigMilestone: true },
    });
    expect(currencies.length).toBeGreaterThanOrEqual(15);
    for (const currency of currencies) {
      const unit = rated.get(currency.code);
      expect(unit, currency.code).toBeDefined();
      expect({ code: currency.code, ...currencyMilestones(usd, /** @type {any} */ (unit)) }).toEqual({
        code: currency.code,
        smallMilestone: currency.smallMilestone,
        bigMilestone: currency.bigMilestone,
      });
    }
    expect(rated.get('USD')?.rate).toBe(1_000_000n);
  });
});

describe('premier réglage', () => {
  it('crée le profil, le nom, le code PIN haché et la ligne d’audit, une seule fois', async () => {
    await inRollback(async (tx, userId) => {
      const pinHash = await hashPin(input.pin, PEPPER);
      expect(await saveOnboarding(tx, userId, input, pinHash)).toEqual({ created: true });
      expect(await saveOnboarding(tx, userId, input, pinHash)).toEqual({ created: false });

      const profile = await tx.playerProfile.findUniqueOrThrow({ where: { userId } });
      expect(profile).toMatchObject({ countryCode: 'CD', currencyCode: 'CDF', kycLevel: 1 });
      expect((await tx.user.findUniqueOrThrow({ where: { id: userId } })).name).toBe('Awa Mbuyi');
      expect(await tx.island.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        currencyCode: 'CDF',
        record: 0n,
      });
      const pin = await tx.userPin.findUniqueOrThrow({ where: { userId } });
      expect(pin.hash).toMatch(/^scrypt\$/);
      expect(pin.hash).not.toContain(input.pin);
      const audit = await tx.auditLog.findMany({ where: { targetId: userId } });
      expect(audit.map((entry) => entry.action)).toEqual(['player.onboarded']);
      expect(JSON.stringify(audit[0].data)).not.toContain(input.pin);
    });
  });

  it('la base refuse une monnaie étrangère au pays (sauf le dollar)', async () => {
    await inRollback(async (tx, userId) => {
      const pinHash = await hashPin(input.pin, PEPPER);
      const message = await failsInSavepoint(tx, () =>
        saveOnboarding(tx, userId, { ...input, currencyCode: 'XOF' }, pinHash),
      );
      expect(message).toMatch(/currency/i);
      expect(await saveOnboarding(tx, userId, { ...input, currencyCode: 'USD' }, pinHash)).toEqual({ created: true });
    });
  });

  it('la base refuse un numéro d’un autre pays', async () => {
    await inRollback(async (tx, userId) => {
      const pinHash = await hashPin(input.pin, PEPPER);
      const message = await failsInSavepoint(tx, () =>
        saveOnboarding(tx, userId, { ...input, mobileMoneyNumber: '+2250701020304' }, pinHash),
      );
      expect(message).toMatch(/dial|number|indicatif/i);
    });
  });

  it('le journal d’audit ne se modifie pas et ne s’efface pas', async () => {
    await inRollback(async (tx, userId) => {
      await saveOnboarding(tx, userId, input, await hashPin(input.pin, PEPPER));
      const { id } = await tx.auditLog.findFirstOrThrow({ where: { targetId: userId } });
      await failsInSavepoint(tx, () => tx.auditLog.update({ where: { id }, data: { action: 'changed' } }));
      await failsInSavepoint(tx, () => tx.auditLog.delete({ where: { id } }));
    });
  });
});

describe('code PIN', () => {
  it(`bloque après ${PIN_MAX_ATTEMPTS} mauvais codes, puis débloque après ${PIN_LOCK_MINUTES} minutes`, async () => {
    await inRollback(async (tx, userId) => {
      await saveOnboarding(tx, userId, input, await hashPin(input.pin, PEPPER));
      const now = new Date();

      expect(await verifyUserPin(tx, userId, input.pin, { now })).toEqual({ ok: true });
      for (let attempt = 1; attempt < PIN_MAX_ATTEMPTS; attempt += 1) {
        expect(await verifyUserPin(tx, userId, '9999', { now })).toEqual({
          ok: false,
          reason: 'wrong',
          attemptsLeft: PIN_MAX_ATTEMPTS - attempt,
        });
      }
      const locked = await verifyUserPin(tx, userId, '9999', { now });
      expect(locked).toMatchObject({ ok: false, reason: 'locked' });
      // Même le bon code est refusé pendant le blocage.
      expect(await verifyUserPin(tx, userId, input.pin, { now })).toMatchObject({ ok: false, reason: 'locked' });
      expect((await tx.auditLog.findMany({ where: { targetId: userId, action: 'pin.locked' } })).length).toBe(1);

      const later = new Date(now.getTime() + (PIN_LOCK_MINUTES + 1) * 60_000);
      expect(await verifyUserPin(tx, userId, input.pin, { now: later })).toEqual({ ok: true });
      expect(await tx.userPin.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        failedAttempts: 0,
        lockedUntil: null,
      });
    });
  });

  it('un bon code remet le compteur à zéro', async () => {
    await inRollback(async (tx, userId) => {
      await saveOnboarding(tx, userId, input, await hashPin(input.pin, PEPPER));
      await verifyUserPin(tx, userId, '9999');
      await verifyUserPin(tx, userId, '9999');
      expect(await verifyUserPin(tx, userId, input.pin)).toEqual({ ok: true });
      expect(await verifyUserPin(tx, userId, '9999')).toMatchObject({ attemptsLeft: PIN_MAX_ATTEMPTS - 1 });
    });
  });

  it('sans code PIN enregistré, la vérification échoue', async () => {
    await inRollback(async (tx, userId) => {
      expect(await verifyUserPin(tx, userId, '2580')).toEqual({ ok: false, reason: 'missing' });
    });
  });
});
