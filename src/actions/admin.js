'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { APIError } from 'better-auth/api';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessAdmin } from '@/lib/access';
import { consumeRateLimit } from '@/lib/rate-limit';
import { clientIp } from '@/lib/request';
import { loadTranslations } from '@/i18n/translations';

const signInSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});

/**
 * Connexion au panel (e-mail + mot de passe).
 * Le rôle est vérifié AVANT d'ouvrir une session : un compte `user` n'obtient jamais de
 * session par ce formulaire, et reçoit la même erreur qu'un mauvais mot de passe.
 *
 * @param {{ error?: string } | null} _previousState
 * @param {FormData} formData
 * @returns {Promise<{ error: string }>}
 */
export async function signInAction(_previousState, formData) {
  const t = (await loadTranslations('fr')).admin.signIn;
  const parsed = signInSchema.safeParse({
    email: String(formData.get('email') ?? '')
      .trim()
      .toLowerCase(),
    password: String(formData.get('password') ?? ''),
  });
  if (!parsed.success) return { error: t.errors.invalid };

  // Limite les essais avant toute requête à la base (les limites de Better Auth
  // ne s'appliquent pas aux appels serveur comme celui-ci).
  const requestHeaders = await headers();
  const allowed =
    (await consumeRateLimit('adminSignInIp', clientIp(requestHeaders))) &&
    (await consumeRateLimit('adminSignInEmail', parsed.data.email));
  if (!allowed) return { error: t.errors.tooManyAttempts };

  const account = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { role: true, banned: true },
  });
  if (!canAccessAdmin(account)) return { error: t.errors.invalid };

  let result;
  try {
    result = await auth.api.signInEmail({ body: parsed.data, headers: requestHeaders });
  } catch (error) {
    if (error instanceof APIError) return { error: t.errors.invalid };
    throw error;
  }
  // La double authentification obligatoire des administrateurs arrive avec le panel complet (J9).
  if (result && 'twoFactorRedirect' in result && result.twoFactorRedirect) {
    return { error: t.errors.twoFactorUnavailable };
  }
  redirect('/admin');
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect('/admin/sign-in');
}
