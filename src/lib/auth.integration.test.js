import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auth } from './auth.js';
import { prisma } from './prisma.js';
import { canAccessAdmin } from './access.js';
import { lastEmailTo } from './email.js';

// Authentification Better Auth contre la base Neon du .env (`pnpm test:integration`).
// Chaque test crée ses propres comptes (adresses aléatoires en .invalid, domaine réservé
// qui ne reçoit jamais de courrier) et les supprime à la fin.

const ORIGIN = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

/** @type {string[]} */
const usedEmails = [];

function randomEmail() {
  const email = `player-${randomUUID()}@test.ilot.invalid`;
  usedEmails.push(email);
  return email;
}

const randomPassword = () => `Test-${randomUUID()}`;

// Adresse IP aléatoire dans 198.18.0.0/15, plage réservée aux tests de réseau : chaque appel a
// son propre compteur de limitation de débit, et ces compteurs sont supprimés à la fin.
const TEST_IP_PREFIX = '198.18.';
const randomTestIp = () => `${TEST_IP_PREFIX}${randomInt(0, 256)}.${randomInt(1, 255)}`;

/**
 * Appelle une route Better Auth comme le ferait le navigateur (limites de débit et contrôle d'origine compris).
 *
 * @param {string} path chemin sous /api/auth
 * @param {{ method?: string, body?: unknown, headers?: Record<string, string> }} [init]
 */
function callAuth(path, { method = 'POST', body, headers = {} } = {}) {
  const url = path.startsWith('http') ? path : `${ORIGIN}/api/auth${path}`;
  return auth.handler(
    new Request(url, {
      method,
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': randomTestIp(), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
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

/** @param {string} email */
function lastLinkTo(email) {
  const link = lastEmailTo(email)?.text.match(/https?:\/\/\S+/)?.[0];
  expect(link).toBeTruthy();
  return /** @type {string} */ (link);
}

/**
 * Inscrit un joueur et renvoie son lien de confirmation.
 *
 * @param {string} email
 * @param {string} password
 */
async function signUp(email, password) {
  const response = await callAuth('/sign-up/email', { body: { email, password, name: 'Joueur test' } });
  expect(response.status).toBe(200);
  return response;
}

beforeAll(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterAll(async () => {
  const users = await prisma.user.findMany({ where: { email: { in: usedEmails } }, select: { id: true } });
  const ids = users.map((user) => user.id);
  if (ids.length) {
    // Jetons de nouveau mot de passe non consommés (la table n'a pas de clé étrangère vers user)
    await prisma.verification.deleteMany({ where: { value: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: TEST_IP_PREFIX } } });
  await prisma.$disconnect();
  vi.restoreAllMocks();
});

describe('inscription d’un joueur', () => {
  it('crée un compte user sans session, puis ouvre la session quand l’adresse est confirmée', async () => {
    const email = randomEmail();
    const password = randomPassword();
    const response = await signUp(email, password);
    expect(response.headers.getSetCookie().some((line) => line.includes('session_token'))).toBe(false);

    const created = await prisma.user.findUnique({ where: { email } });
    expect(created).toMatchObject({ role: 'user', emailVerified: false });

    // Pas de connexion avant confirmation
    await expect(auth.api.signInEmail({ body: { email, password } })).rejects.toThrow();

    const verify = await callAuth(lastLinkTo(email), { method: 'GET' });
    expect([200, 302]).toContain(verify.status);
    const session = await auth.api.getSession({ headers: cookieHeaders(verify.headers) });
    expect(session?.user.email).toBe(email);
    expect(session?.user.emailVerified).toBe(true);
    // Un joueur n'ouvre jamais le panel
    expect(canAccessAdmin(session?.user)).toBe(false);
  });

  it('répond pareil pour une adresse déjà prise, sans créer de second compte', async () => {
    const email = randomEmail();
    const first = await (await signUp(email, randomPassword())).json();
    const second = await (await signUp(email, randomPassword())).json();
    expect(Object.keys(second).sort()).toEqual(Object.keys(first).sort());
    expect(second.token).toBeNull();
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it('refuse une inscription qui tente de choisir son rôle', async () => {
    const email = randomEmail();
    const response = await callAuth('/sign-up/email', {
      body: { email, password: randomPassword(), name: 'Pirate', role: 'admin' },
    });
    expect(response.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });

  it('refuse un mot de passe trop court', async () => {
    const response = await callAuth('/sign-up/email', {
      body: { email: randomEmail(), password: 'court', name: 'Joueur test' },
    });
    expect(response.status).toBe(400);
  });
});

describe('nouveau mot de passe', () => {
  it('envoie un lien, change le mot de passe et ferme les anciennes sessions', async () => {
    const email = randomEmail();
    const oldPassword = randomPassword();
    await signUp(email, oldPassword);
    const verify = await callAuth(lastLinkTo(email), { method: 'GET' });
    const oldSession = cookieHeaders(verify.headers);
    expect(await auth.api.getSession({ headers: oldSession })).not.toBeNull();

    const request = await callAuth('/request-password-reset', { body: { email, redirectTo: `${ORIGIN}/` } });
    expect(request.status).toBe(200);
    const token = lastLinkTo(email).match(/reset-password\/([^?]+)/)?.[1];
    expect(token).toBeTruthy();

    const newPassword = randomPassword();
    await auth.api.resetPassword({ body: { newPassword, token: /** @type {string} */ (token) } });

    expect(await auth.api.getSession({ headers: oldSession })).toBeNull();
    await expect(auth.api.signInEmail({ body: { email, password: oldPassword } })).rejects.toThrow();
    const { headers } = await auth.api.signInEmail({ body: { email, password: newPassword }, returnHeaders: true });
    expect((await auth.api.getSession({ headers: cookieHeaders(headers) }))?.user.email).toBe(email);
  });
});

describe('connexion d’un administrateur', () => {
  const email = `admin-${randomUUID()}@test.ilot.invalid`;
  const password = randomPassword();
  usedEmails.push(email);

  beforeAll(async () => {
    await auth.api.createUser({
      body: { email, password, name: 'Test admin', role: 'admin', data: { emailVerified: true } },
    });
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
});
