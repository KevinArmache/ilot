import 'server-only';
import { deliverSoon } from '../push/soon.js';
import { settleVault } from './service.js';

/**
 * Règle les échéances du coffre-fort d'un joueur (à l'ouverture d'un écran ou avant une
 * opération) et envoie aussitôt les notifications qui en découlent.
 *
 * @param {string} userId
 */
export async function settlePlayerVault(userId) {
  const result = await settleVault({ userId });
  if (result.released + result.executed > 0) deliverSoon();
  return result;
}
