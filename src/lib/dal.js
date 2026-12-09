import 'server-only';

import { cache } from 'react';
import { headers } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import { auth } from './auth.js';
import { canAccessAdmin } from './access.js';
import { getPlayerProfile } from './player.js';

// Data Access Layer : seule source de vérité pour l'authentification et les droits.
// À appeler dans chaque page, chaque Server Action et chaque route qui en ont besoin.
// Le proxy (src/proxy.js) n'est qu'un premier filtre, jamais la seule protection.

/** Session de la requête en cours (une seule lecture par rendu). */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/**
 * Exige un joueur connecté, sinon renvoie vers la connexion.
 */
export async function requirePlayer() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return session;
}

/**
 * Exige un joueur connecté qui a fait son premier réglage, sinon renvoie vers ce réglage.
 */
export async function requireProfile() {
  const session = await requirePlayer();
  const profile = await getPlayerProfile(session.user.id);
  if (!profile) redirect('/onboarding');
  return { session, profile };
}

/**
 * Exige un administrateur : sans session, renvoie vers la connexion du panel ;
 * avec une session sans le rôle admin, répond 403.
 */
export async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect('/admin/sign-in');
  if (!canAccessAdmin(session.user)) forbidden();
  return session;
}
