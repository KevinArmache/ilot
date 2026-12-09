import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auth } from './auth.js';
import { prisma } from './prisma.js';
import { canAccessAdmin } from './access.js';
import { lastSmsTo } from './sms.js';

// Connexion Better Auth contre la branche Neon development (`pnpm test:integration`).
// Chaque test crée ses propres comptes (numéros et e-mails aléatoires) et les supprime à la fin.

/** @type {string[]} */
const createdUserIds = [];
/** @type {string[]} */
const usedPhones = [];

/** Numéro de test aléatoire (indicatif RDC, plage 99 non attribuée aux joueurs réels). */
function randomPhone() {
  const phone = `+24399${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
  usedPhones.push(phone);
  return phone;
}

/**
 * Transforme les en-têtes Set-Cookie d'une réponse en en-tête Cookie de requête.
 *
 * @param {Headers} responseHeaders
 * @returns {Headers}
 */
function cookieHeaders(responseHeaders) {
  const cookie = responseHeaders
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  return new Headers({ cookie });
}

beforeAll(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterAll(async () => {
  if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  // Codes non consommés (par exemple après un mauvais code)
  await prisma.verification.deleteMany({
    where: { identifier: { in: usedPhones.map((phone) => `phone-number-otp-${phone}`) } },
  });
  await prisma.$disconnect();
  vi.restoreAllMocks();
});

describe('connexion d’un joueur par téléphone', () => {
  it('envoie un code, le vérifie, crée le compte (rôle user) et ouvre une session', async () => {
    const phoneNumber = randomPhone();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber } });

    const code = lastSmsTo(phoneNumber)?.body.match(/\d{6}/)?.[0];
    expect(code).toMatch(/^\d{6}$/);

    const { headers, response } = await auth.api.verifyPhoneNumber({
      body: { phoneNumber, code: /** @type {string} */ (code) },
      returnHeaders: true,
    });
    expect(response.status).toBe(true);
    const user = /** @type {any} */ (response.user);
    createdUserIds.push(user.id);
    expect(user.phoneNumber).toBe(phoneNumber);
    expect(user.phoneNumberVerified).toBe(true);
    expect(user.role).toBe('user');

    const session = await auth.api.getSession({ headers: cookieHeaders(headers) });
    expect(session?.user.id).toBe(user.id);
    // Un joueur n'ouvre jamais le panel
    expect(canAccessAdmin(session?.user)).toBe(false);
  });

  it('refuse un mauvais code', async () => {
    const phoneNumber = randomPhone();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber } });
    await expect(auth.api.verifyPhoneNumber({ body: { phoneNumber, code: '000000' } })).rejects.toThrow();
    const user = await prisma.user.findUnique({ where: { phoneNumber } });
    expect(user).toBeNull();
  });

  it('refuse un numéro qui n’est pas au format international', async () => {
    await expect(auth.api.sendPhoneNumberOTP({ body: { phoneNumber: '0812345678' } })).rejects.toThrow();
  });
});

describe('connexion d’un administrateur', () => {
  const email = `admin-${randomUUID()}@test.ilot.invalid`;
  const password = `Test-${randomUUID()}`;

  beforeAll(async () => {
    const { user } = await auth.api.createUser({ body: { email, password, name: 'Test admin', role: 'admin' } });
    createdUserIds.push(user.id);
  });

  it('ouvre une session avec le rôle admin', async () => {
    const { headers } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
    const session = await auth.api.getSession({ headers: cookieHeaders(headers) });
    expect(session?.user.email).toBe(email);
    expect(canAccessAdmin(session?.user)).toBe(true);
  });

  it('refuse un mauvais mot de passe', async () => {
    await expect(auth.api.signInEmail({ body: { email, password: 'wrong-password-123' } })).rejects.toThrow();
  });

  it('ne permet aucune inscription par e-mail', async () => {
    const response = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: `x-${randomUUID()}@test.ilot.invalid`, password: password, name: 'x' }),
      }),
    );
    expect(response.status).toBe(404);
  });
});
