// Statut d'un paiement tel que le joueur le voit, et ce qu'il peut encore en faire
// (module pur : écrans, actions et service).

/** Motif d'un dépôt fermé par le joueur avant d'être payé. */
export const CANCELLED_BY_PLAYER = 'cancelled_by_player';

/** Demandes encore ouvertes : en préparation ou en attente de l'opérateur. */
export const OPEN_STATUSES = /** @type {const} */ (['CREATED', 'PENDING']);

/**
 * @param {string} status
 * @returns {boolean}
 */
export function isOpen(status) {
  return status === 'CREATED' || status === 'PENDING';
}

/**
 * Statut affiché : « annulé » pour un dépôt fermé par le joueur, sinon celui du paiement. Un dépôt
 * annulé puis payé quand même passe à SUCCEEDED et s'affiche réussi.
 *
 * @param {{ status: string, failureReason?: string | null }} payment
 * @returns {string}
 */
export function displayStatus({ status, failureReason }) {
  return (status === 'EXPIRED' || status === 'FAILED') && failureReason === CANCELLED_BY_PLAYER ? 'CANCELLED' : status;
}

/**
 * Le joueur peut annuler un dépôt pas encore payé. Jamais un retrait : sa demande est peut-être
 * déjà chez l'opérateur (s'il échoue, le montant revient tout seul). Jamais un paiement que
 * l'équipe vérifie.
 *
 * @param {{ kind: string, status: string, needsReview: boolean }} payment
 * @returns {boolean}
 */
export function canCancel({ kind, status, needsReview }) {
  return kind === 'DEPOSIT' && isOpen(status) && !needsReview;
}
