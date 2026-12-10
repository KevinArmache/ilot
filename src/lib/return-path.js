// Adresse de retour après la connexion (`?next=`) : seulement un lien d'ami de ce site,
// jamais une adresse libre (pas de redirection ouverte vers un autre site).

const ALLOWED = /^\/friends\/[A-Za-z0-9_-]{43}$/;

/**
 * @param {unknown} value
 * @returns {string | null} le chemin s'il est permis, sinon null
 */
export function safeReturnPath(value) {
  return typeof value === 'string' && ALLOWED.test(value) ? value : null;
}
