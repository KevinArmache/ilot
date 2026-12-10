// Comptes du ledger (module pur).
//
// Convention de signe : le solde d'un compte est la somme de ses lignes, et chaque journal
// fait 0 par monnaie. Les comptes des joueurs et les revenus d'Îlot sont positifs. Les
// contreparties (`PARTNER_FLOAT` : l'argent gardé chez l'établissement agréé, `IN_TRANSIT` :
// les paiements en cours) sont négatives : elles sont le miroir de l'argent détenu.
// `FX_POSITION` : la position de change d'Îlot, par monnaie. Un dépôt payé en francs et crédité
// en dollars passe par elle (FC reçus d'un côté, dollars dus de l'autre) ; elle peut être
// positive ou négative, et c'est Îlot qui porte l'écart de cours.
// Rapprochement : −PARTNER_FLOAT − FX_POSITION = soldes des joueurs + revenus d'Îlot.

export const ACCOUNT_KINDS = /** @type {const} */ ({
  USER_AVAILABLE: 'USER_AVAILABLE',
  USER_LOCKED: 'USER_LOCKED',
  FEES_DEPOSIT: 'FEES_DEPOSIT',
  FEES_WITHDRAWAL: 'FEES_WITHDRAWAL',
  FEES_EMERGENCY: 'FEES_EMERGENCY',
  SHOP_REVENUE: 'SHOP_REVENUE',
  PARTNER_FLOAT: 'PARTNER_FLOAT',
  IN_TRANSIT: 'IN_TRANSIT',
  FX_POSITION: 'FX_POSITION',
});

/** @typedef {(typeof ACCOUNT_KINDS)[keyof typeof ACCOUNT_KINDS]} AccountKind */
/** @typedef {{ kind: AccountKind, currency: string, userId: string | null }} AccountRef */

/** @type {ReadonlySet<string>} */
const USER_KINDS = new Set([ACCOUNT_KINDS.USER_AVAILABLE, ACCOUNT_KINDS.USER_LOCKED]);
/** @type {ReadonlySet<string>} */
const COUNTERPART_KINDS = new Set([ACCOUNT_KINDS.PARTNER_FLOAT, ACCOUNT_KINDS.IN_TRANSIT, ACCOUNT_KINDS.FX_POSITION]);
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

/**
 * Compte qui appartient à un joueur (disponible ou bloqué).
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isUserKind(kind) {
  return USER_KINDS.has(kind);
}

/**
 * Seules les contreparties peuvent passer sous zéro ; un joueur ne peut jamais être à découvert.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function allowsNegative(kind) {
  return COUNTERPART_KINDS.has(kind);
}

/**
 * Vérifie et normalise la référence d'un compte.
 *
 * @param {{ kind: string, currency: string, userId?: string | null }} ref
 * @returns {AccountRef}
 */
export function normalizeAccount({ kind, currency, userId = null }) {
  if (!Object.values(ACCOUNT_KINDS).includes(/** @type {AccountKind} */ (kind))) {
    throw new RangeError(`unknown account kind: ${kind}`);
  }
  if (!CURRENCY_PATTERN.test(currency)) throw new RangeError(`invalid currency code: ${currency}`);
  if (isUserKind(kind) !== Boolean(userId)) {
    throw new RangeError(`${kind} ${isUserKind(kind) ? 'needs' : 'must not have'} a userId`);
  }
  return { kind: /** @type {AccountKind} */ (kind), currency, userId: userId || null };
}

/**
 * Clé unique et lisible d'un compte : `user_available:CDF:<userId>`, `fees_deposit:CDF`.
 *
 * @param {{ kind: string, currency: string, userId?: string | null }} ref
 * @returns {string}
 */
export function accountKey(ref) {
  const { kind, currency, userId } = normalizeAccount(ref);
  const base = `${kind.toLowerCase()}:${currency}`;
  return userId ? `${base}:${userId}` : base;
}

/**
 * @param {AccountKind} kind
 * @param {string} currency
 * @param {string} userId
 * @returns {AccountRef}
 */
export function userAccount(kind, currency, userId) {
  return normalizeAccount({ kind, currency, userId });
}

/**
 * @param {AccountKind} kind
 * @param {string} currency
 * @returns {AccountRef}
 */
export function platformAccount(kind, currency) {
  return normalizeAccount({ kind, currency });
}
