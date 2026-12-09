// Outils de lecture des en-têtes de requête (module pur, testé sans serveur).

/**
 * Adresse IP du client. Sur Vercel, `x-forwarded-for` est réécrit par la plateforme
 * et ne peut pas être falsifié ; en local il est souvent absent.
 *
 * @param {Pick<Headers, 'get'>} headers
 * @returns {string}
 */
export function clientIp(headers) {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return headers.get('x-real-ip')?.trim() || 'unknown';
}
