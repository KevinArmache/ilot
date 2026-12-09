// Numéros de téléphone (module pur), pour le mobile money à venir.
// Format international E.164 : "+", indicatif pays, puis le numéro ; 8 à 15 chiffres au total.
// La liste des indicatifs autorisés (pays ouverts) viendra de la table Country en J2.
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isE164(value) {
  return typeof value === 'string' && E164_PATTERN.test(value);
}
