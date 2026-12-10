import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

// Numéros de téléphone, pour le mobile money.
// Format international E.164 : "+", indicatif pays, puis le numéro ; 8 à 15 chiffres au total.
// Le format seul ne suffit pas : SasPay refuse un numéro auquel il manque un chiffre. On vérifie
// donc aussi la longueur et le préfixe propres au pays (plan de numérotation de libphonenumber).
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isE164(value) {
  return typeof value === 'string' && E164_PATTERN.test(value);
}

/**
 * Numéro mobile valable dans ce pays : bonne longueur, préfixe d'un réseau mobile.
 *
 * @param {string} number au format E.164
 * @param {string} countryCode ISO 3166-1 alpha-2, par exemple CD
 * @returns {boolean}
 */
export function isMobileNumberOf(number, countryCode) {
  if (!isE164(number)) return false;
  const parsed = parsePhoneNumberFromString(number);
  if (!parsed?.isValid() || parsed.country !== countryCode) return false;
  const type = parsed.getType();
  return type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE';
}
