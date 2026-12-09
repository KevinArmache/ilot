// Rôles et droits d'accès (module pur, testé).
// Deux rôles seulement : `user` (le jeu) et `admin` (tout le panel).
export const ROLES = Object.freeze({ USER: 'user', ADMIN: 'admin' });

/**
 * @typedef {object} SessionUserLike
 * @property {string | null} [role]
 * @property {boolean | null} [banned]
 */

/**
 * Un compte peut ouvrir le panel s'il a le rôle admin et n'est pas suspendu.
 *
 * @param {SessionUserLike | null | undefined} user
 * @returns {boolean}
 */
export function canAccessAdmin(user) {
  return Boolean(user && user.role === ROLES.ADMIN && !user.banned);
}
