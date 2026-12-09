import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { admin, phoneNumber, twoFactor } from 'better-auth/plugins';
import { prisma } from './prisma.js';
import { ROLES } from './access.js';
import { isE164, placeholderEmailForPhone } from './phone.js';
import { sendOtpSms } from './sms.js';

// Authentification unique d'Îlot (une seule instance, une seule session).
// - Joueurs : numéro de téléphone + code à usage unique (plugin phoneNumber), sans mot de passe.
// - Administrateurs : e-mail + mot de passe, inscription fermée ; le premier compte est créé
//   avec `pnpm auth:create-admin`, les suivants par un administrateur (plugin admin).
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
    disableSignUp: true,
    autoSignIn: false,
    minPasswordLength: 12,
  },
  // Routes fermées : inscription par e-mail, mot de passe par téléphone (les joueurs n'en ont pas),
  // réinitialisations par e-mail ou SMS (aucun envoi d'e-mail n'est branché), changement d'e-mail.
  disabledPaths: [
    '/sign-up/email',
    '/sign-in/phone-number',
    '/phone-number/request-password-reset',
    '/phone-number/reset-password',
    '/request-password-reset',
    '/reset-password',
    '/change-email',
  ],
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
      '/phone-number/send-otp': { window: 60, max: 3 },
      '/phone-number/verify': { window: 60, max: 5 },
      '/sign-in/email': { window: 60, max: 5 },
      '/two-factor/*': { window: 60, max: 5 },
    },
  },
  advanced: {
    cookiePrefix: AUTH_COOKIE_PREFIX,
  },
  trustedOrigins,
  plugins: [
    phoneNumber({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      phoneNumberValidator: isE164,
      sendOTP: ({ phoneNumber: to, code }) => sendOtpSms(to, code),
      signUpOnVerification: {
        getTempEmail: placeholderEmailForPhone,
        getTempName: () => 'player',
      },
    }),
    twoFactor({ issuer: 'Îlot' }),
    admin({ defaultRole: ROLES.USER, adminRoles: [ROLES.ADMIN] }),
    // nextCookies doit rester le dernier plugin (cookies posés depuis les Server Actions)
    nextCookies(),
  ],
});
