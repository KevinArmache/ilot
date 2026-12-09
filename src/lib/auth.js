import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { admin, twoFactor } from 'better-auth/plugins';
import { prisma } from './prisma.js';
import { ROLES } from './access.js';
import { sendAccountEmail } from './email.js';

// Authentification unique d'Îlot (une seule instance, une seule session), par e-mail et mot de passe.
// - Joueurs : inscription ouverte ; l'adresse doit être confirmée avant la première connexion.
// - Administrateurs : même formulaire côté Better Auth, mais aucun compte ne devient admin par
//   l'inscription (le rôle n'est pas modifiable par l'utilisateur). Le premier admin est créé avec
//   `pnpm auth:create-admin`, les suivants par un administrateur (plugin admin).
// - L'accès au panel dépend du rôle (`user` | `admin`), vérifié côté serveur (src/lib/dal.js).
// Pas d'import 'server-only' ni d'alias '@/' : ce module est aussi chargé par le CLI Better Auth.

export const AUTH_COOKIE_PREFIX = 'ilot';

const trustedOrigins = [process.env.BETTER_AUTH_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(
  /** @returns {origin is string} */ (origin) => Boolean(origin),
);

export const auth = betterAuth({
  appName: 'Îlot',
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  emailAndPassword: {
    enabled: true,
    // Pas de session tant que l'adresse n'est pas confirmée. Avec cette option, une inscription
    // sur une adresse déjà prise reçoit la même réponse qu'une nouvelle : on ne peut pas deviner
    // quelles adresses ont un compte.
    requireEmailVerification: true,
    autoSignIn: false,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 30,
    // Un nouveau mot de passe ferme toutes les sessions ouvertes (téléphone perdu ou volé).
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: ({ user, url }) => sendAccountEmail('resetPassword', user.email, url),
  },
  emailVerification: {
    sendOnSignUp: true,
    // Renvoie le lien si le joueur essaie de se connecter (bon mot de passe) sans avoir confirmé.
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: ({ user, url }) => sendAccountEmail('verifyEmail', user.email, url),
  },
  // Le changement d'adresse arrivera avec la page de profil, avec confirmation sur l'ancienne adresse.
  disabledPaths: ['/change-email'],
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    storage: 'database',
    window: 60,
    max: 60,
    customRules: {
      '/sign-up/email': { window: 600, max: 5 },
      '/sign-in/email': { window: 60, max: 5 },
      '/request-password-reset': { window: 600, max: 3 },
      '/send-verification-email': { window: 600, max: 3 },
      '/reset-password': { window: 600, max: 5 },
      '/two-factor/*': { window: 60, max: 5 },
    },
  },
  advanced: {
    cookiePrefix: AUTH_COOKIE_PREFIX,
  },
  trustedOrigins,
  plugins: [
    twoFactor({ issuer: 'Îlot' }),
    admin({ defaultRole: ROLES.USER, adminRoles: [ROLES.ADMIN] }),
    // nextCookies doit rester le dernier plugin (cookies posés depuis les Server Actions)
    nextCookies(),
  ],
});
