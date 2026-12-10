import { NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

// Proxy (le « middleware » de Next.js 16) : premier filtre, optimiste.
// Sans cookie de session : /admin renvoie vers la connexion du panel, l'espace joueur
// (île, premier réglage, dépôt, retrait, paiements, coffre-fort, aide, compte, accord pour les
// classements) vers la connexion des joueurs. Un lien d'ami (/friends/…) s'ouvre sans session.
// La vraie vérification (session valide, rôle, profil) est faite côté serveur par
// src/lib/dal.js dans chaque page et chaque action.
const ADMIN_SIGN_IN = '/admin/sign-in';
const PLAYER_SIGN_IN = '/sign-in';

// Même préfixe que `advanced.cookiePrefix` dans src/lib/auth.js (non importé ici pour
// ne pas charger Prisma dans le proxy).
const AUTH_COOKIE_PREFIX = 'ilot';

/** @param {import('next/server').NextRequest} request */
export function proxy(request) {
  const { pathname } = request.nextUrl;
  if (pathname === ADMIN_SIGN_IN || pathname.startsWith(`${ADMIN_SIGN_IN}/`)) {
    return NextResponse.next();
  }
  if (!getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX })) {
    const signIn = pathname === '/admin' || pathname.startsWith('/admin/') ? ADMIN_SIGN_IN : PLAYER_SIGN_IN;
    return NextResponse.redirect(new URL(signIn, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/admin',
    '/admin/:path*',
    '/island',
    '/island/:path*',
    '/onboarding',
    '/deposit',
    '/withdraw',
    '/payments/:path*',
    '/vault',
    '/help',
    '/help/:path*',
    '/account',
    '/leaderboards/:path*',
  ],
};
