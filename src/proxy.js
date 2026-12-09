import { NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

// Proxy (le « middleware » de Next.js 16) : premier filtre, optimiste.
// /admin : sans cookie de session, redirection vers la connexion du panel.
// La vraie vérification (session valide + rôle admin, sinon 403) est faite
// côté serveur par requireAdmin (src/lib/dal.js) dans chaque page et action.
const ADMIN_SIGN_IN = '/admin/sign-in';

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
    return NextResponse.redirect(new URL(ADMIN_SIGN_IN, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin', '/admin/:path*'],
};
